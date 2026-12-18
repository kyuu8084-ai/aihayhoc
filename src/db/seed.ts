import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { count, eq, isNull } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  classes,
  classMembers,
  courses,
  essaySubmissions,
  examQuestions,
  exams,
  examVariants,
  hotspots,
  lessons,
  matchingPairs,
  notifications,
  options,
  organizationMembers,
  organizations,
  parentLinks,
  practiceQuestionResults,
  practiceSessions,
  proctoringEvents,
  questions,
  subjects,
  submissions,
  topics,
  trueFalseStatements,
  users,
} from './schema.ts';
import { hashPassword } from '../lib/auth-crypto.ts';
import {
  DEFAULT_PRACTICE_CONFIG,
  DEFAULT_PROCTORING_CONFIG,
  DEFAULT_TRUE_FALSE_SCORING_TABLE,
  generateExamCode,
  generateExamVariantsPayload,
} from '../utils/examLogic.ts';

let seedPromise: Promise<void> | null = null;

function createDemoEssayPngBuffer(): Buffer {
  const width = 640;
  const height = 420;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    const isRuledLine = y > 55 && y % 36 === 0;
    const isMarginLine = false;
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      let r = 252;
      let g = 250;
      let b = 244;
      if (isRuledLine) {
        r = 210;
        g = 220;
        b = 235;
      }
      if (x === 68 && !isMarginLine) {
        r = 235;
        g = 175;
        b = 175;
      }
      // Subtle handwriting-like blue ink strokes representing mathematical derivation lines
      if (
        (y >= 78 && y <= 84 && x >= 88 && x <= 420 && ((x + y) % 5 !== 0)) ||
        (y >= 114 && y <= 120 && x >= 88 && x <= 380 && ((x * 2 + y) % 4 !== 0)) ||
        (y >= 150 && y <= 156 && x >= 88 && x <= 460 && ((x + y * 3) % 5 !== 0)) ||
        (y >= 186 && y <= 192 && x >= 88 && x <= 340 && ((x + y) % 3 !== 0))
      ) {
        r = 28;
        g = 56;
        b = 135;
      }
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const crc32 = (buf: Buffer): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      console.error('Seed failed:', err);
    });
  }
  return seedPromise;
}

async function backfillExamShareAndNewQuestionTypes(): Promise<void> {
  const existingExams = await db
    .select({ id: exams.id, examCode: exams.examCode, classId: exams.classId })
    .from(exams);

  const usedCodes = new Set(
    existingExams.map((e) => e.examCode).filter((c): c is string => Boolean(c)),
  );

  for (const ex of existingExams) {
    if (!ex.examCode) {
      let code = generateExamCode(6);
      while (usedCodes.has(code)) {
        code = generateExamCode(6);
      }
      usedCodes.add(code);
      await db
        .update(exams)
        .set({
          examCode: code,
          accessMode: ex.classId ? 'CLASS_ONLY' : 'PUBLIC',
          linkActive: true,
          trueFalseScoringTable: DEFAULT_TRUE_FALSE_SCORING_TABLE,
        })
        .where(eq(exams.id, ex.id));
    }
  }

  // Ensure demo bank has at least 1 TRUE_FALSE_GROUP and 1 SHORT_ANSWER_NUMBER question
  const [tfGroupCount] = await db
    .select({ value: count() })
    .from(questions)
    .where(eq(questions.type, 'TRUE_FALSE_GROUP'));
  const [numCount] = await db
    .select({ value: count() })
    .from(questions)
    .where(eq(questions.type, 'SHORT_ANSWER_NUMBER'));

  if ((tfGroupCount?.value ?? 0) === 0 || (numCount?.value ?? 0) === 0) {
    const [mathSub] = await db.select().from(subjects).where(eq(subjects.code, 'TOAN')).limit(1);
    const [teacher] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'giaovien@onthi247.vn'))
      .limit(1);

    if (mathSub && teacher) {
      if ((tfGroupCount?.value ?? 0) === 0) {
        const [qRow] = await db
          .insert(questions)
          .values({
            subjectId: mathSub.id,
            content: 'Cho hàm số $f(x) = x^3 - 3x^2 + 2$. Xét tính đúng sai của các mệnh đề sau:',
            type: 'TRUE_FALSE_GROUP',
            difficulty: 'MEDIUM',
            chapter: 'Ứng dụng đạo hàm',
            explanation: 'Tính $f\'(x) = 3x^2 - 6x$ và xét dấu trên từng khoảng để kết luận từng ý.',
            createdBy: teacher.id,
          })
          .returning();

        await db.insert(trueFalseStatements).values([
          {
            questionId: qRow.id,
            label: 'a',
            content: 'Đạo hàm của hàm số là $f\'(x) = 3x^2 - 6x$.',
            isCorrectTrue: true,
            explanation: 'Áp dụng quy tắc đạo hàm đa thức: $(x^3 - 3x^2 + 2)\' = 3x^2 - 6x$.',
            order: 0,
          },
          {
            questionId: qRow.id,
            label: 'b',
            content: 'Hàm số nghịch biến trên khoảng $(2; +\\infty)$.',
            isCorrectTrue: false,
            explanation: 'Với $x > 2$, $f\'(x) = 3x(x - 2) > 0$ nên hàm số đồng biến.',
            order: 1,
          },
          {
            questionId: qRow.id,
            label: 'c',
            content: 'Hàm số đạt cực đại tại $x = 0$ với giá trị cực đại $f(0) = 2$.',
            isCorrectTrue: true,
            explanation: '$f\'(x)$ đổi dấu từ dương sang âm qua $x = 0$ và $f(0) = 2$.',
            order: 2,
          },
          {
            questionId: qRow.id,
            label: 'd',
            content: 'Giá trị nhỏ nhất của hàm số trên đoạn $[-1; 3]$ bằng $-3$.',
            isCorrectTrue: false,
            explanation: '$f(-1) = -2$, $f(2) = -2$, $f(0) = 2$, $f(3) = 2$ nên GTNN bằng $-2$.',
            order: 3,
          },
        ]);
      }

      if ((numCount?.value ?? 0) === 0) {
        await db.insert(questions).values({
          subjectId: mathSub.id,
          content:
            'Một hình thang vuông có đáy nhỏ $3\\text{ cm}$, đáy lớn $7\\text{ cm}$ và chiều cao $2.5\\text{ cm}$. Tính diện tích hình thang đó.',
          type: 'SHORT_ANSWER_NUMBER',
          difficulty: 'EASY',
          chapter: 'Hình học phẳng',
          correctAnswer: 12.5,
          answerFormat: 'DECIMAL',
          decimalPlaces: 1,
          tolerance: 0,
          unit: 'cm²',
          explanation: 'Diện tích $S = \\frac{(3 + 7) \\times 2.5}{2} = 12.5\\text{ cm}^2$.',
          createdBy: teacher.id,
        });
      }
    }
  }

  // Ensure any exam missing trueFalseScoringTable gets default
  await db
    .update(exams)
    .set({ trueFalseScoringTable: DEFAULT_TRUE_FALSE_SCORING_TABLE })
    .where(isNull(exams.trueFalseScoringTable));

  // Seed sample hints & a BOTH-mode Practice + Exam demo exam if none exists yet
  const [practiceCapableCount] = await db
    .select({ value: count() })
    .from(exams)
    .where(eq(exams.examMode, 'BOTH'));

  if ((practiceCapableCount?.value ?? 0) === 0) {
    const [mathSub] = await db.select().from(subjects).where(eq(subjects.code, 'TOAN')).limit(1);
    const [teacher] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'giaovien@onthi247.vn'))
      .limit(1);
    const [student] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'hocsinh@onthi247.vn'))
      .limit(1);

    if (mathSub && teacher) {
      const mathQs = await db
        .select()
        .from(questions)
        .where(eq(questions.subjectId, mathSub.id))
        .limit(5);

      for (const q of mathQs) {
        if (!q.hint) {
          await db
            .update(questions)
            .set({
              hint:
                q.type === 'SHORT_ANSWER_NUMBER'
                  ? 'Kiểm tra lại công thức tính và nhập giá trị số chính xác.'
                  : 'Hãy phân tích từng điều kiện của đề bài và loại trừ phương án chưa hợp lý.',
            })
            .where(eq(questions.id, q.id));
        }
      }

      if (mathQs.length >= 3) {
        let code = generateExamCode(6);
        while (usedCodes.has(code)) {
          code = generateExamCode(6);
        }
        usedCodes.add(code);

        const now = new Date();
        const [practiceExam] = await db
          .insert(exams)
          .values({
            title: 'Ôn luyện tương tác Toán 12 — Thi thử & Luyện tập',
            description:
              'Đề hỗ trợ cả chế độ Thi tính giờ và chế độ Luyện tập ghi nhớ kiến thức (bắt buộc đúng mới qua câu tiếp theo, luyện lại câu sai).',
            subjectId: mathSub.id,
            teacherId: teacher.id,
            classId: null,
            examCode: code,
            accessMode: 'PUBLIC',
            linkActive: true,
            trueFalseScoringTable: DEFAULT_TRUE_FALSE_SCORING_TABLE,
            duration: 20,
            totalQuestions: mathQs.length,
            shuffleQuestions: false,
            shuffleOptions: true,
            showResultMode: 'IMMEDIATE',
            showLeaderboard: true,
            maxAttempts: 5,
            examMode: 'BOTH',
            practiceConfig: DEFAULT_PRACTICE_CONFIG,
            openAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
            closeAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
          })
          .returning();

        await db.insert(examQuestions).values(
          mathQs.map((q, idx) => ({
            examId: practiceExam.id,
            questionId: q.id,
            order: idx,
            points: 1,
          })),
        );

        if (student) {
          const [round1] = await db
            .insert(practiceSessions)
            .values({
              examId: practiceExam.id,
              studentId: student.id,
              round: 1,
              status: 'COMPLETED',
              startedAt: new Date(now.getTime() - 15 * 60 * 1000),
              completedAt: new Date(now.getTime() - 8 * 60 * 1000),
            })
            .returning();

          await db.insert(practiceQuestionResults).values(
            mathQs.map((q, idx) => ({
              sessionId: round1.id,
              questionId: q.id,
              wrongAttempts: idx === 1 ? 2 : idx === 2 ? 1 : 0,
              wrongOptionIds: [],
              isCorrectFinal: true,
              timeSpentSeconds: 18 + idx * 7,
              order: idx,
            })),
          );
        }
      }
    }
  }

  await backfillModulesFToL(usedCodes);
}

async function backfillModulesFToL(usedCodes: Set<string>): Promise<void> {
  const [teacher] = await db
    .select()
    .from(users)
    .where(eq(users.email, 'giaovien@onthi247.vn'))
    .limit(1);
  const [student] = await db
    .select()
    .from(users)
    .where(eq(users.email, 'hocsinh@onthi247.vn'))
    .limit(1);
  const [mathSub] = await db.select().from(subjects).where(eq(subjects.code, 'TOAN')).limit(1);
  const [physSub] = await db.select().from(subjects).where(eq(subjects.code, 'VATLY')).limit(1);
  const [class12A1] = await db.select().from(classes).where(eq(classes.code, 'ONTHI12A1')).limit(1);

  if (!teacher || !mathSub) return;
  const now = new Date();

  // 1. Module J: Demo Parent user & approved parentLink + sample notifications
  const [existingParent] = await db
    .select()
    .from(users)
    .where(eq(users.email, 'phuhuynh@onthi247.vn'))
    .limit(1);

  let parentUser = existingParent;
  if (!parentUser) {
    const [inserted] = await db
      .insert(users)
      .values({
        uid: 'local:demo-parent-onthi247',
        name: 'Phụ huynh Trần Văn Hùng',
        email: 'phuhuynh@onthi247.vn',
        passwordHash: hashPassword('OnThi247@2026'),
        role: 'PARENT',
      })
      .onConflictDoNothing()
      .returning();
    parentUser = inserted;
  }

  if (parentUser && student) {
    const [existingLink] = await db
      .select()
      .from(parentLinks)
      .where(eq(parentLinks.parentId, parentUser.id))
      .limit(1);
    if (!existingLink) {
      await db.insert(parentLinks).values({
        parentId: parentUser.id,
        studentId: student.id,
        inviteCode: 'PH-DEMO24',
        status: 'APPROVED',
      });
      await db.insert(notifications).values({
        userId: parentUser.id,
        title: `${student.name} đã hoàn thành bài khảo sát Toán 12`,
        body: 'Kết quả chính thức: 10/10 điểm (5/5 câu đúng).',
        linkUrl: `/parent/dashboard?studentId=${student.id}`,
      });
    }
  }

  // 2. Module K & H: Seed MATCHING & IMAGE_HOTSPOT questions + mark sample questions as public library
  const [matchingCount] = await db
    .select({ value: count() })
    .from(questions)
    .where(eq(questions.type, 'MATCHING'));

  if ((matchingCount?.value ?? 0) === 0) {
    const [matchQ] = await db
      .insert(questions)
      .values({
        subjectId: mathSub.id,
        content: 'Ghép mỗi hàm số ở cột trái với đạo hàm đúng của nó ở cột phải:',
        type: 'MATCHING',
        difficulty: 'MEDIUM',
        chapter: 'Đạo hàm & Nguyên hàm',
        hint: 'Nhớ công thức đạo hàm cơ bản của sin(x), ln(x) và e^(2x).',
        explanation: '(sin x)\' = cos x; (ln x)\' = 1/x; (e^(2x))\' = 2e^(2x); (x^3)\' = 3x^2.',
        isPublicLibrary: true,
        gradeLevel: '12',
        schoolYear: '2025-2026',
        textbookPublisher: 'Kết nối tri thức',
        sourceAttribution: 'Ngân hàng học liệu chuẩn OnThi247',
        createdBy: teacher.id,
      })
      .returning();

    await db.insert(matchingPairs).values([
      { questionId: matchQ.id, leftItem: '$f(x) = \\sin(x)$', rightItem: '$\\cos(x)$', order: 0 },
      { questionId: matchQ.id, leftItem: '$f(x) = \\ln(x)$', rightItem: '$\\frac{1}{x}$', order: 1 },
      { questionId: matchQ.id, leftItem: '$f(x) = e^{2x}$', rightItem: '$2e^{2x}$', order: 2 },
      { questionId: matchQ.id, leftItem: '$f(x) = x^3$', rightItem: '$3x^2$', order: 3 },
    ]);
  }

  const [hotspotCount] = await db
    .select({ value: count() })
    .from(questions)
    .where(eq(questions.type, 'IMAGE_HOTSPOT'));

  if ((hotspotCount?.value ?? 0) === 0 && physSub) {
    const [spotQ] = await db
      .insert(questions)
      .values({
        subjectId: physSub.id,
        content: 'Quan sát sơ đồ cơ học mặt phẳng nghiêng, xác định đúng tên các thành phần tại vị trí ghim 1, 2, 3:',
        baseImageUrl: '/src/assets/images/diagram_physics_mechanics_1797483100358.jpg',
        type: 'IMAGE_HOTSPOT',
        difficulty: 'MEDIUM',
        chapter: 'Động lực học chất điểm',
        hint: 'Ghim 1 ở đỉnh là ròng rọc, ghim 2 trên mặt nghiêng là vật khối lượng m, ghim 3 ở góc dưới là góc nghiêng alpha.',
        explanation: 'Xác định các phần tử cơ bản trên mô hình ròng rọc - mặt phẳng nghiêng.',
        isPublicLibrary: true,
        gradeLevel: '10',
        schoolYear: '2025-2026',
        textbookPublisher: 'Chân trời sáng tạo',
        sourceAttribution: 'Tổ Vật lý — THPT Chuyên OnThi247',
        createdBy: teacher.id,
      })
      .returning();

    await db.insert(hotspots).values([
      { questionId: spotQ.id, x: 52, y: 24, label: 'Ròng rọc cố định', order: 0 },
      { questionId: spotQ.id, x: 35, y: 50, label: 'Vật trượt trên mặt nghiêng', order: 1 },
      { questionId: spotQ.id, x: 20, y: 78, label: 'Góc nghiêng mặt phẳng', order: 2 },
    ]);
  }

  // Ensure a few standard questions & exam are marked public library
  await db
    .update(questions)
    .set({
      isPublicLibrary: true,
      gradeLevel: '12',
      schoolYear: '2025-2026',
      textbookPublisher: 'Kết nối tri thức',
      sourceAttribution: 'Bộ đề ôn tập THPT Quốc Gia',
    })
    .where(eq(questions.chapter, 'Ứng dụng đạo hàm'));

  // 3. Module F & H: Proctored exam + fixed variants (101, 102)
  const [proctorExamCount] = await db
    .select({ value: count() })
    .from(exams)
    .where(eq(exams.proctoringEnabled, true));

  if ((proctorExamCount?.value ?? 0) === 0) {
    const mathQs = await db
      .select()
      .from(questions)
      .where(eq(questions.subjectId, mathSub.id))
      .limit(5);

    if (mathQs.length >= 3) {
      let code = generateExamCode(6);
      while (usedCodes.has(code)) code = generateExamCode(6);
      usedCodes.add(code);

      const [pExam] = await db
        .insert(exams)
        .values({
          title: 'Kiểm tra Toán 12 (Giám sát chống gian lận + Mã đề 101/102)',
          description:
            'Đề thi có mật khẩu vào phòng (247PRO), giám sát chuyển tab, toàn màn hình và sinh sẵn 2 mã đề cố định 101, 102.',
          subjectId: mathSub.id,
          teacherId: teacher.id,
          classId: class12A1?.id ?? null,
          examCode: code,
          accessMode: class12A1 ? 'CLASS_ONLY' : 'PUBLIC',
          linkActive: true,
          examPasswordHash: hashPassword('247PRO'),
          proctoringEnabled: true,
          proctoringConfig: {
            ...DEFAULT_PROCTORING_CONFIG,
            requireCamera: false,
            lockFullscreen: true,
            detectTabSwitch: true,
            blockCopyPaste: true,
            singleDeviceLock: true,
            violationAction: 'WARN',
            maxViolationsBeforeSubmit: 3,
          },
          duration: 30,
          totalQuestions: mathQs.length,
          shuffleQuestions: true,
          shuffleOptions: true,
          shuffleMode: 'FIXED_VARIANTS',
          showResultMode: 'IMMEDIATE',
          showLeaderboard: true,
          maxAttempts: 3,
          isPublicLibrary: true,
          gradeLevel: '12',
          schoolYear: '2025-2026',
          textbookPublisher: 'Kết nối tri thức',
          sourceAttribution: 'Đề thi chuẩn giám sát OnThi247',
          openAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
          closeAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        })
        .returning();

      await db.insert(examQuestions).values(
        mathQs.map((q, idx) => ({
          examId: pExam.id,
          questionId: q.id,
          order: idx,
          points: 1,
        })),
      );

      const variantsPayload = generateExamVariantsPayload(
        mathQs.map((q, idx) => ({ questionId: q.id, order: idx, optionIds: [] })),
        { count: 2, startCode: 101 },
      );
      await db.insert(examVariants).values(
        variantsPayload.map((v) => ({
          examId: pExam.id,
          code: v.code,
          questionOrder: v.questionOrder,
        })),
      );

      if (student) {
        const [pSub] = await db
          .insert(submissions)
          .values({
            examId: pExam.id,
            studentId: student.id,
            answers: {},
            flagged: [],
            questionOrder: mathQs.map((q) => q.id),
            variantCode: '101',
            score: 8.5,
            maxScore: 10,
            correctCount: Math.max(1, mathQs.length - 1),
            totalCount: mathQs.length,
            startedAt: new Date(now.getTime() - 40 * 60 * 1000),
            submittedAt: new Date(now.getTime() - 22 * 60 * 1000),
            tabSwitchCount: 1,
            proctoringViolationCount: 2,
            status: 'SUBMITTED',
          })
          .returning();

        await db.insert(proctoringEvents).values([
          {
            submissionId: pSub.id,
            type: 'TAB_SWITCH',
            timestamp: new Date(now.getTime() - 34 * 60 * 1000),
            metadata: { note: 'Rời tab trình duyệt 4 giây' },
          },
          {
            submissionId: pSub.id,
            type: 'COPY_ATTEMPT',
            timestamp: new Date(now.getTime() - 28 * 60 * 1000),
            metadata: { note: 'Thử sao chép nội dung câu hỏi' },
          },
        ]);
      }
    }
  }

  // 4. Module G: Essay Exam + Seeded Handwritten Essay Submission with real PNG image
  const [essayExamCount] = await db
    .select({ value: count() })
    .from(exams)
    .where(eq(exams.examFormat, 'ESSAY'));

  if ((essayExamCount?.value ?? 0) === 0) {
    const essaysDir = path.resolve(process.cwd(), 'uploads', 'essays');
    if (!fs.existsSync(essaysDir)) fs.mkdirSync(essaysDir, { recursive: true });
    const demoPngPath = path.resolve(essaysDir, 'demo-essay-page1.png');
    if (!fs.existsSync(demoPngPath)) {
      fs.writeFileSync(demoPngPath, createDemoEssayPngBuffer());
    }

    let code = generateExamCode(6);
    while (usedCodes.has(code)) code = generateExamCode(6);
    usedCodes.add(code);

    const [essayExam] = await db
      .insert(exams)
      .values({
        title: 'Đề tự luận Toán 12 — Khảo sát & Cực trị hàm số',
        description: 'Học sinh giải tay ra giấy, chụp ảnh bài làm nộp lên hệ thống để giáo viên chấm điểm với AI OCR.',
        subjectId: mathSub.id,
        teacherId: teacher.id,
        classId: class12A1?.id ?? null,
        examCode: code,
        accessMode: 'PUBLIC',
        linkActive: true,
        examFormat: 'ESSAY',
        essayPrompt:
          'Cho hàm số $y = x^3 - 3x^2 + 2$.\na) Tìm các khoảng đơn điệu và cực trị của hàm số.\nb) Tìm giá trị lớn nhất, giá trị nhỏ nhất của hàm số trên đoạn $[-1; 3]$.',
        essaySampleAnswer:
          'a) Tập xác định D = R. y\' = 3x^2 - 6x = 0 <=> x = 0 hoặc x = 2. Hàm số đạt CĐ tại x=0 (y=2), CT tại x=2 (y=-2).\nb) Tính f(-1)=-2, f(0)=2, f(2)=-2, f(3)=2. Vậy max = 2, min = -2.',
        essayMaxScore: 10,
        essayRubric: [
          {
            id: 'c1',
            title: 'Tính đạo hàm và tìm nghiệm y\' = 0',
            maxPoints: 3,
            description: 'Tính đúng y\' = 3x^2 - 6x và giải đúng x = 0, x = 2',
          },
          {
            id: 'c2',
            title: 'Lập bảng biến thiên & kết luận cực trị',
            maxPoints: 4,
            description: 'Xác định đúng khoảng đồng biến, nghịch biến và điểm cực đại, cực tiểu',
          },
          {
            id: 'c3',
            title: 'Tìm GTLN, GTNN trên đoạn [-1; 3]',
            maxPoints: 3,
            description: 'Tính đủ giá trị tại biên và điểm tới hạn, kết luận max=2, min=-2',
          },
        ],
        duration: 45,
        totalQuestions: 1,
        openAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        closeAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      })
      .returning();

    if (student) {
      await db.insert(essaySubmissions).values({
        examId: essayExam.id,
        studentId: student.id,
        pageImages: ['/uploads/essays/demo-essay-page1.png'],
        ocrText:
          'a) Tập xác định D = R.\nĐạo hàm y\' = 3x^2 - 6x.\ny\' = 0 <=> x = 0 hoặc x = 2.\nHàm số đạt cực đại tại x = 0 (y = 2), cực tiểu tại x = 2 (y = -2).\nb) Trên [-1; 3]: f(-1) = -2, f(0) = 2, f(2) = -2, f(3) = 2. Suy ra Max = 2, Min = -2.',
        status: 'PENDING_REVIEW',
      });
    }
  }

  // 5. Module I: Structured Course with Sequential Lock
  const [courseCount] = await db.select({ value: count() }).from(courses);
  if ((courseCount?.value ?? 0) === 0) {
    const [existingQuiz] = await db
      .select({ id: exams.id })
      .from(exams)
      .where(eq(exams.examFormat, 'QUIZ'))
      .limit(1);

    const [course] = await db
      .insert(courses)
      .values({
        title: 'Chuyên đề Toán 12 — Ôn thi THPT Quốc Gia',
        description:
          'Lộ trình học tập tuần tự từ lý thuyết cốt lõi, luyện tập tương tác đến kiểm tra đánh giá năng lực.',
        subjectId: mathSub.id,
        teacherId: teacher.id,
        classId: class12A1?.id ?? null,
        sequentialLock: true,
      })
      .returning();

    const [topic1, topic2] = await db
      .insert(topics)
      .values([
        { courseId: course.id, title: 'Chương 1: Ứng dụng đạo hàm khảo sát hàm số', order: 0 },
        { courseId: course.id, title: 'Chương 2: Nguyên hàm, Tích phân & Đánh giá', order: 1 },
      ])
      .returning();

    await db.insert(lessons).values([
      {
        topicId: topic1.id,
        title: 'Bài 1: Tính đơn điệu và cực trị của hàm số',
        type: 'THEORY',
        contentText:
          '1. Định lý về tính đơn điệu:\nNếu f\'(x) > 0 trên khoảng K thì hàm số đồng biến trên K.\nNếu f\'(x) < 0 trên khoảng K thì hàm số nghịch biến trên K.\n\n2. Quy tắc tìm cực trị:\nBước 1: Tìm tập xác định và tính f\'(x).\nBước 2: Giải phương trình f\'(x) = 0 và tìm các điểm không xác định đạo hàm.\nBước 3: Lập bảng biến thiên xét dấu đổi chiều của f\'(x).',
        order: 0,
      },
      {
        topicId: topic1.id,
        title: 'Bài 2: Thực hành bài tập trắc nghiệm tương tác',
        type: 'PRACTICE',
        contentText: 'Áp dụng bảng xét dấu đạo hàm để hoàn thành bộ câu hỏi luyện tập theo bước.',
        examId: existingQuiz?.id ?? null,
        order: 1,
      },
      {
        topicId: topic2.id,
        title: 'Bài 3: Phương pháp đổi biến và tích phân từng phần',
        type: 'THEORY',
        contentText:
          'Công thức tích phân từng phần: ∫ u dv = u·v - ∫ v du.\nThứ tự ưu tiên đặt u: Nhất lô (log) - Nhì đa (đa thức) - Tam lượng (lượng giác) - Tứ mũ (e^x).',
        order: 0,
      },
      {
        topicId: topic2.id,
        title: 'Bài 4: Đề kiểm tra tổng hợp Chương 1 & 2',
        type: 'EXAM',
        contentText: 'Hoàn thành bài kiểm tra tổng hợp để mở khóa chứng nhận chuyên đề.',
        examId: existingQuiz?.id ?? null,
        order: 1,
      },
    ]);
  }

  // 6. Module L: School / Organization Package with ORG_ADMIN + pending approval exam
  const [orgCount] = await db.select({ value: count() }).from(organizations);
  if ((orgCount?.value ?? 0) === 0) {
    const [org] = await db
      .insert(organizations)
      .values({
        name: 'Trường THPT Chuyên OnThi247',
        code: 'THPT247',
      })
      .returning();

    await db
      .insert(organizationMembers)
      .values([
        {
          orgId: org.id,
          userId: teacher.id,
          orgRole: 'ORG_ADMIN',
          department: 'Tổ Toán - Tin',
        },
        ...(student
          ? [
              {
                orgId: org.id,
                userId: student.id,
                orgRole: 'STUDENT',
                gradeLevel: '12A1',
              },
            ]
          : []),
      ])
      .onConflictDoNothing();

    const [firstExam] = await db.select().from(exams).limit(1);
    if (firstExam) {
      await db
        .update(exams)
        .set({
          organizationId: org.id,
          approvalStatus: 'PENDING_APPROVAL',
          targetClassIds: class12A1 ? [class12A1.id] : null,
        })
        .where(eq(exams.id, firstExam.id));
    }
  }
}

async function runSeed(): Promise<void> {
  const existingSubjects = await db.select({ value: count() }).from(subjects);
  if ((existingSubjects[0]?.value ?? 0) > 0) {
    await backfillExamShareAndNewQuestionTypes();
    return;
  }

  // 1. Seed Subjects
  const subjectRows = await db
    .insert(subjects)
    .values([
      { name: 'Toán học', code: 'TOAN' },
      { name: 'Vật lý', code: 'VATLY' },
      { name: 'Hóa học', code: 'HOA' },
      { name: 'Tiếng Anh', code: 'ANH' },
      { name: 'Sinh học', code: 'SINH' },
      { name: 'Ngữ văn', code: 'VAN' },
    ])
    .returning();

  const subjectByCode = new Map(subjectRows.map((s) => [s.code, s.id]));
  const mathId = subjectByCode.get('TOAN')!;
  const physId = subjectByCode.get('VATLY')!;
  const chemId = subjectByCode.get('HOA')!;
  const engId = subjectByCode.get('ANH')!;

  // 2. Seed Demo Teacher & Student Accounts (non-admin accounts)
  const [teacher] = await db
    .insert(users)
    .values({
      uid: 'local:demo-teacher-onthi247',
      name: 'ThS. Nguyễn Minh Khoa',
      email: 'giaovien@onthi247.vn',
      passwordHash: hashPassword('OnThi247@2026'),
      role: 'TEACHER',
    })
    .onConflictDoNothing()
    .returning();

  const teacherUser =
    teacher ??
    (await db.select().from(users).where(eq(users.email, 'giaovien@onthi247.vn')).limit(1))[0];

  const [student1] = await db
    .insert(users)
    .values({
      uid: 'local:demo-student-onthi247',
      name: 'Trần Bảo Ngọc',
      email: 'hocsinh@onthi247.vn',
      passwordHash: hashPassword('OnThi247@2026'),
      role: 'STUDENT',
    })
    .onConflictDoNothing()
    .returning();

  const studentUser1 =
    student1 ??
    (await db.select().from(users).where(eq(users.email, 'hocsinh@onthi247.vn')).limit(1))[0];

  const extraStudents = await db
    .insert(users)
    .values([
      {
        uid: 'local:demo-student-2',
        name: 'Lê Hoàng Nam',
        email: 'hoangnam@onthi247.vn',
        passwordHash: hashPassword('OnThi247@2026'),
        role: 'STUDENT',
      },
      {
        uid: 'local:demo-student-3',
        name: 'Phạm Khánh Linh',
        email: 'khanhlinh@onthi247.vn',
        passwordHash: hashPassword('OnThi247@2026'),
        role: 'STUDENT',
      },
      {
        uid: 'local:demo-student-4',
        name: 'Vũ Đức Anh',
        email: 'ducanh@onthi247.vn',
        passwordHash: hashPassword('OnThi247@2026'),
        role: 'STUDENT',
      },
    ])
    .onConflictDoNothing()
    .returning();

  // 3. Seed Classes
  const [class12A1, class11B2] = await db
    .insert(classes)
    .values([
      {
        name: '12A1 — Ôn thi THPT Quốc Gia',
        description: 'Lớp luyện đề chuyên sâu môn Toán học và Vật lý theo cấu trúc đề minh họa.',
        code: 'ONTHI12A1',
        teacherId: teacherUser.id,
      },
      {
        name: '11B2 — Tiếng Anh B2/IELTS',
        description: 'Lớp luyện ngữ pháp, từ vựng học thuật và đọc hiểu tiếng Anh.',
        code: 'ENG11B2',
        teacherId: teacherUser.id,
      },
    ])
    .returning();

  await db
    .insert(classMembers)
    .values([
      { classId: class12A1.id, userId: studentUser1.id },
      ...extraStudents.map((st) => ({ classId: class12A1.id, userId: st.id })),
    ])
    .onConflictDoNothing();

  // 4. Seed Questions + Options
  const questionSeeds = [
    {
      subjectId: mathId,
      content: 'Tính giá trị tích phân xác định $I = \\int_0^1 (3x^2 + 2x)\\,dx$.',
      type: 'SINGLE_CHOICE',
      difficulty: 'EASY',
      chapter: 'Nguyên hàm - Tích phân',
      explanation: 'Ta có $\\int_0^1 (3x^2 + 2x)\\,dx = \\left.(x^3 + x^2)\\right|_0^1 = 1 + 1 = 2$.',
      options: [
        { content: '$I = 2$', isCorrect: true },
        { content: '$I = 3$', isCorrect: false },
        { content: '$I = 1$', isCorrect: false },
        { content: '$I = 5$', isCorrect: false },
      ],
    },
    {
      subjectId: mathId,
      content: 'Cho hàm số $y = x^3 - 3x + 2$. Điểm cực đại của đồ thị hàm số có hoành độ bằng bao nhiêu?',
      type: 'SINGLE_CHOICE',
      difficulty: 'EASY',
      chapter: 'Ứng dụng đạo hàm',
      explanation: "$y' = 3x^2 - 3 = 0 \\Leftrightarrow x = \\pm 1$. Xét dấu $y'$ đổi dấu từ dương sang âm qua $x = -1$, nên $x_{CĐ} = -1$.",
      options: [
        { content: '$x = -1$', isCorrect: true },
        { content: '$x = 1$', isCorrect: false },
        { content: '$x = 0$', isCorrect: false },
        { content: '$x = 2$', isCorrect: false },
      ],
    },
    {
      subjectId: mathId,
      content: 'Chọn các khẳng định đúng về hàm số $f(x) = \\ln(x)$ trên khoảng $(0; +\\infty)$:',
      type: 'MULTI_CHOICE',
      difficulty: 'MEDIUM',
      chapter: 'Hàm số mũ & Logarit',
      explanation: 'Đạo hàm của $\\ln(x)$ là $\\frac{1}{x} > 0$ trên $(0; +\\infty)$ nên hàm số đồng biến và đi qua điểm $(1; 0)$.',
      options: [
        { content: 'Hàm số đồng biến trên $(0; +\\infty)$', isCorrect: true },
        { content: 'Đồ thị đi qua điểm $(1; 0)$', isCorrect: true },
        { content: 'Hàm số đạt cực tiểu tại $x = 1$', isCorrect: false },
        { content: 'Tập giá trị là $(0; +\\infty)$', isCorrect: false },
      ],
    },
    {
      subjectId: mathId,
      content: 'Nghiệm của phương trình $2^{x-1} = 8$ là $x = 4$. Khẳng định trên đúng hay sai?',
      type: 'TRUE_FALSE',
      difficulty: 'EASY',
      chapter: 'Hàm số mũ & Logarit',
      explanation: '$2^{x-1} = 2^3 \\Rightarrow x - 1 = 3 \\Rightarrow x = 4$. Khẳng định Đúng.',
      options: [
        { content: 'Đúng', isCorrect: true },
        { content: 'Sai', isCorrect: false },
      ],
    },
    {
      subjectId: mathId,
      content: 'Cho cấp số cộng $(u_n)$ có $u_1 = 2$ và công sai $d = 3$. Giá trị của $u_5$ là bao nhiêu? (Nhập số nguyên)',
      type: 'FILL_BLANK',
      difficulty: 'MEDIUM',
      chapter: 'Dãy số - Cấp số',
      explanation: '$u_5 = u_1 + 4d = 2 + 4 \\times 3 = 14$.',
      options: [{ content: '14', isCorrect: true }],
    },
    {
      subjectId: mathId,
      content: 'Trong không gian $Oxyz$, mặt phẳng $(P): 2x - y + 3z - 5 = 0$ có một vectơ pháp tuyến là:',
      type: 'SINGLE_CHOICE',
      difficulty: 'MEDIUM',
      chapter: 'Hình học không gian Oxyz',
      explanation: 'Vectơ pháp tuyến của $(P): Ax + By + Cz + D = 0$ là $\\vec{n} = (A; B; C) = (2; -1; 3)$.',
      options: [
        { content: '$\\vec{n} = (2; -1; 3)$', isCorrect: true },
        { content: '$\\vec{n} = (2; 1; 3)$', isCorrect: false },
        { content: '$\\vec{n} = (-2; 1; 3)$', isCorrect: false },
        { content: '$\\vec{n} = (2; -1; -5)$', isCorrect: false },
      ],
    },
    {
      subjectId: mathId,
      content: 'Tính mô-đun của số phức $z = 3 - 4i$.',
      type: 'SINGLE_CHOICE',
      difficulty: 'EASY',
      chapter: 'Số phức',
      explanation: '$|z| = \\sqrt{3^2 + (-4)^2} = \\sqrt{9 + 16} = 5$.',
      options: [
        { content: '$5$', isCorrect: true },
        { content: '$7$', isCorrect: false },
        { content: '$\\sqrt{7}$', isCorrect: false },
        { content: '$25$', isCorrect: false },
      ],
    },
    {
      subjectId: mathId,
      content: 'Có bao nhiêu giá trị nguyên của tham số $m \\in [-5; 5]$ để hàm số $y = x^3 + mx^2 + 3x + 1$ đồng biến trên $\\mathbb{R}$?',
      type: 'SINGLE_CHOICE',
      difficulty: 'HARD',
      chapter: 'Ứng dụng đạo hàm',
      explanation: "$y' = 3x^2 + 2mx + 3 \\ge 0\\,\\forall x \\Leftrightarrow \\Delta' = m^2 - 9 \\le 0 \\Leftrightarrow -3 \\le m \\le 3$, có 7 giá trị nguyên.",
      options: [
        { content: '7', isCorrect: true },
        { content: '6', isCorrect: false },
        { content: '5', isCorrect: false },
        { content: '9', isCorrect: false },
      ],
    },
    {
      subjectId: physId,
      content:
        'Quan sát sơ đồ mặt phẳng nghiêng góc $\\alpha$ với ròng rọc không ma sát như hình vẽ. Thành phần trọng lực kéo vật khối lượng $m$ trượt xuống dọc theo mặt phẳng nghiêng là:',
      imageUrl: '/src/assets/images/diagram_physics_mechanics_1797483100358.jpg',
      type: 'SINGLE_CHOICE',
      difficulty: 'MEDIUM',
      chapter: 'Động lực học chất điểm',
      explanation: 'Chiếu vectơ trọng lực $\\vec{F}_g = m\\vec{g}$ lên phương song song mặt phẳng nghiêng thu được $F_{//} = mg\\sin(\\alpha)$.',
      options: [
        { content: '$mg\\sin(\\alpha)$', isCorrect: true },
        { content: '$mg\\cos(\\alpha)$', isCorrect: false },
        { content: '$mg\\tan(\\alpha)$', isCorrect: false },
        { content: '$m_2 g$', isCorrect: false },
      ],
    },
    {
      subjectId: physId,
      content: 'Một vật dao động điều hòa với phương trình $x = 4\\cos(2\\pi t + \\frac{\\pi}{3})$ (cm). Chu kì dao động của vật là:',
      type: 'SINGLE_CHOICE',
      difficulty: 'EASY',
      chapter: 'Dao động cơ',
      explanation: 'Ta có $\\omega = 2\\pi$ rad/s $\\Rightarrow T = \\frac{2\\pi}{\\omega} = 1$ s.',
      options: [
        { content: '$1\\text{ s}$', isCorrect: true },
        { content: '$2\\text{ s}$', isCorrect: false },
        { content: '$0.5\\text{ s}$', isCorrect: false },
        { content: '$2\\pi\\text{ s}$', isCorrect: false },
      ],
    },
    {
      subjectId: physId,
      content: 'Chọn các đại lượng được bảo toàn trong va chạm đàn hồi giữa hai vật cô lập:',
      type: 'MULTI_CHOICE',
      difficulty: 'MEDIUM',
      chapter: 'Các định luật bảo toàn',
      explanation: 'Trong va chạm đàn hồi của hệ cô lập, cả động lượng và động năng toàn phần đều được bảo toàn.',
      options: [
        { content: 'Động lượng của hệ', isCorrect: true },
        { content: 'Động năng toàn phần', isCorrect: true },
        { content: 'Vận tốc riêng của từng vật', isCorrect: false },
        { content: 'Gia tốc tức thời', isCorrect: false },
      ],
    },
    {
      subjectId: physId,
      content: 'Sóng âm không truyền được trong môi trường chân không. Khẳng định này đúng hay sai?',
      type: 'TRUE_FALSE',
      difficulty: 'EASY',
      chapter: 'Sóng cơ và sóng âm',
      explanation: 'Sóng âm là sóng cơ học, cần môi trường vật chất đàn hồi (rắn, lỏng, khí) để lan truyền.',
      options: [
        { content: 'Đúng', isCorrect: true },
        { content: 'Sai', isCorrect: false },
      ],
    },
    {
      subjectId: physId,
      content: 'Một con lắc lò xo có độ cứng $k = 100\\text{ N/m}$, vật nặng $m = 0.25\\text{ kg}$. Tần số góc $\\omega$ bằng bao nhiêu rad/s? (Nhập số)',
      type: 'FILL_BLANK',
      difficulty: 'MEDIUM',
      chapter: 'Dao động cơ',
      explanation: '$\\omega = \\sqrt{\\frac{k}{m}} = \\sqrt{\\frac{100}{0.25}} = \\sqrt{400} = 20$ rad/s.',
      options: [{ content: '20', isCorrect: true }],
    },
    {
      subjectId: chemId,
      content: 'Kim loại nào sau đây phản ứng mãnh liệt với nước ở nhiệt độ thường tạo thành dung dịch kiềm và khí $H_2$?',
      type: 'SINGLE_CHOICE',
      difficulty: 'EASY',
      chapter: 'Kim loại kiềm',
      explanation: 'Natri ($Na$) là kim loại kiềm phản ứng nhanh với nước: $2Na + 2H_2O \\rightarrow 2NaOH + H_2\\uparrow$.',
      options: [
        { content: '$Na$', isCorrect: true },
        { content: '$Cu$', isCorrect: false },
        { content: '$Ag$', isCorrect: false },
        { content: '$Fe$', isCorrect: false },
      ],
    },
    {
      subjectId: chemId,
      content: 'Công thức phân tử của axit axetic là:',
      type: 'SINGLE_CHOICE',
      difficulty: 'EASY',
      chapter: 'Este - Axit cacboxylic',
      explanation: 'Axit axetic có công thức cấu tạo thu gọn $CH_3COOH$, tức $C_2H_4O_2$.',
      options: [
        { content: '$CH_3COOH$', isCorrect: true },
        { content: '$HCOOH$', isCorrect: false },
        { content: '$C_2H_5OH$', isCorrect: false },
        { content: '$CH_3COOCH_3$', isCorrect: false },
      ],
    },
    {
      subjectId: engId,
      content: 'By the time we arrived at the station, the train ___ already.',
      type: 'SINGLE_CHOICE',
      difficulty: 'MEDIUM',
      chapter: 'Verb Tenses',
      explanation: 'Hành động xảy ra trước một hành động khác trong quá khứ dùng thì Quá khứ hoàn thành (had + V3/ed).',
      options: [
        { content: 'had left', isCorrect: true },
        { content: 'has left', isCorrect: false },
        { content: 'leaves', isCorrect: false },
        { content: 'was leaving', isCorrect: false },
      ],
    },
    {
      subjectId: engId,
      content: 'If I ___ harder last semester, I would have passed the scholarship exam.',
      type: 'SINGLE_CHOICE',
      difficulty: 'MEDIUM',
      chapter: 'Conditional Sentences',
      explanation: 'Câu điều kiện loại 3 diễn tả giả thiết trái với quá khứ: If + S + had + V3/ed, S + would have + V3/ed.',
      options: [
        { content: 'had studied', isCorrect: true },
        { content: 'studied', isCorrect: false },
        { content: 'study', isCorrect: false },
        { content: 'would study', isCorrect: false },
      ],
    },
    {
      subjectId: engId,
      content: 'Điền từ thích hợp vào chỗ trống: "The committee decided to put ___ the meeting until next Monday."',
      type: 'FILL_BLANK',
      difficulty: 'MEDIUM',
      chapter: 'Phrasal Verbs',
      explanation: '"Put off" mang nghĩa trì hoãn (postpone).',
      options: [{ content: 'off', isCorrect: true }],
    },
  ];

  const insertedQuestions: { id: number; subjectId: number; optionIds: number[]; correctIds: number[] }[] = [];

  for (const item of questionSeeds) {
    const [qRow] = await db
      .insert(questions)
      .values({
        subjectId: item.subjectId,
        content: item.content,
        imageUrl: item.imageUrl ?? null,
        type: item.type,
        difficulty: item.difficulty,
        chapter: item.chapter,
        explanation: item.explanation,
        createdBy: teacherUser.id,
      })
      .returning();

    const optRows = await db
      .insert(options)
      .values(
        item.options.map((opt, idx) => ({
          questionId: qRow.id,
          content: opt.content,
          isCorrect: opt.isCorrect,
          order: idx,
        })),
      )
      .returning();

    insertedQuestions.push({
      id: qRow.id,
      subjectId: item.subjectId,
      optionIds: optRows.map((o) => o.id),
      correctIds: optRows.filter((o) => o.isCorrect).map((o) => o.id),
    });
  }

  const mathQs = insertedQuestions.filter((q) => q.subjectId === mathId);
  const physQs = insertedQuestions.filter((q) => q.subjectId === physId);
  const engQs = insertedQuestions.filter((q) => q.subjectId === engId);

  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const twoDaysLater = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
  const tenDaysLater = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);
  const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);

  // Exam 1: Open Math exam (IMMEDIATE)
  const [exam1] = await db
    .insert(exams)
    .values({
      title: 'Đề thi thử THPT Quốc Gia — Toán học (Đề số 01)',
      description: 'Đề ôn tập tổng hợp Giải tích và Hình học Oxyz bám sát cấu trúc đề minh họa.',
      subjectId: mathId,
      teacherId: teacherUser.id,
      classId: class12A1.id,
      duration: 45,
      totalQuestions: mathQs.length,
      shuffleQuestions: true,
      shuffleOptions: true,
      showResultMode: 'IMMEDIATE',
      showLeaderboard: true,
      maxAttempts: 3,
      openAt: oneDayAgo,
      closeAt: sevenDaysLater,
    })
    .returning();

  await db.insert(examQuestions).values(
    mathQs.map((q, idx) => ({
      examId: exam1.id,
      questionId: q.id,
      order: idx,
      points: 1,
    })),
  );

  // Exam 2: Open Physics exam (AFTER_CLOSE)
  const [exam2] = await db
    .insert(exams)
    .values({
      title: 'Kiểm tra giữa kỳ Vật lý — Cơ học & Dao động',
      description: 'Đề kiểm tra kiến thức Động lực học và Dao động điều hòa. Đáp án mở sau khi đóng đề.',
      subjectId: physId,
      teacherId: teacherUser.id,
      classId: class12A1.id,
      duration: 30,
      totalQuestions: physQs.length,
      shuffleQuestions: false,
      shuffleOptions: true,
      showResultMode: 'AFTER_CLOSE',
      showLeaderboard: true,
      maxAttempts: 2,
      openAt: oneDayAgo,
      closeAt: sevenDaysLater,
    })
    .returning();

  await db.insert(examQuestions).values(
    physQs.map((q, idx) => ({
      examId: exam2.id,
      questionId: q.id,
      order: idx,
      points: 1,
    })),
  );

  // Exam 3: Closed Math exam with rich historical submissions for Teacher Report showcase
  const [exam3] = await db
    .insert(exams)
    .values({
      title: 'Khảo sát chất lượng Toán 12 — Tuần 10',
      description: 'Bài khảo sát đã đóng với thống kê phổ điểm và phân tích câu sai nhiều nhất.',
      subjectId: mathId,
      teacherId: teacherUser.id,
      classId: class12A1.id,
      duration: 25,
      totalQuestions: 5,
      shuffleQuestions: false,
      shuffleOptions: false,
      showResultMode: 'IMMEDIATE',
      showLeaderboard: true,
      maxAttempts: 1,
      openAt: fiveDaysAgo,
      closeAt: twoHoursAgo,
    })
    .returning();

  const exam3Qs = mathQs.slice(0, 5);
  await db.insert(examQuestions).values(
    exam3Qs.map((q, idx) => ({
      examId: exam3.id,
      questionId: q.id,
      order: idx,
      points: 1,
    })),
  );

  // Exam 4: Upcoming English exam
  const [exam4] = await db
    .insert(exams)
    .values({
      title: 'Kiểm tra định kỳ Tiếng Anh — Ngữ pháp & Cụm động từ',
      description: 'Bài kiểm tra sắp mở cho lớp 11B2.',
      subjectId: engId,
      teacherId: teacherUser.id,
      classId: class11B2.id,
      duration: 20,
      totalQuestions: engQs.length,
      shuffleQuestions: true,
      shuffleOptions: true,
      showResultMode: 'IMMEDIATE',
      showLeaderboard: true,
      maxAttempts: 2,
      openAt: twoDaysLater,
      closeAt: tenDaysLater,
    })
    .returning();

  await db.insert(examQuestions).values(
    engQs.map((q, idx) => ({
      examId: exam4.id,
      questionId: q.id,
      order: idx,
      points: 1,
    })),
  );

  // Historical submissions on Exam 3 + 1 sample submission on Exam 1
  const allDemoStudents = [studentUser1, ...extraStudents];
  const sampleScores = [
    { correct: 5, score: 10, tabSwitch: 0 },
    { correct: 4, score: 8, tabSwitch: 1 },
    { correct: 3, score: 6, tabSwitch: 2 },
    { correct: 2, score: 4, tabSwitch: 0 },
  ];

  for (let i = 0; i < allDemoStudents.length; i++) {
    const st = allDemoStudents[i];
    const stats = sampleScores[i] ?? { correct: 3, score: 6, tabSwitch: 0 };
    const answersMap: Record<string, string[]> = {};
    exam3Qs.forEach((q, qIdx) => {
      if (qIdx < stats.correct) {
        answersMap[String(q.id)] =
          qIdx === 4 ? ['14'] : q.correctIds.map((id) => String(id));
      } else {
        const wrongId = q.optionIds.find((id) => !q.correctIds.includes(id));
        answersMap[String(q.id)] =
          qIdx === 4 ? ['10'] : wrongId ? [String(wrongId)] : [];
      }
    });

    await db.insert(submissions).values({
      examId: exam3.id,
      studentId: st.id,
      answers: answersMap,
      flagged: [],
      questionOrder: exam3Qs.map((q) => q.id),
      score: stats.score,
      maxScore: 10,
      correctCount: stats.correct,
      totalCount: exam3Qs.length,
      startedAt: new Date(twoHoursAgo.getTime() - 25 * 60 * 1000),
      submittedAt: new Date(twoHoursAgo.getTime() - (10 - i * 2) * 60 * 1000),
      tabSwitchCount: stats.tabSwitch,
      status: 'SUBMITTED',
    });
  }

  await db.insert(activityLogs).values([
    {
      userId: teacherUser.id,
      userEmail: teacherUser.email,
      action: 'SEED_PLATFORM',
      detail: 'Khởi tạo dữ liệu mẫu hệ thống OnThi247 với 4 đề thi và 18 câu hỏi.',
    },
  ]);

  await backfillExamShareAndNewQuestionTypes();
}
