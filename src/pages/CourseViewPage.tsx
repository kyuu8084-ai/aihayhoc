import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Lock,
  PlayCircle,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { MathText } from '../components/MathText';
import { useAuthStore } from '../stores/authStore';

interface CourseSummary {
  id: number;
  title: string;
  description: string | null;
  subjectName: string;
  teacherName: string;
  className: string | null;
  sequentialLock: boolean;
  topicCount: number;
  lessonCount: number;
  completedLessons: number;
  progressPercent: number;
}

interface LessonDetail {
  id: number;
  topicId: number;
  title: string;
  type: 'THEORY' | 'PRACTICE' | 'EXAM' | 'INTERACTIVE';
  contentText: string | null;
  contentUrl: string | null;
  examId: number | null;
  examTitle: string | null;
  examMode: string | null;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  locked: boolean;
}

interface TopicTree {
  id: number;
  title: string;
  lessons: LessonDetail[];
}

interface CourseDetailPayload {
  course: {
    id: number;
    title: string;
    description: string | null;
    subjectName: string;
    teacherName: string;
    className: string | null;
    sequentialLock: boolean;
    totalLessons: number;
    completedLessons: number;
    progressPercent: number;
  };
  topics: TopicTree[];
}

function getYoutubeEmbedUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.hostname.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v) return `https://www.youtube.com/embed/${v}`;
    }
    if (u.hostname === 'youtu.be') {
      const id = u.pathname.replace('/', '');
      if (id) return `https://www.youtube.com/embed/${id}`;
    }
  } catch {
    return null;
  }
  return null;
}

export function CourseViewPage() {
  const { id } = useParams();
  const { user, apiFetch } = useAuthStore();

  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [detail, setDetail] = useState<CourseDetailPayload | null>(null);
  const [activeLessonId, setActiveLessonId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [marking, setMarking] = useState(false);
  const [error, setError] = useState('');

  const loadList = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/courses');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải danh sách khóa học.');
      setCourses(data.courses ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải khóa học.');
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (courseId: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/courses/${courseId}`);
      const data: CourseDetailPayload = await res.json();
      if (!res.ok) throw new Error((data as unknown as { error?: string }).error || 'Không thể tải khóa học.');
      setDetail(data);
      const flat = data.topics.flatMap((t) => t.lessons);
      setActiveLessonId((prev) => {
        if (prev && flat.some((l) => l.id === prev && !l.locked)) return prev;
        return flat.find((l) => !l.locked && l.status !== 'COMPLETED')?.id ?? flat[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải nội dung khóa học.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (id) {
      loadDetail(id);
    } else {
      setDetail(null);
      loadList();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const flatLessons = detail?.topics.flatMap((t) => t.lessons) ?? [];
  const activeLesson = flatLessons.find((l) => l.id === activeLessonId) ?? flatLessons[0] ?? null;

  const handleMarkCompleted = async () => {
    if (!detail || !activeLesson) return;
    setMarking(true);
    setError('');
    try {
      const res = await apiFetch(
        `/api/courses/${detail.course.id}/lessons/${activeLesson.id}/progress`,
        {
          method: 'POST',
          body: JSON.stringify({ status: 'COMPLETED' }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể cập nhật tiến độ.');

      await loadDetail(String(detail.course.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi cập nhật tiến độ.');
    } finally {
      setMarking(false);
    }
  };

  if (!id) {
    return (
      <AppShell
        title="Khóa học & Lộ trình ôn tập"
        breadcrumb="Học tập / Khóa học"
        action={
          user?.role === 'TEACHER' || user?.role === 'ADMIN' ? (
            <Link
              to="/teacher/courses"
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap"
            >
              Quản lý khóa học
            </Link>
          ) : undefined
        }
      >
        <div className="space-y-6">
          {error && (
            <div role="alert" className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2].map((i) => (
                <div key={i} className="h-36 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
              ))}
            </div>
          ) : courses.length === 0 ? (
            <div className="p-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <BookOpen className="w-7 h-7 mx-auto text-slate-400" aria-hidden="true" />
              <p className="text-sm font-semibold">Chưa có khóa học nào được giao</p>
              <p className="text-xs text-slate-500">
                Hãy tham gia lớp học để nhận lộ trình ôn tập từ giáo viên.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {courses.map((c) => (
                <article
                  key={c.id}
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {c.subjectName} · {c.teacherName} · {c.className || 'Công khai'}
                    </p>
                    <h2 className="text-base font-bold">{c.title}</h2>
                    {c.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {c.description}
                      </p>
                    )}

                    <div className="pt-2 space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span>
                          Tiến độ: {c.completedLessons}/{c.lessonCount} bài
                        </span>
                        <span className="font-bold text-blue-700 dark:text-blue-400">
                          {c.progressPercent}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-blue-700 dark:bg-blue-500 transition-all"
                          style={{ width: `${c.progressPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-xs text-slate-500">
                      {c.topicCount} chuyên đề
                    </span>
                    <Link
                      to={`/courses/${c.id}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                    >
                      <span>Vào học</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </AppShell>
    );
  }

  const embedUrl = activeLesson?.contentUrl ? getYoutubeEmbedUrl(activeLesson.contentUrl) : null;

  return (
    <AppShell
      title={detail?.course.title || 'Nội dung khóa học'}
      breadcrumb={detail ? `${detail.course.subjectName} · ${detail.course.progressPercent}% hoàn thành` : 'Khóa học'}
      action={
        <Link
          to="/courses"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:underline"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Tất cả khóa học</span>
        </Link>
      }
    >
      {loading ? (
        <div className="h-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : error && !detail ? (
        <div role="alert" className="p-6 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : detail ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Sidebar Topics & Lessons */}
          <aside className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <div className="space-y-1.5 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-mono">
                <span>Tiến độ khóa học</span>
                <span className="font-bold text-blue-700 dark:text-blue-400">
                  {detail.course.completedLessons}/{detail.course.totalLessons} bài ({detail.course.progressPercent}%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all"
                  style={{ width: `${detail.course.progressPercent}%` }}
                />
              </div>
            </div>

            <div className="space-y-4">
              {detail.topics.map((topic) => (
                <div key={topic.id} className="space-y-1.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {topic.title}
                  </p>
                  <div className="space-y-1">
                    {topic.lessons.map((lesson) => {
                      const isActive = activeLesson?.id === lesson.id;
                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          disabled={lesson.locked}
                          onClick={() => setActiveLessonId(lesson.id)}
                          className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                            lesson.locked
                              ? 'opacity-50 cursor-not-allowed bg-slate-50 dark:bg-slate-800/30 text-slate-400'
                              : isActive
                                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold border border-blue-200 dark:border-blue-800'
                                : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {lesson.locked ? (
                              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : lesson.status === 'COMPLETED' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                            ) : lesson.examId ? (
                              <ClipboardList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <PlayCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span className="truncate">{lesson.title}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </aside>

          {/* Main Lesson Player */}
          <section className="lg:col-span-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            {error && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {!activeLesson ? (
              <p className="text-sm text-slate-500">Chọn một bài học từ danh sách bên trái.</p>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {activeLesson.type === 'THEORY'
                        ? 'Bài giảng lý thuyết'
                        : activeLesson.type === 'PRACTICE'
                          ? 'Bài luyện tập'
                          : activeLesson.type === 'EXAM'
                            ? 'Bài kiểm tra cuối chuyên đề'
                            : 'Hoạt động tương tác'}
                    </p>
                    <h2 className="text-xl font-bold mt-0.5">{activeLesson.title}</h2>
                  </div>

                  <button
                    type="button"
                    disabled={marking || activeLesson.status === 'COMPLETED' || activeLesson.locked}
                    onClick={handleMarkCompleted}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
                      activeLesson.status === 'COMPLETED'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                        : 'bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {activeLesson.status === 'COMPLETED'
                        ? 'Đã hoàn thành'
                        : marking
                          ? 'Đang lưu...'
                          : 'Đánh dấu hoàn thành bài học'}
                    </span>
                  </button>
                </div>

                {activeLesson.contentUrl && (
                  <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
                    {embedUrl ? (
                      <iframe
                        src={embedUrl}
                        title={activeLesson.title}
                        className="w-full aspect-video"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    ) : (
                      <video src={activeLesson.contentUrl} controls className="w-full max-h-[420px]" />
                    )}
                  </div>
                )}

                {activeLesson.contentText && (
                  <div className="prose prose-sm dark:prose-invert max-w-none p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 whitespace-pre-wrap leading-relaxed text-sm">
                    <MathText text={activeLesson.contentText} />
                  </div>
                )}

                {activeLesson.examId && (
                  <div className="p-5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                        Bài kiểm tra / Luyện tập đi kèm
                      </p>
                      <p className="text-sm font-bold mt-0.5">
                        {activeLesson.examTitle || `Đề kiểm tra #${activeLesson.examId}`}
                      </p>
                    </div>
                    <Link
                      to={`/exam/${activeLesson.examId}/intro`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap self-start sm:self-auto"
                    >
                      <span>Làm bài ngay</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      ) : null}
    </AppShell>
  );
}
