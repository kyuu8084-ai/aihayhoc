import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, FileSpreadsheet, ShieldCheck } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { ResilientImage } from '../components/ResilientImage';

export function LandingPage() {
  const { user } = useAuthStore();

  const dashboardHref =
    user?.role === 'ADMIN'
      ? '/admin'
      : user?.role === 'TEACHER'
        ? '/teacher/dashboard'
        : '/dashboard';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <Link
            to="/"
            className="text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            OnThi247
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#tinh-nang" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Tính năng
            </a>
            <a href="#giao-vien" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Giáo viên
            </a>
            <a href="#hoc-sinh" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Học sinh
            </a>
            <Link to="/register" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Đăng ký
            </Link>
          </nav>

          <div className="flex items-center shrink-0">
            <Link
              to={user ? dashboardHref : '/login'}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {user ? 'Vào hệ thống' : 'Đăng nhập'}
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <p className="text-sm font-medium text-blue-700 dark:text-blue-400">
              Nền tảng học tập &amp; thi trắc nghiệm trực tuyến
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              Tổ chức đề thi chuẩn xác, ôn luyện tập trung mỗi ngày
            </h1>
            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              OnThi247 kết nối giáo viên và học sinh trên cùng một không gian học thuật: soạn câu hỏi kèm công thức toán học LaTeX, giao đề theo lớp, chống gian lận chuyển tab và xuất báo cáo phổ điểm tức thì.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link
                to={user ? dashboardHref : '/register'}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <span>{user ? 'Mở bảng điều khiển' : 'Bắt đầu miễn phí'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Dùng thử tài khoản mẫu
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <ResilientImage
                src="/src/assets/images/hero_study_desk_1797483099502.jpg"
                alt="Góc học tập luyện thi trực tuyến với vở toán học và bài thi trên máy tính"
                className="w-full h-full object-cover"
                fallbackTitle="Không gian ôn luyện OnThi247"
              />
            </div>
          </div>
        </div>

        {/* Full-width 4-column summary strip */}
        <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-b border-slate-200 dark:border-slate-800 py-8">
          <div>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">4 dạng</p>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Một đáp án, nhiều đáp án, đúng/sai, điền khuyết
            </p>
          </div>
          <div>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">LaTeX + Ảnh</p>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Hiển thị công thức Toán, Lý, Hóa sắc nét
            </p>
          </div>
          <div>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">Tự động lưu</p>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Đồng bộ máy chủ kết hợp bộ nhớ trình duyệt
            </p>
          </div>
          <div>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">Excel &amp; PDF</p>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Nhập ngân hàng câu hỏi và xuất báo cáo điểm
            </p>
          </div>
        </div>
      </section>

      {/* Feature Architecture */}
      <section id="tinh-nang" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="max-w-2xl mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white [text-wrap:balance]">
            Quy trình khép kín cho cả lớp học và kỳ thi
          </h2>
          <p className="text-slate-600 dark:text-slate-300 mt-2">
            Thiết kế rõ ràng, tối ưu trên máy tính lẫn điện thoại để học sinh làm bài ổn định và giáo viên tổng hợp kết quả nhanh chóng.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <div id="giao-vien" className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <FileSpreadsheet className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-base font-bold">Ngân hàng câu hỏi chuẩn hóa</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Phân loại theo môn học, chương và độ khó. Hỗ trợ nhập hàng loạt từ tệp Excel theo mẫu có sẵn.
            </p>
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <Clock className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-base font-bold">Phòng thi đếm ngược tập trung</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Lưới trạng thái câu hỏi trực quan, đánh dấu xem lại sau, cảnh báo sắp hết giờ và tự động nộp bài.
            </p>
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-base font-bold">Giám sát chuyển tab</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Ghi nhận số lần học sinh rời khỏi cửa sổ làm bài và hiển thị trực tiếp trong bảng điểm của giáo viên.
            </p>
          </div>

          <div id="hoc-sinh" className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <CheckCircle2 className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-base font-bold">Phân tích phổ điểm &amp; câu sai</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Biểu đồ phân bố điểm số, thống kê top câu hỏi dễ nhầm lẫn và xuất bảng điểm Excel/PDF chỉ với một lần bấm.
            </p>
          </div>
        </div>
      </section>

      {/* Classroom Visual Showcase */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="lg:col-span-5 min-h-[260px]">
            <ResilientImage
              src="/src/assets/images/banner_classroom_exam_1797483099049.jpg"
              alt="Lớp học ôn thi với học sinh làm bài tập trung"
              className="w-full h-full object-cover"
              fallbackTitle="Quản lý lớp học trực tuyến"
            />
          </div>
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center space-y-4">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
              Quản lý lớp học bằng mã mời 6 ký tự
            </h2>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Giáo viên tạo lớp học trong vài giây, chia sẻ mã lớp cho học sinh hoặc mời qua email. Đề thi được giao kèm lịch mở/đóng, giới hạn số lượt làm và chế độ công bố đáp án linh hoạt.
            </p>
            <div className="pt-2">
              <Link
                to="/login"
                className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                <span>Đăng nhập để trải nghiệm ngay</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 dark:border-slate-800 mt-12 py-8 bg-white dark:bg-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500 dark:text-slate-400">
          <p>© 2026 OnThi247. Nền tảng ôn thi trắc nghiệm trực tuyến.</p>
          <div className="flex items-center gap-6">
            <Link to="/login" className="hover:text-slate-900 dark:hover:text-white">
              Đăng nhập
            </Link>
            <Link to="/register" className="hover:text-slate-900 dark:hover:text-white">
              Đăng ký
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
