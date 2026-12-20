import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Play,
  Sparkles,
  Target,
  Trophy,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { AccessibilityToolbar } from '../components/AccessibilityToolbar';
import { AiTutorDrawer } from '../components/AiTutorDrawer';
import { MathText } from '../components/MathText';
import { useAuthStore } from '../stores/authStore';
import { parseTrueFalseSelections } from '../utils/examLogic';

interface SkillProgressItem {
  id: number;
  name: string;
  subjectId: number;
  subjectName: string;
  description: string | null;
  masteryScore: number | null;
  attemptsCount: number;
  correctCount: number;
  questionCount: number;
  level: 'UNSEEN' | 'WEAK' | 'MEDIUM' | 'STRONG';
}

interface BadgeItem {
  id: number;
  badgeKey: string;
  title: string;
  description: string;
  unlockedAt: string;
}

interface ProgressPayload {
  summary: {
    totalSkills: number;
    testedSkills: number;
    weakCount: number;
    mediumCount: number;
    strongCount: number;
    averageMastery: number;
  };
  skills: SkillProgressItem[];
  gamification: {
    xp: number;
    currentStreak: number;
    longestStreak: number;
    questionsAnswered: number;
    lastActiveDate: string | null;
    leaderboardAnonymous: boolean;
    badges: BadgeItem[];
  };
  recentAdaptiveSessions: {
    id: number;
    subjectId: number | null;
    totalQuestions: number;
    answeredCount: number;
    status: string;
    createdAt: string;
  }[];
}

interface AdaptiveQuestion {
  id: number;
  content: string;
  type: string;
  difficulty: string;
  chapter: string | null;
  hint: string | null;
  explanation: string | null;
  imageUrl?: string | null;
  options: { id: number; content: string; isCorrect?: boolean }[];
  statements?: {
    id: number;
    label: string;
    content: string;
    isCorrectTrue?: boolean;
    explanation?: string | null;
  }[];
  unit?: string | null;
  correctAnswer?: number | null;
  attempt: {
    selectedValues: string[];
    isCorrect: boolean;
    wrongAttempts: number;
  } | null;
}

interface LeaderboardEntry {
  rank: number;
  studentId: number;
  displayName: string;
  isMe: boolean;
  xp: number;
  currentStreak: number;
  questionsAnswered: number;
}

function getLevelTileClasses(level: SkillProgressItem['level']) {
  if (level === 'WEAK') {
    return 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200';
  }
  if (level === 'MEDIUM') {
    return 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200';
  }
  if (level === 'STRONG') {
    return 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200';
  }
  return 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300';
}

export function StudentProgressMapPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const { apiFetch } = useAuthStore();

  const [data, setData] = useState<ProgressPayload | null>(null);
  const [subjects, setSubjects] = useState<{ id: number; name: string }[]>([]);
  const [classes, setClasses] = useState<{ id: number; name: string }[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [selectedClassId, setSelectedClassId] = useState<number | null>(null);
  const [leaderboard, setLeaderboard] = useState<{ enabled: boolean; entries: LeaderboardEntry[] }>({
    enabled: false,
    entries: [],
  });
  const [adaptiveCount, setAdaptiveCount] = useState(8);
  const [starting, setStarting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Adaptive runner state
  const [runnerQuestions, setRunnerQuestions] = useState<AdaptiveQuestion[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [pickedValues, setPickedValues] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{
    isCorrect: boolean;
    explanation: string | null;
    hint: string | null;
    xpToast?: string | null;
    completed?: boolean;
  } | null>(null);
  const [tutorOpen, setTutorOpen] = useState(false);

  const loadProgress = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const q = selectedSubject ? `?subjectId=${selectedSubject}` : '';
      const [pRes, sRes, cRes] = await Promise.all([
        apiFetch(`/api/student/progress-map${q}`),
        apiFetch('/api/subjects'),
        apiFetch('/api/classes'),
      ]);
      const pJson = await pRes.json();
      if (!pRes.ok) throw new Error(pJson.error || 'Không thể tải bản đồ năng lực.');
      setData(pJson);
      const sJson = sRes.ok ? await sRes.json() : {};
      setSubjects(sJson.subjects ?? []);
      const cJson = cRes.ok ? await cRes.json() : {};
      const clsList = cJson.classes ?? [];
      setClasses(clsList);
      if (clsList.length > 0 && selectedClassId === null) {
        setSelectedClassId(clsList[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, selectedSubject, selectedClassId]);

  useEffect(() => {
    if (!sessionId) {
      void loadProgress();
    }
  }, [loadProgress, sessionId]);

  useEffect(() => {
    if (!selectedClassId || sessionId) return;
    apiFetch(`/api/classes/${selectedClassId}/leaderboard`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setLeaderboard({ enabled: Boolean(d.enabled), entries: d.entries ?? [] });
      })
      .catch(() => {});
  }, [apiFetch, selectedClassId, sessionId]);

  // Load adaptive runner session if :sessionId is present
  useEffect(() => {
    if (!sessionId) return;
    setLoading(true);
    setError('');
    apiFetch(`/api/adaptive/sessions/${sessionId}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Không thể tải phiên luyện tập.');
        const qs: AdaptiveQuestion[] = d.questions ?? [];
        setRunnerQuestions(qs);
        const firstIncomplete = qs.findIndex((q) => !q.attempt?.isCorrect);
        setActiveIdx(firstIncomplete >= 0 ? firstIncomplete : 0);
        setPickedValues([]);
        setFeedback(null);
        setTutorOpen(false);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Lỗi tải phiên luyện tập.'))
      .finally(() => setLoading(false));
  }, [apiFetch, sessionId]);

  const handleStartAdaptive = async () => {
    setStarting(true);
    setError('');
    try {
      const res = await apiFetch('/api/adaptive/start', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: selectedSubject ? Number(selectedSubject) : null,
          count: adaptiveCount,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Không thể tạo bài luyện thích ứng.');
      navigate(`/student/adaptive/${json.session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo phiên luyện tập.');
    } finally {
      setStarting(false);
    }
  };

  const handleToggleAnonymous = async () => {
    if (!data) return;
    const nextVal = !data.gamification.leaderboardAnonymous;
    const res = await apiFetch('/api/student/gamification/privacy', {
      method: 'PATCH',
      body: JSON.stringify({ leaderboardAnonymous: nextVal }),
    });
    if (res.ok) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              gamification: { ...prev.gamification, leaderboardAnonymous: nextVal },
            }
          : prev,
      );
      if (selectedClassId) {
        apiFetch(`/api/classes/${selectedClassId}/leaderboard`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d) setLeaderboard({ enabled: Boolean(d.enabled), entries: d.entries ?? [] });
          })
          .catch(() => {});
      }
    }
  };

  const handleCheckAdaptive = async () => {
    const q = runnerQuestions[activeIdx];
    if (!q || !sessionId || pickedValues.length === 0) return;
    setChecking(true);
    setError('');
    try {
      const res = await apiFetch(`/api/adaptive/sessions/${sessionId}/check`, {
        method: 'POST',
        body: JSON.stringify({ questionId: q.id, selectedValues: pickedValues }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Không thể chấm câu trả lời.');
      const xpToast = result.gamification?.xpEarned
        ? `+${result.gamification.xpEarned} XP${
            result.gamification.unlockedBadges?.length
              ? ` · Huy hiệu mới: ${result.gamification.unlockedBadges.map((b: { title: string }) => b.title).join(', ')}`
              : ''
          }`
        : null;
      setFeedback({
        isCorrect: Boolean(result.isCorrect),
        explanation: result.explanation ?? null,
        hint: result.hint ?? null,
        xpToast,
        completed: Boolean(result.completed),
      });
      setRunnerQuestions((prev) =>
        prev.map((item, idx) =>
          idx === activeIdx
            ? {
                ...item,
                explanation: result.explanation ?? item.explanation,
                attempt: {
                  selectedValues: pickedValues,
                  isCorrect: Boolean(result.isCorrect) || Boolean(item.attempt?.isCorrect),
                  wrongAttempts: result.wrongAttempts ?? 0,
                },
              }
            : item,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi chấm đáp án.');
    } finally {
      setChecking(false);
    }
  };

  // ---------------- Adaptive Runner View ----------------
  if (sessionId) {
    const currentQ = runnerQuestions[activeIdx];
    const doneCount = runnerQuestions.filter((q) => q.attempt?.isCorrect).length;
    return (
      <AppShell
        title="Luyện tập theo năng lực"
        breadcrumb="Học tập thích ứng"
        action={
          <Link
            to="/student/progress-map"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Về bản đồ năng lực</span>
          </Link>
        }
      >
        <div className="max-w-3xl mx-auto space-y-4">
          <AccessibilityToolbar readAloudText={currentQ?.content} />

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          ) : !currentQ ? (
            <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
              <p className="text-sm font-semibold">Không tìm thấy câu hỏi trong phiên luyện tập này.</p>
              <Link to="/student/progress-map" className="inline-block text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline">
                Quay lại bản đồ năng lực
              </Link>
            </div>
          ) : (
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono font-semibold">
                  Câu {activeIdx + 1}/{runnerQuestions.length} · Đã vượt qua: {doneCount}/{runnerQuestions.length}
                </span>
                <span>{currentQ.chapter || 'Ôn tập thích ứng'}</span>
              </div>

              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all"
                  style={{ width: `${runnerQuestions.length ? (doneCount / runnerQuestions.length) * 100 : 0}%` }}
                />
              </div>

              <div className="text-base font-medium leading-relaxed">
                <MathText text={currentQ.content} />
              </div>

              {currentQ.imageUrl && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 inline-block max-w-full">
                  <img
                    src={currentQ.imageUrl}
                    alt={`Hình minh họa câu hỏi #${currentQ.id}`}
                    className="max-h-72 w-auto max-w-full object-contain rounded"
                  />
                </div>
              )}

              {currentQ.type === 'TRUE_FALSE_GROUP' && currentQ.statements && currentQ.statements.length > 0 ? (
                (() => {
                  const tfMap = parseTrueFalseSelections(pickedValues);
                  const toggleStatement = (stmtId: number, value: boolean) => {
                    const nextMap = new Map(tfMap);
                    nextMap.set(stmtId, value);
                    setPickedValues(
                      Array.from(nextMap.entries()).map(([id, val]) => `${id}:${val ? 'T' : 'F'}`),
                    );
                  };
                  return (
                    <div className="space-y-2.5">
                      {currentQ.statements.map((stmt) => {
                        const chosen = tfMap.get(stmt.id);
                        return (
                          <div
                            key={stmt.id}
                            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="text-sm leading-relaxed min-w-0">
                              <span className="font-mono font-bold mr-1.5">{stmt.label})</span>
                              <MathText text={stmt.content} />
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleStatement(stmt.id, true)}
                                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                                  chosen === true
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-300 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                                }`}
                              >
                                Đúng
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleStatement(stmt.id, false)}
                                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                                  chosen === false
                                    ? 'border-rose-600 bg-rose-600 text-white'
                                    : 'border-slate-300 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                                }`}
                              >
                                Sai
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()
              ) : currentQ.options.length > 0 ? (
                <div className="space-y-2.5">
                  {currentQ.options.map((opt, idx) => {
                    const val = String(opt.id);
                    const selected = pickedValues.includes(val);
                    const label = String.fromCharCode(65 + idx);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          if (currentQ.type === 'MULTI_CHOICE') {
                            setPickedValues((prev) =>
                              prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val],
                            );
                          } else {
                            setPickedValues([val]);
                          }
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-colors flex items-start gap-3 ${
                          selected
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <span className="font-mono font-bold text-xs w-6 h-6 rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                          {label}
                        </span>
                        <span className="text-sm flex-1">
                          <MathText text={opt.content} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <input
                  type="text"
                  value={pickedValues[0] ?? ''}
                  onChange={(e) => setPickedValues([e.target.value])}
                  placeholder={`Nhập đáp án${currentQ.unit ? ` (${currentQ.unit})` : ''}...`}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              )}

              {feedback && (
                <div
                  className={`p-4 rounded-xl border text-sm space-y-2 ${
                    feedback.isCorrect
                      ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-100'
                      : 'bg-red-50 dark:bg-red-950/35 border-red-200 dark:border-red-900 text-red-900 dark:text-red-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      {feedback.isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-600" aria-hidden="true" />
                      )}
                      {feedback.isCorrect ? 'Chính xác! Độ thành thạo đã tăng.' : 'Chưa đúng — hãy thử lại nhé.'}
                    </span>
                    {feedback.xpToast && (
                      <span className="text-xs font-mono bg-emerald-600 text-white px-2 py-0.5 rounded-md">
                        {feedback.xpToast}
                      </span>
                    )}
                  </div>
                  {feedback.hint && (
                    <p className="text-xs">
                      <strong>Gợi ý:</strong> {feedback.hint}
                    </p>
                  )}
                  {feedback.explanation && (
                    <div className="text-xs sm:text-sm leading-relaxed pt-1 border-t border-emerald-200/70 dark:border-emerald-900">
                      <MathText text={feedback.explanation} />
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setTutorOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200 text-xs font-semibold hover:bg-blue-100"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Hỏi AI giải thích thêm</span>
                </button>

                <div className="flex items-center gap-2">
                  {activeIdx + 1 < runnerQuestions.length && (currentQ.attempt?.isCorrect || feedback?.isCorrect) ? (
                    <button
                      type="button"
                      onClick={() => {
                        setTutorOpen(false);
                        setActiveIdx((i) => i + 1);
                        setPickedValues([]);
                        setFeedback(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                    >
                      <span>Câu tiếp theo</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  ) : feedback?.completed ? (
                    <Link
                      to="/student/progress-map"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
                    >
                      <span>Hoàn thành &amp; Xem bản đồ</span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={checking || pickedValues.length === 0}
                      onClick={() => void handleCheckAdaptive()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50"
                    >
                      <span>{checking ? 'Đang chấm...' : 'Kiểm tra'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {currentQ && (
            <AiTutorDrawer
              key={`adaptive-${sessionId ?? 'map'}-${currentQ.id}`}
              open={tutorOpen}
              onClose={() => setTutorOpen(false)}
              questionId={currentQ.id}
              questionContent={currentQ.content}
              contextMode="ADAPTIVE"
            />
          )}
        </div>
      </AppShell>
    );
  }

  // ---------------- Knowledge Map + Gamification Overview ----------------
  const todayStr = new Date().toISOString().slice(0, 10);
  const needsStreakReminder =
    Boolean(data?.gamification.currentStreak) &&
    data?.gamification.lastActiveDate !== todayStr;

  return (
    <AppShell
      title="Bản đồ năng lực & Động lực học tập"
      breadcrumb="Học tập thích ứng"
      action={
        <div className="flex items-center gap-2">
          <select
            value={adaptiveCount}
            onChange={(e) => setAdaptiveCount(Number(e.target.value))}
            aria-label="Số câu luyện thích ứng"
            className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
          >
            <option value={5}>5 câu</option>
            <option value={8}>8 câu</option>
            <option value={12}>12 câu</option>
          </select>
          <button
            type="button"
            disabled={starting}
            onClick={() => void handleStartAdaptive()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap disabled:opacity-60"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>{starting ? 'Đang chọn câu...' : 'Luyện tập theo năng lực'}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Gamification KPI Strip (Practice Mode only) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Thành thạo trung bình</p>
            <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-blue-700 dark:text-blue-400">
              {data?.summary.averageMastery ?? 0}%
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {data?.summary.testedSkills ?? 0}/{data?.summary.totalSkills ?? 0} kỹ năng đã luyện
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
              XP Luyện tập
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums mt-1">
              {data?.gamification.xp ?? 0}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Chỉ tính ở chế độ Luyện tập</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-orange-500" aria-hidden="true" />
              Chuỗi ngày liên tục
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums mt-1">
              {data?.gamification.currentStreak ?? 0} ngày
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {needsStreakReminder
                ? 'Hôm nay chưa luyện — vào làm 1 câu để giữ chuỗi!'
                : `Kỷ lục: ${data?.gamification.longestStreak ?? 0} ngày`}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
              <Award className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              Huy hiệu đạt được
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums mt-1">
              {data?.gamification.badges.length ?? 0}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Đã luyện {data?.gamification.questionsAnswered ?? 0} câu
            </p>
          </div>
        </section>

        {/* Knowledge Map Grid */}
        <section className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold inline-flex items-center gap-2">
                <Target className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span>Bản đồ đơn vị kiến thức</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Đỏ: yếu (&lt;50%) · Vàng: trung bình (50–74%) · Xanh: vững (≥75%)
              </p>
            </div>
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              aria-label="Lọc theo môn học"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">Tất cả môn học</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="h-44 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ) : !data || data.skills.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 space-y-2">
              <p>Chưa có dữ liệu đơn vị kiến thức nào. Hãy bấm &quot;Luyện tập theo năng lực&quot; hoặc làm bài luyện tập bất kỳ để hệ thống tự xây dựng bản đồ.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {data.skills.map((skill) => (
                <div
                  key={skill.id}
                  className={`p-4 rounded-xl border space-y-2 ${getLevelTileClasses(skill.level)}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] opacity-75">{skill.subjectName}</p>
                      <h3 className="text-sm font-bold leading-snug">{skill.name}</h3>
                    </div>
                    <span className="text-base font-mono font-bold tabular-nums shrink-0">
                      {skill.masteryScore !== null ? `${skill.masteryScore}%` : '—'}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-current transition-all"
                      style={{ width: `${skill.masteryScore ?? 0}%` }}
                    />
                  </div>
                  <p className="text-[11px] opacity-80 font-mono">
                    {skill.attemptsCount > 0
                      ? `Đã luyện ${skill.attemptsCount} lượt · Đúng lần đầu: ${skill.correctCount}`
                      : `Chưa luyện · ${skill.questionCount} câu trong ngân hàng`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Badges & Class Leaderboard */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-base font-bold inline-flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              <span>Huy hiệu của bạn</span>
            </h2>
            {!data || data.gamification.badges.length === 0 ? (
              <p className="text-xs text-slate-500">
                Hoàn thành 10 câu luyện tập hoặc duy trì chuỗi 3 ngày liên tục để mở khóa huy hiệu đầu tiên.
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.gamification.badges.map((b) => (
                  <div
                    key={b.id}
                    className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900"
                  >
                    <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">{b.title}</p>
                    <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">{b.description}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold inline-flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-500" aria-hidden="true" />
                <span>Bảng xếp hạng luyện tập lớp</span>
              </h2>
              <button
                type="button"
                onClick={() => void handleToggleAnonymous()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-700"
              >
                {data?.gamification.leaderboardAnonymous ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Đang ẩn danh</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Đang hiện tên</span>
                  </>
                )}
              </button>
            </div>

            {classes.length > 0 && (
              <select
                value={selectedClassId ?? ''}
                onChange={(e) => setSelectedClassId(Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            {!leaderboard.enabled ? (
              <p className="text-xs text-slate-500">
                Bảng xếp hạng hiện chưa bật hoặc bạn chưa tham gia lớp học.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {leaderboard.entries.slice(0, 10).map((entry) => (
                  <div
                    key={entry.studentId}
                    className={`py-2.5 flex items-center justify-between text-xs sm:text-sm ${
                      entry.isMe ? 'font-bold text-blue-700 dark:text-blue-400' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono w-5 text-slate-500">#{entry.rank}</span>
                      <span className="truncate">{entry.displayName}</span>
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      {entry.xp} XP · {entry.currentStreak}d
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
