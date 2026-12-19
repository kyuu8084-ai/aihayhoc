import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  Camera,
  Clock,
  FilePenLine,
  FileText,
  GraduationCap,
  KeyRound,
  Lock,
  Moon,
  Play,
  ShieldCheck,
  Sun,
  Trophy,
  UserCheck,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import {
  formatAccessMode,
  formatAvailability,
  formatDateTimeVi,
  formatDurationSeconds,
  formatExamMode,
  formatResultMode,
} from '../components/Labels';
import { useAuthStore } from '../stores/authStore';
import { saveStoredGuestToken, useExamStore } from '../stores/examStore';
import type { ProctoringConfig } from '../utils/examLogic';
import { savePracticeGuestToken } from './PracticeTakePage';

interface ExamDetail {
  id: number;
  examCode?: string | null;
  accessMode?: string | null;
  hasPassword?: boolean;
  proctoringEnabled?: boolean;
  proctoringConfig?: ProctoringConfig;
  examFormat?: 'QUIZ' | 'ESSAY';
  essayPrompt?: string | null;
  essayMaxScore?: number | null;
  title: string;
  description: string | null;
  subjectName: string;
  teacherName: string;
  className: string | null;
  duration: number;
  totalQuestions: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showResultMode: string;
  showLeaderboard: boolean;
  maxAttempts: number;
  examMode?: 'EXAM' | 'PRACTICE' | 'BOTH';
  openAt: string | null;
  closeAt: string | null;
  availability: 'UPCOMING' | 'OPEN' | 'CLOSED';
}

interface PracticeStatusSummary {
  inProgressSessionId: number | null;
  inProgressRound: number | null;
  completedRoundsCount: number;
  latestSessionId: number | null;
}

interface SubmissionSummary {
  id: number;
  score: number;
  correctCount: number;
  totalCount: number;
  status: string;
  startedAt: string;
  submittedAt: string | null;
}

interface LeaderboardRow {
  studentName: string;
  score: number;
  durationSeconds: number;
}

export function getOrCreateDeviceToken(): string {
  try {
    const existing = sessionStorage.getItem('onthi247_device_token');
    if (existing && existing.length > 6) return existing;
    const created =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem('onthi247_device_token', created);
    return created;
  } catch {
    return `dev-${Date.now()}`;
  }
}

export function ExamIntroPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { apiFetch, user, initialized, loading: authLoading, darkMode, toggleDarkMode } = useAuthStore();
  const initSession = useExamStore((s) => s.initSession);

  const isNumericId = Boolean(id && /^\d+$/.test(id));

  const [exam, setExam] = useState<ExamDetail | null>(null);
  const [mySubmissions, setMySubmissions] = useState<SubmissionSummary[]>([]);
  const [myPractice, setMyPractice] = useState<PracticeStatusSummary | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [notInClass, setNotInClass] = useState(false);
  const [accessDeniedReason, setAccessDeniedReason] = useState<string | null>(null);
  const [isGuestEligible, setIsGuestEligible] = useState(false);

  const [guestName, setGuestName] = useState('');
  const [guestClass, setGuestClass] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [examPassword, setExamPassword] = useState('');
  const [guestStartMode, setGuestStartMode] = useState<'EXAM' | 'PRACTICE'>('EXAM');
  const [startingGuest, setStartingGuest] = useState(false);
  const [startingPractice, setStartingPractice] = useState(false);

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'ready' | 'denied'>('idle');
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!initialized || authLoading || !id) return;
    const targetId = id;
    if (isNumericId && !user) {
      navigate(`/login?redirect=${encodeURIComponent(`/exam/${targetId}/intro`)}`, { replace: true });
      return;
    }

    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const endpoint = isNumericId
          ? `/api/exams/${targetId}`
          : `/api/exam-links/${encodeURIComponent(targetId)}/intro`;
        const res = await apiFetch(endpoint);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể tải thông tin đề thi.');
        if (!cancelled) {
          setExam(data.exam);
          setMySubmissions(data.mySubmissions ?? []);
          setMyPractice(data.myPractice ?? null);
          if (data.exam?.examMode === 'PRACTICE') {
            setGuestStartMode('PRACTICE');
          }
          setLeaderboard(data.leaderboard ?? []);
          setRequiresLogin(Boolean(data.requiresLogin));
          setNotInClass(Boolean(data.notInClass));
          setAccessDeniedReason(data.accessDeniedReason ?? null);
          setIsGuestEligible(Boolean(data.isGuestEligible));
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [apiFetch, authLoading, id, initialized, isNumericId, navigate, user]);

  // Cleanup webcam preview stream on unmount
  useEffect(() => {
    return () => {
      if (previewStreamRef.current) {
        previewStreamRef.current.getTracks().forEach((t) => t.stop());
        previewStreamRef.current = null;
      }
    };
  }, []);

  const requestCameraCheck = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('denied');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      previewStreamRef.current = stream;
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = stream;
      }
      setCameraStatus('ready');
    } catch {
      setCameraStatus('denied');
    }
  };

  const handleGuestStart = async (e: FormEvent) => {
    e.preventDefault();
    if (!exam?.examCode) return;
    setError('');
    setStartingGuest(true);
    try {
      const targetMode = exam.examMode === 'PRACTICE' ? 'PRACTICE' : guestStartMode;
      if (targetMode === 'PRACTICE') {
        const res = await fetch(
          `/api/exam-links/${encodeURIComponent(exam.examCode)}/practice/start`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              guestName: guestName.trim(),
              guestClass: guestClass.trim() || null,
              guestPhone: guestPhone.trim() || null,
            }),
          },
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể bắt đầu luyện tập.');
        if (data.guestToken && data.session?.id) {
          savePracticeGuestToken(data.session.id, data.guestToken);
        }
        navigate(`/practice/${data.session.id}`);
        return;
      }

      const deviceToken = getOrCreateDeviceToken();
      const res = await fetch(`/api/exam-links/${encodeURIComponent(exam.examCode)}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guestName: guestName.trim(),
          guestClass: guestClass.trim() || null,
          guestPhone: guestPhone.trim() || null,
          examPassword: examPassword.trim() || undefined,
          deviceToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể bắt đầu bài thi.');

      if (data.guestToken) {
        saveStoredGuestToken(data.submission.id, data.guestToken, exam.examCode);
        try {
          sessionStorage.setItem(
            `onthi247_active_guest_exam_${exam.examCode}`,
            JSON.stringify({ submissionId: data.submission.id, guestToken: data.guestToken }),
          );
        } catch {
          // ignore
        }
      }

      initSession({
        submissionId: data.submission.id,
        examCode: exam.examCode,
        examTitle: data.exam.title,
        durationMinutes: data.exam.duration,
        startedAt: data.submission.startedAt,
        guestToken: data.guestToken ?? null,
        proctoringEnabled: Boolean(data.exam.proctoringEnabled),
        proctoringConfig: data.exam.proctoringConfig ?? null,
        deviceToken: data.deviceToken ?? deviceToken,
        variantCode: data.submission.variantCode ?? null,
        violationCount: data.submission.proctoringViolationCount ?? 0,
        questions: data.questions,
        serverAnswers: data.submission.answers || {},
        serverFlagged: data.submission.flagged || [],
        serverTabSwitchCount: data.submission.tabSwitchCount || 0,
      });

      navigate(`/exam/${exam.examCode}/take`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể bắt đầu làm bài.');
    } finally {
      setStartingGuest(false);
    }
  };

  const handleAuthenticatedPracticeStart = async (forceNew = false) => {
    if (!exam) return;
    setError('');
    setStartingPractice(true);
    try {
      const endpoint = isNumericId
        ? `/api/exams/${exam.id}/practice/start`
        : `/api/exam-links/${encodeURIComponent(exam.examCode || String(id))}/practice/start`;
      const res = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ forceNew }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể khởi tạo phiên luyện tập.');
      navigate(`/practice/${data.session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi bắt đầu luyện tập.');
    } finally {
      setStartingPractice(false);
    }
  };

  const isEssay = exam?.examFormat === 'ESSAY';
  const examMode = exam?.examMode ?? 'EXAM';
  const allowsExam = !isEssay && (examMode === 'EXAM' || examMode === 'BOTH');
  const allowsPractice = !isEssay && (examMode === 'PRACTICE' || examMode === 'BOTH');

  const completedSubs = mySubmissions.filter((s) => s.status === 'SUBMITTED');
  const inProgressSub = mySubmissions.find((s) => s.status === 'IN_PROGRESS');
  const canAuthenticatedExamStart =
    allowsExam &&
    Boolean(user) &&
    !requiresLogin &&
    !notInClass &&
    exam &&
    exam.availability === 'OPEN' &&
    (Boolean(inProgressSub) || completedSubs.length < exam.maxAttempts);
  const canAuthenticatedPracticeStart =
    allowsPractice && Boolean(user) && !requiresLogin && !notInClass && exam && exam.availability === 'OPEN';

  const pageContent = loading || authLoading || !initialized ? (
    <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
  ) : !exam ? (
    <div role="alert" className="p-6 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 space-y-3">
      <p className="font-semibold">{error || 'Không tìm thấy đề thi.'}</p>
      <Link to={user ? '/dashboard' : '/'} className="inline-block text-sm font-semibold underline">
        {user ? 'Về bảng điều khiển' : 'Về trang chủ OnThi247'}
      </Link>
    </div>
  ) : (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-8 space-y-6">
        <div className="p-6 sm:p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
          {error && (
            <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className={`font-semibold ${formatAvailability(exam.availability).textClass}`}>
                {formatAvailability(exam.availability).label}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={`font-semibold ${
                  isEssay
                    ? 'text-indigo-700 dark:text-indigo-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {isEssay ? 'Bài thi Tự luận' : formatExamMode(exam.examMode)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{exam.subjectName}</span>
              {exam.className && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{exam.className}</span>
                </>
              )}
              {exam.accessMode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatAccessMode(exam.accessMode)}</span>
                </>
              )}
              {exam.proctoringEnabled && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    Có giám sát thi
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>GV: {exam.teacherName}</span>
            </div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white">{exam.title}</h2>
              <a
                href={`/api/exams/${exam.id}/calendar.ics`}
                download
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold shrink-0"
              >
                <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Thêm vào lịch (.ics)</span>
              </a>
            </div>
            {exam.description && (
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {exam.description}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Thời gian làm bài</p>
              <p className="text-lg font-bold font-mono tabular-nums mt-0.5 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-blue-600" aria-hidden="true" />
                {examMode === 'PRACTICE' ? 'Không giới hạn' : `${exam.duration} phút`}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEssay ? 'Thang điểm' : 'Số câu hỏi'}
              </p>
              <p className="text-lg font-bold font-mono tabular-nums mt-0.5 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-blue-600" aria-hidden="true" />
                {isEssay ? `${exam.essayMaxScore ?? 10} điểm` : `${exam.totalQuestions} câu`}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {examMode === 'PRACTICE'
                  ? 'Số lần luyện tập'
                  : user
                    ? 'Số lượt thi đã làm'
                    : 'Số lượt thi tối đa'}
              </p>
              <p className="text-lg font-bold font-mono tabular-nums mt-0.5">
                {examMode === 'PRACTICE'
                  ? 'Không giới hạn'
                  : user
                    ? `${completedSubs.length}/${exam.maxAttempts}`
                    : `${exam.maxAttempts} lượt`}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEssay ? 'Hình thức chấm' : examMode === 'PRACTICE' ? 'Xem đáp án' : 'Công bố đáp án'}
              </p>
              <p className="text-xs font-semibold mt-1">
                {isEssay
                  ? 'Giáo viên & AI OCR'
                  : examMode === 'PRACTICE'
                    ? 'Ngay sau mỗi câu'
                    : formatResultMode(exam.showResultMode)}
              </p>
            </div>
          </div>

          <div className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <p className="font-semibold">
              {isEssay
                ? 'Hướng dẫn nộp bài tự luận:'
                : examMode === 'PRACTICE'
                  ? 'Hướng dẫn chế độ Luyện tập:'
                  : 'Quy định làm bài:'}
            </p>
            <ul className="list-disc pl-5 space-y-1 text-sm text-slate-600 dark:text-slate-400">
              {isEssay && (
                <li>
                  Làm bài ra giấy và chụp/tải ảnh từng trang rõ nét để hệ thống nhận dạng chữ viết tay và gửi giáo viên chấm điểm.
                </li>
              )}
              {allowsPractice && (
                <li>
                  Ở chế độ <strong>Luyện tập</strong>: không giới hạn thời gian và số lần làm; bạn cần trả lời đúng từng câu mới qua câu tiếp theo, cuối vòng có thể luyện lại riêng các câu đã sai.
                </li>
              )}
              {allowsExam && (
                <li>
                  Ở chế độ <strong>Thi</strong>: hệ thống đếm ngược giờ, tự động lưu đáp án và ghi nhận số lần chuyển tab vào báo cáo giáo viên.
                </li>
              )}
              {exam.proctoringEnabled && (
                <li className="text-amber-700 dark:text-amber-400 font-medium">
                  Đề thi có bật giám sát thi chống gian lận (chụp ảnh webcam định kỳ / khóa toàn màn hình / giới hạn 1 thiết bị).
                </li>
              )}
              <li>
                Thời gian mở: {formatDateTimeVi(exam.openAt)} · Đóng đề: {formatDateTimeVi(exam.closeAt)}.
              </li>
            </ul>
          </div>

          {/* Proctoring Pre-exam Camera Check */}
          {allowsExam &&
            exam.proctoringEnabled &&
            exam.proctoringConfig?.requireCamera &&
            exam.availability === 'OPEN' &&
            !requiresLogin &&
            !notInClass && (
              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>Kiểm tra Camera trước khi vào phòng thi giám sát</span>
                  </div>
                  <button
                    type="button"
                    onClick={requestCameraCheck}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/60"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{cameraStatus === 'ready' ? 'Camera đã sẵn sàng' : 'Thử bật Camera'}</span>
                  </button>
                </div>

                {cameraStatus === 'ready' && (
                  <video
                    ref={previewVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-44 h-32 object-cover rounded-lg border border-amber-300 dark:border-amber-800 bg-black"
                  />
                )}
                {cameraStatus === 'denied' && (
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    Trình duyệt không tìm thấy webcam hoặc chưa cấp quyền camera. Bạn vẫn có thể tiếp tục vào thi nhưng hệ thống sẽ ghi nhận trạng thái thiết bị.
                  </p>
                )}
              </div>
            )}

          {/* Access Gate: Login Required or Not In Class */}
          {(requiresLogin || notInClass) ? (
            <div className="p-5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-3">
              <div className="flex items-start gap-2.5 text-sm text-amber-900 dark:text-amber-200">
                <Lock className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{accessDeniedReason || 'Bạn không có quyền truy cập đề thi này.'}</span>
              </div>
              {requiresLogin ? (
                <Link
                  to={`/login?redirect=${encodeURIComponent(`/exam/${id}/intro`)}`}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
                >
                  Đăng nhập để làm bài
                </Link>
              ) : (
                <Link
                  to="/join-class"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
                >
                  Tham gia lớp học
                </Link>
              )}
            </div>
          ) : exam.availability !== 'OPEN' ? (
            <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {exam.availability === 'UPCOMING'
                  ? 'Đề thi chưa đến giờ mở.'
                  : 'Đề thi đã hết hạn nộp bài.'}
              </span>
            </div>
          ) : isEssay ? (
            user ? (
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  to={`/exam/${exam.id}/essay`}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-semibold transition-colors"
                >
                  <FilePenLine className="w-4 h-4" aria-hidden="true" />
                  <span>Làm &amp; Nộp bài tự luận</span>
                </Link>
              </div>
            ) : (
              <div className="p-5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-3">
                <p className="text-sm text-amber-900 dark:text-amber-200">
                  Bài thi tự luận yêu cầu đăng nhập tài khoản học sinh để lưu bài viết tay và nhận kết quả chấm từ giáo viên.
                </p>
                <Link
                  to={`/login?redirect=${encodeURIComponent(`/exam/${exam.id}/essay`)}`}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
                >
                  Đăng nhập để nộp bài tự luận
                </Link>
              </div>
            )
          ) : isGuestEligible ? (
            /* Guest Form (PUBLIC mode for unauthenticated visitors) */
            <form
              onSubmit={handleGuestStart}
              className="p-5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <h3 className="text-sm font-bold">Thông tin thí sinh làm bài tự do</h3>
                </div>
                <Link
                  to={`/login?redirect=${encodeURIComponent(`/exam/${id}/intro`)}`}
                  className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  Hoặc đăng nhập tài khoản
                </Link>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label htmlFor="guest-name" className="block text-xs font-semibold mb-1">
                    Họ và tên <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="guest-name"
                    type="text"
                    required
                    minLength={2}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="guest-class" className="block text-xs font-semibold mb-1">
                    Lớp / Trường (tùy chọn)
                  </label>
                  <input
                    id="guest-class"
                    type="text"
                    value={guestClass}
                    onChange={(e) => setGuestClass(e.target.value)}
                    placeholder="VD: 12A1 - THPT..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="guest-phone" className="block text-xs font-semibold mb-1">
                    SĐT / Mã HS (tùy chọn)
                  </label>
                  <input
                    id="guest-phone"
                    type="text"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="VD: 0912..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
              </div>

              {exam.hasPassword && allowsExam && (
                <div className="max-w-xs">
                  <label htmlFor="guest-exam-pw" className="block text-xs font-semibold mb-1">
                    Mật khẩu vào thi <span className="text-red-600">*</span>
                  </label>
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="guest-exam-pw"
                      type="password"
                      value={examPassword}
                      onChange={(e) => setExamPassword(e.target.value)}
                      placeholder="Nhập mật khẩu đề thi"
                      className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {allowsExam && (
                  <button
                    type="submit"
                    disabled={startingGuest}
                    onClick={() => setGuestStartMode('EXAM')}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60 transition-colors"
                  >
                    <Play className="w-4 h-4" aria-hidden="true" />
                    <span>{startingGuest && guestStartMode === 'EXAM' ? 'Đang vào phòng thi...' : 'Bắt đầu làm bài Thi'}</span>
                  </button>
                )}
                {allowsPractice && (
                  <button
                    type="submit"
                    disabled={startingGuest}
                    onClick={() => setGuestStartMode('PRACTICE')}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60 transition-colors"
                  >
                    <GraduationCap className="w-4 h-4" aria-hidden="true" />
                    <span>{startingGuest && guestStartMode === 'PRACTICE' ? 'Đang mở luyện tập...' : 'Chế độ Luyện tập'}</span>
                  </button>
                )}
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {allowsExam && !canAuthenticatedExamStart && (
                <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    Bạn đã sử dụng hết số lượt thi tính giờ cho phép
                    {allowsPractice ? ' (vẫn có thể luyện tập không giới hạn bên dưới).' : '.'}
                  </span>
                </div>
              )}

              {canAuthenticatedExamStart && exam.hasPassword && !inProgressSub && (
                <div className="max-w-xs">
                  <label htmlFor="auth-exam-pw" className="block text-xs font-semibold mb-1.5">
                    Mật khẩu vào phòng thi
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-exam-pw"
                      type="password"
                      value={examPassword}
                      onChange={(e) => setExamPassword(e.target.value)}
                      placeholder="Nhập mật khẩu đề thi"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                {canAuthenticatedExamStart && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/exam/${id}/take`, {
                        state: { examPassword: examPassword.trim() || undefined },
                      })
                    }
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                  >
                    <Play className="w-4 h-4" aria-hidden="true" />
                    <span>{inProgressSub ? 'Tiếp tục làm bài thi' : 'Bắt đầu làm bài Thi'}</span>
                  </button>
                )}

                {canAuthenticatedPracticeStart && (
                  <button
                    type="button"
                    disabled={startingPractice}
                    onClick={() => handleAuthenticatedPracticeStart(false)}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    <GraduationCap className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {startingPractice
                        ? 'Đang chuẩn bị...'
                        : myPractice?.inProgressSessionId
                          ? `Tiếp tục luyện tập (Vòng ${myPractice.inProgressRound ?? 1})`
                          : 'Bắt đầu Luyện tập'}
                    </span>
                  </button>
                )}

                {completedSubs.length > 0 && (
                  <Link
                    to={`/submissions/${completedSubs[0].id}/result`}
                    className="px-5 py-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition-colors"
                  >
                    Xem bài làm gần nhất ({completedSubs[0].score.toFixed(2)} điểm)
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>

        {completedSubs.length > 0 && (
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-base font-bold">Lịch sử các lần làm bài của bạn</h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {completedSubs.map((sub, idx) => (
                <div key={sub.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                  <div>
                    <p className="font-semibold">Lần #{completedSubs.length - idx}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Nộp lúc: {formatDateTimeVi(sub.submittedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400">
                      {sub.score.toFixed(2)} / 10
                    </span>
                    <Link
                      to={`/submissions/${sub.id}/result`}
                      className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Chi tiết
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Leaderboard Sidebar */}
      <aside className="lg:col-span-4 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-amber-600" aria-hidden="true" />
          <h3 className="text-base font-bold">Bảng xếp hạng</h3>
        </div>
        {!exam.showLeaderboard ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Giáo viên đang tắt hiển thị bảng xếp hạng cho đề thi này.
          </p>
        ) : leaderboard.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Chưa có học sinh nào nộp bài.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {leaderboard.map((row, index) => (
              <div key={`${row.studentName}-${index}`} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 text-xs font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                    #{index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-medium truncate">{row.studentName}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {formatDurationSeconds(row.durationSeconds)}
                    </p>
                  </div>
                </div>
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white shrink-0">
                  {row.score.toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        )}
      </aside>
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
              to={`/login?redirect=${encodeURIComponent(`/exam/${id}/intro`)}`}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Đăng nhập
            </Link>
          </div>
        </header>
        <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
          {pageContent}
        </main>
      </div>
    );
  }

  return (
    <AppShell
      title={exam?.title || 'Thông tin đề thi'}
      breadcrumb="Đề thi / Chuẩn bị làm bài"
      action={
        <Link
          to={user.role === 'TEACHER' || user.role === 'ADMIN' ? '/teacher/exams' : '/dashboard'}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại</span>
        </Link>
      }
    >
      {pageContent}
    </AppShell>
  );
}
