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
  imageUrl?: string | null;
  sourceExcerpt: string;
  chunkText: string;
}

const IMAGE_MARKER_REGEX = /\[\[IMAGE:(IMG_\d+)\]\]/gi;

export function stripImageMarkers(text: string): string {
  return text
    .replace(IMAGE_MARKER_REGEX, '')
    .replace(/\[Hình đính kèm trang\s+\d+:\s*\]/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractImageIdsFromText(text: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  const re = new RegExp(IMAGE_MARKER_REGEX.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const id = m[1].toUpperCase();
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

function isImageMarkerOnlyLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  return (
    /^(?:\[\[IMAGE:IMG_\d+\]\]\s*)+$/i.test(t) ||
    /^\[Hình đính kèm trang\s+\d+:\s*(?:\[\[IMAGE:IMG_\d+\]\]\s*)+\]$/i.test(t)
  );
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

export interface DocumentChunk {
  chunkText: string;
  sectionTitle: string | null;
  sectionTitlesInChunk: string[];
}

export function cleanExtractedDocumentText(rawText: string): string {
  return rawText
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/^[ \t]*--\s*\d+\s+of\s+\d+\s*--[ \t]*$/gim, '')
    .replace(/^[ \t]*(?:trang|page)\s+\d+(?:\s*\/\s*\d+|\s+of\s+\d+)?[ \t]*$/gim, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const QUESTION_START_RE = /^(?:câu|question|q\.|c\.)\s*\d+(?:\s*[.:)\-–/]|(?:\s*$|\s+))/i;
const OPTION_LINE_RE = /^[A-F]\s*[.):\-–]\s+/;

export function isQuestionStartLine(line: string): boolean {
  const trimmed = line.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (OPTION_LINE_RE.test(trimmed)) return false;
  return QUESTION_START_RE.test(trimmed);
}

/**
 * Detects structural lesson/chapter/part/unit/group headings in Vietnamese or English exam docs,
 * e.g. "BÀI 1: ĐỐI TƯỢNG, NHIỆM VỤ, PHƯƠNG PHÁP NGHIÊN CỨU MÔN HỌC",
 * "CHƯƠNG II: ...", "PHẦN I: ...", "CHỦ ĐỀ 1: ...", "I. ...", "# Heading".
 */
export function detectSectionHeading(rawLine: string): string | null {
  const withoutMd = rawLine.replace(/^#{1,4}\s+/, '').trim();
  const line = withoutMd.replace(/\s+/g, ' ').trim();
  if (!line || line.length < 4 || line.length > 200) return null;
  if (isImageMarkerOnlyLine(line)) return null;
  if (QUESTION_START_RE.test(line)) return null;
  if (OPTION_LINE_RE.test(line)) return null;
  if (/[?؟]\s*$/.test(line)) return null;

  const hadMarkdownHash = /^#{1,4}\s+/.test(rawLine.trim());

  // Explicit Vietnamese / English structural headings (BÀI 1: ..., CHƯƠNG 2: ..., PHẦN I: ...)
  const explicitHeadingRe =
    /^(?:bài\s+học|bài|chương|phần|chủ\s+đề|chuyên\s+đề|mục|nhóm|dạng|unit|chapter|section|lesson|part|topic)\s+(?:[IVXLC]+|\d+|[A-Z])(?:\.\d+)?\s*(?:[:.\-–—]|\s+)/i;

  if (explicitHeadingRe.test(line)) {
    // Guard against inline math/exercise items like "Bài 1: Tính 2 + 2 = ?" or long prose sentences ending with "."
    const isLessonKeyword = /^(?:bài\s+học|chương|phần|chủ\s+đề|chuyên\s+đề|mục|nhóm|unit|chapter|section|lesson|part|topic)\b/i.test(line);
    const hasAllCapsBody = (() => {
      const letters = line.replace(/[^A-Za-zÀ-Ỹà-ỹ]/g, '');
      if (letters.length < 6) return false;
      const upper = letters.replace(/[^A-ZÀ-Ỹ]/g, '').length;
      return upper / letters.length >= 0.65;
    })();
    const looksLikeTitle =
      hadMarkdownHash ||
      isLessonKeyword ||
      hasAllCapsBody ||
      /^bài\s+\d+\s*[:.\-–—]\s*[^?]+$/i.test(line);
    if (looksLikeTitle) {
      return line;
    }
  }

  // Roman numeral headings (e.g., "I. TRẮC NGHIỆM KHÁCH QUAN", "II. TỰ LUẬN")
  if (/^[IVXLC]{1,6}\.\s+[A-ZÀ-Ỹ]/.test(line) && line.length <= 150) {
    const letters = line.replace(/[^A-Za-zÀ-Ỹà-ỹ]/g, '');
    const upper = letters.replace(/[^A-ZÀ-Ỹ]/g, '').length;
    if (hadMarkdownHash || (letters.length >= 4 && upper / letters.length >= 0.55)) {
      return line;
    }
  }

  // Explicit markdown heading from Word H1-H4
  if (hadMarkdownHash && line.length >= 4 && line.length <= 180) {
    return line;
  }

  return null;
}

function isNumberedQuestionDocument(lines: string[]): boolean {
  let count = 0;
  for (const line of lines) {
    if (isQuestionStartLine(line)) {
      count += 1;
      if (count >= 2) return true;
    }
  }
  return false;
}

/**
 * Splits extracted document text into semantic chunks while:
 * 1. Tracking the active lesson/section heading (e.g. "BÀI 1: ...") across chunks.
 * 2. Splitting numbered exam files cleanly on question/section boundaries so NO question is cut in half.
 */
export function chunkDocumentWithSections(
  rawText: string,
  opts: { minWords?: number; maxWords?: number; overlapWords?: number } = {},
): DocumentChunk[] {
  const minWords = opts.minWords ?? 240;
  const maxWords = opts.maxWords ?? 520;
  const overlapWords = opts.overlapWords ?? 50;

  const normalized = cleanExtractedDocumentText(rawText);
  if (!normalized) return [];

  const allLines = normalized.split('\n');
  const structuredExam = isNumberedQuestionDocument(allLines);

  if (structuredExam) {
    // Build atomic blocks: each section heading or each full question block (Câu N + stem + options)
    interface AtomicBlock {
      text: string;
      sectionTitle: string | null;
      isHeading: boolean;
      headingText: string | null;
    }

    const blocks: AtomicBlock[] = [];
    let currentSection: string | null = null;
    let currentLines: string[] = [];

    const flushCurrentBlock = () => {
      const joined = currentLines.join('\n').trim();
      currentLines = [];
      if (!joined) return;
      blocks.push({
        text: joined,
        sectionTitle: currentSection,
        isHeading: false,
        headingText: null,
      });
    };

    for (const rawLine of allLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        if (currentLines.length > 0 && currentLines[currentLines.length - 1] !== '') {
          currentLines.push('');
        }
        continue;
      }

      const detectedHeading = detectSectionHeading(rawLine);
      if (detectedHeading) {
        flushCurrentBlock();
        currentSection = detectedHeading;
        blocks.push({
          text: detectedHeading,
          sectionTitle: detectedHeading,
          isHeading: true,
          headingText: detectedHeading,
        });
        continue;
      }

      if (isQuestionStartLine(trimmed)) {
        flushCurrentBlock();
        currentLines.push(trimmed);
        continue;
      }

      currentLines.push(trimmed);
    }
    flushCurrentBlock();

    const chunks: DocumentChunk[] = [];
    let bufBlocks: AtomicBlock[] = [];
    let bufWords = 0;
    let chunkStartSection: string | null = null;

    const flushChunk = () => {
      // Avoid emitting a chunk that contains ONLY a bare heading with no content
      const hasBody = bufBlocks.some((b) => !b.isHeading);
      if (!hasBody && bufBlocks.length > 0) {
        return;
      }
      const text = bufBlocks
        .map((b) => b.text)
        .join('\n\n')
        .trim();
      if (!text) return;

      const headingsInChunk = Array.from(
        new Set(
          bufBlocks
            .map((b) => b.sectionTitle)
            .filter((t): t is string => Boolean(t)),
        ),
      );
      chunks.push({
        chunkText: text,
        sectionTitle: chunkStartSection ?? headingsInChunk[0] ?? null,
        sectionTitlesInChunk: headingsInChunk,
      });
      bufBlocks = [];
      bufWords = 0;
      chunkStartSection = null;
    };

    for (const block of blocks) {
      const blockWords = countWords(block.text);

      // Start a fresh chunk on a new section heading if the current chunk already has body content
      if (block.isHeading && bufBlocks.some((b) => !b.isHeading) && bufWords >= 40) {
        flushChunk();
      }

      // Split strictly BEFORE adding a full question that would exceed maxWords
      if (
        !block.isHeading &&
        bufBlocks.some((b) => !b.isHeading) &&
        bufWords + blockWords > maxWords
      ) {
        flushChunk();
      }

      if (bufBlocks.length === 0) {
        chunkStartSection = block.sectionTitle;
      }
      bufBlocks.push(block);
      bufWords += blockWords;
    }

    if (bufBlocks.some((b) => !b.isHeading)) {
      flushChunk();
    } else if (bufBlocks.length > 0 && chunks.length > 0) {
      // Trailing bare heading (rare) - append nothing harmful
    }

    if (chunks.length > 0) {
      return chunks;
    }
  }

  // Narrative/textbook document fallback: paragraph chunking with active section heading tracking
  const rawSegments = normalized
    .split(/\n\s*\n|\n(?=#{1,4}\s)/)
    .map((s) => s.trim())
    .filter(Boolean);

  interface TaggedUnit {
    text: string;
    sectionTitle: string | null;
  }

  const units: TaggedUnit[] = [];
  let runningSection: string | null = null;

  for (const seg of rawSegments) {
    const segLines = seg.split('\n');
    const firstLineHeading = detectSectionHeading(segLines[0] ?? '');
    if (firstLineHeading) {
      runningSection = firstLineHeading;
    }

    if (countWords(seg) <= maxWords) {
      units.push({ text: seg, sectionTitle: runningSection });
    } else {
      const sentences = splitParagraphIntoSentences(seg);
      let buf = '';
      for (const sentence of sentences) {
        const next = buf ? `${buf} ${sentence}` : sentence;
        if (buf && countWords(next) > maxWords) {
          units.push({ text: buf, sectionTitle: runningSection });
          buf = sentence;
        } else {
          buf = next;
        }
      }
      if (buf) units.push({ text: buf, sectionTitle: runningSection });
    }
  }

  const chunks: DocumentChunk[] = [];
  let current = '';
  let currentSection: string | null = null;
  let currentHeadings = new Set<string>();

  for (const unit of units) {
    const candidate = current ? `${current}\n\n${unit.text}` : unit.text;
    const candidateWords = countWords(candidate);

    if (current && candidateWords > maxWords && countWords(current) >= Math.min(minWords, 120)) {
      chunks.push({
        chunkText: current.trim(),
        sectionTitle: currentSection,
        sectionTitlesInChunk: Array.from(currentHeadings),
      });
      const overlap = takeTailWords(current, overlapWords);
      current = overlap ? `${overlap}\n\n${unit.text}` : unit.text;
      currentSection = unit.sectionTitle;
      currentHeadings = new Set(unit.sectionTitle ? [unit.sectionTitle] : []);
    } else {
      if (!current) {
        currentSection = unit.sectionTitle;
      }
      if (unit.sectionTitle) {
        currentHeadings.add(unit.sectionTitle);
      }
      current = candidate;
    }
  }

  if (current.trim()) {
    chunks.push({
      chunkText: current.trim(),
      sectionTitle: currentSection,
      sectionTitlesInChunk: Array.from(currentHeadings),
    });
  }

  return chunks;
}

/**
 * Splits extracted document text into semantic chunks respecting headings and question boundaries.
 */
export function chunkDocumentText(
  rawText: string,
  opts: { minWords?: number; maxWords?: number; overlapWords?: number } = {},
): string[] {
  return chunkDocumentWithSections(rawText, opts).map((c) => c.chunkText);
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

export type QuestionDedupEntry = string | { content: string; options?: { content: string }[] };

function getOptionsSignature(entry: QuestionDedupEntry): string {
  if (typeof entry === 'string' || !entry.options || entry.options.length === 0) return '';
  return entry.options
    .map((o) => normalizeQuestionText(o.content))
    .filter(Boolean)
    .sort()
    .join('||');
}

export function deduplicateGeneratedQuestions<
  T extends { content: string; options?: { content: string }[] },
>(items: T[], existingItems: QuestionDedupEntry[] = [], threshold = 0.88): T[] {
  const accepted: T[] = [];
  const seen: { content: string; optSig: string }[] = existingItems.map((entry) => ({
    content: typeof entry === 'string' ? entry : entry.content,
    optSig: getOptionsSignature(entry),
  }));

  for (const item of items) {
    const itemOptSig = getOptionsSignature(item);
    const isDuplicate = seen.some((prev) => {
      const contentSim = computeQuestionSimilarity(prev.content, item.content);
      if (contentSim < threshold) return false;
      // If both have distinct answer choices, keep both (common in Vietnamese MCQ banks with similar stems)
      if (itemOptSig && prev.optSig) {
        if (itemOptSig === prev.optSig) return contentSim >= 0.82;
        const optSim = computeQuestionSimilarity(prev.optSig.replace(/\|\|/g, ' '), itemOptSig.replace(/\|\|/g, ' '));
        return contentSim >= 0.96 && optSim >= 0.85;
      }
      return contentSim >= Math.max(0.92, threshold);
    });
    if (!isDuplicate) {
      accepted.push(item);
      seen.push({ content: item.content, optSig: itemOptSig });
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
    defaultSectionTitle?: string | null;
    imageMap?: Map<string, string> | Record<string, string>;
  },
): NormalizedGeneratedQuestion[] {
  const results: NormalizedGeneratedQuestion[] = [];
  const imageLookup = new Map<string, string>();
  if (opts.imageMap instanceof Map) {
    for (const [k, v] of opts.imageMap.entries()) {
      if (k && v) imageLookup.set(k.toUpperCase(), v);
    }
  } else if (opts.imageMap && typeof opts.imageMap === 'object') {
    for (const [k, v] of Object.entries(opts.imageMap)) {
      if (k && typeof v === 'string' && v) imageLookup.set(k.toUpperCase(), v);
    }
  }
  const chunkImageIds = extractImageIdsFromText(opts.chunkText).filter((id) =>
    imageLookup.has(id),
  );

  const resolveItemImageUrl = (item: Record<string, unknown>, isOnlyItem: boolean): string | null => {
    const rawId = typeof item['imageId'] === 'string' ? item['imageId'].trim() : '';
    if (rawId) {
      const cleanedId = rawId
        .replace(/^\[\[IMAGE:/i, '')
        .replace(/\]\]$/, '')
        .trim()
        .toUpperCase();
      if (imageLookup.has(cleanedId)) {
        return imageLookup.get(cleanedId) ?? null;
      }
    }
    const rawUrl = typeof item['imageUrl'] === 'string' ? item['imageUrl'].trim() : '';
    if (rawUrl && rawUrl.startsWith('/uploads/')) {
      return rawUrl;
    }
    if (isOnlyItem && chunkImageIds.length === 1) {
      return imageLookup.get(chunkImageIds[0]) ?? null;
    }
    return null;
  };

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const rawContent = typeof item['content'] === 'string' ? item['content'].trim() : '';
    const content = stripImageMarkers(rawContent);
    if (content.length < 3) continue;
    const imageUrl = resolveItemImageUrl(item, rawItems.length === 1);

    // Resolve type without silently throwing away valid multi-format questions in an uploaded file
    const rawType = typeof item['type'] === 'string' ? item['type'].trim().toUpperCase() : '';
    const hasValidStatements = Array.isArray(item['statements']) && item['statements'].length >= 4;
    const hasValidNumeric =
      item['numericConfig'] &&
      typeof item['numericConfig'] === 'object' &&
      (item['numericConfig'] as Record<string, unknown>)['correctAnswer'] !== undefined;
    const rawOptsPreview = Array.isArray(item['options']) ? item['options'] : [];

    let resolvedType: ConcreteAiQuestionType = 'SINGLE_CHOICE';
    if (
      rawType === 'MULTI_CHOICE' ||
      rawType === 'TRUE_FALSE' ||
      rawType === 'SINGLE_CHOICE' ||
      rawType === 'TRUE_FALSE_GROUP' ||
      rawType === 'SHORT_ANSWER_NUMBER'
    ) {
      if (opts.requestedType === 'MIXED' || rawType === opts.requestedType) {
        resolvedType = rawType;
      } else if (rawType === 'TRUE_FALSE_GROUP' && hasValidStatements) {
        resolvedType = 'TRUE_FALSE_GROUP';
      } else if (rawType === 'SHORT_ANSWER_NUMBER' && hasValidNumeric) {
        resolvedType = 'SHORT_ANSWER_NUMBER';
      } else if (rawType === 'TRUE_FALSE' && rawOptsPreview.length === 2) {
        resolvedType = 'TRUE_FALSE';
      } else if (rawType === 'MULTI_CHOICE' && rawOptsPreview.length >= 2) {
        resolvedType = 'MULTI_CHOICE';
      } else {
        resolvedType = opts.requestedType;
      }
    } else if (opts.requestedType !== 'MIXED') {
      resolvedType = opts.requestedType;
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
      typeof item['explanation'] === 'string' && stripImageMarkers(item['explanation']).trim()
        ? stripImageMarkers(item['explanation'])
        : 'Xem lại trích đoạn nguồn trong tài liệu để đối chiếu.';

    const sourceExcerptRaw =
      typeof item['sourceExcerpt'] === 'string' && item['sourceExcerpt'].trim()
        ? item['sourceExcerpt'].trim()
        : opts.chunkText.slice(0, 220).trim();
    const sourceExcerpt = stripImageMarkers(sourceExcerptRaw);

    const rawGroupTitle =
      typeof item['groupTitle'] === 'string' ? stripImageMarkers(item['groupTitle']).replace(/\s+/g, ' ').trim() : '';
    const rawGroupContext =
      typeof item['groupContext'] === 'string' ? stripImageMarkers(item['groupContext']) : '';
    const fallbackSection = opts.defaultSectionTitle
      ? opts.defaultSectionTitle.replace(/\s+/g, ' ').trim()
      : '';
    const groupTitle = rawGroupTitle
      ? rawGroupTitle.slice(0, 200)
      : fallbackSection
        ? fallbackSection.slice(0, 200)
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
          const stmtContent =
            typeof rec['content'] === 'string' ? stripImageMarkers(rec['content']) : '';
          if (!stmtContent) return null;
          const cleanedStmtExp =
            typeof rec['explanation'] === 'string' ? stripImageMarkers(rec['explanation']) : '';
          const stmtExp = cleanedStmtExp ? cleanedStmtExp : undefined;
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
        imageUrl,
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
        imageUrl,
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
        const optContent =
          typeof rec['content'] === 'string' ? stripImageMarkers(rec['content']) : '';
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

      if (normalizedOpts.length < 2) continue;
      if (normalizedOpts.length > 6) {
        const corrects = normalizedOpts.filter((o) => o.isCorrect);
        const wrongs = normalizedOpts.filter((o) => !o.isCorrect);
        normalizedOpts = [...corrects.slice(0, 6), ...wrongs].slice(0, 6);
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
        resolvedType = 'SINGLE_CHOICE';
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
      imageUrl,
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
  sectionTitle?: string | null;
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
  allChunks: (string | DocumentChunk)[],
  mode: 'AUTO_ALL' | 'FIXED_COUNT',
  targetCount: number,
  maxChunksAuto = 200,
): ChunkGenerationStep[] {
  if (allChunks.length === 0) return [];

  const normalizedChunks: DocumentChunk[] = allChunks.map((c) =>
    typeof c === 'string'
      ? { chunkText: c, sectionTitle: null, sectionTitlesInChunk: [] }
      : c,
  );

  if (mode === 'AUTO_ALL') {
    const chunksToUse = sampleEvenly(normalizedChunks, maxChunksAuto);
    return chunksToUse.map((c) => ({
      chunkText: c.chunkText,
      count: 'ALL' as const,
      sectionTitle: c.sectionTitle,
    }));
  }

  const clampedCount = Math.max(1, targetCount);
  const maxChunksFixed = Math.min(normalizedChunks.length, Math.max(1, Math.min(clampedCount, 120)));
  const selectedChunks = sampleEvenly(normalizedChunks, maxChunksFixed);
  const counts = allocateCountsAcrossChunks(clampedCount, selectedChunks.length);
  return counts.map((count, idx) => ({
    chunkText: selectedChunks[idx].chunkText,
    count,
    sectionTitle: selectedChunks[idx].sectionTitle,
  }));
}

export function splitSourceHighlight(
  contextText: string,
  excerpt: string | null | undefined,
): { before: string; match: string | null; after: string } {
  const cleanContext = stripImageMarkers(contextText || '');
  const cleanExcerpt = stripImageMarkers(excerpt || '');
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
