import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Eye, FilePenLine, Layers, Pencil, Plus, Share2, Sparkles, Trash2 } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import {
  formatAccessMode,
  formatAvailability,
  formatDateTimeVi,
  formatExamMode,
  formatResultMode,
} from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface ExamRow {
  id: number;
  title: string;
  subjectName: string;
  className: string | null;
  examCode: string | null;
  accessMode: string | null;
  examMode?: string | null;
  examFormat?: string | null;
  proctoringEnabled?: boolean;
  hasPassword?: boolean;
  shuffleMode?: string | null;
  approvalStatus?: string | null;
  duration: number;
  totalQuestions: number;
  showResultMode: string;
  resultsReleased: boolean;
  availability: string;
  submissionCount: number;
  practiceSessionCount?: number;
  openAt: string | null;
  closeAt: string | null;
}

export function TeacherExamsPage() {
  const { apiFetch } = useAuthStore();
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadExams = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/exams');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải danh sách đề thi.');
      setExams(data.exams ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExams();
  }, []);

  const handleToggleRelease = async (exam: ExamRow) => {
    try {
      const res = await apiFetch(`/api/exams/${exam.id}/release`, {
        method: 'PATCH',
        body: JSON.stringify({ resultsReleased: !exam.resultsReleased }),
      });
      if (res.ok) {
        setExams((prev) =>
          prev.map((item) =>
            item.id === exam.id ? { ...item, resultsReleased: !item.resultsReleased } : item,
          ),
        );
      }
    } catch {
      // ignore
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await apiFetch(`/api/exams/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setExams((prev) => prev.filter((item) => item.id !== id));
      }
    } catch {
      // ignore
    }
  };

  return (
    <AppShell
      title="Danh sách đề thi"
      breadcrumb="Giáo viên / Đề thi"
      action={
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/teacher/exams/new?mode=ai"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-700/40 dark:border-blue-500/40 bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-100/80 dark:hover:bg-blue-900/40 text-blue-800 dark:text-blue-300 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>Tạo đề từ file (AI)</span>
          </Link>
          <Link
            to="/teacher/exams/new"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Tạo đề thi mới</span>
          </Link>
        </div>
      }
    >
      <div className="space-y-4">
        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="h-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        ) : exams.length === 0 ? (
          <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
            <p className="text-sm font-semibold">Bạn chưa tạo đề thi nào</p>
            <Link to="/teacher/exams/new" className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline">
              Tạo đề thi đầu tiên
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {exams.map((exam) => {
              const st = formatAvailability(exam.availability);
              const isEssay = exam.examFormat === 'ESSAY';
              return (
                <article
                  key={exam.id}
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className={`font-semibold ${st.textClass}`}>{st.label}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          isEssay
                            ? 'text-indigo-700 dark:text-indigo-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isEssay ? 'Tự luận' : formatExamMode(exam.examMode)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{exam.subjectName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{exam.className || formatAccessMode(exam.accessMode || 'PUBLIC')}</span>
                      {exam.proctoringEnabled && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-amber-700 dark:text-amber-400">
                            Giám sát tự động
                          </span>
                        </>
                      )}
                      {exam.hasPassword && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Có mật khẩu
                          </span>
                        </>
                      )}
                      {exam.approvalStatus && exam.approvalStatus !== 'APPROVED' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-semibold ${
                              exam.approvalStatus === 'REJECTED'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {exam.approvalStatus === 'REJECTED' ? 'Tổ trưởng từ chối' : 'Chờ duyệt đề'}
                          </span>
                        </>
                      )}
                      {exam.examCode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                            Mã link: {exam.examCode}
                          </span>
                        </>
                      )}
                      {!isEssay && exam.examMode !== 'PRACTICE' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatResultMode(exam.showResultMode)}</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-base font-bold">{exam.title}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {exam.examMode === 'PRACTICE' ? 'Không giới hạn giờ' : `${exam.duration} phút`} ·{' '}
                      {isEssay ? 'Đề tự luận' : `${exam.totalQuestions} câu`}
                      {exam.examMode !== 'PRACTICE' ? ` · ${exam.submissionCount} bài nộp` : ''}
                      {!isEssay && exam.examMode !== 'EXAM'
                        ? ` · ${exam.practiceSessionCount ?? 0} lượt luyện tập`
                        : ''}
                      {' · '}Đóng: {formatDateTimeVi(exam.closeAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isEssay && exam.showResultMode === 'MANUAL' && (
                      <button
                        type="button"
                        onClick={() => handleToggleRelease(exam)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{exam.resultsReleased ? 'Đã mở đáp án' : 'Mở đáp án'}</span>
                      </button>
                    )}

                    {isEssay ? (
                      <Link
                        to={`/teacher/exams/${exam.id}/essay-grading`}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-indigo-300 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 text-xs font-semibold"
                      >
                        <FilePenLine className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Chấm tự luận</span>
                      </Link>
                    ) : (
                      <Link
                        to={`/teacher/exams/${exam.id}/variants`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                      >
                        <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Mã đề trộn</span>
                      </Link>
                    )}

                    <Link
                      to={`/teacher/exams/${exam.id}/edit`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Chỉnh sửa</span>
                    </Link>

                    <Link
                      to={`/teacher/exams/${exam.id}/share`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-xs font-semibold"
                    >
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Chia sẻ link</span>
                    </Link>

                    <Link
                      to={`/teacher/exams/${exam.id}/report`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                    >
                      <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Báo cáo &amp; Điểm</span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => handleDelete(exam.id)}
                      aria-label={`Xóa đề thi ${exam.title}`}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
