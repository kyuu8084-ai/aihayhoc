import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatDateTimeVi } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';
import type { UserRole } from '../utils/examLogic';

interface AdminOverview {
  stats: {
    totalUsers: number;
    totalQuestions: number;
    totalExams: number;
    totalClasses: number;
    totalSubmissions: number;
  };
  users: {
    id: number;
    name: string;
    email: string;
    role: UserRole;
    createdAt: string;
  }[];
  logs: {
    id: number;
    userEmail: string | null;
    action: string;
    detail: string | null;
    createdAt: string;
  }[];
}

export function AdminPage() {
  const { apiFetch } = useAuthStore();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/overview');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Không thể tải trang quản trị.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleRoleChange = async (userId: number, role: UserRole) => {
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      if (res.ok) {
        await load();
      }
    } catch {
      // ignore
    }
  };

  return (
    <AppShell
      title="Quản trị hệ thống"
      breadcrumb="Admin / Người dùng & Nhật ký"
      action={
        <Link
          to="/admin/organization"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap"
        >
          <Building2 className="w-4 h-4" aria-hidden="true" />
          <span>Quản lý Trường học</span>
        </Link>
      }
    >
      {loading ? (
        <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : error || !data ? (
        <div role="alert" className="p-6 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
          {error || 'Không có quyền truy cập.'}
        </div>
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Người dùng</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">{data.stats.totalUsers}</p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Lớp học</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">{data.stats.totalClasses}</p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Câu hỏi</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">{data.stats.totalQuestions}</p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Đề thi</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">{data.stats.totalExams}</p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Bài nộp</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">{data.stats.totalSubmissions}</p>
            </div>
          </div>

          <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-base font-bold">Quản lý người dùng &amp; phân quyền</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="py-2.5 pr-4">Họ tên</th>
                    <th className="py-2.5 px-3">Email</th>
                    <th className="py-2.5 px-3">Ngày tạo</th>
                    <th className="py-2.5 pl-3 text-right">Vai trò</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-4 font-semibold">{u.name}</td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{u.email}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">{formatDateTimeVi(u.createdAt)}</td>
                      <td className="py-2.5 pl-3 text-right">
                        <select
                          aria-label={`Vai trò của ${u.email}`}
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                        >
                          <option value="STUDENT">Học sinh</option>
                          <option value="TEACHER">Giáo viên</option>
                          <option value="PARENT">Phụ huynh</option>
                          <option value="ADMIN">Quản trị viên</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-base font-bold">Nhật ký hoạt động gần đây</h2>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {data.logs.map((log) => (
                <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 mr-2">
                      {log.action}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">{log.detail}</span>
                    {log.userEmail && (
                      <span className="text-xs text-slate-500 ml-2">({log.userEmail})</span>
                    )}
                  </div>
                  <span className="text-xs text-slate-500 font-mono shrink-0">
                    {formatDateTimeVi(log.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}
