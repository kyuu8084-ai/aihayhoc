import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, ClipboardList, Database, Plus, Users } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatAvailability, formatDateTimeVi } from '../components/Labels';
import { ResilientImage } from '../components/ResilientImage';
import { useAuthStore } from '../stores/authStore';

interface TeacherExamSummary {
  id: number;
  title: string;
  subjectName: string;
  className: string | null;
  totalQuestions: number;
  submissionCount: number;
  availability: string;
  closeAt: string | null;
}

const TEACHER_VISUAL = '/src/assets/images/portal_teacher_visual_1797681797637.jpg';

const WORKFLOW_ITEMS = [
  {
    index: '01.',
    to: '/teacher/questions/generate-from-file',
    title: 'Tạo câu hỏi bằng AI',
    desc: 'Tải lên tài liệu Word hoặc PDF để tự động trích xuất và biên soạn câu hỏi trắc nghiệm.',
  },
  {
    index: '02.',
    to: '/teacher/questions/new',
    title: 'Thêm câu hỏi mới',
    desc: 'Soạn thảo câu hỏi kèm công thức LaTeX, nối cặp hoặc điểm nóng trực tiếp trên hình ảnh.',
  },
  {
    index: '03.',
    to: '/teacher/classes',
    title: 'Quản lý lớp học',
    desc: 'Tạo lớp, lấy mã mời 6 ký tự và theo dõi danh sách học sinh tham gia.',
  },
  {
    index: '04.',
    to: '/teacher/courses',
    title: 'Khóa học & Lộ trình',
    desc: 'Xây dựng chuyên đề, bài giảng video và lộ trình học tuần tự cho từng lớp.',
  },
  {
    index: '05.',
    to: '/teacher/library',
    title: 'Thư viện cộng đồng',
    desc: 'Tìm kiếm và sao chép nhanh đề thi, câu hỏi chia sẻ từ giáo viên khác.',
  },
  {
    index: '06.',
    to: '/admin/organization',
    title: 'Trường học & Duyệt đề',
    desc: 'Quản lý tổ bộ môn, so sánh kết quả giữa các lớp và phê duyệt đề thi.',
  },
];

export function TeacherDashboard() {
  const { apiFetch, user } = useAuthStore();
  const [exams, setExams] = useState<TeacherExamSummary[]>([]);
  const [classCount, setClassCount] = useState(0);
  const [questionCount, setQuestionCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [exRes, clRes, qRes] = await Promise.all([
          apiFetch('/api/exams'),
          apiFetch('/api/classes'),
          apiFetch('/api/questions'),
        ]);
        const [exData, clData, qData] = await Promise.all([
          exRes.json(),
          clRes.json(),
          qRes.json(),
        ]);
        if (!cancelled) {
          setExams(exData.exams ?? []);
          setClassCount((clData.classes ?? []).length);
          setQuestionCount((qData.questions ?? []).length);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [apiFetch]);

  const totalSubmissions = exams.reduce((sum, e) => sum + (e.submissionCount || 0), 0);

  return (
    <AppShell
      title="Tổng quan giảng dạy"
      breadcrumb="Giáo viên / Bảng điều khiển"
      action={
        <Link
          to="/teacher/exams/new"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Tạo đề thi</span>
        </Link>
      }
    >
      <div className="space-y-8">
        {/* Executive Studio Hero Banner */}
        <section className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden bg-[#161c34] text-white border border-indigo-900/60 items-stretch">
          <div className="lg:col-span-6 p-6 sm:p-9 flex flex-col justify-center space-y-4">
            <p className="text-xs font-medium text-indigo-200">
              Studio giảng dạy · {user?.name ?? 'Giáo viên'}
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight leading-snug [text-wrap:balance]">
              Soạn đề chuẩn xác, quản lý kỳ thi gọn gàng
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed max-w-lg">
              Tổ chức ngân hàng câu hỏi theo chương, giám sát bài nộp theo thời gian thực và tổng hợp phổ điểm lớp học ngay tại một bàn làm việc.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Link
                to="/teacher/exams/new"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Tạo đề thi mới</span>
              </Link>
              <Link
                to="/teacher/questions/generate-from-file"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-white/20 text-slate-100 hover:bg-white/10 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <span>Biên soạn từ PDF/Word</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6 relative min-h-[220px] lg:min-h-[280px] bg-[#1e2440]">
            <ResilientImage
              src={TEACHER_VISUAL}
              alt="Minh họa bàn làm việc học thuật và phân tích phổ điểm dành cho giáo viên"
              className="w-full h-full object-cover"
              fallbackTitle="Studio Giảng dạy OnThi247"
            />
            <div
              className="hidden lg:block absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[#161c34] to-transparent pointer-events-none"
              aria-hidden="true"
            />
          </div>
        </section>

        {/* Full-Width Hairline Metrics Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-[#121728] border border-slate-200 dark:border-slate-800 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
          <div className="p-5">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Lớp học quản lý</span>
              <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums mt-2 text-slate-900 dark:text-white">
              {loading ? '—' : classCount}
            </p>
          </div>
          <div className="p-5">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Ngân hàng câu hỏi</span>
              <Database className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums mt-2 text-slate-900 dark:text-white">
              {loading ? '—' : questionCount}
            </p>
          </div>
          <div className="p-5">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Tổng số đề thi</span>
              <ClipboardList className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums mt-2 text-slate-900 dark:text-white">
              {loading ? '—' : exams.length}
            </p>
          </div>
          <div className="p-5">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Lượt nộp bài</span>
              <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums mt-2 text-indigo-700 dark:text-indigo-400">
              {loading ? '—' : totalSubmissions}
            </p>
          </div>
        </section>

        {/* Numbered Academic Workflow Grid */}
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Công cụ giảng dạy nhanh
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {WORKFLOW_ITEMS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="group p-5 rounded-xl bg-white dark:bg-[#121728] border border-slate-200 dark:border-slate-800 hover:border-indigo-600 dark:hover:border-indigo-500 transition-colors space-y-2 flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <p className="text-xs font-mono tabular-nums font-semibold text-indigo-700 dark:text-indigo-400">
                    {item.index}
                  </p>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white group-hover:text-indigo-700 dark:group-hover:text-indigo-300 transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Recent Exams & Reports */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Đề thi &amp; Báo cáo gần đây
            </h2>
            <Link
              to="/teacher/exams"
              className="text-sm font-medium text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
            >
              Xem tất cả
            </Link>
          </div>

          <div className="bg-white dark:bg-[#121728] border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Tên đề thi</th>
                  <th className="py-3 px-4">Lớp / Môn</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Đã nộp</th>
                  <th className="py-3 px-4">Hạn đóng</th>
                  <th className="py-3 px-4 text-right">Báo cáo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {exams.slice(0, 6).map((exam) => {
                  const st = formatAvailability(exam.availability);
                  return (
                    <tr key={exam.id} className="hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30">
                      <td className="py-3 px-4 font-semibold">{exam.title}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 text-xs">
                        {exam.subjectName} {exam.className ? `· ${exam.className}` : '· Công khai'}
                      </td>
                      <td className={`py-3 px-4 text-xs font-semibold ${st.textClass}`}>
                        {st.label}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {exam.submissionCount}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                        {formatDateTimeVi(exam.closeAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Link
                          to={`/teacher/exams/${exam.id}/report`}
                          className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
                        >
                          Xem báo cáo
                        </Link>
                      </td>
                    </tr>
                  );
                })}
                {!loading && exams.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                      Chưa có đề thi nào.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
