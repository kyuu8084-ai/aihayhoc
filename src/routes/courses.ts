import { Router } from 'express';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  classes,
  classMembers,
  courses,
  exams,
  lessonProgress,
  lessons,
  subjects,
  topics,
  users,
} from '../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';

const router = Router();

const courseSchema = z.object({
  title: z.string().trim().min(3, 'Tên khóa học tối thiểu 3 ký tự').max(200),
  description: z.string().trim().max(1000).optional().nullable(),
  subjectId: z.coerce.number().int().positive(),
  classId: z.coerce.number().int().positive().optional().nullable(),
  sequentialLock: z.boolean().default(true),
  topics: z
    .array(
      z.object({
        title: z.string().trim().min(1, 'Tên chuyên đề không được trống').max(200),
        lessons: z
          .array(
            z.object({
              title: z.string().trim().min(1, 'Tên bài học không được trống').max(200),
              type: z.enum(['THEORY', 'PRACTICE', 'EXAM', 'INTERACTIVE']).default('THEORY'),
              contentText: z.string().trim().max(10000).optional().nullable(),
              contentUrl: z.string().trim().max(500).optional().nullable(),
              examId: z.coerce.number().int().positive().optional().nullable(),
            }),
          )
          .min(1, 'Mỗi chuyên đề cần ít nhất 1 bài học'),
      }),
    )
    .min(1, 'Khóa học cần ít nhất 1 chuyên đề'),
});

router.get('/courses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    let whereClause;

    if (user.role === 'TEACHER') {
      whereClause = eq(courses.teacherId, user.id);
    } else if (user.role === 'STUDENT') {
      const joined = await db
        .select({ classId: classMembers.classId })
        .from(classMembers)
        .where(eq(classMembers.userId, user.id));
      const classIds = joined.map((j) => j.classId);
      whereClause =
        classIds.length > 0
          ? or(isNull(courses.classId), inArray(courses.classId, classIds))
          : isNull(courses.classId);
    }

    const courseRows = await db
      .select({
        id: courses.id,
        title: courses.title,
        description: courses.description,
        subjectId: courses.subjectId,
        subjectName: subjects.name,
        teacherId: courses.teacherId,
        teacherName: users.name,
        classId: courses.classId,
        className: classes.name,
        sequentialLock: courses.sequentialLock,
        createdAt: courses.createdAt,
      })
      .from(courses)
      .innerJoin(subjects, eq(courses.subjectId, subjects.id))
      .innerJoin(users, eq(courses.teacherId, users.id))
      .leftJoin(classes, eq(courses.classId, classes.id))
      .where(whereClause)
      .orderBy(desc(courses.id));

    const courseIds = courseRows.map((c) => c.id);
    const topicRows = courseIds.length
      ? await db
          .select()
          .from(topics)
          .where(inArray(topics.courseId, courseIds))
          .orderBy(topics.order, topics.id)
      : [];
    const topicIds = topicRows.map((t) => t.id);
    const lessonRows = topicIds.length
      ? await db
          .select()
          .from(lessons)
          .where(inArray(lessons.topicId, topicIds))
          .orderBy(lessons.order, lessons.id)
      : [];

    const lessonIds = lessonRows.map((l) => l.id);
    const progressRows =
      user.role === 'STUDENT' && lessonIds.length > 0
        ? await db
            .select()
            .from(lessonProgress)
            .where(
              and(
                inArray(lessonProgress.lessonId, lessonIds),
                eq(lessonProgress.studentId, user.id),
              ),
            )
        : [];
    const completedSet = new Set(
      progressRows.filter((p) => p.status === 'COMPLETED').map((p) => p.lessonId),
    );

    const topicsByCourse = new Map<number, typeof topicRows>();
    for (const t of topicRows) {
      const list = topicsByCourse.get(t.courseId) ?? [];
      list.push(t);
      topicsByCourse.set(t.courseId, list);
    }
    const lessonsByTopic = new Map<number, typeof lessonRows>();
    for (const l of lessonRows) {
      const list = lessonsByTopic.get(l.topicId) ?? [];
      list.push(l);
      lessonsByTopic.set(l.topicId, list);
    }

    res.json({
      courses: courseRows.map((c) => {
        const cTopics = topicsByCourse.get(c.id) ?? [];
        const cLessons = cTopics.flatMap((t) => lessonsByTopic.get(t.id) ?? []);
        const completedCount = cLessons.filter((l) => completedSet.has(l.id)).length;
        const progressPercent =
          cLessons.length > 0 ? Math.round((completedCount / cLessons.length) * 100) : 0;
        return {
          ...c,
          topicCount: cTopics.length,
          lessonCount: cLessons.length,
          completedLessons: completedCount,
          progressPercent,
        };
      }),
    });
  } catch (error) {
    console.error('List courses error:', error);
    res.status(500).json({ error: 'Không thể tải danh sách khóa học.' });
  }
});

router.get('/courses/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const courseId = Number(req.params['id']);
    if (!Number.isFinite(courseId)) {
      res.status(400).json({ error: 'ID khóa học không hợp lệ.' });
      return;
    }

    const [course] = await db
      .select({
        id: courses.id,
        title: courses.title,
        description: courses.description,
        subjectId: courses.subjectId,
        subjectName: subjects.name,
        teacherId: courses.teacherId,
        teacherName: users.name,
        classId: courses.classId,
        className: classes.name,
        sequentialLock: courses.sequentialLock,
        createdAt: courses.createdAt,
      })
      .from(courses)
      .innerJoin(subjects, eq(courses.subjectId, subjects.id))
      .innerJoin(users, eq(courses.teacherId, users.id))
      .leftJoin(classes, eq(courses.classId, classes.id))
      .where(eq(courses.id, courseId))
      .limit(1);

    if (!course) {
      res.status(404).json({ error: 'Không tìm thấy khóa học.' });
      return;
    }

    const topicRows = await db
      .select()
      .from(topics)
      .where(eq(topics.courseId, courseId))
      .orderBy(topics.order, topics.id);
    const topicIds = topicRows.map((t) => t.id);

    const lessonRows = topicIds.length
      ? await db
          .select({
            id: lessons.id,
            topicId: lessons.topicId,
            title: lessons.title,
            type: lessons.type,
            contentText: lessons.contentText,
            contentUrl: lessons.contentUrl,
            examId: lessons.examId,
            examTitle: exams.title,
            examMode: exams.examMode,
            order: lessons.order,
          })
          .from(lessons)
          .leftJoin(exams, eq(lessons.examId, exams.id))
          .where(inArray(lessons.topicId, topicIds))
          .orderBy(lessons.order, lessons.id)
      : [];

    const lessonIds = lessonRows.map((l) => l.id);
    const progressRows = lessonIds.length
      ? await db
          .select()
          .from(lessonProgress)
          .where(
            and(
              inArray(lessonProgress.lessonId, lessonIds),
              eq(lessonProgress.studentId, req.currentUser!.id),
            ),
          )
      : [];
    const progressMap = new Map(progressRows.map((p) => [p.lessonId, p]));

    const lessonsByTopic = new Map<number, typeof lessonRows>();
    for (const l of lessonRows) {
      const arr = lessonsByTopic.get(l.topicId) ?? [];
      arr.push(l);
      lessonsByTopic.set(l.topicId, arr);
    }

    // Sequential lock computation across flattened ordered lessons
    let prevCompleted = true;
    let totalLessons = 0;
    let completedCount = 0;

    const tree = topicRows.map((topic) => {
      const tLessons = (lessonsByTopic.get(topic.id) ?? []).map((lesson) => {
        totalLessons += 1;
        const prog = progressMap.get(lesson.id);
        const status = prog?.status ?? 'NOT_STARTED';
        if (status === 'COMPLETED') completedCount += 1;
        const locked =
          course.sequentialLock &&
          req.currentUser!.role === 'STUDENT' &&
          !prevCompleted &&
          status === 'NOT_STARTED';
        prevCompleted = status === 'COMPLETED';
        return {
          ...lesson,
          status,
          completedAt: prog?.completedAt ?? null,
          locked,
        };
      });
      return {
        ...topic,
        lessons: tLessons,
      };
    });

    res.json({
      course: {
        ...course,
        totalLessons,
        completedLessons: completedCount,
        progressPercent: totalLessons > 0 ? Math.round((completedCount / totalLessons) * 100) : 0,
      },
      topics: tree,
    });
  } catch (error) {
    console.error('Get course detail error:', error);
    res.status(500).json({ error: 'Không thể tải nội dung khóa học.' });
  }
});

router.post(
  '/courses',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = courseSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dữ liệu khóa học không hợp lệ.' });
        return;
      }

      const [createdCourse] = await db
        .insert(courses)
        .values({
          title: parsed.data.title,
          description: parsed.data.description ?? null,
          subjectId: parsed.data.subjectId,
          teacherId: req.currentUser!.id,
          classId: parsed.data.classId ?? null,
          sequentialLock: parsed.data.sequentialLock,
        })
        .returning();

      for (let tIdx = 0; tIdx < parsed.data.topics.length; tIdx++) {
        const t = parsed.data.topics[tIdx];
        const [createdTopic] = await db
          .insert(topics)
          .values({
            courseId: createdCourse.id,
            title: t.title,
            order: tIdx,
          })
          .returning();

        await db.insert(lessons).values(
          t.lessons.map((l, lIdx) => ({
            topicId: createdTopic.id,
            title: l.title,
            type: l.type,
            contentText: l.contentText ?? null,
            contentUrl: l.contentUrl ?? null,
            examId: l.examId ?? null,
            order: lIdx,
          })),
        );
      }

      res.status(201).json({ course: createdCourse });
    } catch (error) {
      console.error('Create course error:', error);
      res.status(500).json({ error: 'Không thể tạo khóa học.' });
    }
  },
);

router.delete(
  '/courses/:id',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'ID khóa học không hợp lệ.' });
        return;
      }
      const [course] = await db.select().from(courses).where(eq(courses.id, id)).limit(1);
      if (!course) {
        res.status(404).json({ error: 'Không tìm thấy khóa học.' });
        return;
      }
      if (req.currentUser!.role !== 'ADMIN' && course.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Không có quyền xóa khóa học này.' });
        return;
      }
      await db.delete(courses).where(eq(courses.id, id));
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete course error:', error);
      res.status(500).json({ error: 'Không thể xóa khóa học.' });
    }
  },
);

router.post('/courses/:courseId/lessons/:lessonId/progress', requireAuth, async (req: AuthRequest, res) => {
  try {
    const courseId = Number(req.params['courseId']);
    const lessonId = Number(req.params['lessonId']);
    const status = req.body?.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'COMPLETED';

    if (!Number.isFinite(courseId) || !Number.isFinite(lessonId)) {
      res.status(400).json({ error: 'Tham số không hợp lệ.' });
      return;
    }

    const [course] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
    if (!course) {
      res.status(404).json({ error: 'Không tìm thấy khóa học.' });
      return;
    }

    const topicRows = await db
      .select()
      .from(topics)
      .where(eq(topics.courseId, courseId))
      .orderBy(topics.order, topics.id);
    const topicIds = topicRows.map((t) => t.id);
    const allLessons = topicIds.length
      ? await db
          .select()
          .from(lessons)
          .where(inArray(lessons.topicId, topicIds))
          .orderBy(lessons.order, lessons.id)
      : [];

    const orderedLessons: (typeof lessons.$inferSelect)[] = [];
    for (const t of topicRows) {
      orderedLessons.push(...allLessons.filter((l) => l.topicId === t.id));
    }

    const targetIdx = orderedLessons.findIndex((l) => l.id === lessonId);
    if (targetIdx === -1) {
      res.status(404).json({ error: 'Không tìm thấy bài học trong khóa học.' });
      return;
    }

    if (course.sequentialLock && req.currentUser!.role === 'STUDENT' && targetIdx > 0) {
      const prevLesson = orderedLessons[targetIdx - 1];
      const [prevProg] = await db
        .select()
        .from(lessonProgress)
        .where(
          and(
            eq(lessonProgress.lessonId, prevLesson.id),
            eq(lessonProgress.studentId, req.currentUser!.id),
          ),
        )
        .limit(1);
      if (prevProg?.status !== 'COMPLETED') {
        res.status(403).json({
          error: `Bạn cần hoàn thành bài "${prevLesson.title}" trước khi mở bài học này.`,
        });
        return;
      }
    }

    const [saved] = await db
      .insert(lessonProgress)
      .values({
        lessonId,
        studentId: req.currentUser!.id,
        status,
        completedAt: status === 'COMPLETED' ? new Date() : null,
      })
      .onConflictDoUpdate({
        target: [lessonProgress.lessonId, lessonProgress.studentId],
        set: {
          status,
          completedAt: status === 'COMPLETED' ? new Date() : null,
        },
      })
      .returning();

    res.json({ progress: saved });
  } catch (error) {
    console.error('Update lesson progress error:', error);
    res.status(500).json({ error: 'Không thể cập nhật tiến độ bài học.' });
  }
});

export default router;
