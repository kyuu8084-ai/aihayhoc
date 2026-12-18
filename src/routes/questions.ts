import { Router } from 'express';
import { and, desc, eq, ilike, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  activityLogs,
  hotspots,
  matchingPairs,
  options,
  questions,
  subjects,
  trueFalseStatements,
  users,
} from '../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { parseImportedQuestionRows, parseNumericAnswer } from '../utils/examLogic.ts';

const router = Router();

const ALL_QUESTION_TYPES = [
  'SINGLE_CHOICE',
  'MULTI_CHOICE',
  'TRUE_FALSE',
  'FILL_BLANK',
  'TRUE_FALSE_GROUP',
  'SHORT_ANSWER_NUMBER',
  'MATCHING',
  'IMAGE_HOTSPOT',
] as const;

const imageUrlValidator = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) =>
      !val ||
      val.startsWith('https://') ||
      val.startsWith('http://') ||
      val.startsWith('/uploads/') ||
      val.startsWith('/src/assets/'),
    'URL ảnh không hợp lệ',
  )
  .optional()
  .nullable();

const questionInputSchema = z.object({
  subjectId: z.coerce.number().int().positive(),
  content: z.string().trim().min(3, 'Nội dung câu hỏi quá ngắn').max(5000),
  imageUrl: imageUrlValidator,
  baseImageUrl: imageUrlValidator,
  type: z.enum(ALL_QUESTION_TYPES),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  chapter: z.string().trim().max(150).optional().nullable(),
  hint: z.string().trim().max(1500).optional().nullable(),
  explanation: z.string().trim().max(3000).optional().nullable(),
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
        label: z.string().trim().max(10).optional(),
        content: z.string().trim().min(1, 'Nội dung mệnh đề không được trống').max(1500),
        isCorrectTrue: z.boolean(),
        explanation: z.string().trim().max(1500).optional().nullable(),
      }),
    )
    .optional(),
  matchingPairs: z
    .array(
      z.object({
        leftItem: z.string().trim().min(1, 'Vế trái không được trống').max(600),
        rightItem: z.string().trim().min(1, 'Vế phải không được trống').max(600),
      }),
    )
    .optional(),
  hotspots: z
    .array(
      z.object({
        x: z.coerce.number().min(0).max(100),
        y: z.coerce.number().min(0).max(100),
        label: z.string().trim().min(1, 'Nhãn điểm ảnh không được trống').max(300),
      }),
    )
    .optional(),
  correctAnswer: z.union([z.number(), z.string()]).optional().nullable(),
  answerFormat: z.enum(['INTEGER', 'DECIMAL', 'FRACTION']).optional().nullable(),
  decimalPlaces: z.coerce.number().int().min(0).max(6).optional().nullable(),
  tolerance: z.coerce.number().min(0).max(10000).optional().nullable(),
  unit: z.string().trim().max(60).optional().nullable(),
  isPublicLibrary: z.boolean().optional(),
  gradeLevel: z.string().trim().max(40).optional().nullable(),
  schoolYear: z.string().trim().max(40).optional().nullable(),
  textbookPublisher: z.string().trim().max(80).optional().nullable(),
  sourceAttribution: z.string().trim().max(200).optional().nullable(),
});

function validateTypedQuestionPayload(data: z.infer<typeof questionInputSchema>): {
  error?: string;
  normalizedOptions: { content: string; isCorrect: boolean }[];
  normalizedStatements: { label: string; content: string; isCorrectTrue: boolean; explanation: string | null }[];
  normalizedPairs: { leftItem: string; rightItem: string }[];
  normalizedHotspots: { x: number; y: number; label: string }[];
  resolvedBaseImageUrl: string | null;
  numericFields: {
    correctAnswer: number | null;
    answerFormat: string | null;
    decimalPlaces: number | null;
    tolerance: number | null;
    unit: string | null;
  };
} {
  const emptyNumeric = {
    correctAnswer: null,
    answerFormat: null,
    decimalPlaces: null,
    tolerance: null,
    unit: null,
  };

  if (data.type === 'TRUE_FALSE_GROUP') {
    const stmts = (data.statements ?? []).filter((s) => s.content.trim().length > 0);
    if (stmts.length < 4) {
      return {
        error: 'Câu hỏi Đúng/Sai nhiều ý phải có đủ 4 mệnh đề (a, b, c, d).',
        normalizedOptions: [],
        normalizedStatements: [],
        normalizedPairs: [],
        normalizedHotspots: [],
        resolvedBaseImageUrl: null,
        numericFields: emptyNumeric,
      };
    }
    const labels = ['a', 'b', 'c', 'd'];
    return {
      normalizedOptions: [],
      normalizedStatements: stmts.slice(0, 4).map((s, idx) => ({
        label: labels[idx] ?? s.label ?? String.fromCharCode(97 + idx),
        content: s.content.trim(),
        isCorrectTrue: Boolean(s.isCorrectTrue),
        explanation: s.explanation?.trim() || null,
      })),
      normalizedPairs: [],
      normalizedHotspots: [],
      resolvedBaseImageUrl: null,
      numericFields: emptyNumeric,
    };
  }

  if (data.type === 'MATCHING') {
    const pairs = (data.matchingPairs ?? []).filter(
      (p) => p.leftItem.trim().length > 0 && p.rightItem.trim().length > 0,
    );
    if (pairs.length < 2) {
      return {
        error: 'Câu hỏi ghép đôi cần ít nhất 2 cặp tương ứng (vế trái - vế phải).',
        normalizedOptions: [],
        normalizedStatements: [],
        normalizedPairs: [],
        normalizedHotspots: [],
        resolvedBaseImageUrl: null,
        numericFields: emptyNumeric,
      };
    }
    return {
      normalizedOptions: [],
      normalizedStatements: [],
      normalizedPairs: pairs.map((p) => ({
        leftItem: p.leftItem.trim(),
        rightItem: p.rightItem.trim(),
      })),
      normalizedHotspots: [],
      resolvedBaseImageUrl: null,
      numericFields: emptyNumeric,
    };
  }

  if (data.type === 'IMAGE_HOTSPOT') {
    const img = (data.baseImageUrl || data.imageUrl || '').trim();
    if (!img) {
      return {
        error: 'Câu hỏi xác định vị trí trên ảnh cần tải lên hoặc nhập URL ảnh nền.',
        normalizedOptions: [],
        normalizedStatements: [],
        normalizedPairs: [],
        normalizedHotspots: [],
        resolvedBaseImageUrl: null,
        numericFields: emptyNumeric,
      };
    }
    const spots = (data.hotspots ?? []).filter((h) => h.label.trim().length > 0);
    if (spots.length < 1) {
      return {
        error: 'Vui lòng đánh dấu ít nhất 1 vị trí điểm kèm nhãn đúng trên hình ảnh.',
        normalizedOptions: [],
        normalizedStatements: [],
        normalizedPairs: [],
        normalizedHotspots: [],
        resolvedBaseImageUrl: img,
        numericFields: emptyNumeric,
      };
    }
    return {
      normalizedOptions: [],
      normalizedStatements: [],
      normalizedPairs: [],
      normalizedHotspots: spots.map((h) => ({
        x: Math.round(Math.max(0, Math.min(100, h.x)) * 100) / 100,
        y: Math.round(Math.max(0, Math.min(100, h.y)) * 100) / 100,
        label: h.label.trim(),
      })),
      resolvedBaseImageUrl: img,
      numericFields: emptyNumeric,
    };
  }

  if (data.type === 'SHORT_ANSWER_NUMBER') {
    const rawAns = data.correctAnswer;
    const parsedNum =
      typeof rawAns === 'number' && Number.isFinite(rawAns)
        ? rawAns
        : typeof rawAns === 'string'
          ? parseNumericAnswer(rawAns)
          : null;
    if (parsedNum === null || !Number.isFinite(parsedNum)) {
      return {
        error: 'Vui lòng nhập đáp án đúng dạng số hợp lệ (VD: 12.5 hoặc 3/4).',
        normalizedOptions: [],
        normalizedStatements: [],
        normalizedPairs: [],
        normalizedHotspots: [],
        resolvedBaseImageUrl: null,
        numericFields: emptyNumeric,
      };
    }
    const format = data.answerFormat ?? (Number.isInteger(parsedNum) ? 'INTEGER' : 'DECIMAL');
    return {
      normalizedOptions: [],
      normalizedStatements: [],
      normalizedPairs: [],
      normalizedHotspots: [],
      resolvedBaseImageUrl: null,
      numericFields: {
        correctAnswer: parsedNum,
        answerFormat: format,
        decimalPlaces: data.decimalPlaces ?? null,
        tolerance: data.tolerance ?? null,
        unit: data.unit?.trim() || null,
      },
    };
  }

  const opts = data.options ?? [];
  if (opts.length === 0) {
    return {
      error: 'Phải có ít nhất 1 đáp án.',
      normalizedOptions: [],
      normalizedStatements: [],
      normalizedPairs: [],
      normalizedHotspots: [],
      resolvedBaseImageUrl: null,
      numericFields: emptyNumeric,
    };
  }
  if (!opts.some((o) => o.isCorrect)) {
    return {
      error: 'Vui lòng chọn ít nhất một đáp án đúng.',
      normalizedOptions: [],
      normalizedStatements: [],
      normalizedPairs: [],
      normalizedHotspots: [],
      resolvedBaseImageUrl: null,
      numericFields: emptyNumeric,
    };
  }

  return {
    normalizedOptions: opts.map((o) => ({
      content: o.content.trim(),
      isCorrect: data.type === 'FILL_BLANK' ? true : o.isCorrect,
    })),
    normalizedStatements: [],
    normalizedPairs: [],
    normalizedHotspots: [],
    resolvedBaseImageUrl: null,
    numericFields: emptyNumeric,
  };
}

router.get('/subjects', async (_req, res) => {
  try {
    const rows = await db.select().from(subjects).orderBy(subjects.id);
    res.json({ subjects: rows });
  } catch (error) {
    console.error('Failed to fetch subjects:', error);
    res.status(500).json({ error: 'Không thể tải danh sách môn học.' });
  }
});

router.get('/questions', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const subjectId = req.query['subjectId'] ? Number(req.query['subjectId']) : undefined;
    const difficulty = typeof req.query['difficulty'] === 'string' ? req.query['difficulty'] : undefined;
    const type = typeof req.query['type'] === 'string' ? req.query['type'] : undefined;
    const chapter = typeof req.query['chapter'] === 'string' ? req.query['chapter'].trim() : undefined;
    const search = typeof req.query['q'] === 'string' ? req.query['q'].trim() : undefined;

    const filters = [];
    if (subjectId && Number.isFinite(subjectId)) filters.push(eq(questions.subjectId, subjectId));
    if (difficulty && ['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) filters.push(eq(questions.difficulty, difficulty));
    if (type && (ALL_QUESTION_TYPES as readonly string[]).includes(type)) {
      filters.push(eq(questions.type, type));
    }
    if (chapter) filters.push(ilike(questions.chapter, `%${chapter}%`));
    if (search) filters.push(ilike(questions.content, `%${search}%`));

    const questionRows = await db
      .select({
        id: questions.id,
        subjectId: questions.subjectId,
        subjectName: subjects.name,
        content: questions.content,
        imageUrl: questions.imageUrl,
        baseImageUrl: questions.baseImageUrl,
        type: questions.type,
        difficulty: questions.difficulty,
        chapter: questions.chapter,
        hint: questions.hint,
        explanation: questions.explanation,
        correctAnswer: questions.correctAnswer,
        answerFormat: questions.answerFormat,
        decimalPlaces: questions.decimalPlaces,
        tolerance: questions.tolerance,
        unit: questions.unit,
        isPublicLibrary: questions.isPublicLibrary,
        gradeLevel: questions.gradeLevel,
        schoolYear: questions.schoolYear,
        textbookPublisher: questions.textbookPublisher,
        sourceAttribution: questions.sourceAttribution,
        createdBy: questions.createdBy,
        creatorName: users.name,
        createdAt: questions.createdAt,
      })
      .from(questions)
      .innerJoin(subjects, eq(questions.subjectId, subjects.id))
      .innerJoin(users, eq(questions.createdBy, users.id))
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(desc(questions.id));

    const qIds = questionRows.map((q) => q.id);
    const [optionRows, stmtRows, pairRows, spotRows] = qIds.length
      ? await Promise.all([
          db
            .select()
            .from(options)
            .where(inArray(options.questionId, qIds))
            .orderBy(options.order, options.id),
          db
            .select()
            .from(trueFalseStatements)
            .where(inArray(trueFalseStatements.questionId, qIds))
            .orderBy(trueFalseStatements.order, trueFalseStatements.id),
          db
            .select()
            .from(matchingPairs)
            .where(inArray(matchingPairs.questionId, qIds))
            .orderBy(matchingPairs.order, matchingPairs.id),
          db
            .select()
            .from(hotspots)
            .where(inArray(hotspots.questionId, qIds))
            .orderBy(hotspots.order, hotspots.id),
        ])
      : [[], [], [], []];

    const optsByQ = new Map<number, typeof optionRows>();
    for (const opt of optionRows) {
      const list = optsByQ.get(opt.questionId) ?? [];
      list.push(opt);
      optsByQ.set(opt.questionId, list);
    }

    const stmtsByQ = new Map<number, typeof stmtRows>();
    for (const stmt of stmtRows) {
      const list = stmtsByQ.get(stmt.questionId) ?? [];
      list.push(stmt);
      stmtsByQ.set(stmt.questionId, list);
    }

    const pairsByQ = new Map<number, typeof pairRows>();
    for (const pair of pairRows) {
      const list = pairsByQ.get(pair.questionId) ?? [];
      list.push(pair);
      pairsByQ.set(pair.questionId, list);
    }

    const spotsByQ = new Map<number, typeof spotRows>();
    for (const spot of spotRows) {
      const list = spotsByQ.get(spot.questionId) ?? [];
      list.push(spot);
      spotsByQ.set(spot.questionId, list);
    }

    res.json({
      questions: questionRows.map((q) => ({
        ...q,
        options: optsByQ.get(q.id) ?? [],
        statements: stmtsByQ.get(q.id) ?? [],
        matchingPairs: pairsByQ.get(q.id) ?? [],
        hotspots: spotsByQ.get(q.id) ?? [],
      })),
    });
  } catch (error) {
    console.error('Failed to fetch questions:', error);
    res.status(500).json({ error: 'Không thể tải ngân hàng câu hỏi.' });
  }
});

router.post('/questions', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const parsed = questionInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu câu hỏi không hợp lệ.' });
      return;
    }

    const data = parsed.data;
    const validated = validateTypedQuestionPayload(data);
    if (validated.error) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [qRow] = await tx
        .insert(questions)
        .values({
          subjectId: data.subjectId,
          content: data.content,
          imageUrl: data.imageUrl || null,
          baseImageUrl: validated.resolvedBaseImageUrl || data.baseImageUrl || null,
          type: data.type,
          difficulty: data.difficulty,
          chapter: data.chapter || null,
          hint: data.hint || null,
          explanation: data.explanation || null,
          correctAnswer: validated.numericFields.correctAnswer,
          answerFormat: validated.numericFields.answerFormat,
          decimalPlaces: validated.numericFields.decimalPlaces,
          tolerance: validated.numericFields.tolerance,
          unit: validated.numericFields.unit,
          isPublicLibrary: Boolean(data.isPublicLibrary),
          gradeLevel: data.gradeLevel || null,
          schoolYear: data.schoolYear || null,
          textbookPublisher: data.textbookPublisher || null,
          sourceAttribution: data.sourceAttribution || null,
          createdBy: req.currentUser!.id,
        })
        .returning();

      const optRows = validated.normalizedOptions.length
        ? await tx
            .insert(options)
            .values(
              validated.normalizedOptions.map((opt, idx) => ({
                questionId: qRow.id,
                content: opt.content,
                isCorrect: opt.isCorrect,
                order: idx,
              })),
            )
            .returning()
        : [];

      const stmtRows = validated.normalizedStatements.length
        ? await tx
            .insert(trueFalseStatements)
            .values(
              validated.normalizedStatements.map((s, idx) => ({
                questionId: qRow.id,
                label: s.label,
                content: s.content,
                isCorrectTrue: s.isCorrectTrue,
                explanation: s.explanation,
                order: idx,
              })),
            )
            .returning()
        : [];

      const pairRows = validated.normalizedPairs.length
        ? await tx
            .insert(matchingPairs)
            .values(
              validated.normalizedPairs.map((p, idx) => ({
                questionId: qRow.id,
                leftItem: p.leftItem,
                rightItem: p.rightItem,
                order: idx,
              })),
            )
            .returning()
        : [];

      const spotRows = validated.normalizedHotspots.length
        ? await tx
            .insert(hotspots)
            .values(
              validated.normalizedHotspots.map((h, idx) => ({
                questionId: qRow.id,
                x: h.x,
                y: h.y,
                label: h.label,
                order: idx,
              })),
            )
            .returning()
        : [];

      await tx.insert(activityLogs).values({
        userId: req.currentUser!.id,
        userEmail: req.currentUser!.email,
        action: 'CREATE_QUESTION',
        detail: `Tạo câu hỏi #${qRow.id} (${data.type})`,
      });

      return {
        ...qRow,
        options: optRows,
        statements: stmtRows,
        matchingPairs: pairRows,
        hotspots: spotRows,
      };
    });

    res.status(201).json({ question: created });
  } catch (error) {
    console.error('Create question error:', error);
    res.status(500).json({ error: 'Không thể lưu câu hỏi mới.' });
  }
});

router.put('/questions/:id', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
      return;
    }

    const [existing] = await db.select().from(questions).where(eq(questions.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
      return;
    }

    if (req.currentUser!.role !== 'ADMIN' && existing.createdBy !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn chỉ có thể chỉnh sửa câu hỏi do mình tạo.' });
      return;
    }

    const parsed = questionInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu câu hỏi không hợp lệ.' });
      return;
    }

    const data = parsed.data;
    const validated = validateTypedQuestionPayload(data);
    if (validated.error) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [qRow] = await tx
        .update(questions)
        .set({
          subjectId: data.subjectId,
          content: data.content,
          imageUrl: data.imageUrl || null,
          baseImageUrl: validated.resolvedBaseImageUrl || data.baseImageUrl || null,
          type: data.type,
          difficulty: data.difficulty,
          chapter: data.chapter || null,
          hint: data.hint || null,
          explanation: data.explanation || null,
          correctAnswer: validated.numericFields.correctAnswer,
          answerFormat: validated.numericFields.answerFormat,
          decimalPlaces: validated.numericFields.decimalPlaces,
          tolerance: validated.numericFields.tolerance,
          unit: validated.numericFields.unit,
          isPublicLibrary:
            data.isPublicLibrary !== undefined ? Boolean(data.isPublicLibrary) : existing.isPublicLibrary,
          gradeLevel: data.gradeLevel !== undefined ? data.gradeLevel || null : existing.gradeLevel,
          schoolYear: data.schoolYear !== undefined ? data.schoolYear || null : existing.schoolYear,
          textbookPublisher:
            data.textbookPublisher !== undefined
              ? data.textbookPublisher || null
              : existing.textbookPublisher,
          sourceAttribution:
            data.sourceAttribution !== undefined
              ? data.sourceAttribution || null
              : existing.sourceAttribution,
        })
        .where(eq(questions.id, id))
        .returning();

      await Promise.all([
        tx.delete(options).where(eq(options.questionId, id)),
        tx.delete(trueFalseStatements).where(eq(trueFalseStatements.questionId, id)),
        tx.delete(matchingPairs).where(eq(matchingPairs.questionId, id)),
        tx.delete(hotspots).where(eq(hotspots.questionId, id)),
      ]);

      const optRows = validated.normalizedOptions.length
        ? await tx
            .insert(options)
            .values(
              validated.normalizedOptions.map((opt, idx) => ({
                questionId: id,
                content: opt.content,
                isCorrect: opt.isCorrect,
                order: idx,
              })),
            )
            .returning()
        : [];

      const stmtRows = validated.normalizedStatements.length
        ? await tx
            .insert(trueFalseStatements)
            .values(
              validated.normalizedStatements.map((s, idx) => ({
                questionId: id,
                label: s.label,
                content: s.content,
                isCorrectTrue: s.isCorrectTrue,
                explanation: s.explanation,
                order: idx,
              })),
            )
            .returning()
        : [];

      const pairRows = validated.normalizedPairs.length
        ? await tx
            .insert(matchingPairs)
            .values(
              validated.normalizedPairs.map((p, idx) => ({
                questionId: id,
                leftItem: p.leftItem,
                rightItem: p.rightItem,
                order: idx,
              })),
            )
            .returning()
        : [];

      const spotRows = validated.normalizedHotspots.length
        ? await tx
            .insert(hotspots)
            .values(
              validated.normalizedHotspots.map((h, idx) => ({
                questionId: id,
                x: h.x,
                y: h.y,
                label: h.label,
                order: idx,
              })),
            )
            .returning()
        : [];

      return {
        ...qRow,
        options: optRows,
        statements: stmtRows,
        matchingPairs: pairRows,
        hotspots: spotRows,
      };
    });

    res.json({ question: updated });
  } catch (error) {
    console.error('Update question error:', error);
    res.status(500).json({ error: 'Không thể cập nhật câu hỏi.' });
  }
});

router.delete('/questions/:id', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
      return;
    }

    const [existing] = await db.select().from(questions).where(eq(questions.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
      return;
    }

    if (req.currentUser!.role !== 'ADMIN' && existing.createdBy !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn chỉ có thể xóa câu hỏi do mình tạo.' });
      return;
    }

    await db.delete(questions).where(eq(questions.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete question error:', error);
    res.status(500).json({ error: 'Không thể xóa câu hỏi.' });
  }
});

router.post('/questions/import', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      res.status(400).json({ error: 'Không có dòng dữ liệu nào để nhập.' });
      return;
    }

    const allSubjects = await db.select().from(subjects);
    const subjectMap = new Map(allSubjects.map((s) => [s.name.trim().toLowerCase(), s.id]));

    const { valid, errors } = parseImportedQuestionRows(rows);
    let importedCount = 0;
    const importErrors = [...errors];

    await db.transaction(async (tx) => {
      for (const item of valid) {
        const subjectId = subjectMap.get(item.subjectName.toLowerCase());
        if (!subjectId) {
          importErrors.push(`Không tìm thấy môn học "${item.subjectName}".`);
          continue;
        }

        const [qRow] = await tx
          .insert(questions)
          .values({
            subjectId,
            content: item.content,
            type: item.type,
            difficulty: item.difficulty,
            chapter: item.chapter,
            explanation: item.explanation,
            createdBy: req.currentUser!.id,
          })
          .returning();

        await tx.insert(options).values(
          item.options.map((opt) => ({
            questionId: qRow.id,
            content: opt.content,
            isCorrect: opt.isCorrect,
            order: opt.order,
          })),
        );
        importedCount += 1;
      }

      if (importedCount > 0) {
        await tx.insert(activityLogs).values({
          userId: req.currentUser!.id,
          userEmail: req.currentUser!.email,
          action: 'IMPORT_QUESTIONS',
          detail: `Nhập hàng loạt ${importedCount} câu hỏi từ Excel`,
        });
      }
    });

    res.json({ importedCount, errors: importErrors });
  } catch (error) {
    console.error('Import questions error:', error);
    res.status(500).json({ error: 'Không thể nhập câu hỏi từ tệp.' });
  }
});

export default router;
