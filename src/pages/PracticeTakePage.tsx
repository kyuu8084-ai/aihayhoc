import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Eye,
  GraduationCap,
  HelpCircle,
  Lightbulb,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  XCircle,
} from 'lucide-react';
import { AccessibilityToolbar } from '../components/AccessibilityToolbar';
import { AiTutorDrawer } from '../components/AiTutorDrawer';
import { HotspotQuestionControl, MatchingQuestionControl } from '../components/InteractiveQuestionTypes';
import { MathText } from '../components/MathText';
import { ResilientImage } from '../components/ResilientImage';
import {
  formatDifficulty,
  formatDurationSeconds,
  formatNumericFormat,
  formatQuestionType,
} from '../components/Labels';
import { useAuthStore } from '../stores/authStore';
import {
  buildWrongSelectionKey,
  getQuestionAnswerProgress,
  parseTrueFalseSelections,
  type PracticeConfig,
  type PracticeRoundSummary,
} from '../utils/examLogic';

interface PracticeOption {
  id: number;
  questionId: number;
  content: string;
  order: number;
  isCorrect?: boolean;
}

interface PracticeStatement {
  id: number;
  questionId: number;
  label: string;
  content: string;
  order: number;
  isCorrectTrue?: boolean;
  explanation?: string | null;
}

interface PracticeMatchingPair {
  id: number;
  leftItem: string;
  rightItem?: string;
}

interface PracticeHotspot {
  id: number;
  x: number;
  y: number;
  label?: string;
}

interface PracticeItem {
  resultId: number;
  questionId: number;
  order: number;
  wrongAttempts: number;
  wrongOptionIds: string[];
  isCorrectFinal: boolean;
  timeSpentSeconds: number;
  hint: string | null;
  hasHint: boolean;
  canRevealAnswer: boolean;
  explanation: string | null;
  correctAnswer?: number | null;
  fillBlankAnswer?: string[];
  question: {
    id: number;
    content: string;
    imageUrl: string | null;
    baseImageUrl?: string | null;
    type: string;
    difficulty: string;
    chapter: string | null;
    answerFormat?: string | null;
    unit?: string | null;
    options: PracticeOption[];
    statements?: PracticeStatement[];
    matchingPairs?: PracticeMatchingPair[];
    shuffledRightOptions?: string[];
    hotspots?: PracticeHotspot[];
    shuffledHotspotLabels?: string[];
  };
}

interface PracticeSessionResponse {
  session: {
    id: number;
    examId: number;
    round: number;
    parentSessionId: number | null;
    status: 'IN_PROGRESS' | 'COMPLETED';
    startedAt: string;
    completedAt: string | null;
  };
  exam: {
    id: number;
    examCode: string | null;
    title: string;
    subjectName: string;
    examMode: string;
    practiceConfig: PracticeConfig;
    totalQuestions: number;
    aiTutorEnabled?: boolean;
    gamificationEnabled?: boolean;
  };
  summary: PracticeRoundSummary;
  items: PracticeItem[];
}

export function getPracticeGuestToken(sessionId?: string | number | null): string | null {
  if (!sessionId) return null;
  try {
    return sessionStorage.getItem(`onthi247_practice_guest_${sessionId}`);
  } catch {
    return null;
  }
}

export function savePracticeGuestToken(sessionId: number, token: string): void {
  try {
    sessionStorage.setItem(`onthi247_practice_guest_${sessionId}`, token);
  } catch {
    // ignore
  }
}

export function PracticeTakePage() {
  const { sessionId, id: examIdOrCode } = useParams();
  const navigate = useNavigate();
  const { apiFetch, user, initialized, loading: authLoading, darkMode, toggleDarkMode } = useAuthStore();

  const [data, setData] = useState<PracticeSessionResponse | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'QUESTION' | 'SUMMARY'>('QUESTION');

  const [drafts, setDrafts] = useState<Record<number, string[]>>({});
  const [checking, setChecking] = useState(false);
  const [feedbackState, setFeedbackState] = useState<'idle' | 'wrong' | 'correct'>('idle');
  const [shakeKey, setShakeKey] = useState<string | null>(null);
  const [revealedAnswers, setRevealedAnswers] = useState<
    Record<
      number,
      {
        correctOptionIds: number[];
        correctOptionContents: string[];
        correctAnswer?: number | null;
        unit?: string | null;
        explanation?: string | null;
        statements?: PracticeStatement[];
        matchingPairs?: PracticeMatchingPair[];
        hotspots?: PracticeHotspot[];
      }
    >
  >({});

  const [loading, setLoading] = useState(true);
  const [creatingNextRound, setCreatingNextRound] = useState(false);
  const [error, setError] = useState('');
  const [tutorOpen, setTutorOpen] = useState(false);
  const [gamificationNotice, setGamificationNotice] = useState<string | null>(null);

  const questionStartRef = useRef<number>(Date.now());

  const practiceFetch = useCallback(
    async (url: string, init: RequestInit = {}, overrideSessionId?: number) => {
      const targetSid = overrideSessionId ?? sessionId;
      const gToken = getPracticeGuestToken(targetSid);
      const headers = new Headers(init.headers);
      if (gToken) {
        headers.set('x-guest-token', gToken);
      }
      return apiFetch(url, { ...init, headers });
    },
    [apiFetch, sessionId],
  );

  useEffect(() => {
    if (sessionId || !examIdOrCode || !initialized || authLoading) return;
    let cancelled = false;
    async function bootstrapFromExam() {
      setLoading(true);
      setError('');
      try {
        const isNumeric = /^\d+$/.test(examIdOrCode!);
        const endpoint = isNumeric
          ? `/api/exams/${examIdOrCode}/practice/start`
          : `/api/exam-links/${encodeURIComponent(examIdOrCode!)}/practice/start`;
        const res = await apiFetch(endpoint, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.error || 'Không thể bắt đầu luyện tập.');
        if (payload.guestToken && payload.session?.id) {
          savePracticeGuestToken(payload.session.id, payload.guestToken);
        }
        if (!cancelled) {
          navigate(`/practice/${payload.session.id}`, { replace: true });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Lỗi khởi tạo luyện tập.');
          setLoading(false);
        }
      }
    }
    void bootstrapFromExam();
    return () => {
      cancelled = true;
    };
  }, [apiFetch, authLoading, examIdOrCode, initialized, navigate, sessionId]);

  useEffect(() => {
    if (!sessionId || !initialized || authLoading) return;
    let cancelled = false;
    async function loadSession() {
      setLoading(true);
      setError('');
      try {
        const res = await practiceFetch(`/api/practice/${sessionId}`);
        const payload: PracticeSessionResponse & { error?: string } = await res.json();
        if (!res.ok) throw new Error(payload.error || 'Không thể tải phiên luyện tập.');
        if (cancelled) return;

        setData(payload);
        setRevealedAnswers({});
        const initialDrafts: Record<number, string[]> = {};
        for (const item of payload.items) {
          if (item.isCorrectFinal) {
            if (item.question.type === 'TRUE_FALSE_GROUP' && item.question.statements) {
              initialDrafts[item.questionId] = item.question.statements.map(
                (s) => `${s.id}:${s.isCorrectTrue ? 'T' : 'F'}`,
              );
            } else if (item.question.type === 'MATCHING' && item.question.matchingPairs) {
              initialDrafts[item.questionId] = item.question.matchingPairs
                .filter((p) => p.rightItem !== undefined)
                .map((p) => `${p.id}:${p.rightItem}`);
            } else if (item.question.type === 'IMAGE_HOTSPOT' && item.question.hotspots) {
              initialDrafts[item.questionId] = item.question.hotspots
                .filter((h) => h.label !== undefined)
                .map((h) => `${h.id}:${h.label}`);
            } else if (
              item.question.type === 'SHORT_ANSWER_NUMBER' &&
              item.correctAnswer !== undefined &&
              item.correctAnswer !== null
            ) {
              initialDrafts[item.questionId] = [String(item.correctAnswer)];
            } else if (item.question.type === 'FILL_BLANK' && item.fillBlankAnswer?.[0]) {
              initialDrafts[item.questionId] = [item.fillBlankAnswer[0]];
            } else {
              const cIds = item.question.options.filter((o) => o.isCorrect).map((o) => String(o.id));
              if (cIds.length > 0) initialDrafts[item.questionId] = cIds;
            }
          }
        }
        setDrafts(initialDrafts);

        const firstUnpassedIdx = payload.items.findIndex((i) => !i.isCorrectFinal);
        if (payload.session.status === 'COMPLETED' || firstUnpassedIdx === -1) {
          setCurrentIndex(Math.max(0, payload.items.length - 1));
          setViewMode('SUMMARY');
          setFeedbackState('idle');
        } else {
          setCurrentIndex(firstUnpassedIdx);
          setViewMode('QUESTION');
          setFeedbackState('idle');
          questionStartRef.current = Date.now();
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi tải phiên luyện tập.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadSession();
    return () => {
      cancelled = true;
    };
  }, [authLoading, initialized, practiceFetch, sessionId]);

  const currentItem = data?.items[currentIndex] ?? null;
  const currentSelected = useMemo(
    () => (currentItem ? drafts[currentItem.questionId] ?? [] : []),
    [currentItem, drafts],
  );

  const setQuestionSelected = (questionId: number, values: string[]) => {
    setDrafts((prev) => ({ ...prev, [questionId]: values }));
    if (feedbackState === 'wrong') {
      setFeedbackState('idle');
      setShakeKey(null);
    }
  };

  const handleToggleOption = (item: PracticeItem, optionId: number) => {
    if (item.isCorrectFinal) return;
    const optStr = String(optionId);
    if (item.question.type === 'MULTI_CHOICE') {
      const exists = currentSelected.includes(optStr);
      const next = exists
        ? currentSelected.filter((v) => v !== optStr)
        : [...currentSelected, optStr];
      setQuestionSelected(item.questionId, next);
    } else {
      setQuestionSelected(item.questionId, [optStr]);
    }
  };

  const handleTrueFalseStatementPick = (item: PracticeItem, stmtId: number, valueTrue: boolean) => {
    if (item.isCorrectFinal) return;
    const map = parseTrueFalseSelections(currentSelected);
    map.set(stmtId, valueTrue);
    const next = Array.from(map.entries()).map(([id, val]) => `${id}:${val ? 'T' : 'F'}`);
    setQuestionSelected(item.questionId, next);
  };

  const handleCheck = async () => {
    if (!data || !currentItem || checking || currentItem.isCorrectFinal) return;
    const elapsedSec = Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000));
    setChecking(true);
    setError('');
    try {
      const res = await practiceFetch(`/api/practice/${data.session.id}/check`, {
        method: 'POST',
        body: JSON.stringify({
          questionId: currentItem.questionId,
          selectedValues: currentSelected,
          deltaSeconds: elapsedSec,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Không thể kiểm tra đáp án.');

      questionStartRef.current = Date.now();

      if (payload.isCorrect) {
        setFeedbackState('correct');
        setShakeKey(null);
        if (payload.gamification) {
          const g = payload.gamification as {
            xpAwarded?: number;
            currentStreak?: number;
            newBadges?: { name: string }[];
          };
          const parts: string[] = [];
          if (g.xpAwarded) parts.push(`+${g.xpAwarded} XP`);
          if (g.currentStreak) parts.push(`Chuỗi ${g.currentStreak} ngày`);
          if (Array.isArray(g.newBadges) && g.newBadges.length > 0) {
            parts.push(`Huy hiệu mới: ${g.newBadges.map((b) => b.name).join(', ')}`);
          }
          if (parts.length > 0) {
            setGamificationNotice(parts.join(' · '));
            setTimeout(() => setGamificationNotice(null), 5000);
          }
        }
        setData((prev) => {
          if (!prev) return prev;
          const nextItems = prev.items.map((it) => {
            if (it.questionId !== currentItem.questionId) return it;
            const correctSet = new Set<number>(payload.correctOptionIds ?? []);
            const stmtMap = new Map<number, PracticeStatement>(
              (payload.statements ?? []).map((s: PracticeStatement) => [s.id, s]),
            );
            return {
              ...it,
              isCorrectFinal: true,
              explanation: payload.explanation ?? null,
              correctAnswer: payload.correctAnswer,
              fillBlankAnswer: payload.fillBlankAnswer,
              question: {
                ...it.question,
                options: it.question.options.map((o) => ({
                  ...o,
                  isCorrect: correctSet.has(o.id),
                })),
                statements: it.question.statements?.map((s) => {
                  const full = stmtMap.get(s.id);
                  return full ? { ...s, ...full } : s;
                }),
                matchingPairs: payload.matchingPairs ?? it.question.matchingPairs,
                hotspots: payload.hotspots ?? it.question.hotspots,
              },
            };
          });
          return {
            ...prev,
            session: {
              ...prev.session,
              status: payload.sessionCompleted ? 'COMPLETED' : prev.session.status,
            },
            summary: payload.summary ?? prev.summary,
            items: nextItems,
          };
        });
      } else {
        setFeedbackState('wrong');
        const currentKey = buildWrongSelectionKey(currentItem.question.type, currentSelected);
        setShakeKey(currentKey || 'input');
        setTimeout(() => setShakeKey(null), 450);

        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            items: prev.items.map((it) =>
              it.questionId !== currentItem.questionId
                ? it
                : {
                    ...it,
                    wrongAttempts: payload.wrongAttempts,
                    wrongOptionIds: payload.wrongOptionIds ?? it.wrongOptionIds,
                    hint: payload.hint ?? it.hint,
                    canRevealAnswer: Boolean(payload.canRevealAnswer),
                  },
            ),
          };
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi kiểm tra câu trả lời.');
    } finally {
      setChecking(false);
    }
  };

  const handleRevealAnswer = async () => {
    if (!data || !currentItem) return;
    try {
      const res = await practiceFetch(`/api/practice/${data.session.id}/reveal`, {
        method: 'POST',
        body: JSON.stringify({ questionId: currentItem.questionId }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Không thể xem đáp án.');
      setRevealedAnswers((prev) => ({
        ...prev,
        [currentItem.questionId]: payload,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xem đáp án.');
    }
  };

  const handleNext = () => {
    if (!data || !currentItem?.isCorrectFinal) return;
    setTutorOpen(false);
    if (currentIndex + 1 < data.items.length) {
      setCurrentIndex(currentIndex + 1);
      setFeedbackState('idle');
      setShakeKey(null);
      questionStartRef.current = Date.now();
    } else {
      setViewMode('SUMMARY');
    }
  };

  const handleRetryWrongRound = async () => {
    if (!data || creatingNextRound) return;
    setCreatingNextRound(true);
    setError('');
    try {
      const res = await practiceFetch(`/api/practice/${data.session.id}/retry-wrong`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Không thể tạo vòng luyện lại.');
      if (payload.alreadyMastered || !payload.nextSessionId) return;

      const existingGuest = getPracticeGuestToken(data.session.id);
      if (existingGuest) {
        savePracticeGuestToken(payload.nextSessionId, existingGuest);
      }
      navigate(`/practice/${payload.nextSessionId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo vòng luyện lại.');
    } finally {
      setCreatingNextRound(false);
    }
  };

  const handleRestartFullExam = async () => {
    if (!data || creatingNextRound) return;
    setCreatingNextRound(true);
    setError('');
    try {
      const endpoint = user
        ? `/api/exams/${data.exam.id}/practice/start`
        : `/api/exam-links/${encodeURIComponent(data.exam.examCode || String(data.exam.id))}/practice/start`;
      const res = await practiceFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ forceNew: true }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Không thể bắt đầu lại từ đầu.');

      const existingGuest = getPracticeGuestToken(data.session.id);
      const nextToken = payload.guestToken || existingGuest;
      if (nextToken && payload.session?.id) {
        savePracticeGuestToken(payload.session.id, nextToken);
      }
      navigate(`/practice/${payload.session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khởi tạo vòng mới.');
    } finally {
      setCreatingNextRound(false);
    }
  };

  if (loading || !initialized || authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm">
        Đang tải phiên luyện tập...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
        <div role="alert" className="max-w-md w-full p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <p className="font-semibold text-red-600 dark:text-red-400">{error}</p>
          <Link
            to={user ? '/dashboard' : '/'}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại</span>
          </Link>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { exam, session, summary, items } = data;
  const introHref = exam.examCode ? `/exam/${exam.examCode}/intro` : `/exam/${exam.id}/intro`;
  const config = exam.practiceConfig;
  const passedCount = items.filter((it) => it.isCorrectFinal).length;
  const progressPct = items.length > 0 ? Math.round((passedCount / items.length) * 100) : 0;

  const answerProgress = currentItem
    ? getQuestionAnswerProgress(currentItem.question, currentSelected)
    : { answered: false, completedParts: 0, totalParts: 1 };
  const currentKey = currentItem
    ? buildWrongSelectionKey(currentItem.question.type, currentSelected)
    : null;
  const isDuplicateWrongSubmission = Boolean(
    currentItem &&
      currentKey &&
      currentItem.wrongOptionIds.includes(currentKey) &&
      (config.excludeWrongOptionAfterFail ||
        currentItem.question.type === 'MULTI_CHOICE' ||
        currentItem.question.type === 'TRUE_FALSE_GROUP' ||
        currentItem.question.type === 'SHORT_ANSWER_NUMBER' ||
        currentItem.question.type === 'FILL_BLANK' ||
        currentItem.question.type === 'MATCHING' ||
        currentItem.question.type === 'IMAGE_HOTSPOT'),
  );

  const ringRadius = 52;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringStrokeDashoffset =
    ringCircumference - (summary.masteryPercent / 100) * ringCircumference;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={introHref}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              aria-label="Thoát luyện tập"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                  <GraduationCap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Luyện tập
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold whitespace-nowrap shrink-0">
                  Vòng {session.round}
                </span>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline truncate">{exam.subjectName}</span>
              </div>
              <h1 className="text-sm sm:text-base font-bold truncate">{exam.title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs sm:text-sm font-mono font-bold tabular-nums text-slate-700 dark:text-slate-200">
              {viewMode === 'SUMMARY'
                ? `${passedCount}/${items.length} hoàn thành`
                : `Câu ${currentIndex + 1}/${items.length}`}
            </span>
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={darkMode ? 'Chế độ sáng' : 'Chế độ tối'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="max-w-4xl mx-auto mt-2.5 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto p-4 sm:p-6 lg:p-8 flex flex-col justify-start">
        {error && (
          <div role="alert" className="mb-4 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {gamificationNotice && (
          <div
            role="status"
            className="mb-4 px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-2"
          >
            <Award className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            <span>{gamificationNotice}</span>
          </div>
        )}
        {viewMode === 'QUESTION' && currentItem && (
          <div className="mb-4">
            <AccessibilityToolbar
              readAloudText={`${currentItem.question.content} ${currentItem.question.options
                .map((o, idx) => `${String.fromCharCode(65 + idx)}: ${o.content}`)
                .join('. ')}`}
            />
          </div>
        )}

        {viewMode === 'SUMMARY' ? (
          <section className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-7 animate-practice-pop">
            <div className="flex flex-col sm:flex-row items-center gap-6 pb-6 border-b border-slate-200 dark:border-slate-800">
              <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
                <svg className="w-32 h-32 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                  <circle
                    cx="60"
                    cy="60"
                    r={ringRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="10"
                    className="text-slate-200 dark:text-slate-800"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r={ringRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringStrokeDashoffset}
                    className="text-emerald-600 dark:text-emerald-500 transition-all duration-500"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {summary.masteryPercent}%
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {summary.masteredCount}/{summary.initialTotalCount} câu
                  </span>
                </div>
              </div>

              <div className="space-y-2 text-center sm:text-left">
                {summary.wrongQuestionIds.length === 0 ? (
                  <>
                    <div className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      <Award className="w-4 h-4" aria-hidden="true" />
                      <span>Hoàn thành mục tiêu luyện tập</span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                      Bạn đã nắm vững toàn bộ {summary.initialTotalCount} câu trong đề này!
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      Hoàn tất sau {session.round} vòng ôn luyện, không còn câu nào trả lời sai.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                      Tổng kết Vòng {session.round}
                    </p>
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                      Còn {summary.wrongQuestionIds.length} câu cần luyện lại
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      Luyện lại riêng những câu từng chọn nhầm để ghi nhớ chắc chắn hơn.
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Đúng ngay lần đầu</p>
                <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                  {summary.firstTryCorrectCount}/{summary.totalInRound}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Câu có lần thử sai</p>
                <p className="text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                  {summary.retriedCount} câu
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Lượt sai TB / câu</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">
                  {summary.avgWrongAttempts.toFixed(2)}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Thời gian vòng này</p>
                <p className="text-sm font-bold font-mono tabular-nums mt-2">
                  {formatDurationSeconds(summary.totalTimeSeconds)}
                </p>
              </div>
            </div>

            {summary.wrongQuestionIds.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-bold">
                  Danh sách câu đã trả lời sai trong vòng này ({summary.wrongQuestionIds.length})
                </h3>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                  {items
                    .filter((it) => it.wrongAttempts > 0)
                    .map((it, idx) => (
                      <div key={it.questionId} className="p-4 flex items-start justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                            Câu #{idx + 1} · {formatQuestionType(it.question.type)}
                          </p>
                          <div className="text-sm font-medium line-clamp-2">
                            <MathText text={it.question.content} />
                          </div>
                        </div>
                        <span className="shrink-0 text-xs font-mono font-semibold text-red-600 dark:text-red-400 tabular-nums">
                          Sai {it.wrongAttempts} lần
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {summary.wrongQuestionIds.length > 0 && (
                <button
                  type="button"
                  disabled={creatingNextRound}
                  onClick={handleRetryWrongRound}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {creatingNextRound
                      ? 'Đang tạo vòng luyện lại...'
                      : `Luyện lại ${summary.wrongQuestionIds.length} câu đã sai`}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={creatingNextRound}
                onClick={handleRestartFullExam}
                className={`inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold transition-colors disabled:opacity-60 ${
                  summary.wrongQuestionIds.length === 0
                    ? 'bg-blue-700 hover:bg-blue-800 text-white'
                    : 'border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Làm lại toàn bộ đề</span>
              </button>

              <Link
                to={introHref}
                className="px-5 py-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold"
              >
                Về trang thông tin đề
              </Link>
            </div>
          </section>
        ) : currentItem ? (
          <section className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  Câu {currentIndex + 1}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatQuestionType(currentItem.question.type)}</span>
                <span aria-hidden="true">·</span>
                <span>{formatDifficulty(currentItem.question.difficulty)}</span>
                {currentItem.question.chapter && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{currentItem.question.chapter}</span>
                  </>
                )}
              </div>

              {currentItem.wrongAttempts > 0 && (
                <span className="font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                  Lần thử: {currentItem.wrongAttempts + 1}
                </span>
              )}
            </div>

            <div className="text-base sm:text-lg font-medium leading-relaxed text-slate-900 dark:text-white">
              <MathText text={currentItem.question.content} />
            </div>

            {currentItem.question.imageUrl && (
              <ResilientImage
                src={currentItem.question.imageUrl}
                alt={`Hình minh họa câu ${currentIndex + 1}`}
                className="max-h-72 rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
              />
            )}

            {/* Answer Controls for All 8 Question Types */}
            {currentItem.question.type === 'MATCHING' ? (
              <MatchingQuestionControl
                pairs={currentItem.question.matchingPairs ?? []}
                rightOptions={currentItem.question.shuffledRightOptions ?? []}
                selectedValues={currentSelected}
                disabled={currentItem.isCorrectFinal}
                revealAnswers={currentItem.isCorrectFinal}
                onChange={(vals) => setQuestionSelected(currentItem.questionId, vals)}
              />
            ) : currentItem.question.type === 'IMAGE_HOTSPOT' ? (
              <HotspotQuestionControl
                baseImageUrl={currentItem.question.baseImageUrl}
                hotspots={currentItem.question.hotspots ?? []}
                labelChoices={currentItem.question.shuffledHotspotLabels ?? []}
                selectedValues={currentSelected}
                disabled={currentItem.isCorrectFinal}
                revealAnswers={currentItem.isCorrectFinal}
                onChange={(vals) => setQuestionSelected(currentItem.questionId, vals)}
              />
            ) : currentItem.question.type === 'TRUE_FALSE_GROUP' &&
              currentItem.question.statements ? (
              <div className="space-y-3">
                {(() => {
                  const chosenMap = parseTrueFalseSelections(currentSelected);
                  const revealed = revealedAnswers[currentItem.questionId];
                  const revealedStmtMap = new Map(
                    (revealed?.statements ?? []).map((s) => [s.id, s]),
                  );
                  return currentItem.question.statements.map((stmt) => {
                    const pickedVal = chosenMap.get(stmt.id);
                    const fullStmt = revealedStmtMap.get(stmt.id) ?? stmt;
                    return (
                      <div
                        key={stmt.id}
                        className={`p-4 rounded-xl border space-y-2 transition-colors ${
                          currentItem.isCorrectFinal
                            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/25'
                            : shakeKey
                              ? 'border-red-300 dark:border-red-800 bg-red-50/40 dark:bg-red-950/20 animate-practice-shake'
                              : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="text-sm leading-relaxed">
                            <span className="font-mono font-bold mr-1.5">{stmt.label})</span>
                            <MathText text={stmt.content} />
                          </div>

                          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden shrink-0 self-start sm:self-auto">
                            <button
                              type="button"
                              disabled={currentItem.isCorrectFinal}
                              onClick={() => handleTrueFalseStatementPick(currentItem, stmt.id, true)}
                              className={`px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                                pickedVal === true
                                  ? 'bg-blue-700 text-white'
                                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              Đúng
                            </button>
                            <button
                              type="button"
                              disabled={currentItem.isCorrectFinal}
                              onClick={() => handleTrueFalseStatementPick(currentItem, stmt.id, false)}
                              className={`px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                                pickedVal === false
                                  ? 'bg-blue-700 text-white'
                                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              Sai
                            </button>
                          </div>
                        </div>

                        {(currentItem.isCorrectFinal || revealed) &&
                          fullStmt.isCorrectTrue !== undefined && (
                            <p className="text-xs text-emerald-700 dark:text-emerald-300 pt-1">
                              Đáp án đúng: <strong>{fullStmt.isCorrectTrue ? 'Đúng' : 'Sai'}</strong>
                              {fullStmt.explanation ? ` — ${fullStmt.explanation}` : ''}
                            </p>
                          )}
                      </div>
                    );
                  });
                })()}
              </div>
            ) : currentItem.question.type === 'SHORT_ANSWER_NUMBER' ||
              currentItem.question.type === 'FILL_BLANK' ? (
              <div className="space-y-2">
                <label htmlFor="practice-text-input" className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {currentItem.question.type === 'SHORT_ANSWER_NUMBER'
                    ? `Nhập đáp án số (${formatNumericFormat(currentItem.question.answerFormat)}):`
                    : 'Nhập đáp án của bạn:'}
                </label>
                <div className={`flex items-center gap-2.5 ${shakeKey ? 'animate-practice-shake' : ''}`}>
                  <input
                    id="practice-text-input"
                    type="text"
                    disabled={currentItem.isCorrectFinal}
                    value={currentSelected[0] ?? ''}
                    onChange={(e) => setQuestionSelected(currentItem.questionId, [e.target.value])}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && answerProgress.answered && !isDuplicateWrongSubmission) {
                        e.preventDefault();
                        void handleCheck();
                      }
                    }}
                    placeholder={
                      currentItem.question.type === 'SHORT_ANSWER_NUMBER'
                        ? 'VD: 12.5 hoặc 3/4'
                        : 'Nhập câu trả lời...'
                    }
                    className={`flex-1 px-4 py-3 rounded-xl border text-base font-mono transition-colors ${
                      currentItem.isCorrectFinal
                        ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30'
                        : shakeKey
                          ? 'border-red-500 bg-red-50/40 dark:bg-red-950/20'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950'
                    }`}
                  />
                  {currentItem.question.unit && (
                    <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                      {currentItem.question.unit}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {currentItem.question.options.map((opt, oIdx) => {
                  const optStr = String(opt.id);
                  const isSelected = currentSelected.includes(optStr);
                  const isSingle = currentItem.question.type !== 'MULTI_CHOICE';
                  const isKnownWrongSingle =
                    isSingle &&
                    config.excludeWrongOptionAfterFail &&
                    currentItem.wrongOptionIds.includes(optStr);
                  const isCorrectOpt = currentItem.isCorrectFinal && Boolean(opt.isCorrect);
                  const isShaking =
                    shakeKey !== null &&
                    ((isSingle && shakeKey === optStr) || (!isSingle && isSelected));

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={currentItem.isCorrectFinal || isKnownWrongSingle}
                      onClick={() => handleToggleOption(currentItem, opt.id)}
                      className={`w-full text-left flex items-start gap-3 p-4 rounded-xl border transition-colors ${
                        isShaking ? 'animate-practice-shake' : ''
                      } ${
                        isCorrectOpt
                          ? 'border-emerald-500 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100'
                          : isKnownWrongSingle
                            ? 'border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/20 text-slate-400 dark:text-slate-500 line-through cursor-not-allowed'
                            : isSelected
                              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                          isCorrectOpt
                            ? 'bg-emerald-600 text-white'
                            : isKnownWrongSingle
                              ? 'bg-red-200 dark:bg-red-900/60 text-red-700 dark:text-red-300'
                              : isSelected
                                ? 'bg-blue-700 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {String.fromCharCode(65 + oIdx)}
                      </span>
                      <div className="min-w-0 flex-1 text-sm sm:text-base pt-0.5">
                        <MathText text={opt.content} />
                      </div>
                      {isCorrectOpt && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      {isKnownWrongSingle && !isCorrectOpt && (
                        <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-1" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Instant Practice Feedback Panel */}
            {currentItem.isCorrectFinal ? (
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 space-y-2 animate-practice-pop">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Chính xác! Bạn có thể chuyển sang câu tiếp theo.</span>
                </div>
                {currentItem.explanation && (
                  <div className="text-xs sm:text-sm text-emerald-900/90 dark:text-emerald-100 leading-relaxed pt-1">
                    <strong>Giải thích: </strong>
                    <MathText text={currentItem.explanation} />
                  </div>
                )}
              </div>
            ) : (
              <>
                {feedbackState === 'wrong' && (
                  <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-red-800 dark:text-red-300">
                      <HelpCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Chưa đúng, thử lại nhé</span>
                    </div>
                    {currentItem.canRevealAnswer && !revealedAnswers[currentItem.questionId] && (
                      <button
                        type="button"
                        onClick={handleRevealAnswer}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-100/60"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Xem đáp án</span>
                      </button>
                    )}
                  </div>
                )}

                {currentItem.hint && (
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 flex items-start gap-2.5 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
                    <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                    <div>
                      <strong>Gợi ý: </strong>
                      <MathText text={currentItem.hint} />
                    </div>
                  </div>
                )}

                {revealedAnswers[currentItem.questionId] && (
                  <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 space-y-1.5 text-xs sm:text-sm text-blue-900 dark:text-blue-200">
                    <p className="font-bold">Đáp án tham khảo:</p>
                    {revealedAnswers[currentItem.questionId].matchingPairs && (
                      <ul className="space-y-1 text-xs">
                        {revealedAnswers[currentItem.questionId].matchingPairs!.map((p, i) => (
                          <li key={p.id}>
                            {i + 1}. {p.leftItem} → <strong>{p.rightItem}</strong>
                          </li>
                        ))}
                      </ul>
                    )}
                    {revealedAnswers[currentItem.questionId].hotspots && (
                      <ul className="space-y-1 text-xs">
                        {revealedAnswers[currentItem.questionId].hotspots!.map((h, i) => (
                          <li key={h.id}>
                            Vị trí #{i + 1}: <strong>{h.label}</strong>
                          </li>
                        ))}
                      </ul>
                    )}
                    {revealedAnswers[currentItem.questionId].correctAnswer !== undefined ? (
                      <p className="font-mono">
                        {revealedAnswers[currentItem.questionId].correctAnswer}{' '}
                        {revealedAnswers[currentItem.questionId].unit ?? ''}
                      </p>
                    ) : revealedAnswers[currentItem.questionId].correctOptionContents.length > 0 ? (
                      <div className="font-medium">
                        <MathText
                          text={revealedAnswers[currentItem.questionId].correctOptionContents.join(', ')}
                        />
                      </div>
                    ) : null}
                    {revealedAnswers[currentItem.questionId].explanation && (
                      <p className="text-xs leading-relaxed">
                        <MathText text={revealedAnswers[currentItem.questionId].explanation!} />
                      </p>
                    )}
                    <p className="text-[11px] opacity-80">
                      Hãy chọn hoặc nhập lại đáp án đúng ở trên rồi bấm Kiểm tra để qua câu tiếp theo.
                    </p>
                  </div>
                )}
              </>
            )}

            {(currentItem.isCorrectFinal || currentItem.wrongAttempts > 0) && (
              <div className="flex justify-start">
                <button
                  type="button"
                  onClick={() => setTutorOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-xs font-semibold transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Hỏi AI giải thích thêm</span>
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => {
                  setTutorOpen(false);
                  setCurrentIndex((i) => Math.max(0, i - 1));
                  setFeedbackState('idle');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Câu trước</span>
              </button>

              {!currentItem.isCorrectFinal ? (
                <button
                  type="button"
                  disabled={checking || !answerProgress.answered || isDuplicateWrongSubmission}
                  onClick={handleCheck}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50 transition-colors"
                >
                  <span>{checking ? 'Đang kiểm tra...' : 'Kiểm tra'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors"
                >
                  <span>
                    {currentIndex + 1 < items.length ? 'Câu tiếp theo' : 'Xem tổng kết vòng'}
                  </span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </section>
        ) : null}
      </main>

      {currentItem && (
        <AiTutorDrawer
          key={`practice-${exam.id}-${currentItem.questionId}`}
          open={tutorOpen}
          onClose={() => setTutorOpen(false)}
          examId={exam.id}
          questionId={currentItem.questionId}
          questionContent={currentItem.question.content}
          contextMode="PRACTICE"
        />
      )}
    </div>
  );
}
