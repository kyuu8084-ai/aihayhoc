export type UserRole = 'ADMIN' | 'TEACHER' | 'STUDENT' | 'PARENT';
export type QuestionType =
  | 'SINGLE_CHOICE'
  | 'MULTI_CHOICE'
  | 'TRUE_FALSE'
  | 'FILL_BLANK'
  | 'TRUE_FALSE_GROUP'
  | 'SHORT_ANSWER_NUMBER'
  | 'MATCHING'
  | 'IMAGE_HOTSPOT';
export type DifficultyLevel = 'EASY' | 'MEDIUM' | 'HARD';
export type ResultMode = 'IMMEDIATE' | 'AFTER_CLOSE' | 'MANUAL';
export type ExamAvailability = 'UPCOMING' | 'OPEN' | 'CLOSED';
export type ExamAccessMode = 'PUBLIC' | 'LOGIN_REQUIRED' | 'CLASS_ONLY';
export type NumericAnswerFormat = 'INTEGER' | 'DECIMAL' | 'FRACTION';
export type ExamMode = 'EXAM' | 'PRACTICE' | 'BOTH';
export type ShuffleMode = 'FULL' | 'PARTIAL_BY_SECTION' | 'GROUP' | 'FIXED_VARIANTS';
export type ProctoringViolationAction = 'LOG_ONLY' | 'WARN' | 'AUTO_SUBMIT';
export type ProctoringEventType =
  | 'TAB_SWITCH'
  | 'FULLSCREEN_EXIT'
  | 'COPY_ATTEMPT'
  | 'MULTIPLE_DEVICE'
  | 'CAMERA_SNAPSHOT'
  | 'FACE_NOT_DETECTED'
  | 'MIC_ANOMALY';

export interface ProctoringConfig {
  requireCamera: boolean;
  snapshotIntervalSeconds: number;
  requireMic: boolean;
  micAnomalyDetect: boolean;
  lockFullscreen: boolean;
  detectTabSwitch: boolean;
  blockCopyPaste: boolean;
  singleDeviceLock: boolean;
  violationAction: ProctoringViolationAction;
  maxViolationsBeforeSubmit: number;
}

export const DEFAULT_PROCTORING_CONFIG: ProctoringConfig = {
  requireCamera: true,
  snapshotIntervalSeconds: 45,
  requireMic: false,
  micAnomalyDetect: false,
  lockFullscreen: true,
  detectTabSwitch: true,
  blockCopyPaste: true,
  singleDeviceLock: true,
  violationAction: 'WARN',
  maxViolationsBeforeSubmit: 3,
};

export function normalizeProctoringConfig(raw?: Partial<ProctoringConfig> | null): ProctoringConfig {
  const interval = Number(raw?.snapshotIntervalSeconds);
  const maxV = Number(raw?.maxViolationsBeforeSubmit);
  const action =
    raw?.violationAction === 'LOG_ONLY' ||
    raw?.violationAction === 'WARN' ||
    raw?.violationAction === 'AUTO_SUBMIT'
      ? raw.violationAction
      : DEFAULT_PROCTORING_CONFIG.violationAction;
  return {
    requireCamera:
      raw?.requireCamera !== undefined
        ? Boolean(raw.requireCamera)
        : DEFAULT_PROCTORING_CONFIG.requireCamera,
    snapshotIntervalSeconds:
      Number.isFinite(interval) && interval >= 15 && interval <= 300
        ? Math.round(interval)
        : DEFAULT_PROCTORING_CONFIG.snapshotIntervalSeconds,
    requireMic:
      raw?.requireMic !== undefined
        ? Boolean(raw.requireMic)
        : DEFAULT_PROCTORING_CONFIG.requireMic,
    micAnomalyDetect:
      raw?.micAnomalyDetect !== undefined
        ? Boolean(raw.micAnomalyDetect)
        : DEFAULT_PROCTORING_CONFIG.micAnomalyDetect,
    lockFullscreen:
      raw?.lockFullscreen !== undefined
        ? Boolean(raw.lockFullscreen)
        : DEFAULT_PROCTORING_CONFIG.lockFullscreen,
    detectTabSwitch:
      raw?.detectTabSwitch !== undefined
        ? Boolean(raw.detectTabSwitch)
        : DEFAULT_PROCTORING_CONFIG.detectTabSwitch,
    blockCopyPaste:
      raw?.blockCopyPaste !== undefined
        ? Boolean(raw.blockCopyPaste)
        : DEFAULT_PROCTORING_CONFIG.blockCopyPaste,
    singleDeviceLock:
      raw?.singleDeviceLock !== undefined
        ? Boolean(raw.singleDeviceLock)
        : DEFAULT_PROCTORING_CONFIG.singleDeviceLock,
    violationAction: action,
    maxViolationsBeforeSubmit:
      Number.isFinite(maxV) && maxV >= 1 && maxV <= 20
        ? Math.round(maxV)
        : DEFAULT_PROCTORING_CONFIG.maxViolationsBeforeSubmit,
  };
}

export function isViolationEvent(type: ProctoringEventType | string): boolean {
  return type !== 'CAMERA_SNAPSHOT';
}

export function computeTrustScore(events: { type: string }[]): number {
  let score = 100;
  for (const ev of events) {
    switch (ev.type) {
      case 'TAB_SWITCH':
        score -= 10;
        break;
      case 'FULLSCREEN_EXIT':
        score -= 12;
        break;
      case 'COPY_ATTEMPT':
        score -= 8;
        break;
      case 'MULTIPLE_DEVICE':
        score -= 35;
        break;
      case 'FACE_NOT_DETECTED':
        score -= 15;
        break;
      case 'MIC_ANOMALY':
        score -= 10;
        break;
      default:
        break;
    }
  }
  return Math.max(0, Math.min(100, score));
}

export interface PracticeConfig {
  allowRetryUntilCorrect: boolean;
  excludeWrongOptionAfterFail: boolean;
  showExplanationAfterCorrect: boolean;
  showAnswerAfterNFails: number;
  showHintAfterNFails: number;
  shuffleOnRetryRound: boolean;
}

export const DEFAULT_PRACTICE_CONFIG: PracticeConfig = {
  allowRetryUntilCorrect: true,
  excludeWrongOptionAfterFail: true,
  showExplanationAfterCorrect: true,
  showAnswerAfterNFails: 3,
  showHintAfterNFails: 2,
  shuffleOnRetryRound: true,
};

export const DEFAULT_TRUE_FALSE_SCORING_TABLE: Record<string, number> = {
  '1': 0.1,
  '2': 0.25,
  '3': 0.5,
  '4': 1,
};

export interface GradeableOption {
  id: number;
  content: string;
  isCorrect: boolean;
}

export interface GradeableTrueFalseStatement {
  id: number;
  label: string;
  content: string;
  isCorrectTrue: boolean;
  explanation?: string | null;
}

export interface GradeableMatchingPair {
  id: number;
  leftItem: string;
  rightItem: string;
}

export interface GradeableHotspot {
  id: number;
  x: number;
  y: number;
  label: string;
}

export interface GradeableQuestion {
  id: number;
  type: QuestionType;
  points: number;
  options: GradeableOption[];
  statements?: GradeableTrueFalseStatement[];
  matchingPairs?: GradeableMatchingPair[];
  hotspots?: GradeableHotspot[];
  correctAnswer?: number | null;
  answerFormat?: NumericAnswerFormat | string | null;
  decimalPlaces?: number | null;
  tolerance?: number | null;
  unit?: string | null;
}

export interface QuestionGradeDetail {
  questionId: number;
  isCorrect: boolean;
  earnedPoints: number;
  maxPoints: number;
  selectedValues: string[];
  correctOptionIds: number[];
  trueFalseCorrectCount?: number;
  trueFalseTotalCount?: number;
  parsedNumericAnswer?: number | null;
  matchedCount?: number;
  totalPairsOrHotspots?: number;
}

export interface SubmissionGradeResult {
  score: number;
  maxScore: number;
  rawEarned: number;
  rawTotal: number;
  correctCount: number;
  totalCount: number;
  details: QuestionGradeDetail[];
}

export function normalizeTrueFalseScoringTable(
  raw?: Record<string, number> | null,
): Record<string, number> {
  const base = { ...DEFAULT_TRUE_FALSE_SCORING_TABLE };
  if (!raw || typeof raw !== 'object') return base;
  for (const key of ['1', '2', '3', '4']) {
    const val = Number(raw[key]);
    if (Number.isFinite(val) && val >= 0) {
      base[key] = val;
    }
  }
  return base;
}

/**
 * Parses numeric student input such as "12.5", "12,5", "-4", or "3/4".
 */
export function parseNumericAnswer(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed) return null;

  const normalizedDecimal = trimmed.replace(/,/g, '.');
  const fractionMatch = /^([+-]?(?:\d+\.?\d*|\.\d+))\/([+-]?(?:\d+\.?\d*|\.\d+))$/.exec(
    normalizedDecimal,
  );
  if (fractionMatch) {
    const num = Number(fractionMatch[1]);
    const den = Number(fractionMatch[2]);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
    const quotient = num / den;
    return Number.isFinite(quotient) ? quotient : null;
  }

  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalizedDecimal)) {
    return null;
  }
  const value = Number(normalizedDecimal);
  return Number.isFinite(value) ? value : null;
}

export function gradeShortAnswerNumber(
  rawStudent: string | null | undefined,
  config: {
    correctAnswer?: number | null;
    answerFormat?: NumericAnswerFormat | string | null;
    decimalPlaces?: number | null;
    tolerance?: number | null;
  },
): { isCorrect: boolean; parsedStudent: number | null } {
  const parsedStudent = parseNumericAnswer(rawStudent);
  const expected = config.correctAnswer;
  if (parsedStudent === null || expected === null || expected === undefined || !Number.isFinite(expected)) {
    return { isCorrect: false, parsedStudent };
  }

  if (config.tolerance !== null && config.tolerance !== undefined && Number.isFinite(config.tolerance) && config.tolerance > 0) {
    const diff = Math.abs(parsedStudent - expected);
    return { isCorrect: diff <= config.tolerance + 1e-12, parsedStudent };
  }

  if (
    config.decimalPlaces !== null &&
    config.decimalPlaces !== undefined &&
    Number.isInteger(config.decimalPlaces) &&
    config.decimalPlaces >= 0
  ) {
    const factor = 10 ** Math.min(8, config.decimalPlaces);
    const roundedStudent = Math.round(parsedStudent * factor) / factor;
    const roundedExpected = Math.round(expected * factor) / factor;
    return {
      isCorrect: Math.abs(roundedStudent - roundedExpected) <= 1e-10,
      parsedStudent,
    };
  }

  return {
    isCorrect: Math.abs(parsedStudent - expected) <= 1e-9,
    parsedStudent,
  };
}

export function parseTrueFalseSelections(selected: string[]): Map<number, boolean> {
  const map = new Map<number, boolean>();
  for (const entry of selected) {
    if (typeof entry !== 'string') continue;
    const match = /^(\d+):(T|F)$/i.exec(entry.trim());
    if (!match) continue;
    const stmtId = Number(match[1]);
    if (Number.isFinite(stmtId)) {
      map.set(stmtId, match[2].toUpperCase() === 'T');
    }
  }
  return map;
}

export function parseKeyedTextSelections(selected: string[]): Map<number, string> {
  const map = new Map<number, string>();
  for (const entry of selected) {
    if (typeof entry !== 'string') continue;
    const colonIdx = entry.indexOf(':');
    if (colonIdx <= 0) continue;
    const idNum = Number(entry.slice(0, colonIdx).trim());
    const val = entry.slice(colonIdx + 1).trim();
    if (Number.isFinite(idNum) && val.length > 0) {
      map.set(idNum, val);
    }
  }
  return map;
}

export function getQuestionAnswerProgress(
  question: {
    type: string;
    statements?: { id: number }[];
    matchingPairs?: { id: number }[];
    hotspots?: { id: number }[];
  },
  selectedValues: string[] | undefined,
): { answered: boolean; completedParts: number; totalParts: number } {
  const vals = Array.isArray(selectedValues) ? selectedValues : [];
  if (question.type === 'TRUE_FALSE_GROUP') {
    const stmts = question.statements ?? [];
    const totalParts = stmts.length;
    const chosen = parseTrueFalseSelections(vals);
    const completedParts = stmts.filter((s) => chosen.has(s.id)).length;
    return {
      answered: totalParts > 0 && completedParts >= totalParts,
      completedParts,
      totalParts,
    };
  }
  if (question.type === 'MATCHING') {
    const pairs = question.matchingPairs ?? [];
    const totalParts = pairs.length;
    const chosen = parseKeyedTextSelections(vals);
    const completedParts = pairs.filter((p) => chosen.has(p.id)).length;
    return {
      answered: totalParts > 0 && completedParts >= totalParts,
      completedParts,
      totalParts,
    };
  }
  if (question.type === 'IMAGE_HOTSPOT') {
    const spots = question.hotspots ?? [];
    const totalParts = spots.length;
    const chosen = parseKeyedTextSelections(vals);
    const completedParts = spots.filter((h) => chosen.has(h.id)).length;
    return {
      answered: totalParts > 0 && completedParts >= totalParts,
      completedParts,
      totalParts,
    };
  }
  const hasAnswer = vals.some((v) => typeof v === 'string' && v.trim().length > 0);
  return {
    answered: hasAnswer,
    completedParts: hasAnswer ? 1 : 0,
    totalParts: 1,
  };
}

export function gradeSubmission(
  questions: GradeableQuestion[],
  answers: Record<string, string[]>,
  opts?: { trueFalseScoringTable?: Record<string, number> | null },
): SubmissionGradeResult {
  let rawEarned = 0;
  let rawTotal = 0;
  let correctCount = 0;
  const details: QuestionGradeDetail[] = [];
  const scoringTable = normalizeTrueFalseScoringTable(opts?.trueFalseScoringTable);

  for (const q of questions) {
    const qPoints = Number.isFinite(q.points) && q.points > 0 ? q.points : 1;
    rawTotal += qPoints;
    const selected = Array.isArray(answers[String(q.id)]) ? answers[String(q.id)] : [];
    const correctOptions = q.options.filter((o) => o.isCorrect);
    const correctOptionIds = correctOptions.map((o) => o.id);

    let isCorrect = false;
    let earnedPoints = 0;
    let trueFalseCorrectCount: number | undefined;
    let trueFalseTotalCount: number | undefined;
    let parsedNumericAnswer: number | null | undefined;
    let matchedCount: number | undefined;
    let totalPairsOrHotspots: number | undefined;

    if (q.type === 'TRUE_FALSE_GROUP') {
      const statements = q.statements ?? [];
      const selectionMap = parseTrueFalseSelections(selected);
      let matched = 0;
      for (const stmt of statements) {
        const picked = selectionMap.get(stmt.id);
        if (picked !== undefined && picked === stmt.isCorrectTrue) {
          matched += 1;
        }
      }
      trueFalseCorrectCount = matched;
      trueFalseTotalCount = statements.length;
      isCorrect = statements.length > 0 && matched === statements.length;

      if (matched > 0 && statements.length > 0) {
        const tableVal = scoringTable[String(matched)] ?? 0;
        const maxTableVal = scoringTable[String(statements.length)] ?? scoringTable['4'] ?? 1;
        const ratio = maxTableVal > 0 ? tableVal / maxTableVal : 0;
        earnedPoints = Math.round(ratio * qPoints * 10000) / 10000;
      } else {
        earnedPoints = 0;
      }
    } else if (q.type === 'MATCHING') {
      const pairs = q.matchingPairs ?? [];
      const selectionMap = parseKeyedTextSelections(selected);
      let matched = 0;
      for (const pair of pairs) {
        const picked = selectionMap.get(pair.id);
        if (picked && picked.trim().toLowerCase() === pair.rightItem.trim().toLowerCase()) {
          matched += 1;
        }
      }
      matchedCount = matched;
      totalPairsOrHotspots = pairs.length;
      isCorrect = pairs.length > 0 && matched === pairs.length;
      earnedPoints =
        pairs.length > 0 ? Math.round((matched / pairs.length) * qPoints * 10000) / 10000 : 0;
    } else if (q.type === 'IMAGE_HOTSPOT') {
      const spots = q.hotspots ?? [];
      const selectionMap = parseKeyedTextSelections(selected);
      let matched = 0;
      for (const spot of spots) {
        const picked = selectionMap.get(spot.id);
        if (picked && picked.trim().toLowerCase() === spot.label.trim().toLowerCase()) {
          matched += 1;
        }
      }
      matchedCount = matched;
      totalPairsOrHotspots = spots.length;
      isCorrect = spots.length > 0 && matched === spots.length;
      earnedPoints =
        spots.length > 0 ? Math.round((matched / spots.length) * qPoints * 10000) / 10000 : 0;
    } else if (q.type === 'SHORT_ANSWER_NUMBER') {
      const gradedNum = gradeShortAnswerNumber(selected[0], {
        correctAnswer: q.correctAnswer,
        answerFormat: q.answerFormat,
        decimalPlaces: q.decimalPlaces,
        tolerance: q.tolerance,
      });
      isCorrect = gradedNum.isCorrect;
      parsedNumericAnswer = gradedNum.parsedStudent;
      earnedPoints = isCorrect ? qPoints : 0;
    } else if (q.type === 'FILL_BLANK') {
      const normalizedAnswer = (selected[0] ?? '').trim().toLowerCase();
      if (normalizedAnswer.length > 0) {
        isCorrect = correctOptions.some(
          (o) => o.content.trim().toLowerCase() === normalizedAnswer,
        );
      }
      earnedPoints = isCorrect ? qPoints : 0;
    } else if (q.type === 'MULTI_CHOICE') {
      const selectedIds = Array.from(
        new Set(selected.map((v) => Number(v)).filter((n) => Number.isFinite(n))),
      ).sort((a, b) => a - b);
      const expectedIds = [...correctOptionIds].sort((a, b) => a - b);
      isCorrect =
        expectedIds.length > 0 &&
        selectedIds.length === expectedIds.length &&
        selectedIds.every((val, idx) => val === expectedIds[idx]);
      earnedPoints = isCorrect ? qPoints : 0;
    } else {
      const selectedId = Number(selected[0]);
      isCorrect =
        selected.length === 1 &&
        Number.isFinite(selectedId) &&
        correctOptionIds.includes(selectedId);
      earnedPoints = isCorrect ? qPoints : 0;
    }

    rawEarned += earnedPoints;
    if (isCorrect) correctCount += 1;

    details.push({
      questionId: q.id,
      isCorrect,
      earnedPoints,
      maxPoints: qPoints,
      selectedValues: selected,
      correctOptionIds,
      trueFalseCorrectCount,
      trueFalseTotalCount,
      parsedNumericAnswer,
      matchedCount,
      totalPairsOrHotspots,
    });
  }

  const score = rawTotal > 0 ? Math.round((rawEarned / rawTotal) * 1000) / 100 : 0;

  return {
    score,
    maxScore: 10,
    rawEarned,
    rawTotal,
    correctCount,
    totalCount: questions.length,
    details,
  };
}

export function getExamAvailability(
  exam: { openAt?: Date | string | null; closeAt?: Date | string | null },
  now: Date = new Date(),
): ExamAvailability {
  const nowMs = now.getTime();
  if (exam.openAt) {
    const openMs = new Date(exam.openAt).getTime();
    if (Number.isFinite(openMs) && nowMs < openMs) {
      return 'UPCOMING';
    }
  }
  if (exam.closeAt) {
    const closeMs = new Date(exam.closeAt).getTime();
    if (Number.isFinite(closeMs) && nowMs > closeMs) {
      return 'CLOSED';
    }
  }
  return 'OPEN';
}

export function canRevealAnswers(
  exam: {
    showResultMode: ResultMode | string;
    closeAt?: Date | string | null;
    resultsReleased?: boolean;
  },
  now: Date = new Date(),
): boolean {
  if (exam.showResultMode === 'IMMEDIATE') return true;
  if (exam.showResultMode === 'AFTER_CLOSE') {
    if (!exam.closeAt) return false;
    return now.getTime() >= new Date(exam.closeAt).getTime();
  }
  if (exam.showResultMode === 'MANUAL') {
    return Boolean(exam.resultsReleased);
  }
  return false;
}

export interface ScoreBucket {
  range: string;
  count: number;
}

export function buildScoreDistribution(scores: number[]): ScoreBucket[] {
  const buckets: ScoreBucket[] = [
    { range: '0-2', count: 0 },
    { range: '2-4', count: 0 },
    { range: '4-6', count: 0 },
    { range: '6-8', count: 0 },
    { range: '8-10', count: 0 },
  ];

  for (const s of scores) {
    if (!Number.isFinite(s)) continue;
    const clamped = Math.max(0, Math.min(10, s));
    if (clamped < 2) buckets[0].count += 1;
    else if (clamped < 4) buckets[1].count += 1;
    else if (clamped < 6) buckets[2].count += 1;
    else if (clamped < 8) buckets[3].count += 1;
    else buckets[4].count += 1;
  }

  return buckets;
}

export function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateClassCode(length = 6, rng: () => number = Math.random): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(rng() * chars.length)];
  }
  return out;
}

/**
 * Readable share code for exam links (6-8 chars, excluding confusing 0/O/1/I/L).
 */
export function generateExamCode(length = 6, rng: () => number = Math.random): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(rng() * chars.length)];
  }
  return out;
}

export interface RawImportRow {
  subject?: string;
  content?: string;
  type?: string;
  difficulty?: string;
  chapter?: string;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  optionD?: string;
  correct?: string;
  explanation?: string;
}

export interface ParsedImportQuestion {
  subjectName: string;
  content: string;
  type: QuestionType;
  difficulty: DifficultyLevel;
  chapter: string | null;
  explanation: string | null;
  options: { content: string; isCorrect: boolean; order: number }[];
}

export function parseImportedQuestionRows(rows: RawImportRow[]): {
  valid: ParsedImportQuestion[];
  errors: string[];
} {
  const valid: ParsedImportQuestion[] = [];
  const errors: string[] = [];

  rows.forEach((row, index) => {
    const rowNum = index + 2;
    const subjectName = (row.subject ?? '').trim();
    const content = (row.content ?? '').trim();
    if (!subjectName || !content) {
      errors.push(`Dòng ${rowNum}: Thiếu môn học hoặc nội dung câu hỏi.`);
      return;
    }

    const rawType = (row.type ?? 'SINGLE_CHOICE').trim().toUpperCase();
    const type: QuestionType =
      rawType === 'MULTI_CHOICE' || rawType === 'TRUE_FALSE' || rawType === 'FILL_BLANK'
        ? rawType
        : 'SINGLE_CHOICE';

    const rawDiff = (row.difficulty ?? 'MEDIUM').trim().toUpperCase();
    const difficulty: DifficultyLevel =
      rawDiff === 'EASY' || rawDiff === 'HARD' ? rawDiff : 'MEDIUM';

    const correctTokens = (row.correct ?? '')
      .split(/[,;|]/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    if (type === 'FILL_BLANK') {
      const answerText = (row.correct ?? row.optionA ?? '').trim();
      if (!answerText) {
        errors.push(`Dòng ${rowNum}: Câu điền khuyết thiếu đáp án đúng.`);
        return;
      }
      valid.push({
        subjectName,
        content,
        type,
        difficulty,
        chapter: row.chapter?.trim() || null,
        explanation: row.explanation?.trim() || null,
        options: [{ content: answerText, isCorrect: true, order: 0 }],
      });
      return;
    }

    const optionPairs: { key: string; text: string }[] = [
      { key: 'A', text: (row.optionA ?? '').trim() },
      { key: 'B', text: (row.optionB ?? '').trim() },
      { key: 'C', text: (row.optionC ?? '').trim() },
      { key: 'D', text: (row.optionD ?? '').trim() },
    ].filter((item) => item.text.length > 0);

    if (optionPairs.length < 2) {
      errors.push(`Dòng ${rowNum}: Cần ít nhất 2 phương án trả lời.`);
      return;
    }

    const options = optionPairs.map((item, idx) => ({
      content: item.text,
      isCorrect: correctTokens.includes(item.key),
      order: idx,
    }));

    if (!options.some((o) => o.isCorrect)) {
      errors.push(`Dòng ${rowNum}: Chưa chỉ định đáp án đúng (A, B, C hoặc D).`);
      return;
    }

    valid.push({
      subjectName,
      content,
      type,
      difficulty,
      chapter: row.chapter?.trim() || null,
      explanation: row.explanation?.trim() || null,
      options,
    });
  });

  return { valid, errors };
}

export function normalizePracticeConfig(raw?: Partial<PracticeConfig> | null): PracticeConfig {
  const clampInt = (val: unknown, fallback: number, min = 0, max = 20): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  return {
    allowRetryUntilCorrect:
      raw?.allowRetryUntilCorrect !== undefined
        ? Boolean(raw.allowRetryUntilCorrect)
        : DEFAULT_PRACTICE_CONFIG.allowRetryUntilCorrect,
    excludeWrongOptionAfterFail:
      raw?.excludeWrongOptionAfterFail !== undefined
        ? Boolean(raw.excludeWrongOptionAfterFail)
        : DEFAULT_PRACTICE_CONFIG.excludeWrongOptionAfterFail,
    showExplanationAfterCorrect:
      raw?.showExplanationAfterCorrect !== undefined
        ? Boolean(raw.showExplanationAfterCorrect)
        : DEFAULT_PRACTICE_CONFIG.showExplanationAfterCorrect,
    showAnswerAfterNFails: clampInt(
      raw?.showAnswerAfterNFails,
      DEFAULT_PRACTICE_CONFIG.showAnswerAfterNFails,
    ),
    showHintAfterNFails: clampInt(
      raw?.showHintAfterNFails,
      DEFAULT_PRACTICE_CONFIG.showHintAfterNFails,
    ),
    shuffleOnRetryRound:
      raw?.shuffleOnRetryRound !== undefined
        ? Boolean(raw.shuffleOnRetryRound)
        : DEFAULT_PRACTICE_CONFIG.shuffleOnRetryRound,
  };
}

export function buildWrongSelectionKey(
  questionType: QuestionType | string,
  selectedValues: string[],
): string | null {
  const cleaned = selectedValues.map((v) => String(v).trim()).filter(Boolean);
  if (cleaned.length === 0) return null;

  if (questionType === 'SINGLE_CHOICE' || questionType === 'TRUE_FALSE') {
    const id = Number(cleaned[0]);
    return Number.isFinite(id) ? String(id) : cleaned[0];
  }
  if (questionType === 'MULTI_CHOICE') {
    const sorted = Array.from(
      new Set(cleaned.map((v) => Number(v)).filter((n) => Number.isFinite(n))),
    ).sort((a, b) => a - b);
    return sorted.length > 0 ? sorted.join(',') : null;
  }
  if (questionType === 'TRUE_FALSE_GROUP') {
    const parsed = Array.from(parseTrueFalseSelections(cleaned).entries()).sort(
      (a, b) => a[0] - b[0],
    );
    return parsed.length > 0
      ? parsed.map(([id, val]) => `${id}:${val ? 'T' : 'F'}`).join(',')
      : null;
  }
  if (questionType === 'MATCHING' || questionType === 'IMAGE_HOTSPOT') {
    const parsed = Array.from(parseKeyedTextSelections(cleaned).entries()).sort(
      (a, b) => a[0] - b[0],
    );
    return parsed.length > 0
      ? parsed.map(([id, val]) => `${id}:${val.toLowerCase()}`).join('|')
      : null;
  }
  return cleaned[0].toLowerCase();
}

export function checkSingleQuestionAttempt(
  question: GradeableQuestion,
  selectedValues: string[],
  opts?: { trueFalseScoringTable?: Record<string, number> | null },
): {
  isCorrect: boolean;
  wrongSelectionKey: string | null;
  detail: QuestionGradeDetail;
} {
  const graded = gradeSubmission([question], { [String(question.id)]: selectedValues }, opts);
  const detail = graded.details[0];
  const isCorrect = Boolean(detail?.isCorrect);
  const wrongSelectionKey = isCorrect
    ? null
    : buildWrongSelectionKey(question.type, selectedValues);
  return { isCorrect, wrongSelectionKey, detail };
}

export interface PracticeResultSummaryInput {
  questionId: number;
  wrongAttempts: number;
  isCorrectFinal: boolean;
  timeSpentSeconds: number;
  order?: number;
}

export interface PracticeRoundSummary {
  totalInRound: number;
  initialTotalCount: number;
  passedInRound: number;
  firstTryCorrectCount: number;
  retriedCount: number;
  totalWrongAttempts: number;
  avgWrongAttempts: number;
  totalTimeSeconds: number;
  wrongQuestionIds: number[];
  masteredCount: number;
  masteryPercent: number;
  isFullyMastered: boolean;
}

export function summarizePracticeRound(
  results: PracticeResultSummaryInput[],
  initialTotalCount?: number,
): PracticeRoundSummary {
  const totalInRound = results.length;
  const effectiveInitial =
    initialTotalCount && initialTotalCount >= totalInRound ? initialTotalCount : totalInRound;
  const passedInRound = results.filter((r) => r.isCorrectFinal).length;
  const firstTryCorrectCount = results.filter(
    (r) => r.isCorrectFinal && r.wrongAttempts === 0,
  ).length;
  const retriedResults = results.filter((r) => r.wrongAttempts > 0);
  const retriedCount = retriedResults.length;
  const totalWrongAttempts = results.reduce((sum, r) => sum + Math.max(0, r.wrongAttempts), 0);
  const avgWrongAttempts =
    totalInRound > 0 ? Math.round((totalWrongAttempts / totalInRound) * 100) / 100 : 0;
  const totalTimeSeconds = results.reduce((sum, r) => sum + Math.max(0, r.timeSpentSeconds), 0);
  const wrongQuestionIds = results
    .filter((r) => r.wrongAttempts > 0)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((r) => r.questionId);
  const notYetMasteredCount = results.filter(
    (r) => !r.isCorrectFinal || r.wrongAttempts > 0,
  ).length;
  const masteredCount = Math.max(0, effectiveInitial - notYetMasteredCount);
  const masteryPercent =
    effectiveInitial > 0 ? Math.round((masteredCount / effectiveInitial) * 100) : 0;

  return {
    totalInRound,
    initialTotalCount: effectiveInitial,
    passedInRound,
    firstTryCorrectCount,
    retriedCount,
    totalWrongAttempts,
    avgWrongAttempts,
    totalTimeSeconds,
    wrongQuestionIds,
    masteredCount,
    masteryPercent,
    isFullyMastered: totalInRound > 0 && notYetMasteredCount === 0,
  };
}

export function buildRetryRoundQuestionIds(
  results: { questionId: number; wrongAttempts: number; order?: number }[],
  shuffle = true,
  rng: () => number = Math.random,
): number[] {
  const wrongIds = results
    .filter((r) => r.wrongAttempts > 0)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((r) => r.questionId);
  if (wrongIds.length <= 1 || !shuffle) return wrongIds;
  return shuffleArray(wrongIds, rng);
}

export interface ShuffleableExamItem {
  questionId: number;
  order: number;
  section?: string | null;
  groupId?: number | null;
  optionIds?: number[];
}

export function buildShuffledExamOrder(
  items: ShuffleableExamItem[],
  opts: {
    shuffleQuestions: boolean;
    shuffleMode?: ShuffleMode | string | null;
    rng?: () => number;
  },
): number[] {
  const rng = opts.rng ?? Math.random;
  const sorted = [...items].sort((a, b) => a.order - b.order);
  const mode = (opts.shuffleMode || 'FULL') as ShuffleMode;

  if (!opts.shuffleQuestions) {
    return sorted.map((i) => i.questionId);
  }

  if (mode === 'PARTIAL_BY_SECTION') {
    const sectionOrder: string[] = [];
    const buckets = new Map<string, ShuffleableExamItem[]>();
    for (const item of sorted) {
      const sec = (item.section ?? '').trim() || '__DEFAULT__';
      if (!buckets.has(sec)) {
        sectionOrder.push(sec);
        buckets.set(sec, []);
      }
      buckets.get(sec)!.push(item);
    }
    const result: number[] = [];
    for (const sec of sectionOrder) {
      const secItems = buckets.get(sec)!;
      const shuffledSec = shuffleArray(secItems, rng);
      for (const it of shuffledSec) result.push(it.questionId);
    }
    return result;
  }

  if (mode === 'GROUP') {
    const units: ShuffleableExamItem[][] = [];
    const groupMap = new Map<number, ShuffleableExamItem[]>();
    for (const item of sorted) {
      if (item.groupId !== null && item.groupId !== undefined) {
        let arr = groupMap.get(item.groupId);
        if (!arr) {
          arr = [];
          groupMap.set(item.groupId, arr);
          units.push(arr);
        }
        arr.push(item);
      } else {
        units.push([item]);
      }
    }
    const shuffledUnits = shuffleArray(units, rng);
    return shuffledUnits.flatMap((u) => u.map((i) => i.questionId));
  }

  return shuffleArray(sorted, rng).map((i) => i.questionId);
}

export function generateExamVariantsPayload(
  items: ShuffleableExamItem[],
  opts: {
    count: number;
    startCode?: number;
    shuffleQuestions?: boolean;
    shuffleOptions?: boolean;
    shuffleMode?: ShuffleMode | string | null;
    rng?: () => number;
  },
): { code: string; questionOrder: { questionId: number; optionOrder: number[] }[] }[] {
  const rng = opts.rng ?? Math.random;
  const count = Math.max(1, Math.min(20, Math.round(opts.count)));
  const startCode = opts.startCode ?? 101;
  const byId = new Map(items.map((it) => [it.questionId, it]));

  const variants: { code: string; questionOrder: { questionId: number; optionOrder: number[] }[] }[] = [];
  for (let i = 0; i < count; i++) {
    const orderedIds = buildShuffledExamOrder(items, {
      shuffleQuestions: opts.shuffleQuestions ?? true,
      shuffleMode: opts.shuffleMode,
      rng,
    });
    const questionOrder = orderedIds.map((qId) => {
      const it = byId.get(qId);
      const optionIds = it?.optionIds ?? [];
      return {
        questionId: qId,
        optionOrder:
          (opts.shuffleOptions ?? true) && optionIds.length > 1
            ? shuffleArray(optionIds, rng)
            : [...optionIds],
      };
    });
    variants.push({
      code: String(startCode + i),
      questionOrder,
    });
  }
  return variants;
}

