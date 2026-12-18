import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuthStore } from '../stores/authStore';

interface ClassItem {
  id: number;
  name: string;
  description: string | null;
  code: string;
  teacherName: string;
}

export function JoinClassPage() {
  const { apiFetch } = useAuthStore();
  const [code, setCode] = useState('');
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadClasses = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/classes');
      const data = await res.json();
      if (res.ok) setClasses(data.classes ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClasses();
  }, []);

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!code.trim()) {
      setError('Vui lòng nhập mã lớp.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/classes/join', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim().toUpperCase() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Không thể tham gia lớp học.');
      }
      setMessage(
        data.alreadyJoined
          ? `Bạn đã là thành viên của lớp "${data.classItem.name}".`
          : `Tham gia thành công lớp "${data.classItem.name}"!`,
      );
      setCode('');
      await loadClasses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tham gia lớp.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell title="Tham gia lớp học" breadcrumb="Học sinh / Lớp học">
      <div className="max-w-3xl space-y-8">
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold">Nhập mã lớp từ giáo viên</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Mã lớp gồm các chữ cái và số viết hoa (ví dụ thử nghiệm: <span className="font-mono font-semibold">ONTHI12A1</span> hoặc <span className="font-mono font-semibold">ENG11B2</span>).
            </p>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {message && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{message}</span>
            </div>
          )}

          <form onSubmit={handleJoin} className="flex flex-col sm:flex-row gap-3">
            <label htmlFor="join-code-input" className="sr-only">
              Mã lớp học
            </label>
            <input
              id="join-code-input"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Nhập mã lớp (VD: ENG11B2)"
              className="flex-1 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono uppercase tracking-wider text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {submitting ? 'Đang kiểm tra...' : 'Tham gia lớp'}
            </button>
          </form>
        </div>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Các lớp đã tham gia ({classes.length})</h2>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-1 text-sm font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              <span>Xem đề thi</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>

          {loading ? (
            <div className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          ) : classes.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Chưa có lớp học nào.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
              {classes.map((cls) => (
                <div key={cls.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{cls.name}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Giáo viên: {cls.teacherName} {cls.description ? `· ${cls.description}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-300">
                    Mã: {cls.code}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
