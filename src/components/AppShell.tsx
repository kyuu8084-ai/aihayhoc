import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart2,
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  Building2,
  ClipboardList,
  Database,
  GraduationCap,
  HeartHandshake,
  History,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  Moon,
  Shield,
  Sun,
  Target,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { formatDateTimeVi, formatRoleLabel } from './Labels';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  title: string;
  breadcrumb?: string;
  action?: ReactNode;
  immersiveBackdrop?: ReactNode;
  children: ReactNode;
}

interface NavItem {
  to: string;
  label: string;
  icon: typeof BookOpen;
}

interface NotificationItem {
  id: number;
  title: string;
  body: string;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

export function AppShell({ title, breadcrumb, action, immersiveBackdrop, children }: AppShellProps) {
  const { user, logout, darkMode, toggleDarkMode, apiFetch } = useAuthStore();
  const isImmersive = Boolean(immersiveBackdrop);
  const roleTheme =
    user?.role === 'STUDENT'
      ? {
          shellBg: 'bg-[#f1f8f7] dark:bg-[#091315] text-slate-900 dark:text-slate-100',
          sidebarBg: 'bg-white dark:bg-[#0e1b1e] border-teal-200/70 dark:border-teal-900/50',
          headerBg: 'bg-white/95 dark:bg-[#0e1b1e]/95 border-teal-200/70 dark:border-teal-900/50',
          border: 'border-teal-200/70 dark:border-teal-900/50',
          brandIcon: 'text-teal-600 dark:text-teal-400',
          activeNav: 'bg-teal-600 text-white dark:bg-teal-600',
          inactiveNav: 'text-slate-700 dark:text-slate-300 hover:bg-teal-50 dark:hover:bg-teal-950/50',
          linkHover: 'hover:text-teal-700 dark:hover:text-teal-400',
          portalLabel: 'Cổng học sinh',
        }
      : user?.role === 'PARENT'
        ? {
            shellBg: 'bg-[#faf6f0] dark:bg-[#14110d] text-stone-900 dark:text-stone-100',
            sidebarBg: 'bg-[#fffcf7] dark:bg-[#1c1712] border-stone-200 dark:border-stone-800',
            headerBg: 'bg-[#fffcf7]/95 dark:bg-[#1c1712]/95 border-stone-200 dark:border-stone-800',
            border: 'border-stone-200 dark:border-stone-800',
            brandIcon: 'text-amber-700 dark:text-amber-400',
            activeNav: 'bg-amber-700 text-white dark:bg-amber-600',
            inactiveNav: 'text-stone-700 dark:text-stone-300 hover:bg-amber-50 dark:hover:bg-amber-950/40',
            linkHover: 'hover:text-amber-700 dark:hover:text-amber-400',
            portalLabel: 'Cổng phụ huynh',
          }
        : {
            shellBg: 'bg-[#f4f6fb] dark:bg-[#0d101c] text-slate-900 dark:text-slate-100',
            sidebarBg: 'bg-white dark:bg-[#121728] border-slate-200 dark:border-slate-800',
            headerBg: 'bg-white/95 dark:bg-[#121728]/95 border-slate-200 dark:border-slate-800',
            border: 'border-slate-200 dark:border-slate-800',
            brandIcon: 'text-indigo-700 dark:text-indigo-400',
            activeNav: 'bg-indigo-700 text-white dark:bg-indigo-600',
            inactiveNav: 'text-slate-700 dark:text-slate-300 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/50',
            linkHover: 'hover:text-indigo-700 dark:hover:text-indigo-400',
            portalLabel: user?.role === 'ADMIN' ? 'Cổng quản trị' : 'Cổng giáo viên',
          };
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    apiFetch('/api/auth/notifications')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && !cancelled) {
          setNotifications(d.notifications ?? []);
          setUnreadCount(Number(d.unreadCount ?? 0));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiFetch, user, location.pathname]);

  const handleMarkRead = async (item: NotificationItem) => {
    if (!item.isRead) {
      setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
      setUnreadCount((prev) => Math.max(0, prev - 1));
      apiFetch(`/api/auth/notifications/${item.id}/read`, { method: 'PATCH' }).catch(() => {});
    }
    setNotifOpen(false);
    if (item.linkUrl) {
      navigate(item.linkUrl);
    }
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    await apiFetch('/api/auth/notifications/read-all', { method: 'POST' }).catch(() => {});
  };

  const studentNav: NavItem[] = [
    { to: '/dashboard', label: 'Bảng điều khiển', icon: BookOpen },
    { to: '/student/progress-map', label: 'Bản đồ năng lực', icon: Target },
    { to: '/courses', label: 'Khóa học', icon: Layers },
    { to: '/join-class', label: 'Tham gia lớp', icon: KeyRound },
    { to: '/history', label: 'Lịch sử làm bài', icon: History },
    { to: '/profile', label: 'Hồ sơ cá nhân', icon: User },
  ];

  const teacherNav: NavItem[] = [
    { to: '/teacher/dashboard', label: 'Tổng quan', icon: BarChart3 },
    { to: '/teacher/questions', label: 'Ngân hàng câu hỏi', icon: Database },
    { to: '/teacher/exams', label: 'Đề thi', icon: ClipboardList },
    { to: '/teacher/item-analysis', label: 'Chất lượng câu hỏi', icon: BarChart2 },
    { to: '/teacher/courses', label: 'Khóa học', icon: Layers },
    { to: '/teacher/library', label: 'Thư viện chia sẻ', icon: BookMarked },
    { to: '/teacher/classes', label: 'Lớp học', icon: Users },
    { to: '/admin/organization', label: 'Trường học & Tổ bộ môn', icon: Building2 },
    { to: '/profile', label: 'Hồ sơ cá nhân', icon: User },
  ];

  const adminNav: NavItem[] = [
    { to: '/admin', label: 'Quản trị hệ thống', icon: Shield },
    { to: '/admin/organization', label: 'Trường học & Tổ chức', icon: Building2 },
    { to: '/teacher/questions', label: 'Ngân hàng câu hỏi', icon: Database },
    { to: '/teacher/exams', label: 'Đề thi', icon: ClipboardList },
    { to: '/teacher/item-analysis', label: 'Chất lượng câu hỏi', icon: BarChart2 },
    { to: '/teacher/courses', label: 'Khóa học', icon: Layers },
    { to: '/teacher/library', label: 'Thư viện chia sẻ', icon: BookMarked },
    { to: '/teacher/classes', label: 'Lớp học', icon: Users },
    { to: '/profile', label: 'Hồ sơ cá nhân', icon: User },
  ];

  const parentNav: NavItem[] = [
    { to: '/parent/dashboard', label: 'Theo dõi con em', icon: HeartHandshake },
    { to: '/profile', label: 'Hồ sơ cá nhân', icon: User },
  ];

  const navItems =
    user?.role === 'ADMIN'
      ? adminNav
      : user?.role === 'TEACHER'
        ? teacherNav
        : user?.role === 'PARENT'
          ? parentNav
          : studentNav;

  const homePath =
    user?.role === 'TEACHER'
      ? '/teacher/dashboard'
      : user?.role === 'ADMIN'
        ? '/admin'
        : user?.role === 'PARENT'
          ? '/parent/dashboard'
          : '/dashboard';

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav className="flex flex-col gap-1" aria-label="Điều hướng chính">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active =
          location.pathname === item.to ||
          (item.to !== '/dashboard' &&
            item.to !== '/teacher/dashboard' &&
            item.to !== '/admin' &&
            item.to !== '/parent/dashboard' &&
            location.pathname.startsWith(item.to));
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              active
                ? isImmersive
                  ? 'bg-[#7c4dff] text-white'
                  : roleTheme.activeNav
                : isImmersive
                  ? 'text-[#c8c8d4] hover:bg-white/[0.06] hover:text-white'
                  : roleTheme.inactiveNav
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div
      className={`min-h-screen flex ${
        isImmersive ? 'bg-[#0b0b11] text-white' : roleTheme.shellBg
      }`}
    >
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 relative z-20 border-r ${
          isImmersive
            ? 'border-white/[0.06] bg-[#12131a]/95 text-slate-100'
            : roleTheme.sidebarBg
        }`}
      >
        <div
          className={`h-16 px-5 flex items-center justify-between border-b ${
            isImmersive ? 'border-white/[0.06]' : roleTheme.border
          }`}
        >
          <Link
            to={homePath}
            className={`flex items-center gap-2.5 text-lg font-bold tracking-tight whitespace-nowrap shrink-0 ${
              isImmersive ? 'text-white' : 'text-slate-900 dark:text-white'
            }`}
          >
            <GraduationCap
              className={`w-5 h-5 ${
                isImmersive ? 'text-[#8f66ff]' : roleTheme.brandIcon
              }`}
              aria-hidden="true"
            />
            <span>OnThi247</span>
          </Link>
        </div>

        <div className="flex-1 p-4 overflow-y-auto space-y-4">
          {user && !isImmersive && (
            <p className="px-3.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              {roleTheme.portalLabel}
            </p>
          )}
          {renderNavLinks()}
        </div>

        {user && (
          <div
            className={`p-4 border-t space-y-3 ${
              isImmersive ? 'border-white/[0.06]' : roleTheme.border
            }`}
          >
            <div className="px-2">
              <p
                className={`text-sm font-semibold truncate ${
                  isImmersive ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {user.name}
              </p>
              <p
                className={`text-xs truncate ${
                  isImmersive ? 'text-[#a3a3b2]' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {formatRoleLabel(user.role)} · {user.email}
              </p>
            </div>
            <Link
              to="/privacy"
              className={`block px-3.5 py-1.5 text-xs transition-colors ${
                isImmersive
                  ? 'text-[#a3a3b2] hover:text-[#c9b8ff]'
                  : `text-slate-500 dark:text-slate-400 ${roleTheme.linkHover}`
              }`}
            >
              Chính sách bảo mật
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isImmersive
                  ? 'text-[#c8c8d4] hover:bg-white/[0.06] hover:text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>
        )}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className={`relative w-72 max-w-[85vw] h-full flex flex-col border-r z-10 ${roleTheme.sidebarBg}`}>
            <div className={`h-16 px-5 flex items-center justify-between border-b ${roleTheme.border}`}>
              <span className="text-lg font-bold tracking-tight flex items-center gap-2">
                <GraduationCap className={`w-5 h-5 ${roleTheme.brandIcon}`} aria-hidden="true" />
                <span>OnThi247</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Đóng menu"
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 p-4 overflow-y-auto space-y-3">
              {user && (
                <p className="px-3.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  {roleTheme.portalLabel}
                </p>
              )}
              {renderNavLinks(() => setMobileOpen(false))}
            </div>
            {user && (
              <div className={`p-4 border-t ${roleTheme.border}`}>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span>Đăng xuất</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 relative">
        {immersiveBackdrop}
        <header
          className={`h-16 px-4 sm:px-6 lg:px-8 border-b flex items-center justify-between gap-4 relative z-20 ${
            isImmersive
              ? 'border-white/[0.06] bg-[#12131a]/88 text-white'
              : roleTheme.headerBg
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Mở menu điều hướng"
              className={`lg:hidden p-2 rounded-lg border ${
                isImmersive
                  ? 'border-white/10 text-white hover:bg-white/10'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              {breadcrumb && (
                <p
                  className={`text-xs truncate ${
                    isImmersive ? 'text-[#a3a3b2]' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {breadcrumb}
                </p>
              )}
              <h1
                className={`text-base sm:text-lg font-bold truncate ${
                  isImmersive ? 'text-white' : 'text-slate-900 dark:text-white'
                }`}
              >
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {user && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  aria-label="Thông báo"
                  className={`relative p-2 rounded-lg border transition-colors ${
                    isImmersive
                      ? 'border-white/10 text-[#c8c8d4] hover:bg-white/[0.08] hover:text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden z-40">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <span className="text-xs font-bold">Thông báo ({unreadCount} chưa đọc)</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          Đọc tất cả
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-xs text-slate-500 text-center">
                          Chưa có thông báo mới.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleMarkRead(n)}
                            className={`w-full text-left p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                              !n.isRead ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                                {n.title}
                              </p>
                              {!n.isRead && (
                                <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0 mt-1" />
                              )}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                              {n.body}
                            </p>
                            <p className="text-[11px] text-slate-400 font-mono mt-1">
                              {formatDateTimeVi(n.createdAt)}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <PWAInstallButton />
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className={`p-2 rounded-lg border transition-colors ${
                isImmersive
                  ? 'border-white/10 text-[#c8c8d4] hover:bg-white/[0.08] hover:text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {action}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto relative z-10">
          {children}
        </main>
        <OfflineIndicator />
      </div>
    </div>
  );
}

