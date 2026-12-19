import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  questionSkills,
  questions,
  skillTags,
  studentBadges,
  studentGamification,
  studentMastery,
} from '../db/schema.ts';

function getDifficultyWeight(difficulty: string): number {
  if (difficulty === 'HARD') return 1.25;
  if (difficulty === 'EASY') return 0.85;
  return 1.0;
}

/**
 * Updates a student's mastery score (0-100) for all skill tags attached to a question
 * using a lightweight Elo/Bayesian update that factors in difficulty and wrong attempts.
 */
export async function updateStudentMasteryForQuestion(params: {
  studentId: number;
  questionId: number;
  isCorrect: boolean;
  wrongAttempts: number;
}): Promise<void> {
  const [qRow] = await db
    .select({ id: questions.id, difficulty: questions.difficulty, chapter: questions.chapter, subjectId: questions.subjectId })
    .from(questions)
    .where(eq(questions.id, params.questionId))
    .limit(1);
  if (!qRow) return;

  let linkedSkills = await db
    .select({ skillTagId: questionSkills.skillTagId })
    .from(questionSkills)
    .where(eq(questionSkills.questionId, params.questionId));

  // If question has no explicit skill tag yet, auto-create/link one from chapter so the Knowledge Map populates organically
  if (linkedSkills.length === 0 && qRow.chapter?.trim()) {
    const tagName = qRow.chapter.trim().slice(0, 120);
    const [existingTag] = await db
      .select({ id: skillTags.id })
      .from(skillTags)
      .where(and(eq(skillTags.subjectId, qRow.subjectId), eq(skillTags.name, tagName)))
      .limit(1);

    let tagId = existingTag?.id;
    if (!tagId) {
      const [inserted] = await db
        .insert(skillTags)
        .values({ name: tagName, subjectId: qRow.subjectId })
        .onConflictDoNothing()
        .returning({ id: skillTags.id });
      tagId = inserted?.id;
      if (!tagId) {
        const [refetched] = await db
          .select({ id: skillTags.id })
          .from(skillTags)
          .where(and(eq(skillTags.subjectId, qRow.subjectId), eq(skillTags.name, tagName)))
          .limit(1);
        tagId = refetched?.id;
      }
    }
    if (tagId) {
      await db
        .insert(questionSkills)
        .values({ questionId: params.questionId, skillTagId: tagId })
        .onConflictDoNothing();
      linkedSkills = [{ skillTagId: tagId }];
    }
  }

  if (linkedSkills.length === 0) return;

  const diffW = getDifficultyWeight(qRow.difficulty);
  // Performance score in [0, 1]: first-try correct = 1.0, correct after retries decays gently
  const performance = params.isCorrect
    ? Math.max(0.45, 1 - params.wrongAttempts * 0.18)
    : 0;

  const targetDeltaScale = 18 * diffW;

  for (const link of linkedSkills) {
    const [current] = await db
      .select()
      .from(studentMastery)
      .where(
        and(
          eq(studentMastery.studentId, params.studentId),
          eq(studentMastery.skillTagId, link.skillTagId),
        ),
      )
      .limit(1);

    const prevScore = current?.masteryScore ?? 50;
    const expected = 1 / (1 + Math.pow(10, ((diffW - 1) * 40 + 50 - prevScore) / 40));
    const nextScore = Math.max(
      0,
      Math.min(100, Math.round((prevScore + targetDeltaScale * (performance - expected)) * 10) / 10),
    );

    if (current) {
      await db
        .update(studentMastery)
        .set({
          masteryScore: nextScore,
          attemptsCount: current.attemptsCount + 1,
          correctCount: current.correctCount + (params.isCorrect && params.wrongAttempts === 0 ? 1 : 0),
          lastUpdated: new Date(),
        })
        .where(eq(studentMastery.id, current.id));
    } else {
      await db
        .insert(studentMastery)
        .values({
          studentId: params.studentId,
          skillTagId: link.skillTagId,
          masteryScore: nextScore,
          attemptsCount: 1,
          correctCount: params.isCorrect && params.wrongAttempts === 0 ? 1 : 0,
          lastUpdated: new Date(),
        })
        .onConflictDoNothing();
    }
  }
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function getYesterdayIsoDate(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export interface GamificationAwardResult {
  xpEarned: number;
  totalXp: number;
  currentStreak: number;
  longestStreak: number;
  unlockedBadges: { badgeKey: string; title: string; description: string }[];
}

/**
 * Awards XP, updates daily streak, and checks milestone badges for Practice Mode ONLY.
 */
export async function awardPracticeGamification(params: {
  studentId: number;
  wrongAttempts: number;
  roundCompleted?: boolean;
}): Promise<GamificationAwardResult> {
  const today = getTodayIsoDate();
  const yesterday = getYesterdayIsoDate();

  const xpEarned =
    (params.wrongAttempts === 0 ? 20 : Math.max(5, 16 - params.wrongAttempts * 3)) +
    (params.roundCompleted ? 35 : 0);

  const [existing] = await db
    .select()
    .from(studentGamification)
    .where(eq(studentGamification.studentId, params.studentId))
    .limit(1);

  let nextXp = xpEarned;
  let nextStreak = 1;
  let nextLongest = 1;
  let nextAnswered = 1;

  if (existing) {
    nextXp = existing.xp + xpEarned;
    nextAnswered = existing.questionsAnswered + 1;
    if (existing.lastActiveDate === today) {
      nextStreak = Math.max(1, existing.currentStreak);
    } else if (existing.lastActiveDate === yesterday) {
      nextStreak = existing.currentStreak + 1;
    } else {
      nextStreak = 1;
    }
    nextLongest = Math.max(existing.longestStreak, nextStreak);

    await db
      .update(studentGamification)
      .set({
        xp: nextXp,
        currentStreak: nextStreak,
        longestStreak: nextLongest,
        questionsAnswered: nextAnswered,
        lastActiveDate: today,
        updatedAt: new Date(),
      })
      .where(eq(studentGamification.studentId, params.studentId));
  } else {
    await db
      .insert(studentGamification)
      .values({
        studentId: params.studentId,
        xp: nextXp,
        currentStreak: nextStreak,
        longestStreak: nextLongest,
        questionsAnswered: nextAnswered,
        lastActiveDate: today,
        updatedAt: new Date(),
      })
      .onConflictDoNothing();
  }

  // Evaluate milestone badges
  const candidateBadges: { badgeKey: string; title: string; description: string }[] = [];
  if (nextAnswered >= 10) {
    candidateBadges.push({
      badgeKey: 'FIRST_10',
      title: 'Khởi động vững vàng',
      description: 'Hoàn thành 10 câu luyện tập đầu tiên.',
    });
  }
  if (nextAnswered >= 50) {
    candidateBadges.push({
      badgeKey: 'PRACTICE_50',
      title: 'Chăm chỉ mỗi ngày',
      description: 'Hoàn thành 50 câu hỏi luyện tập.',
    });
  }
  if (nextAnswered >= 100) {
    candidateBadges.push({
      badgeKey: 'PRACTICE_100',
      title: 'Hoàn thành 100 câu',
      description: 'Chinh phục mốc 100 câu hỏi luyện tập.',
    });
  }
  if (nextStreak >= 3) {
    candidateBadges.push({
      badgeKey: 'STREAK_3',
      title: '3 ngày liên tục',
      description: 'Duy trì chuỗi luyện tập 3 ngày liên tiếp.',
    });
  }
  if (nextStreak >= 7) {
    candidateBadges.push({
      badgeKey: 'STREAK_7',
      title: '7 ngày liên tục',
      description: 'Duy trì chuỗi luyện tập bền bỉ 7 ngày liên tiếp.',
    });
  }

  // Check if any skillTag has mastery >= 85 with >= 3 attempts
  const masteredSkills = await db
    .select({
      skillTagId: studentMastery.skillTagId,
      name: skillTags.name,
    })
    .from(studentMastery)
    .innerJoin(skillTags, eq(studentMastery.skillTagId, skillTags.id))
    .where(
      and(
        eq(studentMastery.studentId, params.studentId),
        sql`${studentMastery.masteryScore} >= 85`,
        sql`${studentMastery.attemptsCount} >= 3`,
      ),
    );
  for (const ms of masteredSkills.slice(0, 5)) {
    candidateBadges.push({
      badgeKey: `MASTER_SKILL_${ms.skillTagId}`,
      title: `Thành thạo: ${ms.name}`,
      description: `Đạt mức thành thạo từ 85% trở lên ở kỹ năng "${ms.name}".`,
    });
  }

  const unlockedBadges: { badgeKey: string; title: string; description: string }[] = [];
  if (candidateBadges.length > 0) {
    const existingBadges = await db
      .select({ badgeKey: studentBadges.badgeKey })
      .from(studentBadges)
      .where(
        and(
          eq(studentBadges.studentId, params.studentId),
          inArray(
            studentBadges.badgeKey,
            candidateBadges.map((b) => b.badgeKey),
          ),
        ),
      );
    const ownedSet = new Set(existingBadges.map((b) => b.badgeKey));
    for (const badge of candidateBadges) {
      if (!ownedSet.has(badge.badgeKey)) {
        await db
          .insert(studentBadges)
          .values({
            studentId: params.studentId,
            badgeKey: badge.badgeKey,
            title: badge.title,
            description: badge.description,
          })
          .onConflictDoNothing();
        unlockedBadges.push(badge);
      }
    }
  }

  return {
    xpEarned,
    totalXp: nextXp,
    currentStreak: nextStreak,
    longestStreak: nextLongest,
    unlockedBadges,
  };
}

/**
 * Computes cosine similarity between two Vietnamese/English OCR texts using token frequencies.
 */
export function computeTextCosineSimilarity(textA: string, textB: string): number {
  const tokenize = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);

  const tokensA = tokenize(textA);
  const tokensB = tokenize(textB);
  if (tokensA.length < 4 || tokensB.length < 4) return 0;

  const freqA = new Map<string, number>();
  const freqB = new Map<string, number>();
  for (const t of tokensA) freqA.set(t, (freqA.get(t) ?? 0) + 1);
  for (const t of tokensB) freqB.set(t, (freqB.get(t) ?? 0) + 1);

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of freqA.entries()) {
    normA += v * v;
    const bv = freqB.get(k);
    if (bv) dot += v * bv;
  }
  for (const v of freqB.values()) {
    normB += v * v;
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.round((dot / (Math.sqrt(normA) * Math.sqrt(normB))) * 1000) / 10;
}

/**
 * Escapes XML special characters for QTI export.
 */
export function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Escapes GIFT format special characters.
 */
export function escapeGift(str: string): string {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/~/g, '\\~')
    .replace(/=/g, '\\=')
    .replace(/#/g, '\\#')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}');
}

/**
 * Builds an RFC 5545 .ics calendar file for an exam schedule.
 */
export function buildExamIcsContent(params: {
  examId: number;
  title: string;
  description?: string | null;
  startAt: Date;
  endAt: Date;
  url?: string;
}): string {
  const fmt = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const cleanText = (s: string) => s.replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//OnThi247//Exam Schedule//VI',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:onthi247-exam-${params.examId}@onthi247.vn`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(params.startAt)}`,
    `DTEND:${fmt(params.endAt)}`,
    `SUMMARY:${cleanText(params.title)}`,
    `DESCRIPTION:${cleanText(params.description || 'Lịch thi / hạn nộp bài trên OnThi247')}${params.url ? `\\n${params.url}` : ''}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}
