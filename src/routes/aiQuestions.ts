import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import mammoth from 'mammoth';
import multer from 'multer';
import { PDFParse } from 'pdf-parse';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  activityLogs,
  generatedBatches,
  generatedQuestions,
  matchingPairs,
  options,
  questions,
  subjects,
  trueFalseStatements,
  type GeneratedBatchConfig,
} from '../db/schema.ts';
import {
  extractTextFromScannedPdfWithGemini,
  generateDetailedExplanationWithGemini,
  generateQuestionsFromChunk,
  isTransientGeminiError,
  regenerateSingleQuestionFromChunk,
} from '../lib/gemini.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import {
  buildChunkGenerationPlan,
  chunkDocumentWithSections,
  deduplicateGeneratedQuestions,
  parsePageRange,
  type AiDifficultyRequest,
  type AiQuestionTypeRequest,
  type ChunkGenerationStep,
  type QuestionDedupEntry,
} from '../utils/aiQuestionUtils.ts';

const router = Router();
const DOCS_DIR = path.resolve(process.cwd(), 'uploads', 'docs');
const QUESTION_IMAGES_DIR = path.resolve(process.cwd(), 'uploads', 'question-images');
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const MAX_EXTRACTED_IMAGES_PER_DOC = 80;
const MAX_SINGLE_EXTRACTED_IMAGE_BYTES = 3 * 1024 * 1024; // 3MB
const MIN_SINGLE_EXTRACTED_IMAGE_BYTES = 600;
const DAILY_BATCH_LIMIT = 25;

if (!fs.existsSync(DOCS_DIR)) {
  fs.mkdirSync(DOCS_DIR, { recursive: true });
}
if (!fs.existsSync(QUESTION_IMAGES_DIR)) {
  fs.mkdirSync(QUESTION_IMAGES_DIR, { recursive: true });
}

interface ExtractedDocImage {
  id: string;
  url: string;
  label: string;
}

function detectImageExtension(buffer: Buffer, mimeHint?: string): 'png' | 'jpg' | 'webp' | 'gif' | null {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'gif';
  }
  const lower = (mimeHint ?? '').toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  return null;
}

function saveExtractedImageBuffer(
  rawBytes: Buffer | Uint8Array,
  mimeHint: string | undefined,
  seq: number,
): ExtractedDocImage | null {
  const buffer = Buffer.isBuffer(rawBytes) ? rawBytes : Buffer.from(rawBytes);
  if (buffer.length < MIN_SINGLE_EXTRACTED_IMAGE_BYTES || buffer.length > MAX_SINGLE_EXTRACTED_IMAGE_BYTES) {
    return null;
  }
  const ext = detectImageExtension(buffer, mimeHint);
  if (!ext) return null;

  const fileName = `${crypto.randomUUID()}.${ext}`;
  const resolved = path.resolve(QUESTION_IMAGES_DIR, fileName);
  if (!resolved.startsWith(QUESTION_IMAGES_DIR + path.sep)) {
    return null;
  }
  fs.writeFileSync(resolved, buffer);
  return {
    id: `IMG_${seq}`,
    url: `/uploads/question-images/${fileName}`,
    label: `Hình ${seq}`,
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
  },
});

function handleSingleDocUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Dung lượng tệp vượt quá giới hạn tối đa 10MB.' });
        return;
      }
      res.status(400).json({ error: 'Lỗi tải tệp lên máy chủ.' });
      return;
    }
    if (err) {
      res.status(400).json({ error: 'Không thể xử lý tệp tải lên.' });
      return;
    }
    next();
  });
}

function decodeBasicHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function htmlToStructuredText(html: string): string {
  const withHeadings = html
    .replace(/<img[^>]*src="__IMG_MARKER_(IMG_\d+)__"[^>]*\/?>/gi, '\n\n[[IMAGE:$1]]\n\n')
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n# $1\n\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n### $1\n\n')
    .replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, '\n\n#### $1\n\n')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|section|article|blockquote)>/gi, '\n\n')
    .replace(/<td[^>]*>([\s\S]*?)<\/td>/gi, '$1 | ')
    .replace(/<th[^>]*>([\s\S]*?)<\/th>/gi, '$1 | ')
    .replace(/<[^>]+>/g, '');

  return decodeBasicHtmlEntities(withHeadings)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function fixUploadFileName(originalName: string): string {
  try {
    // Multer often decodes UTF-8 filenames as latin1
    const decoded = Buffer.from(originalName, 'latin1').toString('utf8');
    if (decoded && !decoded.includes('\ufffd')) return decoded;
  } catch {
    // fallback to raw
  }
  return originalName;
}

function getValidatedExtension(fileName: string): 'docx' | 'pdf' | null {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.docx') return 'docx';
  if (ext === '.pdf') return 'pdf';
  return null;
}

async function extractTextFromDocumentBuffer(
  buffer: Buffer,
  ext: 'docx' | 'pdf',
  opts?: {
    scopeMode?: 'FULL' | 'EXCERPT' | 'PAGES';
    pageRange?: string;
    customExcerpt?: string;
    extractImages?: boolean;
  },
): Promise<{ text: string; totalPages: number; usedOcr: boolean; extractedImages: ExtractedDocImage[] }> {
  const shouldExtractImages = opts?.extractImages !== false;
  if (opts?.scopeMode === 'EXCERPT' && opts.customExcerpt?.trim()) {
    const excerpt = opts.customExcerpt.trim();
    if (excerpt.replace(/\s+/g, '').length < 40) {
      throw new Error('Đoạn văn bản được chọn quá ngắn (cần ít nhất 40 ký tự) để tạo câu hỏi.');
    }
    return { text: excerpt, totalPages: 1, usedOcr: false, extractedImages: [] };
  }

  if (ext === 'docx') {
    const extractedImages: ExtractedDocImage[] = [];
    let imgSeq = 0;
    const htmlResult = await mammoth.convertToHtml(
      { buffer },
      shouldExtractImages
        ? {
            convertImage: mammoth.images.imgElement(async (image) => {
              if (extractedImages.length >= MAX_EXTRACTED_IMAGES_PER_DOC) {
                return { src: '' };
              }
              try {
                const imgBuffer = await image.read();
                const saved = saveExtractedImageBuffer(imgBuffer, image.contentType, imgSeq + 1);
                if (!saved) {
                  return { src: '' };
                }
                imgSeq += 1;
                extractedImages.push(saved);
                return { src: `__IMG_MARKER_${saved.id}__` };
              } catch {
                return { src: '' };
              }
            }),
          }
        : {
            convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
          },
    );
    const structured = htmlToStructuredText(htmlResult.value || '');
    if (structured.replace(/\s+/g, '').length >= 40) {
      return { text: structured, totalPages: 1, usedOcr: false, extractedImages };
    }
    const rawResult = await mammoth.extractRawText({ buffer });
    const rawText = (rawResult.value || '').trim();
    if (rawText.replace(/\s+/g, '').length < 40) {
      throw new Error('Tệp Word (.docx) không chứa đủ nội dung văn bản hợp lệ.');
    }
    return { text: rawText, totalPages: 1, usedOcr: false, extractedImages };
  }

  // PDF extraction via pdf-parse v2 (+ embedded images per page)
  let parser: PDFParse | null = null;
  try {
    parser = new PDFParse({ data: buffer });
    const textResult = await parser.getText();
    const totalPages = textResult.total || textResult.pages?.length || 1;

    const extractedImages: ExtractedDocImage[] = [];
    const pageMarkersMap = new Map<number, string[]>();
    const selectedPageSet =
      opts?.scopeMode === 'PAGES' && opts.pageRange?.trim()
        ? new Set(parsePageRange(opts.pageRange, totalPages))
        : null;

    if (selectedPageSet && selectedPageSet.size === 0) {
      throw new Error(
        `Phạm vi trang "${opts?.pageRange}" không hợp lệ (tài liệu PDF có ${totalPages} trang).`,
      );
    }

    // Best-effort embedded image extraction (never breaks text parsing if a PDF uses exotic encodings)
    if (shouldExtractImages) {
      try {
        const imgResult = await parser.getImage({
          imageThreshold: 60,
          imageDataUrl: false,
          imageBuffer: true,
        });
        let imgSeq = 0;
        for (const pageImgs of imgResult.pages ?? []) {
          if (selectedPageSet && !selectedPageSet.has(pageImgs.pageNumber)) continue;
          const pageIds: string[] = [];
          for (const img of pageImgs.images ?? []) {
            if (extractedImages.length >= MAX_EXTRACTED_IMAGES_PER_DOC) break;
            if (!img.data || img.width < 60 || img.height < 60) continue;
            const saved = saveExtractedImageBuffer(img.data, undefined, imgSeq + 1);
            if (!saved) continue;
            imgSeq += 1;
            extractedImages.push(saved);
            pageIds.push(saved.id);
          }
          if (pageIds.length > 0) {
            pageMarkersMap.set(pageImgs.pageNumber, pageIds);
          }
        }
      } catch (imgErr) {
        console.warn(
          'PDF embedded image extraction skipped due to warning:',
          imgErr instanceof Error ? imgErr.message : String(imgErr),
        );
      }
    }

    const pagesToAssemble = (textResult.pages ?? []).filter(
      (p) => !selectedPageSet || selectedPageSet.has(p.num),
    );
    const assembledText = pagesToAssemble
      .map((p) => {
        const markerIds = pageMarkersMap.get(p.num);
        const markerSuffix =
          markerIds && markerIds.length > 0
            ? `\n\n[Hình đính kèm trang ${p.num}: ${markerIds.map((id) => `[[IMAGE:${id}]]`).join(' ')}]`
            : '';
        return `${(p.text ?? '').trim()}${markerSuffix}`.trim();
      })
      .filter(Boolean)
      .join('\n\n')
      .trim();

    if (selectedPageSet && assembledText.replace(/\s+/g, '').length >= 40) {
      return { text: assembledText, totalPages, usedOcr: false, extractedImages };
    }

    const fullText = assembledText || (textResult.text || '').trim();
    if (fullText.replace(/\s+/g, '').length >= 60) {
      return { text: fullText, totalPages, usedOcr: false, extractedImages };
    }

    // Scanned PDF fallback (no text layer -> Gemini document OCR)
    const ocrText = await extractTextFromScannedPdfWithGemini(buffer);
    if (ocrText.replace(/\s+/g, '').length < 40) {
      throw new Error('Không thể trích xuất văn bản từ tệp PDF này (tệp trống hoặc ảnh quá mờ).');
    }
    return { text: ocrText, totalPages, usedOcr: true, extractedImages };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('password')) {
      throw new Error('Tệp PDF được bảo vệ bằng mật khẩu. Vui lòng gỡ mật khẩu trước khi tải lên.');
    }
    throw err;
  } finally {
    if (parser) {
      await parser.destroy().catch(() => {});
    }
  }
}

const MAX_AUTO_QUESTIONS = 1000;
const INTER_CHUNK_DELAY_MS = 600;
const RETRY_PASS_COOLDOWN_MS = 4000;
const activeBatchJobs = new Set<number>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeResumeChunkIndices(
  planLength: number,
  config: GeneratedBatchConfig,
  progressMessage: string | null,
): { targetIndices: number[]; priorCompleted: Set<number> } {
  if (Array.isArray(config.failedChunkIndices) && config.failedChunkIndices.length > 0) {
    const validFailed = Array.from(
      new Set(
        config.failedChunkIndices.filter(
          (idx) => Number.isInteger(idx) && idx >= 0 && idx < planLength,
        ),
      ),
    ).sort((a, b) => a - b);
    const priorCompleted = new Set(
      (config.completedChunkIndices ?? []).filter(
        (idx) => Number.isInteger(idx) && idx >= 0 && idx < planLength && !validFailed.includes(idx),
      ),
    );
    if (validFailed.length > 0) {
      return { targetIndices: validFailed, priorCompleted };
    }
  }

  if (Array.isArray(config.completedChunkIndices) && config.completedChunkIndices.length > 0) {
    const completed = new Set(
      config.completedChunkIndices.filter(
        (idx) => Number.isInteger(idx) && idx >= 0 && idx < planLength,
      ),
    );
    const remaining: number[] = [];
    for (let i = 0; i < planLength; i++) {
      if (!completed.has(i)) remaining.push(i);
    }
    if (remaining.length > 0) {
      return { targetIndices: remaining, priorCompleted: completed };
    }
    return { targetIndices: [], priorCompleted: completed };
  }

  // Legacy batches created before chunk tracking: infer resume point from progressMessage (e.g. "phần 4/25")
  const match = progressMessage?.match(/phần\s+(\d+)\s*\/\s*(\d+)/i);
  if (match) {
    const stoppedPart = Number(match[1]);
    if (Number.isFinite(stoppedPart) && stoppedPart >= 1) {
      const startIdx = Math.min(planLength - 1, Math.max(0, stoppedPart - 1));
      const priorCompleted = new Set<number>();
      for (let i = 0; i < startIdx; i++) priorCompleted.add(i);
      const remaining: number[] = [];
      for (let i = startIdx; i < planLength; i++) remaining.push(i);
      return { targetIndices: remaining, priorCompleted };
    }
  }

  // Default: run all chunks
  const allIndices: number[] = [];
  for (let i = 0; i < planLength; i++) allIndices.push(i);
  return { targetIndices: allIndices, priorCompleted: new Set<number>() };
}

async function persistBatchProgress(params: {
  batchId: number;
  config: GeneratedBatchConfig;
  progressMessage: string;
  completedSet: Set<number>;
  failedList: number[];
  totalChunks: number;
  usedOcr: boolean;
}): Promise<void> {
  const nextConfig: GeneratedBatchConfig = {
    ...params.config,
    completedChunkIndices: Array.from(params.completedSet).sort((a, b) => a - b),
    failedChunkIndices: Array.from(new Set(params.failedList)).sort((a, b) => a - b),
    totalChunks: params.totalChunks,
    usedOcr: params.usedOcr || params.config.usedOcr || undefined,
  };
  await db
    .update(generatedBatches)
    .set({
      config: nextConfig,
      progressMessage: params.progressMessage,
    })
    .where(eq(generatedBatches.id, params.batchId));
}

async function runChunkPlanForBatch(params: {
  batchId: number;
  plan: ChunkGenerationStep[];
  targetIndices: number[];
  priorCompleted: Set<number>;
  existingEntries: QuestionDedupEntry[];
  config: GeneratedBatchConfig;
  subjectName: string;
  chapter: string | null;
  usedOcr: boolean;
}): Promise<void> {
  const {
    batchId,
    plan,
    targetIndices,
    priorCompleted,
    existingEntries,
    config,
    subjectName,
    chapter,
    usedOcr,
  } = params;

  const mode: 'AUTO_ALL' | 'FIXED_COUNT' =
    config.generationMode === 'FIXED_COUNT' ? 'FIXED_COUNT' : 'AUTO_ALL';

  const imageMap = new Map<string, string>();
  for (const img of config.extractedImages ?? []) {
    if (img.id && img.url) imageMap.set(img.id.toUpperCase(), img.url);
  }

  activeBatchJobs.add(batchId);
  const completedSet = new Set<number>(priorCompleted);
  const acceptedEntries: QuestionDedupEntry[] = [...existingEntries];
  const acceptedContents: string[] = existingEntries.map((entry) =>
    typeof entry === 'string' ? entry : entry.content,
  );
  let generatedTotal = existingEntries.length;
  const retryQueue: number[] = [];
  const stillFailed: number[] = [];
  let lastTransientError: unknown = null;

  try {
    const totalToProcess = targetIndices.length;
    await db
      .update(generatedBatches)
      .set({
        status: 'PROCESSING',
        progressStage: 'GENERATING',
        errorMessage: null,
        progressMessage:
          totalToProcess < plan.length
            ? `Đang tiếp tục xử lý phần ${(targetIndices[0] ?? 0) + 1}/${plan.length} (${completedSet.size}/${plan.length} phần đã xong)...`
            : `Đang xử lý phần 1/${plan.length} của tài liệu...`,
      })
      .where(eq(generatedBatches.id, batchId));

    // Pass 1: Process target chunks with pacing delay; collect transient failures for pass 2
    for (let stepIdx = 0; stepIdx < targetIndices.length; stepIdx++) {
      if (mode === 'AUTO_ALL' && generatedTotal >= MAX_AUTO_QUESTIONS) {
        break;
      }

      const chunkIdx = targetIndices[stepIdx];
      const step = plan[chunkIdx];
      if (!step || !step.chunkText) {
        completedSet.add(chunkIdx);
        continue;
      }

      if (stepIdx > 0) {
        await sleep(INTER_CHUNK_DELAY_MS);
        await db
          .update(generatedBatches)
          .set({
            progressMessage: `Đang xử lý phần ${chunkIdx + 1}/${plan.length} của tài liệu...`,
          })
          .where(eq(generatedBatches.id, batchId));
      }

      try {
        const rawGenerated = await generateQuestionsFromChunk({
          chunkText: step.chunkText,
          count: step.count,
          subjectName,
          chapter,
          questionType: config.questionType,
          difficulty: config.difficulty,
          existingQuestionContents: acceptedContents,
          activeSectionTitle: step.sectionTitle ?? null,
          imageMap,
        });

        let uniqueQuestions = deduplicateGeneratedQuestions(rawGenerated, acceptedEntries, 0.88);
        if (mode === 'AUTO_ALL' && generatedTotal + uniqueQuestions.length > MAX_AUTO_QUESTIONS) {
          uniqueQuestions = uniqueQuestions.slice(0, MAX_AUTO_QUESTIONS - generatedTotal);
        }

        if (uniqueQuestions.length > 0) {
          await db.insert(generatedQuestions).values(
            uniqueQuestions.map((q) => ({
              batchId,
              content: q.content,
              imageUrl: q.imageUrl ?? null,
              type: q.type,
              difficulty: q.difficulty,
              options: q.options,
              statements: q.statements ?? null,
              numericConfig: q.numericConfig ?? null,
              explanation: q.explanation,
              groupTitle: q.groupTitle ?? null,
              groupContext: q.groupContext ?? null,
              sourceExcerpt: q.sourceExcerpt,
              chunkText: q.chunkText,
              reviewStatus: 'PENDING',
            })),
          );
          for (const q of uniqueQuestions) {
            acceptedContents.push(q.content);
            acceptedEntries.push({ content: q.content, options: q.options });
          }
          generatedTotal += uniqueQuestions.length;
        }

        completedSet.add(chunkIdx);
        await persistBatchProgress({
          batchId,
          config,
          progressMessage: `Đã xong phần ${chunkIdx + 1}/${plan.length} (${generatedTotal} câu hỏi)...`,
          completedSet,
          failedList: retryQueue,
          totalChunks: plan.length,
          usedOcr,
        });
      } catch (chunkErr) {
        if (!isTransientGeminiError(chunkErr)) {
          throw chunkErr;
        }
        lastTransientError = chunkErr;
        retryQueue.push(chunkIdx);
        console.warn(
          `AI batch #${batchId} chunk ${chunkIdx + 1}/${plan.length} transient error (queued for retry pass):`,
          chunkErr instanceof Error ? chunkErr.message : String(chunkErr),
        );
        await persistBatchProgress({
          batchId,
          config,
          progressMessage: `Phần ${chunkIdx + 1}/${plan.length} đang bận, tạm chuyển sang phần tiếp theo...`,
          completedSet,
          failedList: retryQueue,
          totalChunks: plan.length,
          usedOcr,
        });
      }
    }

    // Pass 2: Cool down briefly and retry chunks that hit transient 503/429/timeout
    if (retryQueue.length > 0 && !(mode === 'AUTO_ALL' && generatedTotal >= MAX_AUTO_QUESTIONS)) {
      await db
        .update(generatedBatches)
        .set({
          progressMessage: `Đang thử lại ${retryQueue.length} phần bị gián đoạn tạm thời...`,
        })
        .where(eq(generatedBatches.id, batchId));

      await sleep(RETRY_PASS_COOLDOWN_MS);

      for (let rIdx = 0; rIdx < retryQueue.length; rIdx++) {
        if (mode === 'AUTO_ALL' && generatedTotal >= MAX_AUTO_QUESTIONS) {
          for (let rest = rIdx; rest < retryQueue.length; rest++) {
            stillFailed.push(retryQueue[rest]);
          }
          break;
        }

        const chunkIdx = retryQueue[rIdx];
        const step = plan[chunkIdx];
        if (!step || !step.chunkText) {
          completedSet.add(chunkIdx);
          continue;
        }

        if (rIdx > 0) {
          await sleep(INTER_CHUNK_DELAY_MS * 2);
        }

        await db
          .update(generatedBatches)
          .set({
            progressMessage: `Đang thử lại phần ${chunkIdx + 1}/${plan.length} (${rIdx + 1}/${retryQueue.length})...`,
          })
          .where(eq(generatedBatches.id, batchId));

        try {
          const rawGenerated = await generateQuestionsFromChunk({
            chunkText: step.chunkText,
            count: step.count,
            subjectName,
            chapter,
            questionType: config.questionType,
            difficulty: config.difficulty,
            existingQuestionContents: acceptedContents,
            activeSectionTitle: step.sectionTitle ?? null,
            imageMap,
          });

          let uniqueQuestions = deduplicateGeneratedQuestions(rawGenerated, acceptedEntries, 0.88);
          if (mode === 'AUTO_ALL' && generatedTotal + uniqueQuestions.length > MAX_AUTO_QUESTIONS) {
            uniqueQuestions = uniqueQuestions.slice(0, MAX_AUTO_QUESTIONS - generatedTotal);
          }

          if (uniqueQuestions.length > 0) {
            await db.insert(generatedQuestions).values(
              uniqueQuestions.map((q) => ({
                batchId,
                content: q.content,
                imageUrl: q.imageUrl ?? null,
                type: q.type,
                difficulty: q.difficulty,
                options: q.options,
                statements: q.statements ?? null,
                numericConfig: q.numericConfig ?? null,
                explanation: q.explanation,
                groupTitle: q.groupTitle ?? null,
                groupContext: q.groupContext ?? null,
                sourceExcerpt: q.sourceExcerpt,
                chunkText: q.chunkText,
                reviewStatus: 'PENDING',
              })),
            );
            for (const q of uniqueQuestions) {
              acceptedContents.push(q.content);
              acceptedEntries.push({ content: q.content, options: q.options });
            }
            generatedTotal += uniqueQuestions.length;
          }

          completedSet.add(chunkIdx);
        } catch (retryErr) {
          if (!isTransientGeminiError(retryErr)) {
            throw retryErr;
          }
          lastTransientError = retryErr;
          stillFailed.push(chunkIdx);
        }
      }
    }

    // Supplementary pass if FIXED_COUNT is short of targetCount and no failures aborted
    if (
      mode === 'FIXED_COUNT' &&
      generatedTotal > 0 &&
      generatedTotal < config.count &&
      stillFailed.length === 0
    ) {
      const remaining = Math.min(config.count - generatedTotal, 20);
      const richestStep = [...plan].sort((a, b) => b.chunkText.length - a.chunkText.length)[0];
      if (richestStep?.chunkText && remaining > 0) {
        try {
          const extra = await generateQuestionsFromChunk({
            chunkText: richestStep.chunkText,
            count: remaining,
            subjectName,
            chapter,
            questionType: config.questionType,
            difficulty: config.difficulty,
            existingQuestionContents: acceptedContents,
            activeSectionTitle: richestStep.sectionTitle ?? null,
            imageMap,
          });
          const uniqueExtra = deduplicateGeneratedQuestions(extra, acceptedEntries, 0.88).slice(
            0,
            remaining,
          );
          if (uniqueExtra.length > 0) {
            await db.insert(generatedQuestions).values(
              uniqueExtra.map((q) => ({
                batchId,
                content: q.content,
                imageUrl: q.imageUrl ?? null,
                type: q.type,
                difficulty: q.difficulty,
                options: q.options,
                statements: q.statements ?? null,
                numericConfig: q.numericConfig ?? null,
                explanation: q.explanation,
                groupTitle: q.groupTitle ?? null,
                groupContext: q.groupContext ?? null,
                sourceExcerpt: q.sourceExcerpt,
                chunkText: q.chunkText,
                reviewStatus: 'PENDING',
              })),
            );
            for (const q of uniqueExtra) {
              acceptedContents.push(q.content);
              acceptedEntries.push({ content: q.content, options: q.options });
            }
            generatedTotal += uniqueExtra.length;
          }
        } catch (extraErr) {
          if (!isTransientGeminiError(extraErr)) throw extraErr;
          lastTransientError = extraErr;
        }
      }
    }

    const finalConfig: GeneratedBatchConfig = {
      ...config,
      completedChunkIndices: Array.from(completedSet).sort((a, b) => a - b),
      failedChunkIndices: Array.from(new Set(stillFailed)).sort((a, b) => a - b),
      totalChunks: plan.length,
      usedOcr: usedOcr || config.usedOcr || undefined,
    };

    if (generatedTotal === 0) {
      const errMsg =
        lastTransientError instanceof Error
          ? lastTransientError.message
          : 'AI không thể tạo câu hỏi hợp lệ từ nội dung tài liệu này. Vui lòng thử lại sau ít phút.';
      await db
        .update(generatedBatches)
        .set({
          config: finalConfig,
          status: 'FAILED',
          progressStage: 'FAILED',
          errorMessage: errMsg,
        })
        .where(eq(generatedBatches.id, batchId));
      return;
    }

    let finalNotice: string | null = null;
    if (stillFailed.length > 0) {
      finalNotice = `Đã tạo được ${generatedTotal} câu hỏi từ ${completedSet.size}/${plan.length} phần. Còn ${stillFailed.length} phần bị gián đoạn tạm thời do AI quá tải — bạn có thể xem/lưu ngay các câu đã tạo hoặc bấm "Tạo tiếp phần còn lại".`;
    } else if (mode === 'AUTO_ALL') {
      const ocrPrefix = usedOcr ? 'Đã nhận diện OCR PDF scan · ' : '';
      finalNotice =
        generatedTotal >= MAX_AUTO_QUESTIONS
          ? `${ocrPrefix}Đã tạo tối đa ${generatedTotal} câu hỏi từ ${plan.length} phần nội dung của tài liệu.`
          : `${ocrPrefix}Đã phân tích toàn bộ ${plan.length} phần nội dung và tạo ${generatedTotal} câu hỏi.`;
    } else if (generatedTotal < config.count) {
      finalNotice = `Chỉ tạo được ${generatedTotal}/${config.count} câu do nội dung tài liệu hạn chế.`;
    } else if (usedOcr) {
      finalNotice = `Đã trích xuất OCR từ PDF scan và tạo ${generatedTotal}/${config.count} câu hỏi.`;
    }

    await db
      .update(generatedBatches)
      .set({
        config: finalConfig,
        status: 'DONE',
        progressStage: 'DONE',
        progressMessage: finalNotice,
        errorMessage: null,
      })
      .where(eq(generatedBatches.id, batchId));
  } catch (error) {
    console.error(`AI generation batch #${batchId} failed:`, error);
    const errMsg =
      error instanceof Error ? error.message : 'Quá trình xử lý tài liệu và tạo câu hỏi gặp sự cố.';
    const failedIndices = Array.from(
      new Set(
        [...stillFailed, ...retryQueue, ...targetIndices].filter((idx) => !completedSet.has(idx)),
      ),
    ).sort((a, b) => a - b);

    await db
      .update(generatedBatches)
      .set({
        config: {
          ...config,
          completedChunkIndices: Array.from(completedSet).sort((a, b) => a - b),
          failedChunkIndices: failedIndices,
          totalChunks: plan.length,
          usedOcr: usedOcr || config.usedOcr || undefined,
        },
        status: 'FAILED',
        progressStage: 'FAILED',
        errorMessage: errMsg,
      })
      .where(eq(generatedBatches.id, batchId));
  } finally {
    activeBatchJobs.delete(batchId);
  }
}

async function processBatchAsync(params: {
  batchId: number;
  buffer: Buffer;
  ext: 'docx' | 'pdf';
  config: GeneratedBatchConfig;
  subjectName: string;
  chapter: string | null;
}): Promise<void> {
  const { batchId, buffer, ext, config, subjectName, chapter } = params;
  const mode: 'AUTO_ALL' | 'FIXED_COUNT' =
    config.generationMode === 'FIXED_COUNT' ? 'FIXED_COUNT' : 'AUTO_ALL';

  activeBatchJobs.add(batchId);
  try {
    // Stage 1: Extracting
    await db
      .update(generatedBatches)
      .set({
        progressStage: 'EXTRACTING',
        status: 'PROCESSING',
        progressMessage: null,
        errorMessage: null,
      })
      .where(eq(generatedBatches.id, batchId));

    const extracted = await extractTextFromDocumentBuffer(buffer, ext, {
      scopeMode: config.scopeMode,
      pageRange: config.pageRange,
      customExcerpt: config.customExcerpt,
    });

    // Stage 2: Analyzing & Chunking
    const enrichedConfig: GeneratedBatchConfig = {
      ...config,
      ...(extracted.extractedImages.length > 0
        ? { extractedImages: extracted.extractedImages }
        : {}),
    };
    await db
      .update(generatedBatches)
      .set({
        config: enrichedConfig,
        extractedText: extracted.text,
        progressStage: 'ANALYZING',
      })
      .where(eq(generatedBatches.id, batchId));

    const allChunks = chunkDocumentWithSections(extracted.text, {
      minWords: 240,
      maxWords: 520,
      overlapWords: 50,
    });

    if (allChunks.length === 0) {
      throw new Error('Không tìm thấy nội dung văn bản phù hợp để phân tích.');
    }

    const plan = buildChunkGenerationPlan(allChunks, mode, config.count);
    const allIndices = plan.map((_, idx) => idx);

    await runChunkPlanForBatch({
      batchId,
      plan,
      targetIndices: allIndices,
      priorCompleted: new Set<number>(),
      existingEntries: [],
      config: enrichedConfig,
      subjectName,
      chapter,
      usedOcr: extracted.usedOcr,
    });
  } catch (error) {
    activeBatchJobs.delete(batchId);
    console.error(`AI generation batch #${batchId} failed during extraction/analysis:`, error);
    const errMsg =
      error instanceof Error ? error.message : 'Quá trình xử lý tài liệu và tạo câu hỏi gặp sự cố.';
    await db
      .update(generatedBatches)
      .set({
        status: 'FAILED',
        progressStage: 'FAILED',
        errorMessage: errMsg,
      })
      .where(eq(generatedBatches.id, batchId));
  }
}

// Optional quick preview extractor so teacher can pick a specific passage before generating
router.post(
  '/questions/extract-preview',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  handleSingleDocUpload,
  async (req: AuthRequest, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Vui lòng chọn tệp .docx hoặc .pdf.' });
        return;
      }
      const fixedName = fixUploadFileName(file.originalname);
      const ext = getValidatedExtension(fixedName);
      if (!ext) {
        res.status(400).json({ error: 'Chỉ hỗ trợ định dạng tệp Word (.docx) hoặc PDF (.pdf).' });
        return;
      }

      const extracted = await extractTextFromDocumentBuffer(file.buffer, ext, {
        extractImages: false,
      });
      res.json({
        fileName: fixedName,
        totalPages: extracted.totalPages,
        usedOcr: extracted.usedOcr,
        text: extracted.text.slice(0, 60000),
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Không thể đọc nội dung tệp.',
      });
    }
  },
);

router.post(
  '/questions/generate-from-file',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  handleSingleDocUpload,
  async (req: AuthRequest, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Vui lòng chọn tệp tài liệu (.docx hoặc .pdf).' });
        return;
      }

      const fixedName = fixUploadFileName(file.originalname);
      const ext = getValidatedExtension(fixedName);
      if (!ext) {
        res.status(400).json({ error: 'Chỉ hỗ trợ tệp Word (.docx) hoặc PDF (.pdf) dung lượng tối đa 10MB.' });
        return;
      }

      const subjectId = Number(req.body?.subjectId);
      if (!Number.isFinite(subjectId) || subjectId <= 0) {
        res.status(400).json({ error: 'Vui lòng chọn môn học hợp lệ.' });
        return;
      }

      const [subject] = await db.select().from(subjects).where(eq(subjects.id, subjectId)).limit(1);
      if (!subject) {
        res.status(404).json({ error: 'Không tìm thấy môn học đã chọn.' });
        return;
      }

      // Daily rate-limit guard per teacher
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [recentCountRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(generatedBatches)
        .where(
          and(
            eq(generatedBatches.teacherId, req.currentUser!.id),
            gte(generatedBatches.createdAt, oneDayAgo),
          ),
        );
      if ((recentCountRow?.count ?? 0) >= DAILY_BATCH_LIMIT) {
        res.status(429).json({
          error: `Bạn đã đạt giới hạn ${DAILY_BATCH_LIMIT} lượt tạo câu hỏi AI trong 24 giờ qua. Vui lòng thử lại sau.`,
        });
        return;
      }

      const rawMode = String(req.body?.generationMode ?? '').toUpperCase();
      const rawCountStr = String(req.body?.count ?? '').trim().toUpperCase();
      const generationMode: 'AUTO_ALL' | 'FIXED_COUNT' =
        rawMode === 'FIXED_COUNT' && rawCountStr !== 'ALL' ? 'FIXED_COUNT' : 'AUTO_ALL';

      const rawCount = Number(rawCountStr);
      const count =
        generationMode === 'AUTO_ALL'
          ? 0
          : Number.isFinite(rawCount)
            ? Math.min(500, Math.max(1, Math.round(rawCount)))
            : 20;

      const rawType = String(req.body?.questionType ?? 'SINGLE_CHOICE').toUpperCase();
      const questionType: AiQuestionTypeRequest =
        rawType === 'MULTI_CHOICE' ||
        rawType === 'TRUE_FALSE' ||
        rawType === 'TRUE_FALSE_GROUP' ||
        rawType === 'SHORT_ANSWER_NUMBER' ||
        rawType === 'MIXED'
          ? rawType
          : 'SINGLE_CHOICE';

      const rawDiff = String(req.body?.difficulty ?? 'MIXED').toUpperCase();
      const difficulty: AiDifficultyRequest =
        rawDiff === 'EASY' || rawDiff === 'MEDIUM' || rawDiff === 'HARD' ? rawDiff : 'MIXED';

      const rawScope = String(req.body?.scopeMode ?? 'FULL').toUpperCase();
      const scopeMode: 'FULL' | 'EXCERPT' | 'PAGES' =
        rawScope === 'EXCERPT' || rawScope === 'PAGES' ? rawScope : 'FULL';

      const pageRange =
        typeof req.body?.pageRange === 'string' ? req.body.pageRange.trim().slice(0, 100) : '';
      const customExcerpt =
        typeof req.body?.customExcerpt === 'string'
          ? req.body.customExcerpt.trim().slice(0, 30000)
          : '';
      const chapter =
        typeof req.body?.chapter === 'string' && req.body.chapter.trim()
          ? req.body.chapter.trim().slice(0, 150)
          : null;

      if (scopeMode === 'EXCERPT' && customExcerpt.replace(/\s+/g, '').length < 40) {
        res.status(400).json({ error: 'Vui lòng nhập hoặc chọn đoạn nội dung tối thiểu 40 ký tự.' });
        return;
      }

      // Persist uploaded document safely under /uploads/docs with path confinement
      const safeFileName = `${crypto.randomUUID()}.${ext}`;
      const resolvedPath = path.resolve(DOCS_DIR, safeFileName);
      if (!resolvedPath.startsWith(DOCS_DIR + path.sep)) {
        res.status(400).json({ error: 'Đường dẫn tệp không hợp lệ.' });
        return;
      }
      fs.writeFileSync(resolvedPath, file.buffer);

      const config: GeneratedBatchConfig = {
        generationMode,
        count,
        questionType,
        difficulty,
        scopeMode,
        pageRange: pageRange || undefined,
        customExcerpt: customExcerpt || undefined,
      };

      const [batch] = await db
        .insert(generatedBatches)
        .values({
          teacherId: req.currentUser!.id,
          sourceFile: `/uploads/docs/${safeFileName}`,
          originalFileName: fixedName,
          subjectId,
          chapter,
          config,
          targetCount: count,
          progressStage: 'EXTRACTING',
          status: 'PROCESSING',
        })
        .returning();

      // Kick off async background processing (does not block HTTP response)
      void processBatchAsync({
        batchId: batch.id,
        buffer: file.buffer,
        ext,
        config,
        subjectName: subject.name,
        chapter,
      });

      res.status(202).json({
        batchId: batch.id,
        batch: {
          ...batch,
          subjectName: subject.name,
        },
      });
    } catch (error) {
      console.error('Failed to initiate AI generation batch:', error);
      res.status(500).json({ error: 'Không thể khởi tạo tiến trình tạo câu hỏi từ tệp.' });
    }
  },
);

router.get(
  '/questions/generate-batches',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const batches = await db
        .select({
          id: generatedBatches.id,
          originalFileName: generatedBatches.originalFileName,
          subjectId: generatedBatches.subjectId,
          subjectName: subjects.name,
          chapter: generatedBatches.chapter,
          targetCount: generatedBatches.targetCount,
          config: generatedBatches.config,
          progressStage: generatedBatches.progressStage,
          progressMessage: generatedBatches.progressMessage,
          errorMessage: generatedBatches.errorMessage,
          status: generatedBatches.status,
          createdAt: generatedBatches.createdAt,
        })
        .from(generatedBatches)
        .innerJoin(subjects, eq(generatedBatches.subjectId, subjects.id))
        .where(
          req.currentUser!.role === 'ADMIN'
            ? undefined
            : eq(generatedBatches.teacherId, req.currentUser!.id),
        )
        .orderBy(desc(generatedBatches.id))
        .limit(15);

      const batchIds = batches.map((b) => b.id);
      const qCounts = batchIds.length
        ? await db
            .select({
              batchId: generatedQuestions.batchId,
              total: sql<number>`count(*)::int`,
              saved: sql<number>`count(${generatedQuestions.savedQuestionId})::int`,
            })
            .from(generatedQuestions)
            .where(inArray(generatedQuestions.batchId, batchIds))
            .groupBy(generatedQuestions.batchId)
        : [];

      const countMap = new Map(qCounts.map((c) => [c.batchId, c]));

      res.json({
        batches: batches.map((b) => ({
          ...b,
          generatedCount: countMap.get(b.id)?.total ?? 0,
          savedCount: countMap.get(b.id)?.saved ?? 0,
        })),
      });
    } catch (error) {
      console.error('Failed to list AI generation batches:', error);
      res.status(500).json({ error: 'Không thể tải danh sách phiên tạo câu hỏi.' });
    }
  },
);

router.get(
  '/questions/generate-batches/:batchId',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const batchId = Number(req.params['batchId']);
      if (!Number.isFinite(batchId)) {
        res.status(400).json({ error: 'Mã phiên tạo câu hỏi không hợp lệ.' });
        return;
      }

      const [batch] = await db
        .select({
          id: generatedBatches.id,
          teacherId: generatedBatches.teacherId,
          sourceFile: generatedBatches.sourceFile,
          originalFileName: generatedBatches.originalFileName,
          extractedText: generatedBatches.extractedText,
          subjectId: generatedBatches.subjectId,
          subjectName: subjects.name,
          chapter: generatedBatches.chapter,
          config: generatedBatches.config,
          targetCount: generatedBatches.targetCount,
          progressStage: generatedBatches.progressStage,
          progressMessage: generatedBatches.progressMessage,
          errorMessage: generatedBatches.errorMessage,
          status: generatedBatches.status,
          createdAt: generatedBatches.createdAt,
        })
        .from(generatedBatches)
        .innerJoin(subjects, eq(generatedBatches.subjectId, subjects.id))
        .where(eq(generatedBatches.id, batchId))
        .limit(1);

      if (!batch) {
        res.status(404).json({ error: 'Không tìm thấy phiên tạo câu hỏi.' });
        return;
      }

      if (req.currentUser!.role !== 'ADMIN' && batch.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền truy cập phiên tạo câu hỏi này.' });
        return;
      }

      let effectiveBatch = batch;
      if (
        batch.status === 'PROCESSING' &&
        !activeBatchJobs.has(batch.id) &&
        Date.now() - new Date(batch.createdAt).getTime() > 5000
      ) {
        const interruptedMsg =
          'Tiến trình bị gián đoạn tạm thời do máy chủ khởi động lại. Bấm "Tạo tiếp phần còn lại" để hoàn tất.';
        await db
          .update(generatedBatches)
          .set({
            status: 'FAILED',
            progressStage: 'FAILED',
            errorMessage: interruptedMsg,
          })
          .where(eq(generatedBatches.id, batch.id));
        effectiveBatch = {
          ...batch,
          status: 'FAILED',
          progressStage: 'FAILED',
          errorMessage: interruptedMsg,
        };
      }

      const items = await db
        .select()
        .from(generatedQuestions)
        .where(eq(generatedQuestions.batchId, batchId))
        .orderBy(generatedQuestions.id);

      res.json({ batch: effectiveBatch, questions: items });
    } catch (error) {
      console.error('Failed to get AI batch details:', error);
      res.status(500).json({ error: 'Không thể tải chi tiết câu hỏi đã tạo.' });
    }
  },
);

router.post(
  '/questions/generate-batches/:batchId/retry',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const batchId = Number(req.params['batchId']);
      if (!Number.isFinite(batchId)) {
        res.status(400).json({ error: 'Mã phiên tạo câu hỏi không hợp lệ.' });
        return;
      }

      const [batch] = await db
        .select({
          id: generatedBatches.id,
          teacherId: generatedBatches.teacherId,
          sourceFile: generatedBatches.sourceFile,
          originalFileName: generatedBatches.originalFileName,
          extractedText: generatedBatches.extractedText,
          subjectId: generatedBatches.subjectId,
          subjectName: subjects.name,
          chapter: generatedBatches.chapter,
          config: generatedBatches.config,
          targetCount: generatedBatches.targetCount,
          progressStage: generatedBatches.progressStage,
          progressMessage: generatedBatches.progressMessage,
          errorMessage: generatedBatches.errorMessage,
          status: generatedBatches.status,
          createdAt: generatedBatches.createdAt,
        })
        .from(generatedBatches)
        .innerJoin(subjects, eq(generatedBatches.subjectId, subjects.id))
        .where(eq(generatedBatches.id, batchId))
        .limit(1);

      if (!batch) {
        res.status(404).json({ error: 'Không tìm thấy phiên tạo câu hỏi.' });
        return;
      }

      if (req.currentUser!.role !== 'ADMIN' && batch.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền tiếp tục phiên tạo câu hỏi này.' });
        return;
      }

      if (activeBatchJobs.has(batchId)) {
        res.status(409).json({ error: 'Phiên tạo câu hỏi này đang được xử lý. Vui lòng đợi trong giây lát.' });
        return;
      }

      const config = batch.config;
      const mode: 'AUTO_ALL' | 'FIXED_COUNT' =
        config.generationMode === 'FIXED_COUNT' ? 'FIXED_COUNT' : 'AUTO_ALL';

      let sourceText = (batch.extractedText ?? '').trim();
      let usedOcr = Boolean(config.usedOcr);

      // If extraction never completed before failing, re-read uploaded file safely from DOCS_DIR
      if (!sourceText) {
        const fileName = path.basename(batch.sourceFile || '');
        const resolvedPath = path.resolve(DOCS_DIR, fileName);
        if (!fileName || !resolvedPath.startsWith(DOCS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
          res.status(400).json({
            error: 'Không tìm thấy nội dung tài liệu gốc để tiếp tục. Vui lòng tải lại tệp mới.',
          });
          return;
        }
        const ext = getValidatedExtension(batch.originalFileName);
        if (!ext) {
          res.status(400).json({ error: 'Định dạng tài liệu gốc không hợp lệ.' });
          return;
        }
        const fileBuffer = fs.readFileSync(resolvedPath);
        void processBatchAsync({
          batchId: batch.id,
          buffer: fileBuffer,
          ext,
          config: { ...config, completedChunkIndices: [], failedChunkIndices: [] },
          subjectName: batch.subjectName,
          chapter: batch.chapter,
        });
        res.status(202).json({
          batchId: batch.id,
          batch: {
            ...batch,
            status: 'PROCESSING',
            progressStage: 'EXTRACTING',
            errorMessage: null,
            progressMessage: 'Đang trích xuất lại nội dung tài liệu...',
          },
        });
        return;
      }

      const allChunks = chunkDocumentWithSections(sourceText, {
        minWords: 240,
        maxWords: 520,
        overlapWords: 50,
      });

      if (allChunks.length === 0) {
        res.status(400).json({ error: 'Không tìm thấy nội dung văn bản phù hợp để tiếp tục.' });
        return;
      }

      const plan = buildChunkGenerationPlan(allChunks, mode, config.count);
      const { targetIndices, priorCompleted } = computeResumeChunkIndices(
        plan.length,
        config,
        batch.progressMessage,
      );

      if (targetIndices.length === 0) {
        res.json({
          batchId: batch.id,
          batch,
          resumeCount: 0,
          message: 'Tất cả các phần của tài liệu đã được xử lý xong.',
        });
        return;
      }

      const existingRows = await db
        .select({
          content: generatedQuestions.content,
          options: generatedQuestions.options,
        })
        .from(generatedQuestions)
        .where(eq(generatedQuestions.batchId, batchId));

      const resumeMessage = `Đang tiếp tục xử lý phần ${(targetIndices[0] ?? 0) + 1}/${plan.length} (${priorCompleted.size}/${plan.length} phần đã xong)...`;

      await db
        .update(generatedBatches)
        .set({
          status: 'PROCESSING',
          progressStage: 'GENERATING',
          errorMessage: null,
          progressMessage: resumeMessage,
        })
        .where(eq(generatedBatches.id, batchId));

      void runChunkPlanForBatch({
        batchId: batch.id,
        plan,
        targetIndices,
        priorCompleted,
        existingEntries: existingRows.map((r) => ({ content: r.content, options: r.options })),
        config,
        subjectName: batch.subjectName,
        chapter: batch.chapter,
        usedOcr,
      });

      res.status(202).json({
        batchId: batch.id,
        resumeCount: targetIndices.length,
        batch: {
          ...batch,
          status: 'PROCESSING',
          progressStage: 'GENERATING',
          errorMessage: null,
          progressMessage: resumeMessage,
        },
      });
    } catch (error) {
      console.error('Failed to retry AI generation batch:', error);
      res.status(500).json({ error: 'Không thể khởi động lại phiên tạo câu hỏi.' });
    }
  },
);

const updateGeneratedQuestionSchema = z.object({
  content: z.string().trim().min(3, 'Nội dung câu hỏi quá ngắn').max(5000),
  type: z.enum([
    'SINGLE_CHOICE',
    'MULTI_CHOICE',
    'TRUE_FALSE',
    'TRUE_FALSE_GROUP',
    'SHORT_ANSWER_NUMBER',
  ]),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  options: z
    .array(
      z.object({
        content: z.string().trim().min(1, 'Nội dung đáp án không được trống').max(1000),
        isCorrect: z.boolean(),
      }),
    )
    .optional(),
  statements: z
    .array(
      z.object({
        label: z.string().trim().max(10),
        content: z.string().trim().min(1).max(1500),
        isCorrectTrue: z.boolean(),
        explanation: z.string().trim().max(1500).optional().nullable(),
      }),
    )
    .optional()
    .nullable(),
  numericConfig: z
    .object({
      correctAnswer: z.coerce.number(),
      answerFormat: z.enum(['INTEGER', 'DECIMAL', 'FRACTION']),
      decimalPlaces: z.coerce.number().int().min(0).max(6).optional().nullable(),
      tolerance: z.coerce.number().min(0).optional().nullable(),
      unit: z.string().trim().max(60).optional().nullable(),
    })
    .optional()
    .nullable(),
  explanation: z.string().trim().max(3000).optional().nullable(),
  groupTitle: z.string().trim().max(200).optional().nullable(),
  groupContext: z.string().trim().max(6000).optional().nullable(),
  imageUrl: z
    .string()
    .trim()
    .max(2000)
    .refine(
      (val) => !val || val.startsWith('/uploads/') || /^https?:\/\//i.test(val),
      'Đường dẫn hình ảnh không hợp lệ.',
    )
    .optional()
    .nullable(),
  reviewStatus: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'EDITED']).optional(),
});

router.patch(
  '/questions/generated/:id',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(generatedQuestions)
        .where(eq(generatedQuestions.id, id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Không tìm thấy câu hỏi được tạo.' });
        return;
      }

      const [batch] = await db
        .select()
        .from(generatedBatches)
        .where(eq(generatedBatches.id, existing.batchId))
        .limit(1);

      if (!batch || (req.currentUser!.role !== 'ADMIN' && batch.teacherId !== req.currentUser!.id)) {
        res.status(403).json({ error: 'Bạn không có quyền chỉnh sửa câu hỏi này.' });
        return;
      }

      const parsed = updateGeneratedQuestionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' });
        return;
      }

      const data = parsed.data;
      if (data.type === 'TRUE_FALSE_GROUP') {
        if (!data.statements || data.statements.length < 4) {
          res.status(400).json({ error: 'Cần đủ 4 mệnh đề a, b, c, d.' });
          return;
        }
      } else if (data.type === 'SHORT_ANSWER_NUMBER') {
        if (!data.numericConfig || !Number.isFinite(data.numericConfig.correctAnswer)) {
          res.status(400).json({ error: 'Vui lòng nhập đáp án số hợp lệ.' });
          return;
        }
      } else {
        if (!data.options || data.options.length < 2 || !data.options.some((o) => o.isCorrect)) {
          res.status(400).json({ error: 'Phải có ít nhất 2 phương án và 1 đáp án đúng.' });
          return;
        }
      }

      const [updated] = await db
        .update(generatedQuestions)
        .set({
          content: data.content,
          type: data.type,
          difficulty: data.difficulty,
          options: data.options ?? [],
          statements:
            data.type === 'TRUE_FALSE_GROUP' && data.statements
              ? data.statements.map((s) => ({
                  label: s.label,
                  content: s.content,
                  isCorrectTrue: s.isCorrectTrue,
                  explanation: s.explanation ?? undefined,
                }))
              : null,
          numericConfig: data.type === 'SHORT_ANSWER_NUMBER' ? data.numericConfig ?? null : null,
          explanation: data.explanation ?? null,
          ...(data.groupTitle !== undefined ? { groupTitle: data.groupTitle || null } : {}),
          ...(data.groupContext !== undefined ? { groupContext: data.groupContext || null } : {}),
          ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl || null } : {}),
          reviewStatus: data.reviewStatus ?? 'EDITED',
        })
        .where(eq(generatedQuestions.id, id))
        .returning();

      if (data.imageUrl !== undefined && existing.savedQuestionId) {
        await db
          .update(questions)
          .set({ imageUrl: data.imageUrl || null })
          .where(eq(questions.id, existing.savedQuestionId));
      }

      res.json({ question: updated });
    } catch (error) {
      console.error('Update generated question error:', error);
      res.status(500).json({ error: 'Không thể cập nhật câu hỏi.' });
    }
  },
);

router.delete(
  '/questions/generated/:id',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(generatedQuestions)
        .where(eq(generatedQuestions.id, id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
        return;
      }

      const [batch] = await db
        .select()
        .from(generatedBatches)
        .where(eq(generatedBatches.id, existing.batchId))
        .limit(1);

      if (!batch || (req.currentUser!.role !== 'ADMIN' && batch.teacherId !== req.currentUser!.id)) {
        res.status(403).json({ error: 'Bạn không có quyền xóa câu hỏi này.' });
        return;
      }

      await db.delete(generatedQuestions).where(eq(generatedQuestions.id, id));
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete generated question error:', error);
      res.status(500).json({ error: 'Không thể xóa câu hỏi.' });
    }
  },
);

router.post(
  '/questions/generated/:id/regenerate',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(generatedQuestions)
        .where(eq(generatedQuestions.id, id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
        return;
      }

      const [batch] = await db
        .select({
          id: generatedBatches.id,
          teacherId: generatedBatches.teacherId,
          subjectName: subjects.name,
          chapter: generatedBatches.chapter,
          config: generatedBatches.config,
          extractedText: generatedBatches.extractedText,
        })
        .from(generatedBatches)
        .innerJoin(subjects, eq(generatedBatches.subjectId, subjects.id))
        .where(eq(generatedBatches.id, existing.batchId))
        .limit(1);

      if (!batch || (req.currentUser!.role !== 'ADMIN' && batch.teacherId !== req.currentUser!.id)) {
        res.status(403).json({ error: 'Bạn không có quyền tạo lại câu hỏi này.' });
        return;
      }

      const chunkText = existing.chunkText || batch.extractedText?.slice(0, 3500) || '';
      if (!chunkText) {
        res.status(400).json({ error: 'Không có nội dung nguồn để tạo lại câu hỏi.' });
        return;
      }

      const siblings = await db
        .select({ content: generatedQuestions.content })
        .from(generatedQuestions)
        .where(eq(generatedQuestions.batchId, existing.batchId));

      const imageMap = new Map<string, string>();
      for (const img of batch.config.extractedImages ?? []) {
        if (img.id && img.url) imageMap.set(img.id.toUpperCase(), img.url);
      }

      const replacement = await regenerateSingleQuestionFromChunk({
        chunkText,
        subjectName: batch.subjectName,
        chapter: batch.chapter,
        activeSectionTitle: existing.groupTitle ?? null,
        questionType: batch.config.questionType,
        difficulty: batch.config.difficulty,
        previousContent: existing.content,
        otherContents: siblings.map((s) => s.content),
        imageMap,
      });

      if (!replacement) {
        res.status(502).json({ error: 'AI không thể tạo câu hỏi thay thế phù hợp. Vui lòng thử lại.' });
        return;
      }

      const [updated] = await db
        .update(generatedQuestions)
        .set({
          content: replacement.content,
          type: replacement.type,
          difficulty: replacement.difficulty,
          options: replacement.options,
          statements: replacement.statements ?? null,
          numericConfig: replacement.numericConfig ?? null,
          explanation: replacement.explanation,
          groupTitle: replacement.groupTitle ?? existing.groupTitle ?? null,
          groupContext: replacement.groupContext ?? existing.groupContext ?? null,
          imageUrl: replacement.imageUrl ?? existing.imageUrl ?? null,
          sourceExcerpt: replacement.sourceExcerpt,
          reviewStatus: 'PENDING',
        })
        .where(eq(generatedQuestions.id, id))
        .returning();

      res.json({ question: updated });
    } catch (error) {
      console.error('Regenerate question error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể tạo lại câu hỏi.',
      });
    }
  },
);

const explainDraftSchema = z.object({
  content: z.string().trim().min(3, 'Vui lòng nhập nội dung câu hỏi trước khi tạo giải thích.').max(5000),
  type: z.string().trim().min(2).max(50),
  subjectName: z.string().trim().max(150).optional().nullable(),
  chapter: z.string().trim().max(150).optional().nullable(),
  options: z
    .array(
      z.object({
        content: z.string().trim().min(1).max(1500),
        isCorrect: z.boolean(),
      }),
    )
    .optional(),
  statements: z
    .array(
      z.object({
        label: z.string().trim().max(10),
        content: z.string().trim().min(1).max(1500),
        isCorrectTrue: z.boolean(),
      }),
    )
    .optional(),
  numericConfig: z
    .object({
      correctAnswer: z.coerce.number(),
      answerFormat: z.string().trim().optional().nullable(),
      decimalPlaces: z.coerce.number().int().optional().nullable(),
      tolerance: z.coerce.number().optional().nullable(),
      unit: z.string().trim().max(60).optional().nullable(),
    })
    .optional()
    .nullable(),
  matchingPairs: z
    .array(
      z.object({
        leftItem: z.string().trim().min(1).max(1000),
        rightItem: z.string().trim().min(1).max(1000),
      }),
    )
    .optional(),
  sourceContext: z.string().trim().max(4000).optional().nullable(),
});

router.post(
  '/questions/explain-draft',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = explainDraftSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu câu hỏi không hợp lệ.' });
        return;
      }

      const result = await generateDetailedExplanationWithGemini({
        content: parsed.data.content,
        type: parsed.data.type,
        subjectName: parsed.data.subjectName,
        chapter: parsed.data.chapter,
        options: parsed.data.options,
        statements: parsed.data.statements,
        numericConfig: parsed.data.numericConfig,
        matchingPairs: parsed.data.matchingPairs,
        sourceContext: parsed.data.sourceContext,
      });

      res.json(result);
    } catch (error) {
      console.error('Explain draft question error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể tạo giải thích đáp án bằng AI.',
      });
    }
  },
);

router.post(
  '/questions/generated/:id/explain',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(generatedQuestions)
        .where(eq(generatedQuestions.id, id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
        return;
      }

      const [batch] = await db
        .select({
          id: generatedBatches.id,
          teacherId: generatedBatches.teacherId,
          subjectName: subjects.name,
          chapter: generatedBatches.chapter,
        })
        .from(generatedBatches)
        .innerJoin(subjects, eq(generatedBatches.subjectId, subjects.id))
        .where(eq(generatedBatches.id, existing.batchId))
        .limit(1);

      if (!batch || (req.currentUser!.role !== 'ADMIN' && batch.teacherId !== req.currentUser!.id)) {
        res.status(403).json({ error: 'Bạn không có quyền tạo giải thích cho câu hỏi này.' });
        return;
      }

      const aiResult = await generateDetailedExplanationWithGemini({
        content: existing.content,
        type: existing.type,
        subjectName: batch.subjectName,
        chapter: batch.chapter,
        options: existing.options ?? [],
        statements: (existing.statements ?? []).map((s) => ({
          label: s.label,
          content: s.content,
          isCorrectTrue: s.isCorrectTrue,
        })),
        numericConfig: existing.numericConfig ?? null,
        sourceContext: existing.sourceExcerpt || existing.groupContext || null,
      });

      const stmtExpMap = new Map(
        aiResult.statementExplanations.map((item) => [item.label.toLowerCase(), item.explanation]),
      );

      const updatedStatements =
        existing.type === 'TRUE_FALSE_GROUP' && existing.statements
          ? existing.statements.map((s) => ({
              ...s,
              explanation: stmtExpMap.get(s.label.toLowerCase()) || s.explanation,
            }))
          : existing.statements;

      const [updated] = await db
        .update(generatedQuestions)
        .set({
          explanation: aiResult.explanation,
          statements: updatedStatements,
        })
        .where(eq(generatedQuestions.id, id))
        .returning();

      // Keep saved bank question in sync if teacher already saved it
      if (existing.savedQuestionId) {
        await db
          .update(questions)
          .set({ explanation: aiResult.explanation })
          .where(eq(questions.id, existing.savedQuestionId));
        if (existing.type === 'TRUE_FALSE_GROUP' && updatedStatements) {
          const bankStmts = await db
            .select()
            .from(trueFalseStatements)
            .where(eq(trueFalseStatements.questionId, existing.savedQuestionId));
          for (const st of bankStmts) {
            const newExp = stmtExpMap.get(st.label.toLowerCase());
            if (newExp) {
              await db
                .update(trueFalseStatements)
                .set({ explanation: newExp })
                .where(eq(trueFalseStatements.id, st.id));
            }
          }
        }
      }

      res.json({ question: updated });
    } catch (error) {
      console.error('Explain generated question error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể tạo giải thích đáp án bằng AI.',
      });
    }
  },
);

router.post(
  '/questions/:id/generate-explanation',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
        return;
      }

      const [question] = await db
        .select({
          id: questions.id,
          createdBy: questions.createdBy,
          content: questions.content,
          type: questions.type,
          chapter: questions.chapter,
          correctAnswer: questions.correctAnswer,
          answerFormat: questions.answerFormat,
          decimalPlaces: questions.decimalPlaces,
          tolerance: questions.tolerance,
          unit: questions.unit,
          subjectName: subjects.name,
        })
        .from(questions)
        .innerJoin(subjects, eq(questions.subjectId, subjects.id))
        .where(eq(questions.id, id))
        .limit(1);

      if (!question) {
        res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
        return;
      }

      if (req.currentUser!.role !== 'ADMIN' && question.createdBy !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền cập nhật giải thích cho câu hỏi này.' });
        return;
      }

      const [optRows, stmtRows, pairRows] = await Promise.all([
        db.select().from(options).where(eq(options.questionId, id)).orderBy(options.order),
        db
          .select()
          .from(trueFalseStatements)
          .where(eq(trueFalseStatements.questionId, id))
          .orderBy(trueFalseStatements.order),
        db.select().from(matchingPairs).where(eq(matchingPairs.questionId, id)),
      ]);

      const aiResult = await generateDetailedExplanationWithGemini({
        content: question.content,
        type: question.type,
        subjectName: question.subjectName,
        chapter: question.chapter,
        options: optRows.map((o) => ({ content: o.content, isCorrect: o.isCorrect })),
        statements: stmtRows.map((s) => ({
          label: s.label,
          content: s.content,
          isCorrectTrue: s.isCorrectTrue,
        })),
        numericConfig:
          question.type === 'SHORT_ANSWER_NUMBER' && question.correctAnswer !== null
            ? {
                correctAnswer: question.correctAnswer,
                answerFormat: question.answerFormat,
                decimalPlaces: question.decimalPlaces,
                tolerance: question.tolerance,
                unit: question.unit,
              }
            : null,
        matchingPairs: pairRows.map((p) => ({ leftItem: p.leftItem, rightItem: p.rightItem })),
      });

      await db
        .update(questions)
        .set({ explanation: aiResult.explanation })
        .where(eq(questions.id, id));

      const stmtExpMap = new Map(
        aiResult.statementExplanations.map((item) => [item.label.toLowerCase(), item.explanation]),
      );

      const updatedStatements = [];
      for (const st of stmtRows) {
        const newExp = stmtExpMap.get(st.label.toLowerCase());
        if (newExp) {
          await db
            .update(trueFalseStatements)
            .set({ explanation: newExp })
            .where(eq(trueFalseStatements.id, st.id));
          updatedStatements.push({ ...st, explanation: newExp });
        } else {
          updatedStatements.push(st);
        }
      }

      res.json({
        explanation: aiResult.explanation,
        statements: updatedStatements,
      });
    } catch (error) {
      console.error('Generate bank question explanation error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể tạo giải thích đáp án bằng AI.',
      });
    }
  },
);


router.post(
  '/questions/generate-batches/:batchId/save',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const batchId = Number(req.params['batchId']);
      if (!Number.isFinite(batchId)) {
        res.status(400).json({ error: 'Mã phiên không hợp lệ.' });
        return;
      }

      const questionIds = Array.isArray(req.body?.questionIds)
        ? req.body.questionIds.map((x: unknown) => Number(x)).filter((n: number) => Number.isFinite(n))
        : [];

      if (questionIds.length === 0) {
        res.status(400).json({ error: 'Vui lòng chọn ít nhất một câu hỏi để lưu.' });
        return;
      }

      const [batch] = await db
        .select()
        .from(generatedBatches)
        .where(eq(generatedBatches.id, batchId))
        .limit(1);

      if (!batch) {
        res.status(404).json({ error: 'Không tìm thấy phiên tạo câu hỏi.' });
        return;
      }

      if (req.currentUser!.role !== 'ADMIN' && batch.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền lưu các câu hỏi này.' });
        return;
      }

      const rowsToSave = await db
        .select()
        .from(generatedQuestions)
        .where(
          and(
            eq(generatedQuestions.batchId, batchId),
            inArray(generatedQuestions.id, questionIds),
          ),
        )
        .orderBy(generatedQuestions.id);

      let savedCount = 0;
      let skippedCount = 0;
      const questionIdsInBank: number[] = [];
      const groupBuckets = new Map<
        string,
        { title: string; context: string | null; questionIds: number[] }
      >();

      const recordGroupForBankQuestion = (
        bankQuestionId: number,
        rawTitle: string | null | undefined,
        rawContext: string | null | undefined,
      ) => {
        const cleanTitle = (rawTitle ?? '').replace(/\s+/g, ' ').trim();
        const cleanContext = (rawContext ?? '').trim() || null;
        if (!cleanTitle && !cleanContext) return;
        const resolvedTitle = cleanTitle || 'Nhóm câu hỏi chung ngữ liệu';
        const key = `${resolvedTitle.toLowerCase()}::${(cleanContext ?? '').toLowerCase()}`;
        let bucket = groupBuckets.get(key);
        if (!bucket) {
          bucket = { title: resolvedTitle, context: cleanContext, questionIds: [] };
          groupBuckets.set(key, bucket);
        }
        if (!bucket.questionIds.includes(bankQuestionId)) {
          bucket.questionIds.push(bankQuestionId);
        }
      };

      await db.transaction(async (tx) => {
        for (const item of rowsToSave) {
          if (item.savedQuestionId) {
            skippedCount += 1;
            questionIdsInBank.push(item.savedQuestionId);
            recordGroupForBankQuestion(item.savedQuestionId, item.groupTitle, item.groupContext);
            continue;
          }

          if (item.type === 'TRUE_FALSE_GROUP') {
            if (!item.statements || item.statements.length < 4) {
              skippedCount += 1;
              continue;
            }
            const [newQ] = await tx
              .insert(questions)
              .values({
                subjectId: batch.subjectId,
                content: item.content,
                imageUrl: item.imageUrl ?? null,
                type: item.type,
                difficulty: item.difficulty,
                chapter: batch.chapter,
                explanation: item.explanation,
                createdBy: req.currentUser!.id,
              })
              .returning();

            await tx.insert(trueFalseStatements).values(
              item.statements.map((stmt, idx) => ({
                questionId: newQ.id,
                label: stmt.label,
                content: stmt.content,
                isCorrectTrue: stmt.isCorrectTrue,
                explanation: stmt.explanation ?? null,
                order: idx,
              })),
            );

            await tx
              .update(generatedQuestions)
              .set({ savedQuestionId: newQ.id, reviewStatus: 'APPROVED' })
              .where(eq(generatedQuestions.id, item.id));
            questionIdsInBank.push(newQ.id);
            recordGroupForBankQuestion(newQ.id, item.groupTitle, item.groupContext);
            savedCount += 1;
            continue;
          }

          if (item.type === 'SHORT_ANSWER_NUMBER') {
            if (!item.numericConfig || !Number.isFinite(item.numericConfig.correctAnswer)) {
              skippedCount += 1;
              continue;
            }
            const [newQ] = await tx
              .insert(questions)
              .values({
                subjectId: batch.subjectId,
                content: item.content,
                imageUrl: item.imageUrl ?? null,
                type: item.type,
                difficulty: item.difficulty,
                chapter: batch.chapter,
                explanation: item.explanation,
                correctAnswer: item.numericConfig.correctAnswer,
                answerFormat: item.numericConfig.answerFormat,
                decimalPlaces: item.numericConfig.decimalPlaces ?? null,
                tolerance: item.numericConfig.tolerance ?? null,
                unit: item.numericConfig.unit ?? null,
                createdBy: req.currentUser!.id,
              })
              .returning();

            await tx
              .update(generatedQuestions)
              .set({ savedQuestionId: newQ.id, reviewStatus: 'APPROVED' })
              .where(eq(generatedQuestions.id, item.id));
            questionIdsInBank.push(newQ.id);
            recordGroupForBankQuestion(newQ.id, item.groupTitle, item.groupContext);
            savedCount += 1;
            continue;
          }

          if (!item.options || item.options.length === 0 || !item.options.some((o) => o.isCorrect)) {
            skippedCount += 1;
            continue;
          }

          const [newQ] = await tx
            .insert(questions)
            .values({
              subjectId: batch.subjectId,
              content: item.content,
              imageUrl: item.imageUrl ?? null,
              type: item.type,
              difficulty: item.difficulty,
              chapter: batch.chapter,
              explanation: item.explanation,
              createdBy: req.currentUser!.id,
            })
            .returning();

          await tx.insert(options).values(
            item.options.map((opt, idx) => ({
              questionId: newQ.id,
              content: opt.content,
              isCorrect: opt.isCorrect,
              order: idx,
            })),
          );

          await tx
            .update(generatedQuestions)
            .set({
              savedQuestionId: newQ.id,
              reviewStatus: 'APPROVED',
            })
            .where(eq(generatedQuestions.id, item.id));

          questionIdsInBank.push(newQ.id);
          recordGroupForBankQuestion(newQ.id, item.groupTitle, item.groupContext);
          savedCount += 1;
        }

        if (savedCount > 0) {
          await tx.insert(activityLogs).values({
            userId: req.currentUser!.id,
            userEmail: req.currentUser!.email,
            action: 'AI_GENERATE_SAVE_QUESTIONS',
            detail: `Lưu ${savedCount} câu hỏi AI từ tệp "${batch.originalFileName}" vào ngân hàng`,
          });
        }
      });

      const groups = Array.from(groupBuckets.values());
      res.json({ savedCount, skippedCount, questionIdsInBank, groups });
    } catch (error) {
      console.error('Save generated batch questions error:', error);
      res.status(500).json({ error: 'Không thể lưu câu hỏi vào ngân hàng.' });
    }
  },
);

export default router;
