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

export function AppShell({ title, breadcrumb, action, children }: AppShellProps) {
  const { user, logout, darkMode, toggleDarkMode, apiFetch } = useAuthStore();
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
                ? 'bg-blue-700 text-white dark:bg-blue-600'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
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
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <Link
            to={homePath}
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <GraduationCap className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>OnThi247</span>
          </Link>
        </div>

        <div className="flex-1 p-4 overflow-y-auto">{renderNavLinks()}</div>

        {user && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="px-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {user.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {formatRoleLabel(user.role)} · {user.email}
              </p>
            </div>
            <Link
              to="/privacy"
              className="block px-3.5 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 transition-colors"
            >
              Chính sách bảo mật
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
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
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-lg font-bold tracking-tight">OnThi247</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Đóng menu"
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 p-4 overflow-y-auto">
              {renderNavLinks(() => setMobileOpen(false))}
            </div>
            {user && (
              <div className="p-4 border-t border-slate-200 dark:border-slate-800">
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
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 relative z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Mở menu điều hướng"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              {breadcrumb && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{breadcrumb}</p>
              )}
              <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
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
                  className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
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
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {action}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
        <OfflineIndicator />
      </div>
    </div>
  );
}

