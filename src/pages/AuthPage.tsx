import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, GraduationCap, Moon, Sun } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';

interface AuthPageProps {
  mode: 'login' | 'register';
}

export function AuthPage({ mode }: AuthPageProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { loginWithEmail, registerWithEmail, loginWithGooglePopup, darkMode, toggleDarkMode } =
    useAuthStore();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'STUDENT' | 'TEACHER' | 'PARENT'>('STUDENT');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const redirectTarget = searchParams.get('redirect');
  const safeRedirect =
    redirectTarget && redirectTarget.startsWith('/') && !redirectTarget.startsWith('//')
      ? redirectTarget
      : null;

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

  const handleDemoLogin = async (demoEmail: string, demoPassword: string) => {
    setError('');
    setSubmitting(true);
    try {
      const user = await loginWithEmail(demoEmail, demoPassword);
      redirectByRole(user.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập tài khoản mẫu thất bại.');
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

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="px-4 sm:px-6 h-16 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Về trang chủ</span>
        </Link>
        <button
          type="button"
          onClick={toggleDarkMode}
          aria-label={darkMode ? 'Chế độ sáng' : 'Chế độ tối'}
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400 font-bold text-lg">
              <GraduationCap className="w-5 h-5" aria-hidden="true" />
              <span>OnThi247</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              {mode === 'login' ? 'Đăng nhập hệ thống' : 'Tạo tài khoản mới'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {mode === 'login'
                ? 'Truy cập lớp học, ngân hàng câu hỏi và đề thi của bạn.'
                : 'Chọn vai trò học sinh hoặc giáo viên để bắt đầu ngay.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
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
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <span className="block text-sm font-medium mb-1.5">Vai trò tài khoản</span>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setRole('STUDENT')}
                      className={`py-2 px-2 text-xs sm:text-sm font-medium rounded-md transition-colors ${
                        role === 'STUDENT'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Học sinh
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('TEACHER')}
                      className={`py-2 px-2 text-xs sm:text-sm font-medium rounded-md transition-colors ${
                        role === 'TEACHER'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Giáo viên
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('PARENT')}
                      className={`py-2 px-2 text-xs sm:text-sm font-medium rounded-md transition-colors ${
                        role === 'PARENT'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Phụ huynh
                    </button>
                  </div>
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
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-sm font-medium mb-1.5">
                Mật khẩu
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              {submitting
                ? 'Đang xử lý...'
                : mode === 'login'
                  ? 'Đăng nhập'
                  : 'Đăng ký tài khoản'}
            </button>
          </form>

          <div className="relative flex items-center py-1">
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

          {mode === 'login' && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Trải nghiệm nhanh với dữ liệu mẫu:
              </p>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoLogin('hocsinh@onthi247.vn', 'OnThi247@2026')}
                  className="py-2 px-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
                >
                  Học sinh
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoLogin('giaovien@onthi247.vn', 'OnThi247@2026')}
                  className="py-2 px-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
                >
                  Giáo viên
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoLogin('phuhuynh@onthi247.vn', 'OnThi247@2026')}
                  className="py-2 px-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
                >
                  Phụ huynh
                </button>
              </div>
            </div>
          )}

          <p className="text-center text-sm text-slate-600 dark:text-slate-400">
            {mode === 'login' ? (
              <>
                Chưa có tài khoản?{' '}
                <Link to="/register" className="font-semibold text-blue-700 dark:text-blue-400 hover:underline">
                  Đăng ký ngay
                </Link>
              </>
            ) : (
              <>
                Đã có tài khoản?{' '}
                <Link to="/login" className="font-semibold text-blue-700 dark:text-blue-400 hover:underline">
                  Đăng nhập
                </Link>
              </>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
