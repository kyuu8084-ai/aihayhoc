import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Bell, Grid3X3, Send, ShieldCheck } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuthStore } from '../stores/authStore';

interface ClassMeta {
  id: number;
  name: string;
  code: string;
  gamificationEnabled: boolean;
  leaderboardEnabled: boolean;
  parentCameraConsentRequired: boolean;
  parentCameraConsentGranted: boolean;
}

interface SkillCol {
  id: number;
  name: string;
  subjectName: string;
  classAverage: number | null;
  assessedCount: number;
}

interface MatrixRow {
  studentId: number;
  studentName: string;
  studentEmail: string;
  averageMastery: number | null;
  scores: Record<number, number | null>;
}

function heatCellClass(val: number | null) {
  if (val === null) return 'bg-slate-50 dark:bg-slate-900 text-slate-400';
  if (val < 50) return 'bg-red-100 dark:bg-red-950/70 text-red-900 dark:text-red-200 font-semibold';
  if (val < 75) return 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 font-semibold';
  return 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 font-semibold';
}

export function TeacherClassSkillOverviewPage() {
  const { id } = useParams();
  const { apiFetch } = useAuthStore();

  const [classItem, setClassItem] = useState<ClassMeta | null>(null);
  const [skills, setSkills] = useState<SkillCol[]>([]);
  const [matrix, setMatrix] = useState<MatrixRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  // Broadcast notification state (Module Q)
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [targetUserId, setTargetUserId] = useState('');
  const [sending, setSending] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/teacher/classes/${id}/skill-overview`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải bản đồ năng lực lớp.');
      setClassItem(data.classItem);
      setSkills(data.skills ?? []);
      setMatrix(data.matrix ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleSetting = async (field: keyof Pick<ClassMeta, 'gamificationEnabled' | 'leaderboardEnabled' | 'parentCameraConsentRequired' | 'parentCameraConsentGranted'>) => {
    if (!classItem) return;
    const nextVal = !classItem[field];
    const res = await apiFetch(`/api/classes/${classItem.id}/settings`, {
      method: 'PATCH',
      body: JSON.stringify({ [field]: nextVal }),
    });
    if (res.ok) {
      setClassItem({ ...classItem, [field]: nextVal });
      setMsg('Đã cập nhật cấu hình lớp học.');
    }
  };

  const handleBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    if (!classItem) return;
    setSending(true);
    setError('');
    setMsg('');
    try {
      const res = await apiFetch('/api/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          classId: targetUserId ? null : classItem.id,
          targetUserId: targetUserId ? Number(targetUserId) : null,
          title: notifTitle,
          body: notifBody,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể gửi thông báo.');
      setNotifTitle('');
      setNotifBody('');
      setMsg(`Đã gửi thông báo thành công tới ${data.sentCount} học sinh.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi gửi thông báo.');
    } finally {
      setSending(false);
    }
  };

  return (
    <AppShell
      title={classItem ? `Bản đồ năng lực lớp: ${classItem.name}` : 'Bản đồ năng lực lớp'}
      breadcrumb="Lớp học / Phân tích kỹ năng"
      action={
        <Link
          to="/teacher/classes"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại</span>
        </Link>
      }
    >
      <div className="space-y-6">
        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {msg && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
            {msg}
          </div>
        )}

        {/* Heatmap Matrix */}
        <section className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold inline-flex items-center gap-2">
                <Grid3X3 className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span>Ma trận Học sinh × Đơn vị kiến thức</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Phát hiện nhanh kỹ năng cả lớp yếu (cột đỏ) hoặc học sinh cần kèm riêng (hàng đỏ).
              </p>
            </div>
          </div>

          {loading ? (
            <div className="h-56 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ) : matrix.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Lớp chưa có học sinh nào tham gia.
            </p>
          ) : skills.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Chưa có dữ liệu đơn vị kiến thức. Khi học sinh luyện tập các câu có chương/skill tag, ma trận sẽ tự động hiển thị.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    <th className="text-left p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 min-w-[180px] sticky left-0 z-10">
                      Học sinh
                    </th>
                    <th className="p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono">
                      TB
                    </th>
                    {skills.map((s) => (
                      <th
                        key={s.id}
                        className="p-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 min-w-[110px] font-medium"
                      >
                        <div className="truncate max-w-[140px]" title={s.name}>
                          {s.name}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          TB: {s.classAverage !== null ? `${s.classAverage}%` : '—'}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((row) => (
                    <tr key={row.studentId}>
                      <td className="p-2.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 font-medium sticky left-0 z-10">
                        <div className="truncate max-w-[190px]">{row.studentName}</div>
                      </td>
                      <td className={`p-2 border border-slate-200 dark:border-slate-800 text-center font-mono ${heatCellClass(row.averageMastery)}`}>
                        {row.averageMastery !== null ? `${row.averageMastery}%` : '—'}
                      </td>
                      {skills.map((s) => {
                        const val = row.scores[s.id] ?? null;
                        return (
                          <td
                            key={s.id}
                            className={`p-2 border border-slate-200 dark:border-slate-800 text-center font-mono ${heatCellClass(val)}`}
                          >
                            {val !== null ? `${val}%` : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Class Gamification & Privacy Consent Controls */}
          {classItem && (
            <section className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <h2 className="text-base font-bold inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span>Cấu hình Động lực &amp; Đồng ý giám sát</span>
              </h2>
              <div className="space-y-2.5 text-sm">
                <label className="flex items-center justify-between gap-3 cursor-pointer p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <span>Bật XP &amp; chuỗi ngày cho chế độ Luyện tập</span>
                  <input
                    type="checkbox"
                    checked={classItem.gamificationEnabled}
                    onChange={() => void toggleSetting('gamificationEnabled')}
                    className="w-4 h-4 accent-blue-700"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 cursor-pointer p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <span>Hiển thị bảng xếp hạng luyện tập của lớp</span>
                  <input
                    type="checkbox"
                    checked={classItem.leaderboardEnabled}
                    onChange={() => void toggleSetting('leaderboardEnabled')}
                    className="w-4 h-4 accent-blue-700"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 cursor-pointer p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <span>Yêu cầu xác nhận phụ huynh trước khi bật Camera (dưới 18 tuổi)</span>
                  <input
                    type="checkbox"
                    checked={classItem.parentCameraConsentRequired}
                    onChange={() => void toggleSetting('parentCameraConsentRequired')}
                    className="w-4 h-4 accent-blue-700"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 cursor-pointer p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <span>Phụ huynh/Nhà trường đã xác nhận đồng ý giám sát camera</span>
                  <input
                    type="checkbox"
                    checked={classItem.parentCameraConsentGranted}
                    onChange={() => void toggleSetting('parentCameraConsentGranted')}
                    className="w-4 h-4 accent-emerald-600"
                  />
                </label>
              </div>
            </section>
          )}

          {/* Custom Notification Broadcaster (Module Q) */}
          <form
            onSubmit={handleBroadcast}
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
          >
            <h2 className="text-base font-bold inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600" aria-hidden="true" />
              <span>Gửi thông báo nhắc nhở học sinh</span>
            </h2>
            <select
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">Gửi tới cả lớp ({matrix.length} học sinh)</option>
              {matrix.map((m) => (
                <option key={m.studentId} value={m.studentId}>
                  Chỉ gửi: {m.studentName}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={notifTitle}
              onChange={(e) => setNotifTitle(e.target.value)}
              placeholder="Tiêu đề (VD: Nhắc ôn tập Chương 3)"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <textarea
              required
              rows={3}
              value={notifBody}
              onChange={(e) => setNotifBody(e.target.value)}
              placeholder="Em nhớ ôn lại chương 3 trước buổi kiểm tra ngày mai nhé..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{sending ? 'Đang gửi...' : 'Gửi thông báo'}</span>
            </button>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
