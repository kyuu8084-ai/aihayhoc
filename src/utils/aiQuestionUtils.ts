import { parseNumericAnswer } from './examLogic.ts';

export type AiQuestionTypeRequest =
  | 'SINGLE_CHOICE'
  | 'MULTI_CHOICE'
  | 'TRUE_FALSE'
  | 'TRUE_FALSE_GROUP'
  | 'SHORT_ANSWER_NUMBER'
  | 'MIXED';
export type AiDifficultyRequest = 'EASY' | 'MEDIUM' | 'HARD' | 'MIXED';
export type ConcreteAiQuestionType =
  | 'SINGLE_CHOICE'
  | 'MULTI_CHOICE'
  | 'TRUE_FALSE'
  | 'TRUE_FALSE_GROUP'
  | 'SHORT_ANSWER_NUMBER';
export type ConcreteAiDifficulty = 'EASY' | 'MEDIUM' | 'HARD';

export interface NormalizedGeneratedOption {
  content: string;
  isCorrect: boolean;
}

export interface NormalizedGeneratedStatement {
  label: string;
  content: string;
  isCorrectTrue: boolean;
  explanation?: string;
}

export interface NormalizedGeneratedNumericConfig {
  correctAnswer: number;
  answerFormat: 'INTEGER' | 'DECIMAL' | 'FRACTION';
  decimalPlaces?: number | null;
  tolerance?: number | null;
  unit?: string | null;
}

export interface NormalizedGeneratedQuestion {
  content: string;
  type: ConcreteAiQuestionType;
  difficulty: ConcreteAiDifficulty;
  options: NormalizedGeneratedOption[];
  statements?: NormalizedGeneratedStatement[];
  numericConfig?: NormalizedGeneratedNumericConfig;
  explanation: string;
  groupTitle?: string | null;
  groupContext?: string | null;
  sourceExcerpt: string;
  chunkText: string;
}

/**
 * Parses a page range expression like "1-3, 5, 8-10" against totalPages (1-indexed).
 */
export function parsePageRange(rangeStr: string, totalPages: number): number[] {
  if (!rangeStr || totalPages < 1) return [];
  const selected = new Set<number>();
  const parts = rangeStr
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const dashMatch = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (dashMatch) {
      const start = Math.max(1, Number(dashMatch[1]));
      const end = Math.min(totalPages, Number(dashMatch[2]));
      if (Number.isFinite(start) && Number.isFinite(end) && start <= end) {
        for (let p = start; p <= end; p++) {
          selected.add(p);
        }
      }
      continue;
    }
    const single = Number(part);
    if (Number.isInteger(single) && single >= 1 && single <= totalPages) {
      selected.add(single);
    }
  }

  return Array.from(selected).sort((a, b) => a - b);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function splitParagraphIntoSentences(paragraph: string): string[] {
  const parts = paragraph
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [paragraph.trim()];
}

function takeTailWords(text: string, maxWords: number): string {
  if (maxWords <= 0) return '';
  const sentences = splitParagraphIntoSentences(text);
  const picked: string[] = [];
  let words = 0;
  for (let i = sentences.length - 1; i >= 0; i--) {
    const s = sentences[i];
    const w = countWords(s);
    if (picked.length > 0 && words + w > maxWords) break;
    picked.unshift(s);
    words += w;
    if (words >= maxWords) break;
  }
  return picked.join(' ').trim();
}

/**
 * Splits extracted document text into semantic chunks (~400-900 words)
 * respecting headings and paragraph/sentence boundaries with slight overlap.
 */
export function chunkDocumentText(
  rawText: string,
  opts: { minWords?: number; maxWords?: number; overlapWords?: number } = {},
): string[] {
  const minWords = opts.minWords ?? 350;
  const maxWords = opts.maxWords ?? 850;
  const overlapWords = opts.overlapWords ?? 60;

  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!normalized) return [];

  const rawSegments = normalized
    .split(/\n\s*\n|\n(?=#{1,4}\s)/)
    .map((s) => s.trim())
    .filter(Boolean);

  const units: string[] = [];
  for (const seg of rawSegments) {
    if (countWords(seg) <= maxWords) {
      units.push(seg);
    } else {
      const sentences = splitParagraphIntoSentences(seg);
      let buf = '';
      for (const sentence of sentences) {
        const next = buf ? `${buf} ${sentence}` : sentence;
        if (buf && countWords(next) > maxWords) {
          units.push(buf);
          buf = sentence;
        } else {
          buf = next;
        }
      }
      if (buf) units.push(buf);
    }
  }

  const chunks: string[] = [];
  let current = '';

  for (const unit of units) {
    const candidate = current ? `${current}\n\n${unit}` : unit;
    const candidateWords = countWords(candidate);

    if (current && candidateWords > maxWords && countWords(current) >= Math.min(minWords, 120)) {
      chunks.push(current.trim());
      const overlap = takeTailWords(current, overlapWords);
      current = overlap ? `${overlap}\n\n${unit}` : unit;
    } else {
      current = candidate;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
}

export function normalizeQuestionText(text: string): string {
  return text
    .toLowerCase()
    .replace(/\$[^$]*\$/g, (m) => m.replace(/\s+/g, ''))
    .replace(/[.,;:!?()[\]{}"'“”‘’\-_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeQuestionSimilarity(a: string, b: string): number {
  const normA = normalizeQuestionText(a);
  const normB = normalizeQuestionText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const wordsA = normA.split(' ').filter(Boolean);
  const wordsB = normB.split(' ').filter(Boolean);
  const setA = new Set<string>(wordsA);
  const setB = new Set<string>(wordsB);

  for (let i = 0; i < wordsA.length - 1; i++) {
    setA.add(`${wordsA[i]}_${wordsA[i + 1]}`);
  }
  for (let i = 0; i < wordsB.length - 1; i++) {
    setB.add(`${wordsB[i]}_${wordsB[i + 1]}`);
  }

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function deduplicateGeneratedQuestions<T extends { content: string }>(
  items: T[],
  existingContents: string[] = [],
  threshold = 0.72,
): T[] {
  const accepted: T[] = [];
  const seen = [...existingContents];

  for (const item of items) {
    const isDuplicate = seen.some((prev) => computeQuestionSimilarity(prev, item.content) >= threshold);
    if (!isDuplicate) {
      accepted.push(item);
      seen.push(item.content);
    }
  }

  return accepted;
}

const STATEMENT_LABELS = ['a', 'b', 'c', 'd'];

export function validateAndNormalizeGeneratedQuestions(
  rawItems: unknown[],
  opts: {
    requestedType: AiQuestionTypeRequest;
    requestedDifficulty: AiDifficultyRequest;
    chunkText: string;
  },
): NormalizedGeneratedQuestion[] {
  const results: NormalizedGeneratedQuestion[] = [];

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const content = typeof item['content'] === 'string' ? item['content'].trim() : '';
    if (content.length < 8) continue;

    // Resolve type
    const rawType = typeof item['type'] === 'string' ? item['type'].trim().toUpperCase() : '';
    let resolvedType: ConcreteAiQuestionType = 'SINGLE_CHOICE';
    if (opts.requestedType !== 'MIXED') {
      resolvedType = opts.requestedType;
    } else if (
      rawType === 'MULTI_CHOICE' ||
      rawType === 'TRUE_FALSE' ||
      rawType === 'SINGLE_CHOICE' ||
      rawType === 'TRUE_FALSE_GROUP' ||
      rawType === 'SHORT_ANSWER_NUMBER'
    ) {
      resolvedType = rawType;
    }

    // Resolve difficulty
    const rawDiff =
      typeof item['difficulty'] === 'string' ? item['difficulty'].trim().toUpperCase() : '';
    let resolvedDifficulty: ConcreteAiDifficulty = 'MEDIUM';
    if (opts.requestedDifficulty !== 'MIXED') {
      resolvedDifficulty = opts.requestedDifficulty;
    } else if (rawDiff === 'EASY' || rawDiff === 'DỄ' || rawDiff === 'DE') {
      resolvedDifficulty = 'EASY';
    } else if (rawDiff === 'HARD' || rawDiff === 'KHÓ' || rawDiff === 'KHO') {
      resolvedDifficulty = 'HARD';
    } else if (rawDiff === 'MEDIUM' || rawDiff === 'TRUNG BÌNH' || rawDiff === 'TRUNG BINH') {
      resolvedDifficulty = 'MEDIUM';
    }

    const explanation =
      typeof item['explanation'] === 'string' && item['explanation'].trim()
        ? item['explanation'].trim()
        : 'Xem lại trích đoạn nguồn trong tài liệu để đối chiếu.';

    const sourceExcerpt =
      typeof item['sourceExcerpt'] === 'string' && item['sourceExcerpt'].trim()
        ? item['sourceExcerpt'].trim()
        : opts.chunkText.slice(0, 220).trim();

    const rawGroupTitle =
      typeof item['groupTitle'] === 'string' ? item['groupTitle'].replace(/\s+/g, ' ').trim() : '';
    const rawGroupContext =
      typeof item['groupContext'] === 'string' ? item['groupContext'].trim() : '';
    const groupTitle = rawGroupTitle
      ? rawGroupTitle.slice(0, 200)
      : rawGroupContext
        ? `Nhóm câu hỏi: ${rawGroupContext.slice(0, 48).replace(/\s+\S*$/, '').trim() || 'Chung ngữ liệu'}`
        : null;
    const groupContext = rawGroupContext ? rawGroupContext.slice(0, 6000) : null;

    if (resolvedType === 'TRUE_FALSE_GROUP') {
      const rawStmts = Array.isArray(item['statements']) ? item['statements'] : [];
      const normalizedStmts: NormalizedGeneratedStatement[] = rawStmts
        .map((s, idx): NormalizedGeneratedStatement | null => {
          if (!s || typeof s !== 'object') return null;
          const rec = s as Record<string, unknown>;
          const stmtContent = typeof rec['content'] === 'string' ? rec['content'].trim() : '';
          if (!stmtContent) return null;
          const stmtExp =
            typeof rec['explanation'] === 'string' && rec['explanation'].trim()
              ? rec['explanation'].trim()
              : undefined;
          return {
            label: STATEMENT_LABELS[idx] ?? String.fromCharCode(97 + idx),
            content: stmtContent,
            isCorrectTrue: Boolean(rec['isCorrectTrue']),
            explanation: stmtExp,
          };
        })
        .filter((s): s is NormalizedGeneratedStatement => s !== null)
        .slice(0, 4);

      if (normalizedStmts.length < 4) continue;
      // Ensure sequential a, b, c, d labels
      const labeledStmts = normalizedStmts.map((s, i) => ({
        ...s,
        label: STATEMENT_LABELS[i],
      }));

      results.push({
        content,
        type: 'TRUE_FALSE_GROUP',
        difficulty: resolvedDifficulty,
        options: [],
        statements: labeledStmts,
        explanation,
        groupTitle,
        groupContext,
        sourceExcerpt,
        chunkText: opts.chunkText,
      });
      continue;
    }

    if (resolvedType === 'SHORT_ANSWER_NUMBER') {
      const rawNumObj =
        item['numericConfig'] && typeof item['numericConfig'] === 'object'
          ? (item['numericConfig'] as Record<string, unknown>)
          : {};
      const rawVal = rawNumObj['correctAnswer'] ?? item['correctAnswer'];
      let correctNum: number | null = null;
      if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
        correctNum = rawVal;
      } else if (typeof rawVal === 'string') {
        correctNum = parseNumericAnswer(rawVal);
      }
      if (correctNum === null || !Number.isFinite(correctNum)) continue;

      const rawFormat =
        typeof rawNumObj['answerFormat'] === 'string'
          ? rawNumObj['answerFormat'].trim().toUpperCase()
          : '';
      const answerFormat: 'INTEGER' | 'DECIMAL' | 'FRACTION' =
        rawFormat === 'INTEGER' || rawFormat === 'DECIMAL' || rawFormat === 'FRACTION'
          ? rawFormat
          : Number.isInteger(correctNum)
            ? 'INTEGER'
            : 'DECIMAL';

      const decimalPlaces =
        typeof rawNumObj['decimalPlaces'] === 'number' && Number.isInteger(rawNumObj['decimalPlaces'])
          ? Math.max(0, Math.min(6, rawNumObj['decimalPlaces']))
          : answerFormat === 'DECIMAL'
            ? 2
            : null;
      const tolerance =
        typeof rawNumObj['tolerance'] === 'number' && Number.isFinite(rawNumObj['tolerance']) && rawNumObj['tolerance'] >= 0
          ? rawNumObj['tolerance']
          : null;
      const unit =
        typeof rawNumObj['unit'] === 'string' && rawNumObj['unit'].trim()
          ? rawNumObj['unit'].trim().slice(0, 60)
          : null;

      results.push({
        content,
        type: 'SHORT_ANSWER_NUMBER',
        difficulty: resolvedDifficulty,
        options: [],
        numericConfig: {
          correctAnswer: correctNum,
          answerFormat,
          decimalPlaces,
          tolerance,
          unit,
        },
        explanation,
        groupTitle,
        groupContext,
        sourceExcerpt,
        chunkText: opts.chunkText,
      });
      continue;
    }

    // Validate options for SINGLE_CHOICE / MULTI_CHOICE / TRUE_FALSE
    const rawOptions = Array.isArray(item['options']) ? item['options'] : [];
    let normalizedOpts: NormalizedGeneratedOption[] = rawOptions
      .map((o) => {
        if (!o || typeof o !== 'object') return null;
        const rec = o as Record<string, unknown>;
        const optContent = typeof rec['content'] === 'string' ? rec['content'].trim() : '';
        if (!optContent) return null;
        return {
          content: optContent,
          isCorrect: Boolean(rec['isCorrect']),
        };
      })
      .filter((o): o is NormalizedGeneratedOption => o !== null);

    if (resolvedType === 'TRUE_FALSE') {
      if (normalizedOpts.length >= 2) {
        const trueOpt = normalizedOpts.find((o) => /^đúng$/i.test(o.content)) ?? normalizedOpts[0];
        const falseOpt = normalizedOpts.find((o) => /^sai$/i.test(o.content)) ?? normalizedOpts[1];
        const trueCorrect = Boolean(trueOpt?.isCorrect);
        normalizedOpts = [
          { content: trueOpt?.content || 'Đúng', isCorrect: trueCorrect },
          { content: falseOpt?.content || 'Sai', isCorrect: !trueCorrect },
        ];
      } else {
        continue;
      }
    } else {
      const seenOpt = new Set<string>();
      normalizedOpts = normalizedOpts.filter((o) => {
        const key = o.content.toLowerCase();
        if (seenOpt.has(key)) return false;
        seenOpt.add(key);
        return true;
      });

      if (normalizedOpts.length < 3) continue;
      if (normalizedOpts.length > 4) {
        const corrects = normalizedOpts.filter((o) => o.isCorrect);
        const wrongs = normalizedOpts.filter((o) => !o.isCorrect);
        normalizedOpts = [...corrects.slice(0, 4), ...wrongs].slice(0, 4);
      }

      const correctCount = normalizedOpts.filter((o) => o.isCorrect).length;
      if (correctCount === 0) continue;

      if (resolvedType === 'SINGLE_CHOICE' && correctCount > 1) {
        let keptFirst = false;
        normalizedOpts = normalizedOpts.map((o) => {
          if (o.isCorrect && !keptFirst) {
            keptFirst = true;
            return o;
          }
          return { ...o, isCorrect: false };
        });
      }

      if (resolvedType === 'MULTI_CHOICE' && correctCount < 2) {
        if (opts.requestedType === 'MIXED') {
          resolvedType = 'SINGLE_CHOICE';
        }
      }
    }

    results.push({
      content,
      type: resolvedType,
      difficulty: resolvedDifficulty,
      options: normalizedOpts,
      explanation,
      groupTitle,
      groupContext,
      sourceExcerpt,
      chunkText: opts.chunkText,
    });
  }

  return results;
}

export function allocateCountsAcrossChunks(totalTarget: number, chunkCount: number): number[] {
  if (chunkCount <= 0 || totalTarget <= 0) return [];
  const base = Math.floor(totalTarget / chunkCount);
  const rem = totalTarget % chunkCount;
  const counts: number[] = [];
  for (let i = 0; i < chunkCount; i++) {
    counts.push(base + (i < rem ? 1 : 0));
  }
  return counts.filter((c) => c > 0);
}

export interface ChunkGenerationStep {
  chunkText: string;
  count: number | 'ALL';
}

export function sampleEvenly<T>(items: T[], maxItems: number): T[] {
  if (items.length <= maxItems) return items;
  const result: T[] = [];
  const step = items.length / maxItems;
  for (let i = 0; i < maxItems; i++) {
    result.push(items[Math.floor(i * step)]);
  }
  return result;
}

export function buildChunkGenerationPlan(
  allChunks: string[],
  mode: 'AUTO_ALL' | 'FIXED_COUNT',
  targetCount: number,
  maxChunksAuto = 150,
): ChunkGenerationStep[] {
  if (allChunks.length === 0) return [];

  if (mode === 'AUTO_ALL') {
    const chunksToUse = sampleEvenly(allChunks, maxChunksAuto);
    return chunksToUse.map((chunkText) => ({
      chunkText,
      count: 'ALL' as const,
    }));
  }

  const clampedCount = Math.max(1, targetCount);
  const maxChunksFixed = Math.min(allChunks.length, Math.max(1, Math.min(clampedCount, 100)));
  const selectedChunks = sampleEvenly(allChunks, maxChunksFixed);
  const counts = allocateCountsAcrossChunks(clampedCount, selectedChunks.length);
  return counts.map((count, idx) => ({
    chunkText: selectedChunks[idx],
    count,
  }));
}

export function splitSourceHighlight(
  contextText: string,
  excerpt: string | null | undefined,
): { before: string; match: string | null; after: string } {
  const cleanContext = (contextText || '').trim();
  const cleanExcerpt = (excerpt || '').trim();
  if (!cleanExcerpt || !cleanContext) {
    return { before: cleanContext, match: null, after: '' };
  }

  const exactIdx = cleanContext.toLowerCase().indexOf(cleanExcerpt.toLowerCase());
  if (exactIdx !== -1) {
    return {
      before: cleanContext.slice(0, exactIdx),
      match: cleanContext.slice(exactIdx, exactIdx + cleanExcerpt.length),
      after: cleanContext.slice(exactIdx + cleanExcerpt.length),
    };
  }

  const words = cleanExcerpt.split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    const escapedWords = words
      .slice(0, 24)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    try {
      const regex = new RegExp(escapedWords.join('\\s+'), 'i');
      const matched = cleanContext.match(regex);
      if (matched && matched.index !== undefined) {
        return {
          before: cleanContext.slice(0, matched.index),
          match: matched[0],
          after: cleanContext.slice(matched.index + matched[0].length),
        };
      }
    } catch {
      // ignore invalid regex fallback
    }
  }

  return { before: cleanContext, match: null, after: '' };
}
