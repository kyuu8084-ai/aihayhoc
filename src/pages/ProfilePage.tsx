import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, CheckCircle2, Copy, HeartHandshake, Shield, X } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatRoleLabel } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface ParentLinkItem {
  id: number;
  parentId: number | null;
  parentName: string | null;
  parentEmail: string | null;
  inviteCode: string | null;
  status: string;
  createdAt: string;
}

export function ProfilePage() {
  const navigate = useNavigate();
  const { user, setUser, apiFetch } = useAuthStore();

  const [name, setName] = useState(user?.name ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [hasAdmin, setHasAdmin] = useState(true);
  const [passcode, setPasscode] = useState('');
  const [claiming, setClaiming] = useState(false);

  // Student -> Parent linking state
  const [parentLinks, setParentLinks] = useState<ParentLinkItem[]>([]);
  const [inviteCode, setInviteCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [creatingInvite, setCreatingInvite] = useState(false);

  useEffect(() => {
    setName(user?.name ?? '');
    setAvatarUrl(user?.avatarUrl ?? '');
  }, [user]);

  useEffect(() => {
    apiFetch('/api/auth/admin-status')
      .then((r) => r.json())
      .then((d) => setHasAdmin(Boolean(d.hasAdmin)))
      .catch(() => {});
  }, [apiFetch]);

  const loadParentLinks = useCallback(async () => {
    if (user?.role !== 'STUDENT') return;
    try {
      const res = await apiFetch('/api/student/parent-links');
      if (res.ok) {
        const d = await res.json();
        const list: ParentLinkItem[] = d.links ?? [];
        setParentLinks(list);
        const openInvite = list.find((l) => !l.parentId && l.inviteCode);
        if (openInvite?.inviteCode) setInviteCode(openInvite.inviteCode);
      }
    } catch {
      // ignore
    }
  }, [apiFetch, user?.role]);

  useEffect(() => {
    void loadParentLinks();
  }, [loadParentLinks]);

  const handleGenerateInvite = async () => {
    setCreatingInvite(true);
    setErr('');
    try {
      const res = await apiFetch('/api/student/parent-invite', { method: 'POST' });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Không thể tạo mã mời phụ huynh.');
      setInviteCode(d.inviteCode);
      await loadParentLinks();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi tạo mã mời.');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteCode) return;
    try {
      await navigator.clipboard.writeText(inviteCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleRespondParent = async (linkId: number, action: 'APPROVE' | 'REJECT') => {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/api/student/parent-links/${linkId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Không thể xử lý yêu cầu.');
      setMsg(action === 'APPROVE' ? 'Đã chấp nhận liên kết phụ huynh.' : 'Đã từ chối yêu cầu liên kết.');
      await loadParentLinks();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi cập nhật.');
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ name, avatarUrl: avatarUrl || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể cập nhật hồ sơ.');
      setUser(data.user);
      setMsg('Đã lưu thông tin hồ sơ.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi cập nhật.');
    } finally {
      setSaving(false);
    }
  };

  const handleClaimAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    setClaiming(true);
    try {
      const res = await apiFetch('/api/auth/claim-admin', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể kích hoạt quyền quản trị.');
      setUser(data.user);
      navigate('/admin');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi kích hoạt.');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <AppShell title="Hồ sơ cá nhân" breadcrumb="Tài khoản">
      <div className="max-w-2xl space-y-6">
        {err && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {err}
          </div>
        )}
        {msg && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{msg}</span>
          </div>
        )}

        <form
          onSubmit={handleSave}
          className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
            <p className="text-sm font-semibold">{user?.email}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Vai trò hiện tại: {user ? formatRoleLabel(user.role) : ''}
            </p>
          </div>

          <div>
            <label htmlFor="profile-name" className="block text-sm font-medium mb-1.5">
              Họ và tên hiển thị
            </label>
            <input
              id="profile-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="profile-avatar" className="block text-sm font-medium mb-1.5">
              Đường dẫn ảnh đại diện (tùy chọn)
            </label>
            <input
              id="profile-avatar"
              type="url"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60"
          >
            {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
          </button>
        </form>

        {user?.role === 'STUDENT' && (
          <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <HeartHandshake className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <h2 className="text-base font-bold">Kết nối Phụ huynh</h2>
              </div>
              <button
                type="button"
                disabled={creatingInvite}
                onClick={handleGenerateInvite}
                className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
              >
                {creatingInvite ? 'Đang tạo...' : inviteCode ? 'Lấy lại mã mời' : 'Tạo mã mời phụ huynh'}
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Gửi mã mời cho phụ huynh để liên kết tài khoản theo dõi bảng điểm và lịch kiểm tra sắp tới.
            </p>

            {inviteCode && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] text-slate-500">Mã mời phụ huynh của bạn</p>
                  <p className="text-base font-mono font-bold tracking-wider text-blue-700 dark:text-blue-400">
                    {inviteCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{copiedCode ? 'Đã sao chép' : 'Sao chép'}</span>
                </button>
              </div>
            )}

            {parentLinks.filter((l) => l.parentId).length > 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Danh sách phụ huynh liên kết:
                </p>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                  {parentLinks
                    .filter((l) => l.parentId)
                    .map((link) => (
                      <div key={link.id} className="p-3 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{link.parentName || 'Phụ huynh'}</p>
                          <p className="text-xs text-slate-500 truncate">{link.parentEmail}</p>
                        </div>
                        {link.status === 'PENDING' ? (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleRespondParent(link.id, 'APPROVE')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Đồng ý</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRespondParent(link.id, 'REJECT')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Từ chối</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                            Đã liên kết
                          </span>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            )}
          </section>
        )}

        {user && user.role !== 'ADMIN' && !hasAdmin && (
          <form
            onSubmit={handleClaimAdmin}
            className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-bold">
              <Shield className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Thiết lập Quản trị viên đầu tiên</span>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Hệ thống chưa có tài khoản Quản trị viên. Bạn có thể kích hoạt quyền Admin cho tài khoản hiện tại để quản lý giáo viên và nhật ký hoạt động.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Mã quản trị (để trống nếu chưa cài đặt)"
                className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <button
                type="submit"
                disabled={claiming}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-semibold whitespace-nowrap"
              >
                {claiming ? 'Đang xử lý...' : 'Kích hoạt Admin'}
              </button>
            </div>
          </form>
        )}
      </div>
    </AppShell>
  );
}

