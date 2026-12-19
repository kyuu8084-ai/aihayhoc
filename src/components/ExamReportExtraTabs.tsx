import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  GitBranch,
  History,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { MathText } from './MathText';
import { formatDateTimeVi } from './Labels';
import { useAuthStore } from '../stores/authStore';

interface SimilarityPair {
  submissionAId: number;
  submissionBId: number;
  studentA: string;
  studentB: string;
  similarityPercent: number;
  matchedQuestions: number;
  totalComparable: number;
  sameWrongCount: number;
  evidenceQuestionIds: number[];
  note: string;
}

interface SimilarityReportPayload {
  examFormat: string;
  threshold: number;
  totalSubmissions: number;
  suspiciousPairs: SimilarityPair[];
}

interface TutorLogItem {
  id: number;
  questionId: number;
  questionContent: string;
  studentName: string | null;
  questionAsked: string;
  aiResponse: string;
  contextMode: string;
  createdAt: string;
}

interface TutorTopAsked {
  questionId: number;
  content: string;
  askCount: number;
}

interface CollabReview {
  id: number;
  status: string;
  comment: string | null;
  reviewedAt: string;
  reviewerName: string;
}

interface CollabComment {
  id: number;
  questionId: number | null;
  content: string;
  resolved: boolean;
  createdAt: string;
  authorName: string;
}

interface CollabVersion {
  id: number;
  version: number;
  summary: string | null;
  createdAt: string;
  editedByName: string | null;
}

export function SimilarityReportTab({ examId }: { examId: string }) {
  const { apiFetch } = useAuthStore();
  const [threshold, setThreshold] = useState(85);
  const [data, setData] = useState<SimilarityReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    apiFetch(`/api/exams/${examId}/similarity-report?threshold=${threshold}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Không thể tải báo cáo tương đồng.');
        if (!cancelled) setData(d);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi tải báo cáo.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiFetch, examId, threshold]);

  return (
    <div className="space-y-5">
      <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span>
            <strong>Chỉ mang tính tham khảo:</strong> Báo cáo giúp giáo viên rà soát cặp bài có đáp án trùng bất thường (đặc biệt là trùng các câu sai giống hệt). Hệ thống <strong>không</strong> tự động trừ điểm hay kết luận gian lận.
          </span>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-amber-950 dark:text-amber-100 shrink-0">
          <span>Ngưỡng cảnh báo:</span>
          <select
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-xs font-mono"
          >
            <option value={70}>≥ 70%</option>
            <option value={80}>≥ 80%</option>
            <option value={85}>≥ 85%</option>
            <option value={95}>≥ 95%</option>
          </select>
        </label>
      </div>

      {loading ? (
        <div className="h-40 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : error ? (
        <div role="alert" className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : !data || data.suspiciousPairs.length === 0 ? (
        <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-1.5">
          <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold">Không phát hiện cặp bài làm có độ tương đồng vượt ngưỡng</p>
          <p className="text-xs text-slate-500">
            Đã đối chiếu {data?.totalSubmissions ?? 0} bài nộp ở ngưỡng {threshold}%.
          </p>
        </div>
      ) : (
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h3 className="text-base font-bold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <span>Các cặp bài cần lưu ý ({data.suspiciousPairs.length})</span>
          </h3>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.suspiciousPairs.map((pair, idx) => (
              <div
                key={`${pair.submissionAId}-${pair.submissionBId}-${idx}`}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {pair.studentA} <span className="text-slate-400 font-normal mx-1">↔</span> {pair.studentB}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{pair.note}</p>
                  {pair.evidenceQuestionIds.length > 0 && (
                    <p className="text-[11px] font-mono text-rose-700 dark:text-rose-400">
                      Câu sai trùng nhau (ID): {pair.evidenceQuestionIds.join(', ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums text-xs">
                  <div className="text-right">
                    <p className="text-base font-bold text-rose-700 dark:text-rose-400">
                      {pair.similarityPercent}%
                    </p>
                    <p className="text-[11px] text-slate-500">Độ tương đồng</p>
                  </div>
                  {data.examFormat === 'QUIZ' && (
                    <div className="text-right pl-4 border-l border-slate-200 dark:border-slate-800">
                      <p className="text-base font-bold text-amber-700 dark:text-amber-400">
                        {pair.sameWrongCount}
                      </p>
                      <p className="text-[11px] text-slate-500">Sai giống hệt</p>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function TutorLogsTab({ examId }: { examId: string }) {
  const { apiFetch } = useAuthStore();
  const [logs, setLogs] = useState<TutorLogItem[]>([]);
  const [topAsked, setTopAsked] = useState<TutorTopAsked[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch(`/api/exams/${examId}/tutor-logs`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Không thể tải nhật ký Gia sư AI.');
        if (!cancelled) {
          setLogs(d.logs ?? []);
          setTopAsked(d.topAsked ?? []);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiFetch, examId]);

  if (loading) {
    return <div className="h-40 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />;
  }
  if (error) {
    return (
      <div role="alert" className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="text-base font-bold flex items-center gap-2">
          <Bot className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
          <span>Câu hỏi học sinh hỏi AI nhiều nhất</span>
        </h3>
        {topAsked.length === 0 ? (
          <p className="text-sm text-slate-500">Chưa có học sinh nào hỏi Gia sư AI ở đề thi này.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {topAsked.map((item) => (
              <div key={item.questionId} className="py-3 flex items-start justify-between gap-4">
                <div className="text-xs sm:text-sm line-clamp-2 min-w-0">
                  <span className="font-mono text-xs text-slate-400 mr-2">#{item.questionId}</span>
                  <MathText text={item.content} />
                </div>
                <span className="px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-mono font-bold shrink-0">
                  {item.askCount} lượt hỏi
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {logs.length > 0 && (
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h3 className="text-base font-bold">Lịch sử trao đổi gần đây ({logs.length})</h3>
          <div className="space-y-3">
            {logs.map((log) => (
              <div
                key={log.id}
                className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {log.studentName || 'Khách'} · Câu #{log.questionId}
                  </span>
                  <span className="font-mono">{formatDateTimeVi(log.createdAt)}</span>
                </div>
                <p className="text-sm font-medium text-blue-800 dark:text-blue-300">
                  Hỏi: {log.questionAsked}
                </p>
                <div className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                  <MathText text={log.aiResponse} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const REVIEW_LABELS: Record<string, { label: string; cls: string }> = {
  APPROVED: { label: 'Đã duyệt', cls: 'text-emerald-700 dark:text-emerald-400' },
  NEEDS_CHANGES: { label: 'Cần chỉnh sửa', cls: 'text-amber-700 dark:text-amber-400' },
  REJECTED: { label: 'Từ chối', cls: 'text-red-700 dark:text-red-400' },
};

export function CollaborationTab({ examId }: { examId: string }) {
  const { apiFetch } = useAuthStore();
  const [approvalStatus, setApprovalStatus] = useState<string | null>(null);
  const [version, setVersion] = useState(1);
  const [reviews, setReviews] = useState<CollabReview[]>([]);
  const [comments, setComments] = useState<CollabComment[]>([]);
  const [versions, setVersions] = useState<CollabVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [commentText, setCommentText] = useState('');
  const [reviewStatus, setReviewStatus] = useState<'APPROVED' | 'NEEDS_CHANGES' | 'REJECTED'>('APPROVED');
  const [reviewComment, setReviewComment] = useState('');
  const [versionSummary, setVersionSummary] = useState('');
  const [confirmRestoreId, setConfirmRestoreId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    setErr('');
    try {
      const r = await apiFetch(`/api/exams/${examId}/collaboration`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Không thể tải dữ liệu cộng tác.');
      setApprovalStatus(d.approvalStatus ?? null);
      setVersion(Number(d.version) || 1);
      setReviews(d.reviews ?? []);
      setComments(d.comments ?? []);
      setVersions(d.versions ?? []);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi tải dữ liệu.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [examId]);

  const handleAddComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSubmitting(true);
    setErr('');
    setMsg('');
    try {
      const r = await apiFetch(`/api/exams/${examId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: commentText.trim() }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Không thể gửi bình luận.');
      setCommentText('');
      setMsg('Đã thêm nhận xét nội bộ.');
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi gửi bình luận.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleResolve = async (commentId: number, resolved: boolean) => {
    try {
      const r = await apiFetch(`/api/exams/${examId}/comments/${commentId}/resolve`, {
        method: 'PATCH',
        body: JSON.stringify({ resolved }),
      });
      if (r.ok) {
        setComments((prev) => prev.map((c) => (c.id === commentId ? { ...c, resolved } : c)));
      }
    } catch {
      // ignore
    }
  };

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErr('');
    setMsg('');
    try {
      const r = await apiFetch(`/api/exams/${examId}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ status: reviewStatus, comment: reviewComment.trim() || null }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Không thể lưu kết quả duyệt đề.');
      setReviewComment('');
      setMsg('Đã ghi nhận kết quả duyệt đề.');
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi duyệt đề.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveVersion = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErr('');
    setMsg('');
    try {
      const r = await apiFetch(`/api/exams/${examId}/versions`, {
        method: 'POST',
        body: JSON.stringify({ summary: versionSummary.trim() || undefined }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Không thể lưu phiên bản.');
      setVersionSummary('');
      setMsg(`Đã lưu mốc phiên bản v${d.version}.`);
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi lưu phiên bản.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = async (versionId: number) => {
    setSubmitting(true);
    setErr('');
    setMsg('');
    try {
      const r = await apiFetch(`/api/exams/${examId}/versions/${versionId}/restore`, {
        method: 'POST',
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Không thể khôi phục phiên bản.');
      setConfirmRestoreId(null);
      setMsg(`Đã khôi phục đề thi về phiên bản v${d.restoredVersion}.`);
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi khôi phục.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="h-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {err && (
        <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {err}
        </div>
      )}
      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Review Panel */}
        <section className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              <span>Duyệt đề chuyên môn</span>
            </h3>
            <span className="text-xs font-mono text-slate-500">
              Trạng thái: {approvalStatus || 'DRAFT'} · v{version}
            </span>
          </div>

          <form onSubmit={handleSubmitReview} className="space-y-3">
            <select
              value={reviewStatus}
              onChange={(e) => setReviewStatus(e.target.value as typeof reviewStatus)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="APPROVED">Duyệt đề (Đạt chuẩn)</option>
              <option value="NEEDS_CHANGES">Yêu cầu chỉnh sửa</option>
              <option value="REJECTED">Từ chối đề thi</option>
            </select>
            <textarea
              rows={2}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Ghi chú duyệt đề (tùy chọn)..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
            >
              Lưu quyết định duyệt đề
            </button>
          </form>

          {reviews.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              {reviews.map((rev) => {
                const info = REVIEW_LABELS[rev.status] ?? { label: rev.status, cls: 'text-slate-600' };
                return (
                  <div key={rev.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-bold ${info.cls}`}>{info.label}</span>
                      <span className="text-slate-500 font-mono">{formatDateTimeVi(rev.reviewedAt)}</span>
                    </div>
                    <p className="font-medium">{rev.reviewerName}</p>
                    {rev.comment && <p className="text-slate-600 dark:text-slate-300">{rev.comment}</p>}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Version History */}
        <section className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h3 className="text-base font-bold flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <span>Lịch sử phiên bản (v{version})</span>
          </h3>

          <form onSubmit={handleSaveVersion} className="flex gap-2">
            <input
              type="text"
              value={versionSummary}
              onChange={(e) => setVersionSummary(e.target.value)}
              placeholder="Ghi chú mốc phiên bản (vd: Trước khi đổi câu 10)"
              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold whitespace-nowrap disabled:opacity-60"
            >
              <History className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Lưu mốc</span>
            </button>
          </form>

          {versions.length === 0 ? (
            <p className="text-xs text-slate-500">Chưa có mốc phiên bản nào được lưu.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {versions.map((ver) => (
                <div key={ver.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold">
                      v{ver.version} — {ver.summary || 'Bản lưu'}
                    </p>
                    <p className="text-slate-500 font-mono">
                      {ver.editedByName || 'Giáo viên'} · {formatDateTimeVi(ver.createdAt)}
                    </p>
                  </div>
                  {confirmRestoreId === ver.id ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRestore(ver.id)}
                        className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold"
                      >
                        Xác nhận
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRestoreId(null)}
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRestoreId(ver.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>Khôi phục</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Internal Comments */}
      <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <h3 className="text-base font-bold flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
          <span>Trao đổi &amp; góp ý nội bộ ({comments.length})</span>
        </h3>

        <form onSubmit={handleAddComment} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            required
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Nhập góp ý về đề thi hoặc câu hỏi cần rà soát..."
            className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Gửi góp ý</span>
          </button>
        </form>

        {comments.length === 0 ? (
          <p className="text-xs text-slate-500">Chưa có góp ý nội bộ nào.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {comments.map((c) => (
              <div key={c.id} className="py-3 flex items-start justify-between gap-3 text-sm">
                <div className={c.resolved ? 'opacity-60' : ''}>
                  <p className="text-xs text-slate-500">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{c.authorName}</span>
                    {c.questionId ? ` · Câu #${c.questionId}` : ''} · {formatDateTimeVi(c.createdAt)}
                  </p>
                  <p className={`mt-1 ${c.resolved ? 'line-through' : ''}`}>{c.content}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleResolve(c.id, !c.resolved)}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold shrink-0 ${
                    c.resolved
                      ? 'border-emerald-300 text-emerald-700 dark:text-emerald-400'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {c.resolved ? 'Đã xử lý' : 'Đánh dấu xong'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
