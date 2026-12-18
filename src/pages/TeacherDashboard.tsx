import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, ClipboardList, Database, Plus, Users } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatAvailability, formatDateTimeVi } from '../components/Labels';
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

export function TeacherDashboard() {
  const { apiFetch } = useAuthStore();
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
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Tạo đề thi</span>
        </Link>
      }
    >
      <div className="space-y-8">
        {/* Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Lớp học quản lý</span>
              <Users className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums mt-2">
              {loading ? '—' : classCount}
            </p>
          </div>
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Ngân hàng câu hỏi</span>
              <Database className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums mt-2">
              {loading ? '—' : questionCount}
            </p>
          </div>
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Tổng số đề thi</span>
              <ClipboardList className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums mt-2">
              {loading ? '—' : exams.length}
            </p>
          </div>
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Lượt nộp bài</span>
              <BarChart3 className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums mt-2">
              {loading ? '—' : totalSubmissions}
            </p>
          </div>
        </div>

        {/* Quick Action Links */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Link
            to="/teacher/questions/generate-from-file"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 transition-colors space-y-1"
          >
            <h2 className="text-base font-bold">Tạo câu hỏi bằng AI</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Tải lên tài liệu Word hoặc PDF để AI tự động biên soạn câu hỏi trắc nghiệm.
            </p>
          </Link>
          <Link
            to="/teacher/courses"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 transition-colors space-y-1"
          >
            <h2 className="text-base font-bold">Khóa học &amp; Lộ trình</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Xây dựng chuyên đề, bài giảng video và khóa học tuần tự cho từng lớp.
            </p>
          </Link>
          <Link
            to="/teacher/library"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 transition-colors space-y-1"
          >
            <h2 className="text-base font-bold">Thư viện cộng đồng</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Tìm kiếm và sao chép nhanh đề thi, câu hỏi chia sẻ từ giáo viên khác.
            </p>
          </Link>
          <Link
            to="/teacher/questions/new"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 transition-colors space-y-1"
          >
            <h2 className="text-base font-bold">Thêm câu hỏi mới</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Soạn thảo câu hỏi kèm công thức LaTeX, nối cặp hoặc điểm nóng trên ảnh.
            </p>
          </Link>
          <Link
            to="/teacher/classes"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 transition-colors space-y-1"
          >
            <h2 className="text-base font-bold">Quản lý lớp học</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Tạo lớp, lấy mã mời và theo dõi danh sách học sinh tham gia.
            </p>
          </Link>
          <Link
            to="/admin/organization"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 transition-colors space-y-1"
          >
            <h2 className="text-base font-bold">Trường học &amp; Duyệt đề</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Quản lý tổ bộ môn, so sánh kết quả giữa các lớp và phê duyệt đề thi.
            </p>
          </Link>
        </div>

        {/* Recent Exams & Reports */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Đề thi &amp; Báo cáo gần đây</h2>
            <Link to="/teacher/exams" className="text-sm font-medium text-blue-700 dark:text-blue-400 hover:underline">
              Xem tất cả
            </Link>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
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
                    <tr key={exam.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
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
                          className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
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
