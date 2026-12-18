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
  options,
  questions,
  subjects,
  trueFalseStatements,
  type GeneratedBatchConfig,
} from '../db/schema.ts';
import {
  extractTextFromScannedPdfWithGemini,
  generateQuestionsFromChunk,
  regenerateSingleQuestionFromChunk,
} from '../lib/gemini.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import {
  buildChunkGenerationPlan,
  chunkDocumentText,
  deduplicateGeneratedQuestions,
  parsePageRange,
  type AiDifficultyRequest,
  type AiQuestionTypeRequest,
} from '../utils/aiQuestionUtils.ts';

const router = Router();
const DOCS_DIR = path.resolve(process.cwd(), 'uploads', 'docs');
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const DAILY_BATCH_LIMIT = 25;

if (!fs.existsSync(DOCS_DIR)) {
  fs.mkdirSync(DOCS_DIR, { recursive: true });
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
  opts?: { scopeMode?: 'FULL' | 'EXCERPT' | 'PAGES'; pageRange?: string; customExcerpt?: string },
): Promise<{ text: string; totalPages: number; usedOcr: boolean }> {
  if (opts?.scopeMode === 'EXCERPT' && opts.customExcerpt?.trim()) {
    const excerpt = opts.customExcerpt.trim();
    if (excerpt.replace(/\s+/g, '').length < 40) {
      throw new Error('Đoạn văn bản được chọn quá ngắn (cần ít nhất 40 ký tự) để tạo câu hỏi.');
    }
    return { text: excerpt, totalPages: 1, usedOcr: false };
  }

  if (ext === 'docx') {
    const htmlResult = await mammoth.convertToHtml({ buffer });
    const structured = htmlToStructuredText(htmlResult.value || '');
    if (structured.replace(/\s+/g, '').length >= 40) {
      return { text: structured, totalPages: 1, usedOcr: false };
    }
    const rawResult = await mammoth.extractRawText({ buffer });
    const rawText = (rawResult.value || '').trim();
    if (rawText.replace(/\s+/g, '').length < 40) {
      throw new Error('Tệp Word (.docx) không chứa đủ nội dung văn bản hợp lệ.');
    }
    return { text: rawText, totalPages: 1, usedOcr: false };
  }

  // PDF extraction via pdf-parse v2
  let parser: PDFParse | null = null;
  try {
    parser = new PDFParse({ data: buffer });
    const textResult = await parser.getText();
    const totalPages = textResult.total || textResult.pages?.length || 1;

    if (opts?.scopeMode === 'PAGES' && opts.pageRange?.trim()) {
      const selectedPages = parsePageRange(opts.pageRange, totalPages);
      if (selectedPages.length === 0) {
        throw new Error(
          `Phạm vi trang "${opts.pageRange}" không hợp lệ (tài liệu PDF có ${totalPages} trang).`,
        );
      }
      const pageMap = new Map(textResult.pages.map((p) => [p.num, p.text]));
      const rangedText = selectedPages
        .map((num) => pageMap.get(num) ?? '')
        .filter(Boolean)
        .join('\n\n')
        .trim();

      if (rangedText.replace(/\s+/g, '').length >= 40) {
        return { text: rangedText, totalPages, usedOcr: false };
      }
    }

    const fullText = (textResult.text || '').trim();
    if (fullText.replace(/\s+/g, '').length >= 60) {
      return { text: fullText, totalPages, usedOcr: false };
    }

    // Scanned PDF fallback (no text layer -> Gemini document OCR)
    const ocrText = await extractTextFromScannedPdfWithGemini(buffer);
    if (ocrText.replace(/\s+/g, '').length < 40) {
      throw new Error('Không thể trích xuất văn bản từ tệp PDF này (tệp trống hoặc ảnh quá mờ).');
    }
    return { text: ocrText, totalPages, usedOcr: true };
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

  try {
    // Stage 1: Extracting
    await db
      .update(generatedBatches)
      .set({ progressStage: 'EXTRACTING', status: 'PROCESSING', progressMessage: null })
      .where(eq(generatedBatches.id, batchId));

    const extracted = await extractTextFromDocumentBuffer(buffer, ext, {
      scopeMode: config.scopeMode,
      pageRange: config.pageRange,
      customExcerpt: config.customExcerpt,
    });

    // Stage 2: Analyzing & Chunking
    await db
      .update(generatedBatches)
      .set({
        extractedText: extracted.text,
        progressStage: 'ANALYZING',
      })
      .where(eq(generatedBatches.id, batchId));

    const allChunks = chunkDocumentText(extracted.text, {
      minWords: 320,
      maxWords: 850,
      overlapWords: 60,
    });

    if (allChunks.length === 0) {
      throw new Error('Không tìm thấy nội dung văn bản phù hợp để phân tích.');
    }

    const plan = buildChunkGenerationPlan(allChunks, mode, config.count, 150);

    // Stage 3: Generating questions chunk by chunk
    await db
      .update(generatedBatches)
      .set({
        progressStage: 'GENERATING',
        progressMessage: `Đang xử lý phần 1/${plan.length} của tài liệu...`,
      })
      .where(eq(generatedBatches.id, batchId));

    const acceptedContents: string[] = [];
    let generatedTotal = 0;

    for (let i = 0; i < plan.length; i++) {
      if (mode === 'AUTO_ALL' && generatedTotal >= MAX_AUTO_QUESTIONS) {
        break;
      }

      const step = plan[i];
      if (!step.chunkText) continue;

      if (i > 0) {
        await db
          .update(generatedBatches)
          .set({
            progressMessage: `Đang xử lý phần ${i + 1}/${plan.length} của tài liệu...`,
          })
          .where(eq(generatedBatches.id, batchId));
      }

      const rawGenerated = await generateQuestionsFromChunk({
        chunkText: step.chunkText,
        count: step.count,
        subjectName,
        chapter,
        questionType: config.questionType,
        difficulty: config.difficulty,
        existingQuestionContents: acceptedContents,
      });

      let uniqueQuestions = deduplicateGeneratedQuestions(rawGenerated, acceptedContents, 0.72);
      if (mode === 'AUTO_ALL' && generatedTotal + uniqueQuestions.length > MAX_AUTO_QUESTIONS) {
        uniqueQuestions = uniqueQuestions.slice(0, MAX_AUTO_QUESTIONS - generatedTotal);
      }

      if (uniqueQuestions.length > 0) {
        await db.insert(generatedQuestions).values(
          uniqueQuestions.map((q) => ({
            batchId,
            content: q.content,
            type: q.type,
            difficulty: q.difficulty,
            options: q.options,
            statements: q.statements ?? null,
            numericConfig: q.numericConfig ?? null,
            explanation: q.explanation,
            sourceExcerpt: q.sourceExcerpt,
            chunkText: q.chunkText,
            reviewStatus: 'PENDING',
          })),
        );
        for (const q of uniqueQuestions) {
          acceptedContents.push(q.content);
        }
        generatedTotal += uniqueQuestions.length;
      }
    }

    // If FIXED_COUNT is short of targetCount and there is content remaining, try 1 supplementary pass on richest chunk
    if (mode === 'FIXED_COUNT' && generatedTotal > 0 && generatedTotal < config.count) {
      const remaining = Math.min(config.count - generatedTotal, 20);
      const richestChunk = [...plan].sort((a, b) => b.chunkText.length - a.chunkText.length)[0]?.chunkText;
      if (richestChunk && remaining > 0) {
        const extra = await generateQuestionsFromChunk({
          chunkText: richestChunk,
          count: remaining,
          subjectName,
          chapter,
          questionType: config.questionType,
          difficulty: config.difficulty,
          existingQuestionContents: acceptedContents,
        });
        const uniqueExtra = deduplicateGeneratedQuestions(extra, acceptedContents, 0.72).slice(
          0,
          remaining,
        );
        if (uniqueExtra.length > 0) {
          await db.insert(generatedQuestions).values(
            uniqueExtra.map((q) => ({
              batchId,
              content: q.content,
              type: q.type,
              difficulty: q.difficulty,
              options: q.options,
              statements: q.statements ?? null,
              numericConfig: q.numericConfig ?? null,
              explanation: q.explanation,
              sourceExcerpt: q.sourceExcerpt,
              chunkText: q.chunkText,
              reviewStatus: 'PENDING',
            })),
          );
          generatedTotal += uniqueExtra.length;
        }
      }
    }

    if (generatedTotal === 0) {
      throw new Error(
        'AI không thể tạo câu hỏi hợp lệ từ nội dung tài liệu này. Vui lòng thử tài liệu rõ ràng hơn hoặc thay đổi cấu hình.',
      );
    }

    let finalNotice: string | null = null;
    if (mode === 'AUTO_ALL') {
      const ocrPrefix = extracted.usedOcr ? 'Đã nhận diện OCR PDF scan · ' : '';
      finalNotice =
        generatedTotal >= MAX_AUTO_QUESTIONS
          ? `${ocrPrefix}Đã tạo tối đa ${generatedTotal} câu hỏi từ ${plan.length} phần nội dung của tài liệu.`
          : `${ocrPrefix}Đã phân tích toàn bộ ${plan.length} phần nội dung và tạo ${generatedTotal} câu hỏi.`;
    } else if (generatedTotal < config.count) {
      finalNotice = `Chỉ tạo được ${generatedTotal}/${config.count} câu do nội dung tài liệu hạn chế.`;
    } else if (extracted.usedOcr) {
      finalNotice = `Đã trích xuất OCR từ PDF scan và tạo ${generatedTotal}/${config.count} câu hỏi.`;
    }

    await db
      .update(generatedBatches)
      .set({
        status: 'DONE',
        progressStage: 'DONE',
        progressMessage: finalNotice,
      })
      .where(eq(generatedBatches.id, batchId));
  } catch (error) {
    console.error(`AI generation batch #${batchId} failed:`, error);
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

      const extracted = await extractTextFromDocumentBuffer(file.buffer, ext);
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

      const items = await db
        .select()
        .from(generatedQuestions)
        .where(eq(generatedQuestions.batchId, batchId))
        .orderBy(generatedQuestions.id);

      res.json({ batch, questions: items });
    } catch (error) {
      console.error('Failed to get AI batch details:', error);
      res.status(500).json({ error: 'Không thể tải chi tiết câu hỏi đã tạo.' });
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
          reviewStatus: data.reviewStatus ?? 'EDITED',
        })
        .where(eq(generatedQuestions.id, id))
        .returning();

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

      const replacement = await regenerateSingleQuestionFromChunk({
        chunkText,
        subjectName: batch.subjectName,
        chapter: batch.chapter,
        questionType: batch.config.questionType,
        difficulty: batch.config.difficulty,
        previousContent: existing.content,
        otherContents: siblings.map((s) => s.content),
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

      await db.transaction(async (tx) => {
        for (const item of rowsToSave) {
          if (item.savedQuestionId) {
            skippedCount += 1;
            questionIdsInBank.push(item.savedQuestionId);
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

      res.json({ savedCount, skippedCount, questionIdsInBank });
    } catch (error) {
      console.error('Save generated batch questions error:', error);
      res.status(500).json({ error: 'Không thể lưu câu hỏi vào ngân hàng.' });
    }
  },
);

export default router;
