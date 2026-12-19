import { Link } from 'react-router-dom';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { AppShell } from '../components/AppShell';

export function PrivacyPolicyPage() {
  return (
    <AppShell
      title="Chính sách Bảo mật & Quyền riêng tư"
      breadcrumb="Tuân thủ dữ liệu"
      action={
        <Link
          to="/profile"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Về Hồ sơ</span>
        </Link>
      }
    >
      <div className="max-w-3xl space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>1. Dữ liệu chúng tôi thu thập</span>
          </div>
          <p>
            OnThi247 chỉ thu thập những dữ liệu cần thiết phục vụ học tập, kiểm tra và báo cáo kết quả:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Thông tin tài khoản: họ tên, địa chỉ email, vai trò (học sinh/giáo viên/phụ huynh).</li>
            <li>Bài làm &amp; tiến độ: câu trả lời trắc nghiệm, ảnh bài tự luận nộp lên, điểm số và bản đồ năng lực theo đơn vị kiến thức.</li>
            <li>Dữ liệu giám sát (chỉ khi giáo viên bật cho đề thi cụ thể): thời điểm chuyển tab, thoát toàn màn hình, hoặc ảnh webcam định kỳ.</li>
            <li>Câu hỏi học sinh gửi Gia sư AI (lưu để giáo viên biết điểm học sinh hay thắc mắc).</li>
          </ul>
        </section>

        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Lock className="w-5 h-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>2. Thời gian lưu trữ &amp; Bảo vệ trẻ vị thành niên</span>
          </div>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Ảnh chụp webcam giám sát (nếu có) sẽ được tự động xóa sau <strong>90 ngày</strong>, trừ các bài đang trong diện xử lý khiếu nại điểm số.</li>
            <li>Với học sinh dưới 18 tuổi, cần có sự xác nhận đồng ý của phụ huynh/nhà trường trước khi bật tính năng giám sát camera cho lớp.</li>
            <li>Mật khẩu tài khoản và mật khẩu đề thi được băm an toàn ở máy chủ; dữ liệu chỉ hiển thị cho chính học sinh, giáo viên phụ trách lớp và phụ huynh đã được liên kết xác nhận.</li>
          </ul>
        </section>

        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            3. Quyền xuất dữ liệu &amp; Yêu cầu xóa tài khoản
          </h2>
          <p>
            Bạn có toàn quyền tải xuống toàn bộ dữ liệu cá nhân (bài làm, điểm số, huy hiệu, thông báo) hoặc gửi yêu cầu xóa tài khoản ngay trong mục{' '}
            <Link to="/profile" className="font-semibold text-blue-700 dark:text-blue-400 hover:underline">
              Hồ sơ cá nhân
            </Link>
            .
          </p>
        </section>
      </div>
    </AppShell>
  );
}
