import { useEffect, useState, type FormEvent } from 'react';
import { Bell, CalendarClock, CheckCircle2, Link2, TrendingUp, UserPlus } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatAvailability, formatDateTimeVi } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface ChildLinkItem {
  linkId: number;
  studentId: number;
  studentName: string;
  studentEmail: string;
  status: string;
}

interface ScoreEntry {
  id: string;
  type: 'QUIZ' | 'ESSAY';
  examId: number;
  examTitle: string;
  subjectName: string;
  score: number;
  maxScore: number;
  date: string | null;
}

interface DeadlineItem {
  id: number;
  title: string;
  subjectName: string;
  examFormat: string;
  closeAt: string | null;
  availability: string;
  completed: boolean;
}

interface NotificationItem {
  id: number;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

interface ParentOverviewPayload {
  children: ChildLinkItem[];
  pendingRequests: ChildLinkItem[];
  selectedChild: ChildLinkItem | null;
  summary: {
    totalCompletedExams: number;
    averageScore: number | null;
    pendingDeadlines: number;
    unreadNotifications: number;
  } | null;
  scoreHistory: {
    label: string;
    title: string;
    score: number;
    date: string | null;
  }[];
  recentScores: ScoreEntry[];
  upcomingDeadlines: DeadlineItem[];
  notifications: NotificationItem[];
}

export function ParentDashboardPage() {
  const { apiFetch } = useAuthStore();

  const [data, setData] = useState<ParentOverviewPayload | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [inviteCode, setInviteCode] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [linking, setLinking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadOverview = async (childId?: number | null) => {
    setLoading(true);
    setError('');
    try {
      const qs = childId ? `?studentId=${childId}` : '';
      const res = await apiFetch(`/api/parent/overview${qs}`);
      const payload: ParentOverviewPayload = await res.json();
      if (!res.ok) {
        throw new Error((payload as unknown as { error?: string }).error || 'Không thể tải dữ liệu phụ huynh.');
      }
      setData(payload);
      if (payload.selectedChild) {
        setSelectedStudentId(payload.selectedChild.studentId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải bảng theo dõi phụ huynh.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLinkChild = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!inviteCode.trim() && !studentEmail.trim()) {
      setError('Vui lòng nhập mã mời từ học sinh (PH-...) hoặc email tài khoản học sinh.');
      return;
    }
    setLinking(true);
    try {
      const res = await apiFetch('/api/parent/link-request', {
        method: 'POST',
        body: JSON.stringify({
          inviteCode: inviteCode.trim() || undefined,
          studentEmail: studentEmail.trim() || undefined,
        }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Không thể gửi yêu cầu liên kết.');

      setInviteCode('');
      setStudentEmail('');
      setMessage(
        resData.status === 'APPROVED'
          ? 'Đã liên kết tài khoản học sinh thành công!'
          : 'Đã gửi yêu cầu liên kết. Học sinh cần xác nhận trong trang Hồ sơ.',
      );
      await loadOverview(selectedStudentId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi liên kết học sinh.');
    } finally {
      setLinking(false);
    }
  };

  const chartPoints = data?.scoreHistory ?? [];
  const svgWidth = 520;
  const svgHeight = 160;
  const padX = 28;
  const padY = 18;
  const usableW = svgWidth - padX * 2;
  const usableH = svgHeight - padY * 2;

  const polylineCoords = chartPoints
    .map((pt, idx) => {
      const x =
        chartPoints.length === 1
          ? svgWidth / 2
          : padX + (idx / (chartPoints.length - 1)) * usableW;
      const clamped = Math.max(0, Math.min(10, pt.score));
      const y = padY + usableH - (clamped / 10) * usableH;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <AppShell
      title="Theo dõi kết quả học tập"
      breadcrumb="Phụ huynh / Tổng quan"
    >
      <div className="space-y-6">
        {error && (
          <div role="alert" className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {message && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
            {message}
          </div>
        )}

        {/* Child Switcher & Link New Child */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-sm font-bold">Học sinh đang theo dõi</h2>
            {loading ? (
              <div className="h-10 bg-slate-100 dark:bg-slate-800 rounded-lg animate-pulse" />
            ) : !data || data.children.length === 0 ? (
              <p className="text-xs text-slate-500">
                Chưa có học sinh nào được liên kết. Nhập mã mời hoặc email học sinh ở khung bên cạnh.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {data.children.map((child) => {
                  const active = data.selectedChild?.studentId === child.studentId;
                  return (
                    <button
                      key={child.studentId}
                      type="button"
                      onClick={() => loadOverview(child.studentId)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {child.studentName}
                    </button>
                  );
                })}
              </div>
            )}

            {data && data.pendingRequests.length > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Đang chờ xác nhận từ: {data.pendingRequests.map((p) => p.studentName).join(', ')}
              </p>
            )}
          </div>

          <form
            onSubmit={handleLinkChild}
            className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
          >
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Liên kết thêm tài khoản học sinh</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="Mã mời (vd: PH-...)"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono uppercase"
              />
              <input
                type="email"
                value={studentEmail}
                onChange={(e) => setStudentEmail(e.target.value)}
                placeholder="Hoặc email học sinh"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={linking}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
            >
              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{linking ? 'Đang gửi...' : 'Liên kết học sinh'}</span>
            </button>
          </form>
        </div>

        {data?.selectedChild && data.summary && (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Bài đã hoàn thành</p>
                <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                  {data.summary.totalCompletedExams}
                </p>
              </div>
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Điểm trung bình</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                  {data.summary.averageScore !== null ? data.summary.averageScore.toFixed(2) : '—'}
                </p>
              </div>
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Bài sắp đến hạn</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                  {data.summary.pendingDeadlines}
                </p>
              </div>
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Thông báo chưa đọc</p>
                <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                  {data.summary.unreadNotifications}
                </p>
              </div>
            </div>

            {/* Chart + Notifications */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                    <span>Biểu đồ tiến bộ điểm số (10 bài gần nhất)</span>
                  </h3>
                </div>
                {chartPoints.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    Học sinh chưa có điểm bài thi nào.
                  </p>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <svg
                      viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                      className="w-full h-44 text-blue-700 dark:text-blue-400"
                    >
                      {[0, 5, 10].map((val) => {
                        const y = padY + usableH - (val / 10) * usableH;
                        return (
                          <g key={val}>
                            <line
                              x1={padX}
                              y1={y}
                              x2={svgWidth - padX}
                              y2={y}
                              stroke="currentColor"
                              strokeOpacity={0.12}
                              strokeDasharray="3 3"
                            />
                            <text
                              x={6}
                              y={y + 4}
                              fontSize={10}
                              fill="currentColor"
                              opacity={0.55}
                            >
                              {val}
                            </text>
                          </g>
                        );
                      })}
                      {chartPoints.length > 1 && (
                        <polyline
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          points={polylineCoords}
                        />
                      )}
                      {chartPoints.map((pt, idx) => {
                        const x =
                          chartPoints.length === 1
                            ? svgWidth / 2
                            : padX + (idx / (chartPoints.length - 1)) * usableW;
                        const clamped = Math.max(0, Math.min(10, pt.score));
                        const y = padY + usableH - (clamped / 10) * usableH;
                        return (
                          <g key={idx}>
                            <circle cx={x} cy={y} r="4.5" fill="currentColor" />
                            <text
                              x={x}
                              y={y - 8}
                              textAnchor="middle"
                              fontSize={10}
                              fontWeight="bold"
                              fill="currentColor"
                            >
                              {pt.score.toFixed(1)}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}
              </section>

              <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Bell className="w-4 h-4 text-amber-600" aria-hidden="true" />
                  <span>Thông báo mới nhất</span>
                </h3>
                {data.notifications.length === 0 ? (
                  <p className="text-sm text-slate-500">Chưa có thông báo nào.</p>
                ) : (
                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {data.notifications.map((n) => (
                      <div
                        key={n.id}
                        className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 text-xs space-y-1"
                      >
                        <p className="font-semibold text-slate-900 dark:text-white">{n.title}</p>
                        <p className="text-slate-600 dark:text-slate-300">{n.body}</p>
                        <p className="text-[11px] text-slate-400">
                          {formatDateTimeVi(n.createdAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Recent Scores & Deadlines */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h3 className="text-base font-bold">Bảng điểm gần đây</h3>
                {data.recentScores.length === 0 ? (
                  <p className="text-sm text-slate-500">Chưa có kết quả bài thi hoặc tự luận nào.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 pr-3">Đề thi</th>
                          <th className="py-2.5 px-3">Loại</th>
                          <th className="py-2.5 px-3 text-right">Điểm</th>
                          <th className="py-2.5 pl-3">Ngày chấm/nộp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {data.recentScores.map((s) => (
                          <tr key={s.id}>
                            <td className="py-2.5 pr-3">
                              <p className="font-semibold text-xs sm:text-sm">{s.examTitle}</p>
                              <p className="text-[11px] text-slate-500">{s.subjectName}</p>
                            </td>
                            <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300">
                              {s.type === 'ESSAY' ? 'Tự luận' : 'Trắc nghiệm'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-blue-400">
                              {s.score.toFixed(2)}/{s.maxScore}
                            </td>
                            <td className="py-2.5 pl-3 text-xs text-slate-500">
                              {formatDateTimeVi(s.date)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h3 className="text-base font-bold flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <span>Lịch thi &amp; hạn nộp sắp tới</span>
                </h3>
                {data.upcomingDeadlines.length === 0 ? (
                  <p className="text-sm text-slate-500">Không có lịch thi sắp tới.</p>
                ) : (
                  <div className="space-y-2.5">
                    {data.upcomingDeadlines.map((d) => {
                      const av = formatAvailability(d.availability);
                      return (
                        <div
                          key={d.id}
                          className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-sm">{d.title}</p>
                            <p className="text-slate-500 mt-0.5">
                              {d.subjectName} · Hạn: {formatDateTimeVi(d.closeAt)}
                            </p>
                          </div>
                          {d.completed ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold shrink-0">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Đã nộp
                            </span>
                          ) : (
                            <span className={`font-semibold shrink-0 ${av.textClass}`}>
                              {av.label}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
