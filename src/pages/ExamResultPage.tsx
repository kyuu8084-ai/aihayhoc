import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, GraduationCap, Lock, Moon, RotateCcw, Sparkles, Sun, XCircle } from 'lucide-react';
import { AiTutorDrawer } from '../components/AiTutorDrawer';
import { AppShell } from '../components/AppShell';
import { HotspotQuestionControl, MatchingQuestionControl } from '../components/InteractiveQuestionTypes';
import { MathText } from '../components/MathText';
import { ResilientImage } from '../components/ResilientImage';
import { formatDateTimeVi, formatDurationSeconds } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';
import { loadStoredGuestToken } from '../stores/examStore';
import { parseTrueFalseSelections } from '../utils/examLogic';

interface ReviewOption {
  id: number;
  content: string;
  isCorrect: boolean;
}

interface ReviewStatement {
  id: number;
  label: string;
  content: string;
  isCorrectTrue: boolean;
  explanation?: string | null;
}

interface ReviewMatchingPair {
  id: number;
  leftItem: string;
  rightItem: string;
}

interface ReviewHotspot {
  id: number;
  x: number;
  y: number;
  label: string;
}

interface ReviewQuestion {
  id: number;
  content: string;
  imageUrl: string | null;
  baseImageUrl?: string | null;
  type: string;
  chapter: string | null;
  explanation: string | null;
  options: ReviewOption[];
  statements?: ReviewStatement[];
  matchingPairs?: ReviewMatchingPair[];
  hotspots?: ReviewHotspot[];
  correctAnswer?: number | null;
  answerFormat?: string | null;
  tolerance?: number | null;
  unit?: string | null;
  selectedValues: string[];
  isCorrect: boolean;
  earnedPoints?: number;
  maxPoints?: number;
  trueFalseCorrectCount?: number;
  trueFalseTotalCount?: number;
}

interface ResultPayload {
  exam: {
    id: number;
    examCode?: string | null;
    title: string;
    subjectName: string;
    showResultMode: string;
    closeAt: string | null;
    maxAttempts: number;
    aiTutorEnabled?: boolean;
  };
  student: { id: number; name: string; email: string } | null;
  isGuestSubmission?: boolean;
  submission: {
    id: number;
    score: number;
    maxScore: number;
    correctCount: number;
    totalCount: number;
    startedAt: string;
    submittedAt: string | null;
    tabSwitchCount: number;
  };
  revealAnswers: boolean;
  attemptsUsed: number;
  canRetry: boolean;
  questions: ReviewQuestion[];
}

export function ExamResultPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { apiFetch, user, darkMode, toggleDarkMode } = useAuthStore();

  const [data, setData] = useState<ResultPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tutorTarget, setTutorTarget] = useState<{ id: number; content: string } | null>(null);

  useEffect(() => {
    if (!id) return;
    const submissionParam = id;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const guestToken = loadStoredGuestToken(submissionParam);
        const headers: Record<string, string> = {};
        if (guestToken) headers['X-Guest-Token'] = guestToken;
        const res = await apiFetch(`/api/submissions/${submissionParam}/result`, { headers });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Không thể tải kết quả.');
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi tải kết quả.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [apiFetch, id]);

  const backTarget = user
    ? user.role === 'TEACHER' || user.role === 'ADMIN'
      ? data?.exam
        ? `/teacher/exams/${data.exam.id}/report`
        : '/teacher/exams'
      : '/dashboard'
    : data?.exam.examCode
      ? `/exam/${data.exam.examCode}/intro`
      : '/';

  const content = loading ? (
    <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
  ) : error || !data ? (
    <div role="alert" className="p-6 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
      {error || 'Không tìm thấy kết quả.'}
    </div>
  ) : (
    <div className="space-y-8">
      <section className="p-6 sm:p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
        <div className="md:col-span-4 flex items-center justify-center">
          {(() => {
            const total = Math.max(1, data.submission.totalCount);
            const correctPct = Math.round((data.submission.correctCount / total) * 100);
            const r = 54;
            const c = 2 * Math.PI * r;
            const dash = (correctPct / 100) * c;
            return (
              <div className="relative w-36 h-36 flex items-center justify-center">
                <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90" aria-label={`Tỉ lệ đúng ${correctPct}%`}>
                  <circle
                    cx="70"
                    cy="70"
                    r={r}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="14"
                    className="text-red-200 dark:text-red-950"
                  />
                  {correctPct > 0 && (
                    <circle
                      cx="70"
                      cy="70"
                      r={r}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="14"
                      strokeDasharray={`${dash} ${c - dash}`}
                      strokeLinecap="round"
                      className="text-emerald-600 dark:text-emerald-500"
                    />
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-bold font-mono tabular-nums">
                    {data.submission.score.toFixed(2)}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">trên 10</span>
                </div>
              </div>
            );
          })()}
        </div>

        <div className="md:col-span-8 space-y-4">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {data.exam.subjectName} · Thí sinh: {data.student?.name ?? 'Học sinh'}
              {data.student?.email && data.isGuestSubmission ? ` (${data.student.email})` : ''}
            </p>
            <h2 className="text-xl font-bold mt-0.5">{data.exam.title}</h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Số câu đúng trọn vẹn</p>
              <p className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {data.submission.correctCount}/{data.submission.totalCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Số câu chưa trọn</p>
              <p className="text-base font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                {data.submission.totalCount - data.submission.correctCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Thời gian làm</p>
              <p className="text-sm font-semibold font-mono tabular-nums">
                {data.submission.submittedAt
                  ? formatDurationSeconds(
                      (new Date(data.submission.submittedAt).getTime() -
                        new Date(data.submission.startedAt).getTime()) /
                        1000,
                    )
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Chuyển tab</p>
              <p className="text-base font-bold font-mono tabular-nums">
                {data.submission.tabSwitchCount} lần
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {data.canRetry && (
              <button
                type="button"
                onClick={() => navigate(`/exam/${data.exam.id}/take`)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Làm lại bài (Lượt {data.attemptsUsed + 1}/{data.exam.maxAttempts})</span>
              </button>
            )}
            {user && (
              <Link
                to="/history"
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Lịch sử làm bài
              </Link>
            )}
            {!user && data.exam.examCode && (
              <Link
                to={`/exam/${data.exam.examCode}/intro`}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Về trang thông tin đề thi
              </Link>
            )}
          </div>
        </div>
      </section>

      {!data.revealAnswers ? (
        <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <Lock className="w-6 h-6 mx-auto text-amber-600" aria-hidden="true" />
          <h3 className="text-base font-bold">Đáp án chi tiết đang tạm ẩn</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
            {data.exam.showResultMode === 'AFTER_CLOSE'
              ? `Giáo viên thiết lập chỉ xem đáp án sau khi đề thi đóng (${formatDateTimeVi(data.exam.closeAt)}).`
              : 'Giáo viên sẽ công bố đáp án và lời giải sau khi chấm xong.'}
          </p>
        </div>
      ) : (
        <section className="space-y-4">
          <h3 className="text-lg font-bold">Chi tiết từng câu hỏi</h3>
          <div className="space-y-4">
            {data.questions.map((q, idx) => (
              <article
                key={q.id}
                className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-mono font-semibold text-slate-500 dark:text-slate-400">
                    Câu {idx + 1} {q.chapter ? `· ${q.chapter}` : ''}
                    {q.type === 'TRUE_FALSE_GROUP' &&
                      q.trueFalseTotalCount &&
                      ` · Đúng ${q.trueFalseCorrectCount ?? 0}/${q.trueFalseTotalCount} ý (${(
                        q.earnedPoints ?? 0
                      ).toFixed(2)}/${(q.maxPoints ?? 1).toFixed(2)} điểm)`}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold ${
                      q.isCorrect
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : q.type === 'TRUE_FALSE_GROUP' && (q.trueFalseCorrectCount ?? 0) > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {q.isCorrect ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>Chính xác</span>
                      </>
                    ) : q.type === 'TRUE_FALSE_GROUP' && (q.trueFalseCorrectCount ?? 0) > 0 ? (
                      <span>Đạt điểm một phần</span>
                    ) : (
                      <>
                        <XCircle className="w-4 h-4" aria-hidden="true" />
                        <span>Chưa đúng</span>
                      </>
                    )}
                  </span>
                </div>

                <div className="text-base font-medium leading-relaxed">
                  <MathText text={q.content} />
                </div>

                {q.imageUrl && (
                  <div className="max-w-md rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                    <ResilientImage
                      src={q.imageUrl}
                      alt={`Hình minh họa câu ${idx + 1}`}
                      className="w-full h-auto max-h-64 object-contain"
                    />
                  </div>
                )}

                {q.type === 'MATCHING' && q.matchingPairs ? (
                  <MatchingQuestionControl
                    pairs={q.matchingPairs}
                    rightOptions={q.matchingPairs.map((p) => p.rightItem)}
                    selectedValues={q.selectedValues}
                    disabled
                    revealAnswers
                  />
                ) : q.type === 'IMAGE_HOTSPOT' && q.hotspots ? (
                  <HotspotQuestionControl
                    baseImageUrl={q.baseImageUrl}
                    hotspots={q.hotspots}
                    labelChoices={q.hotspots.map((h) => h.label)}
                    selectedValues={q.selectedValues}
                    disabled
                    revealAnswers
                  />
                ) : q.type === 'TRUE_FALSE_GROUP' && q.statements ? (
                  (() => {
                    const tfMap = parseTrueFalseSelections(q.selectedValues);
                    return (
                      <div className="space-y-2">
                        {q.statements.map((stmt) => {
                          const picked = tfMap.get(stmt.id);
                          const stmtCorrect = picked !== undefined && picked === stmt.isCorrectTrue;
                          return (
                            <div
                              key={stmt.id}
                              className={`p-3 rounded-lg border text-sm space-y-1.5 ${
                                stmtCorrect
                                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                                  : 'border-rose-300 dark:border-rose-800 bg-rose-50/60 dark:bg-rose-950/30'
                              }`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-mono font-bold mr-1.5">{stmt.label})</span>
                                  <MathText text={stmt.content} />
                                </div>
                                <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
                                  <span className="text-slate-600 dark:text-slate-300">
                                    Bạn chọn:{' '}
                                    {picked === undefined ? 'Bỏ trống' : picked ? 'Đúng' : 'Sai'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={
                                      stmtCorrect
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-rose-700 dark:text-rose-400'
                                    }
                                  >
                                    Đáp án: {stmt.isCorrectTrue ? 'Đúng' : 'Sai'}
                                  </span>
                                </div>
                              </div>
                              {stmt.explanation && (
                                <p className="text-xs text-slate-600 dark:text-slate-300">
                                  <MathText text={stmt.explanation} />
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()
                ) : q.type === 'SHORT_ANSWER_NUMBER' ? (
                  <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-1.5 text-sm">
                    <p>
                      Bạn trả lời:{' '}
                      <span
                        className={`font-mono font-bold ${
                          q.isCorrect
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {q.selectedValues[0] || '(Bỏ trống)'}
                        {q.selectedValues[0] && q.unit ? ` ${q.unit}` : ''}
                      </span>
                    </p>
                    <p className="text-emerald-700 dark:text-emerald-400">
                      Đáp án đúng:{' '}
                      <span className="font-mono font-bold">
                        {q.correctAnswer ?? '—'}
                        {q.unit ? ` ${q.unit}` : ''}
                      </span>
                      {q.tolerance ? ` (sai số ±${q.tolerance})` : ''}
                    </p>
                  </div>
                ) : q.type === 'FILL_BLANK' ? (
                  <div className="space-y-1 text-sm">
                    <p>
                      Câu trả lời của bạn:{' '}
                      <span className="font-mono font-semibold">
                        {q.selectedValues[0] || '(Bỏ trống)'}
                      </span>
                    </p>
                    <p className="text-emerald-700 dark:text-emerald-400">
                      Đáp án đúng:{' '}
                      <span className="font-mono font-semibold">
                        {q.options.map((o) => o.content).join(' / ')}
                      </span>
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt) => {
                      const wasSelected = q.selectedValues.includes(String(opt.id));
                      let style =
                        'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50';
                      if (opt.isCorrect) {
                        style =
                          'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200';
                      } else if (wasSelected && !opt.isCorrect) {
                        style =
                          'border-red-400 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200';
                      }

                      return (
                        <div
                          key={opt.id}
                          className={`p-3 rounded-lg border text-sm flex items-start justify-between gap-2 ${style}`}
                        >
                          <MathText text={opt.content} />
                          <span className="text-xs font-semibold shrink-0">
                            {opt.isCorrect ? 'Đáp án đúng' : wasSelected ? 'Đã chọn' : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {q.explanation && (
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-300">
                    <span className="font-semibold">Giải thích: </span>
                    <MathText text={q.explanation} />
                  </div>
                )}

                {data.exam.aiTutorEnabled !== false && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setTutorTarget({ id: q.id, content: q.content })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-xs font-semibold transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Hỏi AI giải thích thêm</span>
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {tutorTarget && (
        <AiTutorDrawer
          open={Boolean(tutorTarget)}
          onClose={() => setTutorTarget(null)}
          examId={data.exam.id}
          questionId={tutorTarget.id}
          questionContent={tutorTarget.content}
          contextMode="RESULT"
        />
      )}
    </div>
  );

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
            <GraduationCap className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>OnThi247</span>
          </Link>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={darkMode ? 'Chế độ sáng' : 'Chế độ tối'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Link
              to={backTarget}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Quay lại
            </Link>
          </div>
        </header>
        <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 lg:p-8">
          {content}
        </main>
      </div>
    );
  }

  return (
    <AppShell
      title="Kết quả bài thi"
      breadcrumb={data?.exam.title || 'Chi tiết bài làm'}
      action={
        <Link
          to={backTarget}
          className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          Quay lại
        </Link>
      }
    >
      {content}
    </AppShell>
  );
}
