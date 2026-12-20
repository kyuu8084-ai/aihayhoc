import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Clock, GraduationCap, KeyRound, Target } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatAvailability, formatDateTimeVi, formatExamMode } from '../components/Labels';
import { ResilientImage } from '../components/ResilientImage';
import { useAuthStore } from '../stores/authStore';

interface StudentExamItem {
  id: number;
  title: string;
  description: string | null;
  subjectName: string;
  className: string | null;
  teacherName: string;
  duration: number;
  totalQuestions: number;
  maxAttempts: number;
  examMode?: 'EXAM' | 'PRACTICE' | 'BOTH';
  examFormat?: 'QUIZ' | 'ESSAY';
  essayMaxScore?: number;
  essaySubmissionId?: number | null;
  essayStatus?: 'SUBMITTED' | 'GRADED' | null;
  openAt: string | null;
  closeAt: string | null;
  availability: 'UPCOMING' | 'OPEN' | 'CLOSED';
  attemptsUsed: number;
  inProgressSubmissionId: number | null;
  latestSubmissionId: number | null;
  bestScore: number | null;
  inProgressPracticeSessionId?: number | null;
  inProgressPracticeRound?: number | null;
  completedPracticeRounds?: number;
}

interface JoinedClassItem {
  id: number;
  name: string;
  code: string;
  teacherName: string;
}

const STUDENT_VISUAL = '/src/assets/images/portal_student_visual_1797681798271.jpg';

export function StudentDashboard() {
  const { apiFetch, user } = useAuthStore();
  const [exams, setExams] = useState<StudentExamItem[]>([]);
  const [classes, setClasses] = useState<JoinedClassItem[]>([]);
  const [filter, setFilter] = useState<'ALL' | 'OPEN' | 'UPCOMING' | 'CLOSED'>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const [exRes, clRes] = await Promise.all([apiFetch('/api/exams'), apiFetch('/api/classes')]);
        const exData = await exRes.json();
        const clData = await clRes.json();
        if (!exRes.ok) throw new Error(exData.error || 'Không thể tải danh sách đề thi.');
        if (!clRes.ok) throw new Error(clData.error || 'Không thể tải danh sách lớp học.');
        if (!cancelled) {
          setExams(exData.exams ?? []);
          setClasses(clData.classes ?? []);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [apiFetch]);

  const filteredExams = exams.filter((e) => (filter === 'ALL' ? true : e.availability === filter));
  const openCount = exams.filter((e) => e.availability === 'OPEN').length;
  const scoredExams = exams.filter((e) => e.bestScore !== null);
  const highestScore =
    scoredExams.length > 0 ? Math.max(...scoredExams.map((e) => e.bestScore ?? 0)) : null;

  return (
    <AppShell
      title="Bảng điều khiển học sinh"
      breadcrumb="Học tập & Ôn thi"
      action={
        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
          <Link
            to="/student/progress-map"
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 whitespace-nowrap"
          >
            <Target className="w-4 h-4" aria-hidden="true" />
            <span>Bản đồ năng lực</span>
          </Link>
          <Link
            to="/join-class"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>Tham gia lớp</span>
          </Link>
        </div>
      }
    >
      <div className="space-y-8">
        {error && (
          <div
            role="alert"
            className="p-4 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        {/* Fresh Sunlit Teal Study Hero Banner */}
        <section className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden bg-white dark:bg-[#0e1b1e] border border-teal-200/80 dark:border-teal-900/60 items-stretch">
          <div className="lg:col-span-6 p-6 sm:p-9 flex flex-col justify-center space-y-4">
            <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
              Không gian ôn luyện · {user?.name ?? 'Học sinh'}
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white leading-snug [text-wrap:balance]">
              Mỗi bài luyện tập là một bước tiến rõ ràng
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              <span>{loading ? '—' : `${openCount} đề đang mở`}</span>
              <span aria-hidden="true">·</span>
              <span>{loading ? '—' : `${classes.length} lớp học`}</span>
              <span aria-hidden="true">·</span>
              <span>
                {highestScore !== null ? `Cao nhất ${highestScore.toFixed(2)}` : 'Chưa có điểm'}
              </span>
            </div>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Link
                to="/student/progress-map"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Target className="w-4 h-4" aria-hidden="true" />
                <span>Luyện theo điểm yếu</span>
              </Link>
              <Link
                to="/courses"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <GraduationCap className="w-4 h-4" aria-hidden="true" />
                <span>Xem khóa học</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6 relative min-h-[220px] lg:min-h-[270px] bg-teal-50 dark:bg-teal-950/40">
            <ResilientImage
              src={STUDENT_VISUAL}
              alt="Minh họa góc học tập ngập sáng tông xanh ngọc dành cho học sinh"
              className="w-full h-full object-cover"
              fallbackTitle="Không gian học tập OnThi247"
            />
          </div>
        </section>

        {/* Joined Classes Section */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Lớp học đã tham gia ({classes.length})
            </h2>
            <Link
              to="/join-class"
              className="text-sm font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
            >
              Nhập mã lớp mới
            </Link>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl bg-white dark:bg-[#0e1b1e] border border-teal-200/70 dark:border-teal-900/50 animate-pulse"
                />
              ))}
            </div>
          ) : classes.length === 0 ? (
            <div className="p-6 rounded-xl bg-white dark:bg-[#0e1b1e] border border-teal-200/70 dark:border-teal-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold">Bạn chưa tham gia lớp học nào</p>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Nhập mã mời từ giáo viên để nhận đề thi và lộ trình ôn luyện của lớp.
                </p>
              </div>
              <Link
                to="/join-class"
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 whitespace-nowrap self-start sm:self-auto"
              >
                Nhập mã lớp
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {classes.map((cls) => (
                <div
                  key={cls.id}
                  className="p-5 rounded-xl bg-white dark:bg-[#0e1b1e] border border-teal-200/70 dark:border-teal-900/50 space-y-1.5"
                >
                  <p className="text-xs font-mono tabular-nums text-teal-700 dark:text-teal-400">
                    Mã lớp: {cls.code}
                  </p>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{cls.name}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Giáo viên: {cls.teacherName}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Assigned Exams Section */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Danh sách đề thi ({filteredExams.length})
            </h2>
            <div className="flex items-center gap-1 p-1 bg-teal-100/70 dark:bg-teal-950/60 rounded-lg self-start overflow-x-auto max-w-full">
              {(
                [
                  ['ALL', 'Tất cả'],
                  ['OPEN', 'Đang mở'],
                  ['UPCOMING', 'Sắp tới'],
                  ['CLOSED', 'Đã đóng'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    filter === key
                      ? 'bg-white dark:bg-[#0e1b1e] text-teal-800 dark:text-teal-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-teal-800 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl bg-white dark:bg-[#0e1b1e] border border-teal-200/70 dark:border-teal-900/50 animate-pulse"
                />
              ))}
            </div>
          ) : filteredExams.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-[#0e1b1e] border border-teal-200/70 dark:border-teal-900/50 text-center space-y-2">
              <BookOpen className="w-6 h-6 mx-auto text-teal-500/70" aria-hidden="true" />
              <p className="text-sm font-semibold">Không có đề thi nào trong mục này</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hãy chuyển bộ lọc hoặc tham gia thêm lớp học để xem đề thi mới.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredExams.map((exam) => {
                const statusInfo = formatAvailability(exam.availability);
                const isEssay = exam.examFormat === 'ESSAY';
                const targetUrl = isEssay ? `/exam/${exam.id}/essay` : `/exam/${exam.id}/intro`;
                return (
                  <article
                    key={exam.id}
                    className="p-5 rounded-xl bg-white dark:bg-[#0e1b1e] border border-teal-200/70 dark:border-teal-900/50 hover:border-teal-500 dark:hover:border-teal-600 transition-colors flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className={`font-semibold ${statusInfo.textClass}`}>
                          {statusInfo.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-teal-700 dark:text-teal-400">
                          {isEssay ? 'Tự luận (Chụp ảnh)' : formatExamMode(exam.examMode)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{exam.subjectName}</span>
                        {exam.className && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{exam.className}</span>
                          </>
                        )}
                      </div>

                      <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                        {exam.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums pt-1">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                          {exam.examMode === 'PRACTICE'
                            ? 'Không giới hạn giờ'
                            : `${exam.duration} phút`}
                        </span>
                        {isEssay ? (
                          <span>Thang điểm {exam.essayMaxScore ?? 10}</span>
                        ) : (
                          <span>{exam.totalQuestions} câu hỏi</span>
                        )}
                        {!isEssay && exam.examMode !== 'PRACTICE' && (
                          <span>
                            Đã thi: {exam.attemptsUsed}/{exam.maxAttempts} lượt
                          </span>
                        )}
                        {exam.bestScore !== null && (
                          <span className="font-semibold text-teal-700 dark:text-teal-400">
                            Điểm {isEssay ? 'tự luận' : 'cao nhất'}: {exam.bestScore.toFixed(2)}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Đóng đề: {formatDateTimeVi(exam.closeAt)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-teal-100 dark:border-teal-900/50">
                      {isEssay ? (
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          {exam.essayStatus === 'GRADED'
                            ? 'Đã công bố điểm'
                            : exam.essayStatus === 'SUBMITTED'
                              ? 'Đã nộp — chờ giáo viên chấm'
                              : 'Chưa nộp bài tự luận'}
                        </span>
                      ) : exam.inProgressPracticeSessionId ? (
                        <Link
                          to={`/practice/${exam.inProgressPracticeSessionId}`}
                          className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                        >
                          Luyện tập tiếp (Vòng {exam.inProgressPracticeRound ?? 1})
                        </Link>
                      ) : exam.latestSubmissionId ? (
                        <Link
                          to={`/submissions/${exam.latestSubmissionId}/result`}
                          className="text-xs font-semibold text-slate-700 dark:text-slate-300 hover:underline"
                        >
                          Xem kết quả gần nhất
                        </Link>
                      ) : (
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {exam.completedPracticeRounds
                            ? `Đã hoàn thành ${exam.completedPracticeRounds} vòng luyện`
                            : 'Chưa có bài nộp'}
                        </span>
                      )}

                      <Link
                        to={targetUrl}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500 text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <span>
                          {isEssay
                            ? exam.essaySubmissionId
                              ? 'Xem bài tự luận'
                              : 'Nộp bài tự luận'
                            : exam.inProgressSubmissionId
                              ? 'Làm tiếp bài'
                              : exam.availability === 'OPEN'
                                ? 'Chi tiết & Làm bài'
                                : 'Xem thông tin'}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
