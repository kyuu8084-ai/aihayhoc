import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Eye,
  EyeOff,
  GraduationCap,
  HeartHandshake,
  Moon,
  Sun,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { ResilientImage } from '../components/ResilientImage';

interface AuthPageProps {
  mode: 'login' | 'register';
}

type PortalRole = 'STUDENT' | 'TEACHER' | 'PARENT';

const AUTH_GATEWAY_IMAGE = '/src/assets/images/auth_gateway_hero_1797681798034.jpg';

const ROLE_THEMES: Record<
  PortalRole,
  {
    label: string;
    shortDesc: string;
    panelTitle: string;
    panelDesc: string;
    image: string;
    imageAlt: string;
    accentBg: string;
    accentHover: string;
    accentText: string;
    accentBorder: string;
    accentSoft: string;
    ringFocus: string;
    icon: typeof GraduationCap;
  }
> = {
  STUDENT: {
    label: 'Học sinh',
    shortDesc: 'Ôn luyện đề thi & bản đồ năng lực',
    panelTitle: 'Không gian học tập tập trung',
    panelDesc:
      'Làm bài trắc nghiệm mượt mà, xem giải thích AI chi tiết từng câu và theo dõi bản đồ kỹ năng theo tiến độ cá nhân.',
    image: '/src/assets/images/portal_student_visual_1797681798271.jpg',
    imageAlt: 'Bàn học hiện đại ngập ánh sáng tông xanh ngọc dành cho học sinh',
    accentBg: 'bg-teal-600 dark:bg-teal-600',
    accentHover: 'hover:bg-teal-700 dark:hover:bg-teal-500',
    accentText: 'text-teal-700 dark:text-teal-400',
    accentBorder: 'border-teal-600 dark:border-teal-500',
    accentSoft: 'bg-teal-50 dark:bg-teal-950/40',
    ringFocus: 'focus:ring-teal-600',
    icon: GraduationCap,
  },
  TEACHER: {
    label: 'Giáo viên',
    shortDesc: 'Soạn đề AI, chấm bài & báo cáo lớp',
    panelTitle: 'Studio giảng dạy & khảo thí',
    panelDesc:
      'Quản lý ngân hàng câu hỏi LaTeX, tạo đề từ tài liệu Word/PDF, chia sẻ mã QR bảo mật và phân tích phổ điểm tức thì.',
    image: '/src/assets/images/portal_teacher_visual_1797681797637.jpg',
    imageAlt: 'Bàn làm việc học thuật tông xanh chàm dành cho giáo viên',
    accentBg: 'bg-indigo-700 dark:bg-indigo-600',
    accentHover: 'hover:bg-indigo-800 dark:hover:bg-indigo-500',
    accentText: 'text-indigo-700 dark:text-indigo-400',
    accentBorder: 'border-indigo-700 dark:border-indigo-500',
    accentSoft: 'bg-indigo-50 dark:bg-indigo-950/40',
    ringFocus: 'focus:ring-indigo-600',
    icon: BookOpen,
  },
  PARENT: {
    label: 'Phụ huynh',
    shortDesc: 'Theo dõi điểm số & lịch thi của con',
    panelTitle: 'Sổ liên lạc gia đình ấm áp',
    panelDesc:
      'Nắm bắt biểu đồ tiến bộ điểm số, lịch thi sắp đến hạn và nhận thông báo kết quả học tập của con em minh bạch mỗi ngày.',
    image: '/src/assets/images/portal_parent_visual_1797681798896.jpg',
    imageAlt: 'Góc đọc sách gia đình ấm áp tông hổ phách dành cho phụ huynh',
    accentBg: 'bg-amber-700 dark:bg-amber-600',
    accentHover: 'hover:bg-amber-800 dark:hover:bg-amber-500',
    accentText: 'text-amber-700 dark:text-amber-400',
    accentBorder: 'border-amber-700 dark:border-amber-500',
    accentSoft: 'bg-amber-50 dark:bg-amber-950/40',
    ringFocus: 'focus:ring-amber-600',
    icon: HeartHandshake,
  },
};

export function AuthPage({ mode }: AuthPageProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { loginWithEmail, registerWithEmail, loginWithGooglePopup, darkMode, toggleDarkMode } =
    useAuthStore();

  const initialParamRole = searchParams.get('role')?.toUpperCase();
  const defaultRole: PortalRole =
    initialParamRole === 'TEACHER' || initialParamRole === 'PARENT' || initialParamRole === 'STUDENT'
      ? initialParamRole
      : 'STUDENT';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<PortalRole>(defaultRole);
  const [previewRole, setPreviewRole] = useState<PortalRole | null>(
    mode === 'register' ? defaultRole : null,
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const redirectTarget = searchParams.get('redirect');
  const safeRedirect =
    redirectTarget && redirectTarget.startsWith('/') && !redirectTarget.startsWith('//')
      ? redirectTarget
      : null;

  const activeThemeRole: PortalRole = mode === 'register' ? role : previewRole ?? 'TEACHER';
  const activeTheme = ROLE_THEMES[activeThemeRole];
  const showingGateway = mode === 'login' && previewRole === null;

  const visualSrc = showingGateway ? AUTH_GATEWAY_IMAGE : activeTheme.image;
  const visualAlt = showingGateway
    ? 'Kiến trúc thư viện giáo dục kết nối học sinh, giáo viên và phụ huynh dưới tán hoa anh đào'
    : activeTheme.imageAlt;
  const visualKicker = showingGateway ? 'OnThi247 · Ba không gian chuyên biệt' : activeTheme.label;
  const visualTitle = showingGateway
    ? 'Một tài khoản, đúng không gian cho từng vai trò'
    : activeTheme.panelTitle;
  const visualDesc = showingGateway
    ? 'Sau khi đăng nhập, giao diện tự động thích ứng theo vai trò Học sinh, Giáo viên hoặc Phụ huynh với màu sắc và đồ họa riêng biệt.'
    : activeTheme.panelDesc;

  const redirectByRole = (userRole: string) => {
    if (safeRedirect) {
      navigate(safeRedirect);
      return;
    }
    if (userRole === 'ADMIN') navigate('/admin');
    else if (userRole === 'TEACHER') navigate('/teacher/dashboard');
    else if (userRole === 'PARENT') navigate('/parent/dashboard');
    else navigate('/dashboard');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'register') {
        const user = await registerWithEmail({ name, email, password, role });
        redirectByRole(user.role);
      } else {
        const user = await loginWithEmail(email, password);
        redirectByRole(user.role);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đã có lỗi xảy ra.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    setSubmitting(true);
    try {
      const user = await loginWithGooglePopup();
      redirectByRole(user.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập Google không thành công.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectRolePreview = (target: PortalRole) => {
    setRole(target);
    setPreviewRole(target);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Về trang chủ</span>
        </Link>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden sm:flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            <Link
              to="/login"
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Đăng nhập
            </Link>
            <Link
              to="/register"
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Đăng ký
            </Link>
          </div>
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label={darkMode ? 'Chế độ sáng' : 'Chế độ tối'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-10">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-[0_24px_60px_-24px_rgba(15,23,42,0.18)] items-stretch">
          {/* Left Visual Portal Showcase */}
          <aside className="lg:col-span-6 relative min-h-[300px] lg:min-h-[640px] flex flex-col justify-between overflow-hidden bg-slate-900">
            <ResilientImage
              key={visualSrc}
              src={visualSrc}
              alt={visualAlt}
              className="absolute inset-0 w-full h-full object-cover transition-transform duration-500"
              fallbackTitle={visualTitle}
            />
            <div
              className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/25"
              aria-hidden="true"
            />

            {/* Top Role Switcher Preview Bar */}
            <div className="relative z-10 p-5 sm:p-7 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-white font-bold text-base tracking-tight">
                <GraduationCap className="w-5 h-5" aria-hidden="true" />
                <span>OnThi247</span>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-950/60 border border-white/15">
                {(['STUDENT', 'TEACHER', 'PARENT'] as const).map((r) => {
                  const selected =
                    mode === 'register' ? role === r : previewRole === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => handleSelectRolePreview(r)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        selected
                          ? r === 'STUDENT'
                            ? 'bg-teal-600 text-white'
                            : r === 'TEACHER'
                              ? 'bg-indigo-600 text-white'
                              : 'bg-amber-600 text-white'
                          : 'text-slate-200 hover:bg-white/15 hover:text-white'
                      }`}
                    >
                      {ROLE_THEMES[r].label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom Caption */}
            <div className="relative z-10 p-5 sm:p-8 space-y-2.5 text-white">
              <p className="text-xs font-semibold tracking-wide text-slate-200">
                {visualKicker}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight leading-snug [text-wrap:balance]">
                {visualTitle}
              </h2>
              <p className="text-sm text-slate-200/95 leading-relaxed max-w-lg">
                {visualDesc}
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-3 text-xs text-slate-300">
                <span>Học sinh · Xanh ngọc</span>
                <span aria-hidden="true">/</span>
                <span>Giáo viên · Xanh chàm</span>
                <span aria-hidden="true">/</span>
                <span>Phụ huynh · Hổ phách</span>
              </div>
            </div>
          </aside>

          {/* Right Auth Form */}
          <section className="lg:col-span-6 p-6 sm:p-10 lg:p-12 flex flex-col justify-center">
            <div className="w-full max-w-md mx-auto space-y-6">
              {/* Mode Switch Tabs */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <Link
                  to={safeRedirect ? `/login?redirect=${encodeURIComponent(safeRedirect)}` : '/login'}
                  className={`py-2 text-center text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Đăng nhập
                </Link>
                <Link
                  to={
                    safeRedirect
                      ? `/register?redirect=${encodeURIComponent(safeRedirect)}`
                      : '/register'
                  }
                  className={`py-2 text-center text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    mode === 'register'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Đăng ký
                </Link>
              </div>

              <div className="space-y-1.5">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
                  {mode === 'login' ? 'Đăng nhập hệ thống' : 'Tạo tài khoản mới'}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {mode === 'login'
                    ? 'Truy cập lớp học, đề thi và bảng theo dõi kết quả theo đúng vai trò.'
                    : 'Chọn vai trò của bạn để mở đúng không gian và giao diện học tập.'}
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <>
                    <div>
                      <span className="block text-sm font-medium mb-2 text-slate-800 dark:text-slate-200">
                        Chọn vai trò tài khoản
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        {(['STUDENT', 'TEACHER', 'PARENT'] as const).map((r) => {
                          const item = ROLE_THEMES[r];
                          const Icon = item.icon;
                          const selected = role === r;
                          return (
                            <button
                              key={r}
                              type="button"
                              onClick={() => handleSelectRolePreview(r)}
                              className={`p-3 rounded-xl border text-left transition-colors flex flex-col gap-1.5 ${
                                selected
                                  ? `${item.accentBorder} ${item.accentSoft}`
                                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <Icon
                                className={`w-4 h-4 ${
                                  selected
                                    ? item.accentText
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                                aria-hidden="true"
                              />
                              <span
                                className={`text-xs sm:text-sm font-semibold whitespace-nowrap ${
                                  selected
                                    ? item.accentText
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {item.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        {ROLE_THEMES[role].shortDesc}
                      </p>
                    </div>

                    <div>
                      <label htmlFor="auth-name" className="block text-sm font-medium mb-1.5">
                        Họ và tên
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Nguyễn Văn An"
                        className={`w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 ${activeTheme.ringFocus}`}
                      />
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-sm font-medium mb-1.5">
                    Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="email@example.com"
                    className={`w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 ${activeTheme.ringFocus}`}
                  />
                </div>

                <div>
                  <label htmlFor="auth-password" className="block text-sm font-medium mb-1.5">
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Tối thiểu 6 ký tự"
                      className={`w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 ${activeTheme.ringFocus}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className={`w-full py-2.5 px-4 rounded-lg text-white text-sm font-semibold transition-colors disabled:opacity-60 ${
                    showingGateway
                      ? 'bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500'
                      : `${activeTheme.accentBg} ${activeTheme.accentHover}`
                  }`}
                >
                  {submitting
                    ? 'Đang xử lý...'
                    : mode === 'login'
                      ? 'Đăng nhập'
                      : `Đăng ký tài khoản ${ROLE_THEMES[role].label}`}
                </button>
              </form>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="px-3 text-xs text-slate-500 dark:text-slate-400">hoặc</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium transition-colors"
              >
                Tiếp tục với Google
              </button>

              <p className="text-center text-sm text-slate-600 dark:text-slate-400">
                {mode === 'login' ? (
                  <>
                    Chưa có tài khoản?{' '}
                    <Link
                      to="/register"
                      className={`font-semibold hover:underline ${
                        showingGateway ? 'text-indigo-700 dark:text-indigo-400' : activeTheme.accentText
                      }`}
                    >
                      Đăng ký ngay
                    </Link>
                  </>
                ) : (
                  <>
                    Đã có tài khoản?{' '}
                    <Link
                      to="/login"
                      className={`font-semibold hover:underline ${activeTheme.accentText}`}
                    >
                      Đăng nhập
                    </Link>
                  </>
                )}
              </p>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
