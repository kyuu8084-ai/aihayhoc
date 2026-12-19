import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Plus, Target, Trash2, UserPlus, Users } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatDateTimeVi } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface ClassSummary {
  id: number;
  name: string;
  description: string | null;
  code: string;
  memberCount: number;
  examCount: number;
}

interface MemberItem {
  id: number;
  name: string;
  email: string;
  joinedAt: string;
}

export function TeacherClassesPage() {
  const { apiFetch } = useAuthStore();
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [selectedClass, setSelectedClass] = useState<ClassSummary | null>(null);
  const [members, setMembers] = useState<MemberItem[]>([]);

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [copiedCode, setCopiedCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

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

  const loadMembers = async (cls: ClassSummary) => {
    setSelectedClass(cls);
    setError('');
    try {
      const res = await apiFetch(`/api/classes/${cls.id}/members`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải danh sách học sinh.');
      setMembers(data.members ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải danh sách.');
    }
  };

  const handleCreateClass = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      const res = await apiFetch('/api/classes', {
        method: 'POST',
        body: JSON.stringify({ name: newName, description: newDesc || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tạo lớp học.');
      setNewName('');
      setNewDesc('');
      setMsg(`Đã tạo lớp "${data.classItem.name}" với mã mời ${data.classItem.code}.`);
      await loadClasses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo lớp.');
    }
  };

  const handleInviteStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedClass) return;
    setError('');
    setMsg('');
    try {
      const res = await apiFetch(`/api/classes/${selectedClass.id}/invite`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể thêm học sinh.');
      setInviteEmail('');
      setMsg(`Đã thêm ${data.member.name} vào lớp.`);
      await loadMembers(selectedClass);
      await loadClasses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi mời học sinh.');
    }
  };

  const handleRemoveMember = async (userId: number) => {
    if (!selectedClass) return;
    try {
      const res = await apiFetch(`/api/classes/${selectedClass.id}/members/${userId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setMembers((prev) => prev.filter((m) => m.id !== userId));
        await loadClasses();
      }
    } catch {
      // ignore
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      // ignore clipboard fallback
    }
  };

  return (
    <AppShell title="Quản lý lớp học" breadcrumb="Giáo viên / Lớp học">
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Create Class + Class List */}
          <div className="lg:col-span-6 space-y-6">
            <form
              onSubmit={handleCreateClass}
              className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <h2 className="text-base font-bold">Tạo lớp học mới</h2>
              <div>
                <label htmlFor="cls-name" className="block text-xs font-semibold mb-1.5">
                  Tên lớp học
                </label>
                <input
                  id="cls-name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="VD: 12A2 — Luyện đề Hóa học"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label htmlFor="cls-desc" className="block text-xs font-semibold mb-1.5">
                  Mô tả ngắn (tùy chọn)
                </label>
                <input
                  id="cls-desc"
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Mục tiêu ôn tập của lớp..."
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Tạo lớp &amp; Sinh mã mời</span>
              </button>
            </form>

            <div className="space-y-3">
              <h2 className="text-base font-bold">Danh sách lớp ({classes.length})</h2>
              {loading ? (
                <div className="h-32 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
              ) : classes.length === 0 ? (
                <p className="text-sm text-slate-500">Chưa có lớp học nào.</p>
              ) : (
                classes.map((cls) => (
                  <div
                    key={cls.id}
                    className={`p-5 rounded-xl bg-white dark:bg-slate-900 border space-y-3 ${
                      selectedClass?.id === cls.id
                        ? 'border-blue-600'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold">{cls.name}</h3>
                        {cls.description && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            {cls.description}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyCode(cls.code)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                      >
                        <span>{copiedCode === cls.code ? 'Đã chép' : cls.code}</span>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="font-mono tabular-nums">
                        {cls.memberCount} học sinh · {cls.examCount} đề thi
                      </span>
                      <div className="flex items-center gap-3">
                        <Link
                          to={`/teacher/classes/${cls.id}/skill-overview`}
                          className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          <Target className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Bản đồ năng lực</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => loadMembers(cls)}
                          className="font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          Quản lý học sinh
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right: Class Roster */}
          <div className="lg:col-span-6 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            {!selectedClass ? (
              <div className="py-12 text-center space-y-2 text-slate-500 dark:text-slate-400">
                <Users className="w-6 h-6 mx-auto" aria-hidden="true" />
                <p className="text-sm font-medium">
                  Chọn "Quản lý học sinh" ở một lớp học bên cạnh để xem danh sách và mời thêm thành viên.
                </p>
              </div>
            ) : (
              <>
                <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    Mã lớp: {selectedClass.code}
                  </p>
                  <h2 className="text-base font-bold mt-0.5">{selectedClass.name}</h2>
                </div>

                <form onSubmit={handleInviteStudent} className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor="invite-email" className="sr-only">
                    Email học sinh
                  </label>
                  <input
                    id="invite-email"
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="Nhập email học sinh để mời..."
                    className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Thêm vào lớp</span>
                  </button>
                </form>

                {members.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4">Lớp chưa có học sinh nào.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {members.map((m) => (
                      <div key={m.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{m.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {m.email} · Tham gia {formatDateTimeVi(m.joinedAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m.id)}
                          aria-label={`Xóa ${m.name} khỏi lớp`}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
