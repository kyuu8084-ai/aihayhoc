import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  PenTool,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { MathText } from '../components/MathText';
import {
  formatDateTimeVi,
  formatDurationSeconds,
  formatExamMode,
  formatProctoringEventType,
  formatQuestionType,
} from '../components/Labels';
import { useAuthStore } from '../stores/authStore';
import {
  CollaborationTab,
  SimilarityReportTab,
  TutorLogsTab,
} from '../components/ExamReportExtraTabs';

interface ReportPayload {
  exam: {
    id: number;
    title: string;
    subjectName: string;
    className: string | null;
    duration: number;
    totalQuestions: number;
    examMode?: string | null;
    examFormat?: 'QUIZ' | 'ESSAY' | null;
    proctoringEnabled?: boolean;
  };
  summary: {
    totalSubmissions: number;
    averageScore: number;
    highestScore: number;
    lowestScore: number;
  };
  scoreDistribution: { range: string; count: number }[];
  mostMissedQuestions: {
    questionId: number;
    content: string;
    chapter: string | null;
    wrongCount: number;
    totalAttempts: number;
    wrongRate: number;
  }[];
  studentResults: {
    submissionId: number;
    studentName: string;
    studentEmail: string;
    score: number;
    correctCount: number;
    totalCount: number;
    durationSeconds: number;
    tabSwitchCount: number;
    variantCode?: string | null;
    submittedAt: string | null;
  }[];
}

interface PracticeReportPayload {
  summary: {
    totalLearners: number;
    totalRounds: number;
    completedRounds: number;
    fullMasteryLearners: number;
    fullMasteryRate: number;
    avgWrongAttemptsPerQuestion: number;
  };
  studentProgress: {
    learnerKey: string;
    studentName: string;
    studentEmail: string;
    roundsStarted: number;
    roundsCompleted: number;
    maxRoundReached: number;
    latestStatus: string;
    totalWrongAttempts: number;
    masteredCount: number;
    initialTotalCount: number;
    isFullyMastered: boolean;
    lastActivityAt: string | null;
    hardestQuestionsForStudent: {
      questionId: number;
      content: string;
      wrongAttempts: number;
      roundsMissed: number;
    }[];
  }[];
  hardestQuestions: {
    questionId: number;
    content: string;
    chapter: string | null;
    type: string;
    totalPracticeHits: number;
    sessionsMissed: number;
    totalWrongAttempts: number;
    avgWrongPerTry: number;
    topWrongAnswer: string | null;
  }[];
}

interface ProctoringEventItem {
  id: number;
  type: string;
  snapshotUrl: string | null;
  timestamp: string;
  metadata?: Record<string, unknown> | null;
}

interface ProctoringSessionItem {
  submissionId: number;
  studentName: string;
  studentEmail: string;
  score: number;
  status: string;
  tabSwitchCount: number;
  violationCount: number;
  snapshotCount: number;
  trustScore: number;
  abnormal: boolean;
  startedAt: string;
  submittedAt: string | null;
  events: ProctoringEventItem[];
}

interface ProctoringReportPayload {
  exam: {
    id: number;
    title: string;
    proctoringEnabled: boolean;
  };
  summary: {
    totalSessions: number;
    abnormalCount: number;
    avgTrustScore: number;
    totalEvents: number;
  };
  sessions: ProctoringSessionItem[];
}

function toPdfSafeText(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function TeacherExamReportPage() {
  const { id } = useParams();
  const { apiFetch } = useAuthStore();

  const [activeTab, setActiveTab] = useState<
    'EXAM' | 'PRACTICE' | 'PROCTORING' | 'SIMILARITY' | 'TUTOR_LOGS' | 'COLLAB'
  >('EXAM');
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [practiceReport, setPracticeReport] = useState<PracticeReportPayload | null>(null);
  const [proctoringReport, setProctoringReport] = useState<ProctoringReportPayload | null>(null);
  const [onlyAbnormal, setOnlyAbnormal] = useState(false);
  const [expandedSubId, setExpandedSubId] = useState<number | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [res, pRes, procRes] = await Promise.all([
          apiFetch(`/api/exams/${id}/report`),
          apiFetch(`/api/exams/${id}/practice-report`),
          apiFetch(`/api/exams/${id}/proctoring-report`),
        ]);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể tải báo cáo đề thi.');
        const pData = pRes.ok ? await pRes.json() : null;
        const procData = procRes.ok ? await procRes.json() : null;
        if (!cancelled) {
          setReport(data);
          setPracticeReport(pData);
          setProctoringReport(procData);
          if (procData?.sessions?.length > 0) {
            setExpandedSubId(procData.sessions[0].submissionId);
          }
          if (data.exam?.examMode === 'PRACTICE') {
            setActiveTab('PRACTICE');
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi tải báo cáo.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [apiFetch, id]);

  const handleExportExcel = () => {
    if (!report) return;
    const rows = report.studentResults.map((s, idx) => ({
      STT: idx + 1,
      'Họ và tên': s.studentName,
      Email: s.studentEmail,
      Điểm: s.score,
      'Số câu đúng': `${s.correctCount}/${s.totalCount}`,
      'Mã đề': s.variantCode || '—',
      'Thời gian làm': formatDurationSeconds(s.durationSeconds),
      'Số lần chuyển tab': s.tabSwitchCount,
      'Nộp bài lúc': formatDateTimeVi(s.submittedAt),
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'BangDiem');
    XLSX.writeFile(wb, `BaoCao_DeThi_${report.exam.id}.xlsx`);
  };

  const handleExportPdf = () => {
    if (!report) return;
    const doc = new jsPDF();
    doc.setFontSize(15);
    doc.text(toPdfSafeText(`OnThi247 - Bao cao ket qua: ${report.exam.title}`), 14, 18);
    doc.setFontSize(10);
    doc.text(
      toPdfSafeText(
        `Mon: ${report.exam.subjectName} | So bai nop: ${report.summary.totalSubmissions} | Diem TB: ${report.summary.averageScore.toFixed(2)} | Cao nhat: ${report.summary.highestScore.toFixed(2)}`,
      ),
      14,
      26,
    );

    autoTable(doc, {
      startY: 32,
      head: [['Khoang diem', '0-2', '2-4', '4-6', '6-8', '8-10']],
      body: [['So luong', ...report.scoreDistribution.map((b) => String(b.count))]],
    });

    const tableY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 55;
    autoTable(doc, {
      startY: tableY + 8,
      head: [['STT', 'Hoc sinh', 'Email', 'Diem', 'Dung', 'Thoi gian', 'Chuyen tab']],
      body: report.studentResults.map((s, idx) => [
        String(idx + 1),
        toPdfSafeText(s.studentName),
        s.studentEmail,
        s.score.toFixed(2),
        `${s.correctCount}/${s.totalCount}`,
        toPdfSafeText(formatDurationSeconds(s.durationSeconds)),
        String(s.tabSwitchCount),
      ]),
    });

    doc.save(`BaoCao_DeThi_${report.exam.id}.pdf`);
  };

  const maxBucketCount = report
    ? Math.max(1, ...report.scoreDistribution.map((b) => b.count))
    : 1;

  const filteredProctoringSessions = (proctoringReport?.sessions ?? []).filter((s) =>
    onlyAbnormal ? s.abnormal : true,
  );

  return (
    <AppShell
      title="Báo cáo thống kê đề thi"
      breadcrumb={report?.exam.title || 'Báo cáo kết quả'}
      action={
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {report?.exam.examFormat === 'ESSAY' && (
            <Link
              to={`/teacher/exams/${report.exam.id}/essay-grading`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap"
            >
              <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Chấm bài tự luận</span>
            </Link>
          )}
          <button
            type="button"
            disabled={!report}
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Xuất Excel</span>
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Xuất PDF</span>
          </button>
        </div>
      }
    >
      {loading ? (
        <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : error || !report ? (
        <div
          role="alert"
          className="p-6 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300"
        >
          {error || 'Không thể tải báo cáo.'}
        </div>
      ) : (
        <div className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {formatExamMode(report.exam.examMode)} · {report.exam.subjectName} ·{' '}
                {report.exam.className || 'Công khai'} · {report.exam.totalQuestions} câu ·{' '}
                {report.exam.duration} phút
              </p>
              <h2 className="text-xl font-bold mt-0.5">{report.exam.title}</h2>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('EXAM')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    activeTab === 'EXAM'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Kết quả thi ({report.summary.totalSubmissions})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('PRACTICE')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    activeTab === 'PRACTICE'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Luyện tập ({practiceReport?.summary.totalLearners ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('PROCTORING')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    activeTab === 'PROCTORING'
                      ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Giám sát ({proctoringReport?.summary.totalSessions ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('SIMILARITY')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    activeTab === 'SIMILARITY'
                      ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Tương đồng
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('TUTOR_LOGS')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    activeTab === 'TUTOR_LOGS'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  AI Gia sư
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('COLLAB')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    activeTab === 'COLLAB'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Duyệt &amp; Phiên bản
                </button>
              </div>

              <Link
                to="/teacher/exams"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:underline shrink-0"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Danh sách đề</span>
              </Link>
            </div>
          </div>

          {activeTab === 'SIMILARITY' && id ? (
            <SimilarityReportTab examId={id} />
          ) : activeTab === 'TUTOR_LOGS' && id ? (
            <TutorLogsTab examId={id} />
          ) : activeTab === 'COLLAB' && id ? (
            <CollaborationTab examId={id} />
          ) : activeTab === 'PROCTORING' ? (
            !proctoringReport ? (
              <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-500">
                Chưa có dữ liệu giám sát cho đề thi này.
              </div>
            ) : (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Tổng lượt thi</p>
                    <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                      {proctoringReport.summary.totalSessions}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Điểm tin cậy TB</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      {proctoringReport.summary.avgTrustScore}/100
                    </p>
                  </div>
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Thí sinh bất thường</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
                      {proctoringReport.summary.abnormalCount}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Tổng sự kiện ghi nhận</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                      {proctoringReport.summary.totalEvents}
                    </p>
                  </div>
                </div>

                <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold">Nhật ký giám sát theo thí sinh</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Hệ thống đánh giá mức độ tin cậy dựa trên chuyển tab, thoát toàn màn hình, sao chép và ảnh webcam.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyAbnormal}
                        onChange={(e) => setOnlyAbnormal(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-700"
                      />
                      <span>Chỉ hiện thí sinh bất thường</span>
                    </label>
                  </div>

                  {filteredProctoringSessions.length === 0 ? (
                    <p className="text-sm text-slate-500 py-4">
                      {onlyAbnormal
                        ? 'Không có thí sinh nào có dấu hiệu bất thường.'
                        : 'Chưa có phiên làm bài nào.'}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {filteredProctoringSessions.map((sess) => {
                        const isOpen = expandedSubId === sess.submissionId;
                        return (
                          <div
                            key={sess.submissionId}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSubId(isOpen ? null : sess.submissionId)
                              }
                              className="w-full p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/40 text-left hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
                            >
                              <div className="flex items-start gap-3">
                                {sess.abnormal ? (
                                  <ShieldAlert
                                    className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ShieldCheck
                                    className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                                    aria-hidden="true"
                                  />
                                )}
                                <div>
                                  <p className="font-semibold text-sm">{sess.studentName}</p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {sess.studentEmail} · Nộp lúc:{' '}
                                    {sess.submittedAt
                                      ? formatDateTimeVi(sess.submittedAt)
                                      : 'Đang làm bài'}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                                <span
                                  className={`font-bold ${
                                    sess.trustScore >= 85
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : sess.trustScore >= 60
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-red-600 dark:text-red-400'
                                  }`}
                                >
                                  Tin cậy: {sess.trustScore}%
                                </span>
                                <span>Vi phạm: {sess.violationCount}</span>
                                <span>Chuyển tab: {sess.tabSwitchCount}</span>
                                <span>Ảnh cam: {sess.snapshotCount}</span>
                                <span className="font-bold text-blue-700 dark:text-blue-400">
                                  Điểm: {sess.score.toFixed(2)}
                                </span>
                                {isOpen ? (
                                  <ChevronUp className="w-4 h-4 text-slate-500" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-slate-500" aria-hidden="true" />
                                )}
                              </div>
                            </button>

                            {isOpen && (
                              <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 bg-white dark:bg-slate-900">
                                {sess.events.length === 0 ? (
                                  <p className="text-xs text-slate-500">
                                    Không ghi nhận sự kiện vi phạm hay ảnh giám sát nào.
                                  </p>
                                ) : (
                                  <div className="space-y-2">
                                    {sess.events.map((ev) => (
                                      <div
                                        key={ev.id}
                                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs"
                                      >
                                        <div className="flex items-center gap-2">
                                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                                            {formatProctoringEventType(ev.type)}
                                          </span>
                                          <span className="text-slate-500 font-mono">
                                            {formatDateTimeVi(ev.timestamp)}
                                          </span>
                                        </div>
                                        {ev.snapshotUrl && (
                                          <button
                                            type="button"
                                            onClick={() => setLightboxUrl(ev.snapshotUrl)}
                                            className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-400 font-semibold hover:underline self-start sm:self-auto"
                                          >
                                            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                                            <span>Xem ảnh webcam</span>
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )
          ) : activeTab === 'PRACTICE' ? (
            !practiceReport ? (
              <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-500">
                Chưa có dữ liệu luyện tập cho đề này.
              </div>
            ) : (
              <div className="space-y-8">
                {/* Practice KPIs */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Học sinh đã luyện</p>
                    <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                      {practiceReport.summary.totalLearners}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Số vòng luyện tập</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                      {practiceReport.summary.completedRounds}/{practiceReport.summary.totalRounds}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Đạt nắm vững 100%</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      {practiceReport.summary.fullMasteryRate}%
                    </p>
                  </div>
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Số lần sai TB / câu</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                      {practiceReport.summary.avgWrongAttemptsPerQuestion.toFixed(2)}
                    </p>
                  </div>
                </div>

                {/* Hardest Questions in Practice Mode */}
                <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                  <div>
                    <h3 className="text-base font-bold">
                      Câu hỏi học sinh hay chọn sai trước khi làm đúng
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Xếp theo tổng số lần trả lời sai trong quá trình luyện tập — giúp nhận diện câu khó hiểu hoặc đáp án gây nhiễu mạnh.
                    </p>
                  </div>

                  {practiceReport.hardestQuestions.every((q) => q.totalPracticeHits === 0) ? (
                    <p className="text-sm text-slate-500">Chưa có lượt luyện tập nào.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                            <th className="py-2.5 pr-4">Nội dung câu hỏi</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Tổng lượt sai</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Sai TB / lượt</th>
                            <th className="py-2.5 pl-3">Đáp án nhiễu hay chọn nhầm</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {practiceReport.hardestQuestions
                            .filter((q) => q.totalPracticeHits > 0)
                            .map((q) => (
                              <tr key={q.questionId}>
                                <td className="py-3 pr-4 max-w-md">
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {formatQuestionType(q.type)}
                                    {q.chapter ? ` · ${q.chapter}` : ''}
                                  </p>
                                  <div className="line-clamp-2 text-xs sm:text-sm font-medium mt-0.5">
                                    <MathText text={q.content} />
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-red-600 dark:text-red-400">
                                  {q.totalWrongAttempts}
                                </td>
                                <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                                  {q.avgWrongPerTry.toFixed(2)}
                                </td>
                                <td className="py-3 pl-3 text-xs text-slate-600 dark:text-slate-300 max-w-xs">
                                  {q.topWrongAnswer ? (
                                    <div className="line-clamp-2">
                                      <MathText text={q.topWrongAnswer} />
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Per-student Practice Progress */}
                <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                  <h3 className="text-base font-bold">
                    Tiến độ luyện tập theo từng học sinh ({practiceReport.studentProgress.length})
                  </h3>

                  {practiceReport.studentProgress.length === 0 ? (
                    <p className="text-sm text-slate-500">Chưa có học sinh nào bắt đầu luyện tập.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                            <th className="py-3 pr-4">Học sinh</th>
                            <th className="py-3 px-3 text-right">Số vòng</th>
                            <th className="py-3 px-3 text-right">Mức nắm vững</th>
                            <th className="py-3 px-3 text-right">Tổng lần sai</th>
                            <th className="py-3 pl-3">Câu hỏi hay sai nhất</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {practiceReport.studentProgress.map((st) => (
                            <tr
                              key={st.learnerKey}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            >
                              <td className="py-3 pr-4">
                                <p className="font-semibold">{st.studentName}</p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {st.studentEmail}
                                </p>
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                                {st.roundsCompleted}/{st.roundsStarted} vòng
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums">
                                <span
                                  className={`font-bold ${
                                    st.isFullyMastered
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-blue-700 dark:text-blue-400'
                                  }`}
                                >
                                  {st.masteredCount}/{st.initialTotalCount} câu
                                </span>
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-amber-700 dark:text-amber-400 font-semibold">
                                {st.totalWrongAttempts}
                              </td>
                              <td className="py-3 pl-3 text-xs max-w-sm">
                                {st.hardestQuestionsForStudent.length === 0 ? (
                                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                    Không sai câu nào
                                  </span>
                                ) : (
                                  <ul className="space-y-1">
                                    {st.hardestQuestionsForStudent.map((hq) => (
                                      <li
                                        key={hq.questionId}
                                        className="line-clamp-1 text-slate-600 dark:text-slate-300"
                                      >
                                        <span className="font-mono font-semibold text-red-600 dark:text-red-400 mr-1">
                                          ({hq.wrongAttempts}×)
                                        </span>
                                        <MathText text={hq.content} />
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )
          ) : (
            <>
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Tổng lượt nộp bài</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                    {report.summary.totalSubmissions}
                  </p>
                </div>
                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Điểm trung bình</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                    {report.summary.averageScore.toFixed(2)}
                  </p>
                </div>
                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Điểm cao nhất</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                    {report.summary.highestScore.toFixed(2)}
                  </p>
                </div>
                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Điểm thấp nhất</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-700 dark:text-slate-300 mt-1">
                    {report.summary.lowestScore.toFixed(2)}
                  </p>
                </div>
              </div>

              {/* Score Distribution Bar Chart + Top Missed Questions */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                  <h3 className="text-base font-bold">Phổ điểm học sinh</h3>
                  <div className="h-56 flex items-end gap-4 pt-6 pb-2 border-b border-slate-200 dark:border-slate-800">
                    {report.scoreDistribution.map((bucket) => {
                      const pct = Math.round((bucket.count / maxBucketCount) * 100);
                      return (
                        <div
                          key={bucket.range}
                          className="flex-1 flex flex-col items-center gap-2 h-full justify-end"
                        >
                          <span className="text-xs font-mono font-bold tabular-nums text-slate-700 dark:text-slate-300">
                            {bucket.count}
                          </span>
                          <div className="w-full max-w-[44px] bg-slate-100 dark:bg-slate-800 rounded-t-md h-36 flex items-end overflow-hidden">
                            <div
                              className="w-full bg-blue-700 dark:bg-blue-500 rounded-t-md transition-all"
                              style={{ height: `${bucket.count > 0 ? Math.max(10, pct) : 0}%` }}
                            />
                          </div>
                          <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
                            {bucket.range}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                  <h3 className="text-base font-bold">Câu hỏi sai nhiều nhất</h3>
                  {report.mostMissedQuestions.length === 0 ? (
                    <p className="text-sm text-slate-500">Chưa có dữ liệu thống kê.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                            <th className="py-2 pr-3">Nội dung câu hỏi</th>
                            <th className="py-2 px-3 text-right whitespace-nowrap">Số lượt sai</th>
                            <th className="py-2 pl-3 text-right whitespace-nowrap">Tỉ lệ sai</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {report.mostMissedQuestions.map((q) => (
                            <tr key={q.questionId}>
                              <td className="py-2.5 pr-3 max-w-md">
                                <div className="line-clamp-2 text-xs sm:text-sm">
                                  <MathText text={q.content} />
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs">
                                {q.wrongCount}/{q.totalAttempts}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono font-bold tabular-nums text-xs text-red-600 dark:text-red-400">
                                {q.wrongRate}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>

              {/* Detailed Student Table */}
              <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h3 className="text-base font-bold">
                  Bảng điểm chi tiết từng học sinh ({report.studentResults.length})
                </h3>
                {report.studentResults.length === 0 ? (
                  <p className="text-sm text-slate-500">Chưa có học sinh nào nộp bài cho đề thi này.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                          <th className="py-3 pr-4">Học sinh</th>
                          <th className="py-3 px-3 text-right">Điểm</th>
                          <th className="py-3 px-3 text-right">Số câu đúng</th>
                          <th className="py-3 px-3">Mã đề</th>
                          <th className="py-3 px-3">Thời gian làm</th>
                          <th className="py-3 px-3 text-right">Chuyển tab</th>
                          <th className="py-3 pl-3 text-right">Bài làm</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {report.studentResults.map((s) => (
                          <tr
                            key={s.submissionId}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-3 pr-4">
                              <p className="font-semibold">{s.studentName}</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {s.studentEmail}
                              </p>
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-blue-400">
                              {s.score.toFixed(2)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums">
                              {s.correctCount}/{s.totalCount}
                            </td>
                            <td className="py-3 px-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                              {s.variantCode || '—'}
                            </td>
                            <td className="py-3 px-3 font-mono text-xs tabular-nums">
                              {formatDurationSeconds(s.durationSeconds)}
                            </td>
                            <td
                              className={`py-3 px-3 text-right font-mono tabular-nums font-semibold ${
                                s.tabSwitchCount > 0
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-500'
                              }`}
                            >
                              {s.tabSwitchCount}
                            </td>
                            <td className="py-3 pl-3 text-right">
                              <Link
                                to={`/submissions/${s.submissionId}/result`}
                                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                              >
                                Xem bài làm
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="max-w-xl w-full bg-white dark:bg-slate-900 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold">Ảnh giám sát webcam</span>
              <button
                type="button"
                onClick={() => setLightboxUrl(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Đóng ảnh"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex items-center justify-center">
              <img
                src={lightboxUrl}
                alt="Ảnh chụp giám sát thí sinh"
                className="max-h-[70vh] w-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
