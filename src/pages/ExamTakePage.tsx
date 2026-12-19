import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Grid,
  KeyRound,
  Maximize2,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AccessibilityToolbar } from '../components/AccessibilityToolbar';
import { HotspotQuestionControl, MatchingQuestionControl } from '../components/InteractiveQuestionTypes';
import { MathText } from '../components/MathText';
import { ResilientImage } from '../components/ResilientImage';
import { formatDifficulty, formatQuestionType } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';
import {
  loadStoredGuestToken,
  saveStoredGuestToken,
  useExamStore,
} from '../stores/examStore';
import { getQuestionAnswerProgress, parseTrueFalseSelections } from '../utils/examLogic';
import { getOrCreateDeviceToken } from './ExamIntroPage';

function sanitizeNumericInput(raw: string, allowFraction: boolean): string {
  const pattern = allowFraction ? /[^0-9.,\-/]/g : /[^0-9.,\-]/g;
  return raw.replace(pattern, '');
}

export function ExamTakePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = (location.state as { examPassword?: string } | null) ?? null;

  const { apiFetch, user, initialized, loading: authLoading } = useAuthStore();
  const isNumericId = Boolean(id && /^\d+$/.test(id));

  const {
    submissionId,
    examCode,
    examTitle,
    guestToken,
    proctoringEnabled,
    proctoringConfig,
    deviceToken,
    variantCode,
    violationCount,
    questions,
    currentIndex,
    answers,
    flagged,
    tabSwitchCount,
    secondsLeft,
    saveStatus,
    initSession,
    setCurrentIndex,
    setAnswer,
    toggleFlag,
    incrementTabSwitch,
    setViolationCount,
    tickSecond,
    setSaveStatus,
    clearSession,
  } = useExamStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [requiresPasswordPrompt, setRequiresPasswordPrompt] = useState(false);
  const [passwordInput, setPasswordInput] = useState(routeState?.examPassword ?? '');
  const [passwordError, setPasswordError] = useState('');

  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [tabWarningOpen, setTabWarningOpen] = useState(false);
  const [proctorWarningMessage, setProctorWarningMessage] = useState<string | null>(null);
  const [deviceConflictMessage, setDeviceConflictMessage] = useState<string | null>(null);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraUnavailable, setCameraUnavailable] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const hasEnteredFullscreenRef = useRef(false);

  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipStreamRef = useRef<MediaStream | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const hasSubmittedRef = useRef(false);

  const resolveGuestTokenHeader = useCallback(
    (subId: number | null): Record<string, string> => {
      const token = guestToken ?? (subId ? loadStoredGuestToken(subId) : null);
      return token ? { 'X-Guest-Token': token } : {};
    },
    [guestToken],
  );

  const startOrResumeExam = useCallback(
    async (pwOverride?: string) => {
      if (!id) return;
      const examParam = id;
      setLoading(true);
      setError('');
      setPasswordError('');
      const devToken = getOrCreateDeviceToken();

      try {
        if (isNumericId) {
          const res = await apiFetch(`/api/exams/${examParam}/start`, {
            method: 'POST',
            body: JSON.stringify({
              examPassword: pwOverride ?? (routeState?.examPassword || undefined),
              deviceToken: devToken,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            if (data.requiresPassword) {
              setRequiresPasswordPrompt(true);
              if (pwOverride !== undefined) {
                setPasswordError(data.error || 'Mật khẩu vào thi không chính xác.');
              }
              setLoading(false);
              return;
            }
            throw new Error(data.error || 'Không thể bắt đầu làm bài.');
          }
          setRequiresPasswordPrompt(false);
          initSession({
            submissionId: data.submission.id,
            examCode: data.exam.examCode ?? null,
            examTitle: data.exam.title,
            durationMinutes: data.exam.duration,
            startedAt: data.submission.startedAt,
            proctoringEnabled: Boolean(data.exam.proctoringEnabled),
            proctoringConfig: data.exam.proctoringConfig ?? null,
            deviceToken: data.deviceToken ?? devToken,
            variantCode: data.submission.variantCode ?? null,
            violationCount: data.submission.proctoringViolationCount ?? 0,
            questions: data.questions,
            serverAnswers: data.submission.answers || {},
            serverFlagged: data.submission.flagged || [],
            serverTabSwitchCount: data.submission.tabSwitchCount || 0,
          });
        } else {
          const normalizedCode = examParam.trim().toUpperCase();
          let activeGuestToken: string | null = null;
          try {
            const raw = sessionStorage.getItem(`onthi247_active_guest_exam_${normalizedCode}`);
            if (raw) {
              const parsed = JSON.parse(raw) as { guestToken?: string };
              activeGuestToken = parsed.guestToken ?? null;
            }
          } catch {
            // ignore
          }

          if (!user && !activeGuestToken) {
            navigate(`/exam/${normalizedCode}/intro`, { replace: true });
            return;
          }

          const headers: Record<string, string> = {};
          if (activeGuestToken) headers['X-Guest-Token'] = activeGuestToken;

          const res = await apiFetch(`/api/exam-links/${encodeURIComponent(normalizedCode)}/start`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              examPassword: pwOverride ?? (routeState?.examPassword || undefined),
              deviceToken: devToken,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            if (data.requiresPassword) {
              setRequiresPasswordPrompt(true);
              if (pwOverride !== undefined) {
                setPasswordError(data.error || 'Mật khẩu vào thi không chính xác.');
              }
              setLoading(false);
              return;
            }
            throw new Error(data.error || 'Không thể bắt đầu làm bài.');
          }
          setRequiresPasswordPrompt(false);

          const tok = data.guestToken ?? activeGuestToken ?? null;
          if (tok) {
            saveStoredGuestToken(data.submission.id, tok, normalizedCode);
          }

          initSession({
            submissionId: data.submission.id,
            examCode: normalizedCode,
            examTitle: data.exam.title,
            durationMinutes: data.exam.duration,
            startedAt: data.submission.startedAt,
            guestToken: tok,
            proctoringEnabled: Boolean(data.exam.proctoringEnabled),
            proctoringConfig: data.exam.proctoringConfig ?? null,
            deviceToken: data.deviceToken ?? devToken,
            variantCode: data.submission.variantCode ?? null,
            violationCount: data.submission.proctoringViolationCount ?? 0,
            questions: data.questions,
            serverAnswers: data.submission.answers || {},
            serverFlagged: data.submission.flagged || [],
            serverTabSwitchCount: data.submission.tabSwitchCount || 0,
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Lỗi khởi tạo bài thi.');
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, id, initSession, isNumericId, navigate, routeState?.examPassword, user],
  );

  useEffect(() => {
    if (!initialized || authLoading || !id) return;
    if (isNumericId && !user) {
      navigate(`/login?redirect=${encodeURIComponent(`/exam/${id}/intro`)}`, { replace: true });
      return;
    }

    const storeSnapshot = useExamStore.getState();
    if (
      !isNumericId &&
      storeSnapshot.submissionId &&
      storeSnapshot.examCode?.toUpperCase() === id.toUpperCase() &&
      storeSnapshot.questions.length > 0
    ) {
      setLoading(false);
      return;
    }

    hasSubmittedRef.current = false;
    void startOrResumeExam();
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, [authLoading, id, initialized, isNumericId, navigate, startOrResumeExam, user]);

  const handlePasswordSubmit = (e: FormEvent) => {
    e.preventDefault();
    void startOrResumeExam(passwordInput.trim());
  };

  const syncToServer = useCallback(
    async (
      targetSubId: number,
      nextAnswers: Record<string, string[]>,
      nextFlagged: number[],
      nextTabSwitches: number,
    ) => {
      if (hasSubmittedRef.current) return;
      try {
        setSaveStatus('saving');
        const headers: Record<string, string> = {
          ...resolveGuestTokenHeader(targetSubId),
        };
        const activeDevToken = useExamStore.getState().deviceToken ?? deviceToken;
        if (activeDevToken) headers['X-Device-Token'] = activeDevToken;

        const res = await apiFetch(`/api/submissions/${targetSubId}/autosave`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            answers: nextAnswers,
            flagged: nextFlagged,
            tabSwitchCount: nextTabSwitches,
          }),
        });
        if (hasSubmittedRef.current) return;
        if (res.status === 409) {
          const payload = await res.json().catch(() => ({}));
          if (payload.code === 'MULTIPLE_DEVICE_CONFLICT') {
            setDeviceConflictMessage(
              payload.error || 'Bài thi đang được mở trên một thiết bị hoặc phiên trình duyệt khác.',
            );
          }
          setSaveStatus('error');
          return;
        }
        if (res.ok) {
          setSaveStatus('saved');
        } else {
          setSaveStatus('error');
        }
      } catch {
        if (!hasSubmittedRef.current) setSaveStatus('error');
      }
    },
    [apiFetch, deviceToken, resolveGuestTokenHeader, setSaveStatus],
  );

  const handleFinalSubmit = useCallback(async () => {
    if (!submissionId || hasSubmittedRef.current) return;
    hasSubmittedRef.current = true;
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (pipStreamRef.current) {
      pipStreamRef.current.getTracks().forEach((t) => t.stop());
      pipStreamRef.current = null;
    }
    setSubmitting(true);
    try {
      const state = useExamStore.getState();
      const guestHdr = state.guestToken
        ? { 'X-Guest-Token': state.guestToken }
        : resolveGuestTokenHeader(submissionId);
      const res = await apiFetch(`/api/submissions/${submissionId}/submit`, {
        method: 'POST',
        headers: guestHdr,
        body: JSON.stringify({
          answers: state.answers,
          flagged: state.flagged,
          tabSwitchCount: state.tabSwitchCount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        hasSubmittedRef.current = false;
        throw new Error(data.error || 'Nộp bài thất bại.');
      }
      const tokenToKeep = state.guestToken ?? loadStoredGuestToken(submissionId);
      if (tokenToKeep) {
        saveStoredGuestToken(submissionId, tokenToKeep, state.examCode ?? examCode);
      }
      clearSession(submissionId);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => undefined);
      }
      navigate(`/submissions/${submissionId}/result`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể nộp bài.');
      setSubmitting(false);
      setShowSubmitModal(false);
    }
  }, [apiFetch, clearSession, examCode, navigate, resolveGuestTokenHeader, submissionId]);

  const logProctoringEvent = useCallback(
    async (
      type:
        | 'TAB_SWITCH'
        | 'FULLSCREEN_EXIT'
        | 'COPY_ATTEMPT'
        | 'CAMERA_SNAPSHOT'
        | 'FACE_NOT_DETECTED'
        | 'MIC_ANOMALY',
      snapshotDataUrl?: string | null,
      metadata?: Record<string, unknown>,
    ) => {
      if (!submissionId || hasSubmittedRef.current) return;
      try {
        const res = await apiFetch(`/api/submissions/${submissionId}/proctoring-events`, {
          method: 'POST',
          headers: resolveGuestTokenHeader(submissionId),
          body: JSON.stringify({
            type,
            snapshotDataUrl: snapshotDataUrl ?? undefined,
            metadata: metadata ?? undefined,
          }),
        });
        if (!res.ok) return;
        const payload = await res.json();
        if (typeof payload.violationCount === 'number') {
          setViolationCount(payload.violationCount);
        }
        if (payload.actionSuggested === 'AUTO_SUBMIT' && !hasSubmittedRef.current) {
          setProctorWarningMessage(
            'Bạn đã vượt quá số lần vi phạm quy chế thi cho phép. Hệ thống đang tự động nộp bài.',
          );
          void handleFinalSubmit();
        } else if (payload.actionSuggested === 'WARN') {
          const reasonLabel =
            type === 'TAB_SWITCH'
              ? 'rời khỏi cửa sổ thi'
              : type === 'FULLSCREEN_EXIT'
                ? 'thoát chế độ toàn màn hình'
                : type === 'COPY_ATTEMPT'
                  ? 'thao tác sao chép / chuột phải'
                  : 'vi phạm quy chế giám sát';
          setProctorWarningMessage(
            `Cảnh báo giám sát: Phát hiện ${reasonLabel} (Tổng số vi phạm: ${payload.violationCount}).`,
          );
        }
      } catch {
        // ignore network hiccup
      }
    },
    [apiFetch, handleFinalSubmit, resolveGuestTokenHeader, setViolationCount, submissionId],
  );

  // Countdown timer
  useEffect(() => {
    if (loading || !submissionId || error) return;
    const interval = window.setInterval(() => {
      const remaining = tickSecond();
      if (remaining === 0 && !hasSubmittedRef.current) {
        void handleFinalSubmit();
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [loading, submissionId, error, tickSecond, handleFinalSubmit]);

  // Anti-cheat tab switch detection
  useEffect(() => {
    if (loading || !submissionId) return;
    const handleVisibility = () => {
      if (document.hidden && !hasSubmittedRef.current) {
        const nextCount = incrementTabSwitch();
        setTabWarningOpen(true);
        const state = useExamStore.getState();
        void syncToServer(submissionId, state.answers, state.flagged, nextCount);
        if (proctoringEnabled && (proctoringConfig?.detectTabSwitch ?? true)) {
          void logProctoringEvent('TAB_SWITCH', null, { tabSwitchCount: nextCount });
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [
    loading,
    submissionId,
    incrementTabSwitch,
    syncToServer,
    proctoringEnabled,
    proctoringConfig?.detectTabSwitch,
    logProctoringEvent,
  ]);

  // Proctoring: Copy/Paste/ContextMenu lock
  useEffect(() => {
    if (loading || !submissionId || !proctoringEnabled || !proctoringConfig?.blockCopyPaste) {
      return;
    }
    const handleBlocked = (e: Event) => {
      e.preventDefault();
      void logProctoringEvent('COPY_ATTEMPT', null, { event: e.type });
    };
    document.addEventListener('copy', handleBlocked);
    document.addEventListener('cut', handleBlocked);
    document.addEventListener('contextmenu', handleBlocked);
    return () => {
      document.removeEventListener('copy', handleBlocked);
      document.removeEventListener('cut', handleBlocked);
      document.removeEventListener('contextmenu', handleBlocked);
    };
  }, [loading, submissionId, proctoringEnabled, proctoringConfig?.blockCopyPaste, logProctoringEvent]);

  // Proctoring: Fullscreen tracking
  useEffect(() => {
    if (loading || !submissionId || !proctoringEnabled || !proctoringConfig?.lockFullscreen) {
      return;
    }
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) {
        hasEnteredFullscreenRef.current = true;
      } else if (hasEnteredFullscreenRef.current && !hasSubmittedRef.current) {
        void logProctoringEvent('FULLSCREEN_EXIT');
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [loading, submissionId, proctoringEnabled, proctoringConfig?.lockFullscreen, logProctoringEvent]);

  // Proctoring: Webcam PiP + periodic snapshots
  useEffect(() => {
    if (loading || !submissionId || !proctoringEnabled || !proctoringConfig?.requireCamera) {
      return;
    }
    let cancelled = false;
    let snapshotTimer: number | null = null;

    async function initCam() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraUnavailable(true);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        pipStreamRef.current = stream;
        if (pipVideoRef.current) {
          pipVideoRef.current.srcObject = stream;
        }
        setCameraReady(true);

        const intervalMs = Math.max(15, proctoringConfig?.snapshotIntervalSeconds ?? 45) * 1000;
        snapshotTimer = window.setInterval(() => {
          if (hasSubmittedRef.current || !pipVideoRef.current) return;
          const video = pipVideoRef.current;
          if (video.videoWidth === 0 || video.videoHeight === 0) return;
          const canvas = document.createElement('canvas');
          canvas.width = 240;
          canvas.height = 180;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const jpeg = canvas.toDataURL('image/jpeg', 0.65);
          void logProctoringEvent('CAMERA_SNAPSHOT', jpeg);
        }, intervalMs);
      } catch {
        setCameraUnavailable(true);
      }
    }

    void initCam();

    return () => {
      cancelled = true;
      if (snapshotTimer) window.clearInterval(snapshotTimer);
      if (pipStreamRef.current) {
        pipStreamRef.current.getTracks().forEach((t) => t.stop());
        pipStreamRef.current = null;
      }
    };
  }, [
    loading,
    submissionId,
    proctoringEnabled,
    proctoringConfig?.requireCamera,
    proctoringConfig?.snapshotIntervalSeconds,
    logProctoringEvent,
  ]);

  const enterFullscreen = () => {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => undefined);
    }
  };

  const scheduleAutosave = (
    nextAnswers: Record<string, string[]>,
    nextFlagged: number[],
    nextTabSwitches: number,
  ) => {
    if (!submissionId || hasSubmittedRef.current) return;
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      if (!hasSubmittedRef.current) {
        void syncToServer(submissionId, nextAnswers, nextFlagged, nextTabSwitches);
      }
    }, 350);
  };

  const currentQuestion = questions[currentIndex];
  const answeredCount = questions.filter((q) =>
    getQuestionAnswerProgress(q, answers[String(q.id)]).answered,
  ).length;
  const unansweredCount = questions.length - answeredCount;

  const isLowTime = secondsLeft > 0 && secondsLeft <= 300;
  const isFinalMinute = secondsLeft > 0 && secondsLeft <= 60;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleSelectOption = (questionId: number, optionId: number, type: string) => {
    const key = String(questionId);
    const current = answers[key] ?? [];
    let nextValues: string[];

    if (type === 'MULTI_CHOICE') {
      const idStr = String(optionId);
      nextValues = current.includes(idStr)
        ? current.filter((v) => v !== idStr)
        : [...current, idStr];
    } else {
      nextValues = [String(optionId)];
    }

    setAnswer(questionId, nextValues);
    const nextMap = { ...answers, [key]: nextValues };
    scheduleAutosave(nextMap, flagged, tabSwitchCount);
  };

  const handleToggleTrueFalseStatement = (
    questionId: number,
    statementId: number,
    choice: 'T' | 'F',
  ) => {
    const key = String(questionId);
    const current = answers[key] ?? [];
    const prefix = `${statementId}:`;
    const filtered = current.filter((v) => !v.startsWith(prefix));
    const nextValues = [...filtered, `${statementId}:${choice}`];

    setAnswer(questionId, nextValues);
    const nextMap = { ...answers, [key]: nextValues };
    scheduleAutosave(nextMap, flagged, tabSwitchCount);
  };

  const handleArrayAnswerChange = (questionId: number, nextValues: string[]) => {
    const key = String(questionId);
    setAnswer(questionId, nextValues);
    const nextMap = { ...answers, [key]: nextValues };
    scheduleAutosave(nextMap, flagged, tabSwitchCount);
  };

  const handleTextOrNumberChange = (questionId: number, textVal: string) => {
    const key = String(questionId);
    const nextValues = textVal.length > 0 ? [textVal] : [];
    setAnswer(questionId, nextValues);
    const nextMap = { ...answers, [key]: nextValues };
    scheduleAutosave(nextMap, flagged, tabSwitchCount);
  };

  const handleToggleFlag = (questionId: number) => {
    toggleFlag(questionId);
    const nextFlagged = flagged.includes(questionId)
      ? flagged.filter((f) => f !== questionId)
      : [...flagged, questionId];
    scheduleAutosave(answers, nextFlagged, tabSwitchCount);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="text-base font-semibold text-slate-900 dark:text-white">
            Đang chuẩn bị đề thi...
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Hệ thống đang tải câu hỏi và đồng bộ thời gian làm bài.
          </p>
        </div>
      </div>
    );
  }

  if (requiresPasswordPrompt) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <form
          onSubmit={handlePasswordSubmit}
          className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
            <KeyRound className="w-5 h-5" aria-hidden="true" />
            <h1 className="text-lg font-bold">Đề thi yêu cầu mật khẩu</h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Vui lòng nhập mật khẩu do giáo viên cung cấp để mở phòng thi.
          </p>
          {passwordError && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {passwordError}
            </div>
          )}
          <input
            type="password"
            required
            autoFocus
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="Nhập mật khẩu vào thi..."
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => navigate(`/exam/${id}/intro`)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
            >
              Quay lại
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
            >
              Vào phòng thi
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (error || !currentQuestion) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <p className="text-base font-bold text-red-600 dark:text-red-400">
            Không thể mở phòng thi
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300">{error || 'Đề thi không có câu hỏi.'}</p>
          <button
            type="button"
            onClick={() => navigate(user ? '/dashboard' : `/exam/${id}/intro`)}
            className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-semibold"
          >
            {user ? 'Quay lại bảng điều khiển' : 'Quay lại trang đề thi'}
          </button>
        </div>
      </div>
    );
  }

  const renderQuestionGrid = () => (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
        <span>Hoàn thành: {answeredCount}/{questions.length}</span>
        <span>Xem lại: {flagged.length}</span>
      </div>

      <div className="grid grid-cols-5 gap-2">
        {questions.map((q, idx) => {
          const isCurrent = idx === currentIndex;
          const isFlagged = flagged.includes(q.id);
          const progress = getQuestionAnswerProgress(q, answers[String(q.id)]);
          const isPartial = !progress.answered && progress.completedParts > 0;

          let cellClass =
            'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700';
          if (isFlagged) {
            cellClass =
              'bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-700';
          } else if (progress.answered) {
            cellClass =
              'bg-emerald-600 dark:bg-emerald-700 text-white border-emerald-700 dark:border-emerald-600';
          } else if (isPartial) {
            cellClass =
              'bg-sky-100 dark:bg-sky-900/40 text-sky-900 dark:text-sky-200 border-sky-400 dark:border-sky-700';
          }

          return (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setCurrentIndex(idx);
                setMobilePaletteOpen(false);
              }}
              aria-label={`Câu ${idx + 1}`}
              className={`h-10 rounded-lg border text-sm font-mono font-semibold tabular-nums transition-transform flex flex-col items-center justify-center leading-none ${cellClass} ${
                isCurrent ? 'ring-2 ring-blue-600 ring-offset-2 dark:ring-offset-slate-900' : ''
              }`}
            >
              <span>{idx + 1}</span>
              {isPartial && (
                <span className="text-[9px] font-normal mt-0.5">
                  {progress.completedParts}/{progress.totalParts}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-slate-200 dark:bg-slate-700 border border-slate-300 dark:border-slate-600" />
          <span>Chưa làm</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-emerald-600" />
          <span>Đã trả lời</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-sky-200 dark:bg-sky-800 border border-sky-400" />
          <span>Đang làm dở</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-amber-300 dark:bg-amber-700" />
          <span>Xem lại sau</span>
        </div>
      </div>
    </div>
  );

  const selectedValues = answers[String(currentQuestion.id)] ?? [];
  const isCurrentFlagged = flagged.includes(currentQuestion.id);
  const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const currentProgress = getQuestionAnswerProgress(currentQuestion, selectedValues);
  const tfSelections =
    currentQuestion.type === 'TRUE_FALSE_GROUP'
      ? parseTrueFalseSelections(selectedValues)
      : new Map<number, boolean>();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Sticky Exam Header */}
      <header className="sticky top-0 z-30 h-14 sm:h-16 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-sm sm:text-base font-bold truncate">{examTitle}</h1>
            {variantCode && (
              <span className="text-xs font-mono font-bold text-blue-700 dark:text-blue-400 shrink-0">
                Mã đề {variantCode}
              </span>
            )}
          </div>
          <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400">
            {saveStatus === 'saving'
              ? 'Đang lưu đáp án...'
              : saveStatus === 'saved'
                ? 'Đã tự động lưu'
                : saveStatus === 'error'
                  ? 'Lưu tạm trên trình duyệt'
                  : 'Sẵn sàng làm bài'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {proctoringEnabled && proctoringConfig?.lockFullscreen && !isFullscreen && (
            <button
              type="button"
              onClick={enterFullscreen}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Toàn màn hình</span>
            </button>
          )}

          <div
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-sm font-bold tabular-nums ${
              isLowTime
                ? 'bg-red-50 dark:bg-red-950/60 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white'
            }`}
          >
            <Clock className="w-4 h-4" aria-hidden="true" />
            <span>{formatTimer(secondsLeft)}</span>
          </div>

          <button
            type="button"
            onClick={() => setMobilePaletteOpen(true)}
            aria-label="Mở danh sách câu hỏi"
            className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Grid className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowSubmitModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Nộp bài</span>
          </button>
        </div>
      </header>

      {/* Proctoring Active Strip */}
      {proctoringEnabled && (
        <div className="bg-slate-900 dark:bg-slate-950 text-slate-100 px-4 sm:px-6 py-2 border-b border-slate-800">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span className="font-semibold">Đề thi đang được giám sát tự động</span>
              {proctoringConfig?.requireCamera && (
                <span className="text-slate-400 hidden sm:inline">
                  · {cameraReady ? 'Camera đang hoạt động' : cameraUnavailable ? 'Camera chưa khả dụng' : 'Đang kết nối camera'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 font-mono tabular-nums">
              <span>Vi phạm ghi nhận: {violationCount}</span>
              <span>Chuyển tab: {tabSwitchCount}</span>
            </div>
          </div>
        </div>
      )}

      {/* Urgent Warning Banners */}
      {(isFinalMinute || tabWarningOpen || proctorWarningMessage) && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-900 px-4 sm:px-6 py-2.5">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
              <span>
                {proctorWarningMessage
                  ? proctorWarningMessage
                  : isFinalMinute
                    ? 'Cảnh báo: Chỉ còn dưới 1 phút! Hệ thống sẽ tự động nộp bài khi hết giờ.'
                    : `Cảnh báo: Phát hiện bạn vừa rời khỏi cửa sổ thi (Tổng số lần chuyển tab: ${tabSwitchCount}).`}
              </span>
            </div>
            {(tabWarningOpen || proctorWarningMessage) && !isFinalMinute && (
              <button
                type="button"
                onClick={() => {
                  setTabWarningOpen(false);
                  setProctorWarningMessage(null);
                }}
                className="text-xs font-semibold underline"
              >
                Đã hiểu
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Exam Layout */}
      <main
        className={`flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start ${
          proctoringEnabled && proctoringConfig?.blockCopyPaste ? 'select-none' : ''
        }`}
      >
        {/* Question Area */}
        <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="space-y-0.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Câu {currentIndex + 1} / {questions.length} · {formatQuestionType(currentQuestion.type)} ·{' '}
                {formatDifficulty(currentQuestion.difficulty)}
                {currentQuestion.section ? ` · ${currentQuestion.section}` : ''}
                {currentQuestion.chapter ? ` · ${currentQuestion.chapter}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleToggleFlag(currentQuestion.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                isCurrentFlagged
                  ? 'bg-amber-100 dark:bg-amber-900/40 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Flag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isCurrentFlagged ? 'Đã đánh dấu xem lại' : 'Đánh dấu xem lại'}</span>
            </button>
          </div>

          <AccessibilityToolbar
            readAloudText={`${currentQuestion.content} ${(currentQuestion.options ?? [])
              .map((o, idx) => `${optionLetters[idx] ?? idx + 1}: ${o.content}`)
              .join('. ')}`}
          />

          {currentQuestion.group && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <p className="text-xs font-bold text-blue-700 dark:text-blue-400">
                {currentQuestion.group.title}
              </p>
              {currentQuestion.group.context && (
                <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  <MathText text={currentQuestion.group.context} />
                </div>
              )}
            </div>
          )}

          <div className="space-y-4">
            <div className="text-base sm:text-lg leading-relaxed text-slate-900 dark:text-slate-100 font-medium">
              <MathText text={currentQuestion.content} />
            </div>

            {currentQuestion.imageUrl && (
              <div className="max-w-lg rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <ResilientImage
                  src={currentQuestion.imageUrl}
                  alt={`Hình minh họa cho câu ${currentIndex + 1}`}
                  className="w-full h-auto object-contain max-h-80"
                  fallbackTitle="Hình minh họa câu hỏi"
                />
              </div>
            )}
          </div>

          {/* Answer Input by Question Type */}
          {currentQuestion.type === 'MATCHING' ? (
            <MatchingQuestionControl
              pairs={currentQuestion.matchingPairs ?? []}
              rightOptions={currentQuestion.shuffledRightOptions ?? []}
              selectedValues={selectedValues}
              onChange={(nextVals) => handleArrayAnswerChange(currentQuestion.id, nextVals)}
            />
          ) : currentQuestion.type === 'IMAGE_HOTSPOT' ? (
            <HotspotQuestionControl
              baseImageUrl={currentQuestion.baseImageUrl}
              hotspots={currentQuestion.hotspots ?? []}
              labelChoices={currentQuestion.shuffledHotspotLabels ?? []}
              selectedValues={selectedValues}
              onChange={(nextVals) => handleArrayAnswerChange(currentQuestion.id, nextVals)}
            />
          ) : currentQuestion.type === 'TRUE_FALSE_GROUP' ? (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-blue-700 dark:text-blue-400">
                  Chọn Đúng hoặc Sai cho từng mệnh đề a, b, c, d:
                </span>
                <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                  Đã chọn {currentProgress.completedParts}/{currentProgress.totalParts} ý
                </span>
              </div>

              <div className="space-y-2.5">
                {(currentQuestion.statements ?? []).map((stmt) => {
                  const chosen = tfSelections.get(stmt.id);
                  return (
                    <div
                      key={stmt.id}
                      className={`p-3.5 sm:p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        chosen !== undefined
                          ? 'border-blue-500/50 bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="text-sm sm:text-base text-slate-900 dark:text-slate-100 leading-relaxed min-w-0">
                        <span className="font-mono font-bold mr-2">{stmt.label})</span>
                        <MathText text={stmt.content} />
                      </div>

                      <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-950 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => handleToggleTrueFalseStatement(currentQuestion.id, stmt.id, 'T')}
                          aria-pressed={chosen === true}
                          aria-label={`Ý ${stmt.label} Đúng`}
                          className={`px-4 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                            chosen === true
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          Đúng
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleTrueFalseStatement(currentQuestion.id, stmt.id, 'F')}
                          aria-pressed={chosen === false}
                          aria-label={`Ý ${stmt.label} Sai`}
                          className={`px-4 py-2 text-xs sm:text-sm font-semibold border-l border-slate-300 dark:border-slate-700 transition-colors ${
                            chosen === false
                              ? 'bg-rose-600 text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          Sai
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : currentQuestion.type === 'SHORT_ANSWER_NUMBER' ? (
            <div className="space-y-2.5 pt-2">
              <label htmlFor={`num-ans-${currentQuestion.id}`} className="block text-sm font-semibold">
                Nhập đáp án số của bạn:
              </label>
              <div className="flex items-center gap-3 max-w-md">
                <input
                  id={`num-ans-${currentQuestion.id}`}
                  type="text"
                  inputMode={currentQuestion.answerFormat === 'FRACTION' ? 'text' : 'decimal'}
                  value={selectedValues[0] ?? ''}
                  onChange={(e) => {
                    const sanitized = sanitizeNumericInput(
                      e.target.value,
                      currentQuestion.answerFormat === 'FRACTION',
                    );
                    handleTextOrNumberChange(currentQuestion.id, sanitized);
                  }}
                  placeholder={
                    currentQuestion.answerFormat === 'FRACTION'
                      ? 'VD: 3/4 hoặc 0.75'
                      : currentQuestion.answerFormat === 'INTEGER'
                        ? 'VD: 12'
                        : 'VD: 12.5'
                  }
                  className="flex-1 px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {currentQuestion.unit && (
                  <span className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                    {currentQuestion.unit}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {currentQuestion.answerFormat === 'FRACTION'
                  ? 'Nhập đáp án dạng phân số hoặc số thập phân, ví dụ: 3/4 hoặc 0.75'
                  : currentQuestion.answerFormat === 'INTEGER'
                    ? 'Nhập đáp án dạng số nguyên, ví dụ: 15 hoặc -4'
                    : 'Nhập đáp án dạng số (chấp nhận dấu chấm hoặc dấu phẩy), ví dụ: 12.5'}
              </p>
            </div>
          ) : currentQuestion.type === 'FILL_BLANK' ? (
            <div className="space-y-2 pt-2">
              <label htmlFor={`fill-${currentQuestion.id}`} className="block text-sm font-semibold">
                Nhập đáp án của bạn:
              </label>
              <input
                id={`fill-${currentQuestion.id}`}
                type="text"
                value={selectedValues[0] ?? ''}
                onChange={(e) => handleTextOrNumberChange(currentQuestion.id, e.target.value)}
                placeholder="Nhập câu trả lời..."
                className="w-full sm:max-w-md px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          ) : (
            <div className="space-y-3 pt-2" role={currentQuestion.type === 'MULTI_CHOICE' ? 'group' : 'radiogroup'}>
              {currentQuestion.type === 'MULTI_CHOICE' && (
                <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                  Câu hỏi nhiều lựa chọn — có thể chọn hơn 1 đáp án đúng.
                </p>
              )}
              {currentQuestion.options.map((opt, optIdx) => {
                const isSelected = selectedValues.includes(String(opt.id));
                const inputType = currentQuestion.type === 'MULTI_CHOICE' ? 'checkbox' : 'radio';

                return (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3.5 p-4 rounded-xl border cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/80 dark:bg-blue-950/40 border-blue-600 dark:border-blue-500'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <input
                      type={inputType}
                      name={`q-${currentQuestion.id}`}
                      checked={isSelected}
                      onChange={() =>
                        handleSelectOption(currentQuestion.id, opt.id, currentQuestion.type)
                      }
                      className="mt-1 w-4 h-4 accent-blue-700 shrink-0"
                    />
                    <span className="font-mono font-bold text-sm text-slate-500 dark:text-slate-400 mt-0.5 shrink-0">
                      {optionLetters[optIdx] ?? optIdx + 1}.
                    </span>
                    <span className="text-sm sm:text-base text-slate-900 dark:text-slate-100 leading-relaxed">
                      <MathText text={opt.content} />
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          {/* Prev / Next Navigation */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex(Math.max(0, currentIndex - 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>Câu trước</span>
            </button>

            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIndex(Math.min(questions.length - 1, currentIndex + 1))}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                <span>Câu sau</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowSubmitModal(true)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>Hoàn thành &amp; Nộp bài</span>
              </button>
            )}
          </div>
        </section>

        {/* Desktop Sidebar Question Grid */}
        <aside className="hidden lg:block lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sticky top-24 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">Danh sách câu hỏi</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Chuyển tab: {tabSwitchCount}
            </span>
          </div>
          {renderQuestionGrid()}

          {proctoringEnabled && proctoringConfig?.requireCamera && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <Camera className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                <span>Camera giám sát</span>
              </div>
              {cameraReady ? (
                <video
                  ref={pipVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-36 object-cover rounded-lg border border-slate-300 dark:border-slate-700 bg-black"
                />
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {cameraUnavailable
                    ? 'Thiết bị không có camera hoặc chưa cấp quyền.'
                    : 'Đang khởi tạo camera...'}
                </p>
              )}
            </div>
          )}
        </aside>
      </main>

      {/* Mobile Question Grid Drawer */}
      {mobilePaletteOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex items-end bg-slate-950/50">
          <div className="w-full bg-white dark:bg-slate-900 rounded-t-2xl p-5 border-t border-slate-200 dark:border-slate-800 max-h-[80vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Danh sách câu hỏi</h2>
              <button
                type="button"
                onClick={() => setMobilePaletteOpen(false)}
                aria-label="Đóng bảng câu hỏi"
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderQuestionGrid()}
          </div>
        </div>
      )}

      {/* Multiple Device Conflict Modal */}
      {deviceConflictMessage && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75"
        >
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
              <h2 className="text-base font-bold">Phát hiện đăng nhập nhiều thiết bị</h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {deviceConflictMessage}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => navigate(`/exam/${id}/intro`)}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-semibold"
              >
                Thoát phòng thi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
        >
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 id="submit-modal-title" className="text-lg font-bold">
              Xác nhận nộp bài thi
            </h2>
            <div className="text-sm text-slate-600 dark:text-slate-300 space-y-2">
              <p>
                Bạn đã hoàn thành <strong className="font-mono">{answeredCount}/{questions.length}</strong> câu hỏi.
              </p>
              {unansweredCount > 0 && (
                <p className="text-amber-700 dark:text-amber-400 font-medium">
                  Còn {unansweredCount} câu chưa hoàn thành đủ ý.
                </p>
              )}
              {flagged.length > 0 && (
                <p className="text-slate-500 dark:text-slate-400">
                  Có {flagged.length} câu đang đánh dấu xem lại.
                </p>
              )}
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowSubmitModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Tiếp tục làm bài
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinalSubmit}
                className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60"
              >
                {submitting ? 'Đang chấm điểm...' : 'Xác nhận nộp bài'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
