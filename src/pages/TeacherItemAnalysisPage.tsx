import { useCallback, useEffect, useState } from 'react';
import { BarChart2, Download, HardDriveDownload, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { MathText } from '../components/MathText';
import { formatDifficulty } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface AnalysisRow {
  questionId: number;
  content: string;
  difficulty: string;
  subjectName: string;
  chapter: string | null;
  timesUsed: number | null;
  correctRate: number | null;
  discriminationIndex: number | null;
  qualityFlag: string | null;
  warningNote: string | null;
}

export function TeacherItemAnalysisPage() {
  const { apiFetch } = useAuthStore();
  const [items, setItems] = useState<AnalysisRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [recalculating, setRecalculating] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadAnalysis = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/teacher/item-analysis');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải phân tích chất lượng câu hỏi.');
      setItems(data.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadAnalysis();
  }, [loadAnalysis]);

  const handleRecalculate = async () => {
    setRecalculating(true);
    setMsg('');
    setError('');
    try {
      const res = await apiFetch('/api/teacher/item-analysis/recalculate', {
        method: 'POST',
        body: JSON.stringify({ minSample: 5 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể phân tích lại.');
      setMsg(`Đã cập nhật chỉ số phân tích cho ${data.updatedCount} câu hỏi.`);
      await loadAnalysis();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tính toán.');
    } finally {
      setRecalculating(false);
    }
  };

  const downloadFromApi = async (url: string, fallbackName: string) => {
    try {
      const res = await apiFetch(url);
      if (!res.ok) throw new Error('Không thể xuất dữ liệu.');
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải file.');
    }
  };

  return (
    <AppShell
      title="Chất lượng câu hỏi & Xuất dữ liệu chuẩn mở"
      breadcrumb="Giáo viên / Phân tích & Sao lưu"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={recalculating}
            onClick={() => void handleRecalculate()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${recalculating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Tính lại chỉ số</span>
          </button>
        </div>
      }
    >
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

        {/* Open Standards Export & Full Backup (Module U) */}
        <section className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold inline-flex items-center gap-2">
              <HardDriveDownload className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Xuất chuẩn mở &amp; Sao lưu toàn bộ dữ liệu</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Di chuyển ngân hàng câu hỏi sang Moodle/hệ thống khác hoặc lưu trữ bản sao dự phòng cá nhân.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void downloadFromApi('/api/questions/export/gift', 'onthi247-questions.gift.txt')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Xuất GIFT</span>
            </button>
            <button
              type="button"
              onClick={() => void downloadFromApi('/api/questions/export/qti', 'onthi247-questions.qti.xml')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Xuất QTI 1.2</span>
            </button>
            <button
              type="button"
              onClick={() => void downloadFromApi('/api/teacher/backup', 'onthi247-backup.json')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
            >
              <HardDriveDownload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sao lưu JSON</span>
            </button>
          </div>
        </section>

        {/* Item Analysis Table (Module T) */}
        <section className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-bold inline-flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Phân tích độ khó thực tế &amp; Độ phân biệt</span>
          </h2>
          {loading ? (
            <div className="h-48 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ) : items.length === 0 ? (
            <p className="text-sm text-slate-500">Chưa có câu hỏi nào.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-2.5 pr-3">Câu hỏi</th>
                    <th className="py-2.5 px-2 whitespace-nowrap">Độ khó gán</th>
                    <th className="py-2.5 px-2 whitespace-nowrap">Lượt làm</th>
                    <th className="py-2.5 px-2 whitespace-nowrap">Tỉ lệ đúng</th>
                    <th className="py-2.5 px-2 whitespace-nowrap">Phân biệt (D)</th>
                    <th className="py-2.5 pl-2 whitespace-nowrap">Đánh giá</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {items.map((row) => (
                    <tr key={row.questionId}>
                      <td className="py-3 pr-3 max-w-md">
                        <p className="text-[11px] text-slate-500">
                          #{row.questionId} · {row.subjectName} {row.chapter ? `· ${row.chapter}` : ''}
                        </p>
                        <div className="line-clamp-2 font-medium">
                          <MathText text={row.content} />
                        </div>
                        {row.warningNote && (
                          <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                            {row.warningNote}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">{formatDifficulty(row.difficulty)}</td>
                      <td className="py-3 px-2 font-mono">{row.timesUsed ?? 0}</td>
                      <td className="py-3 px-2 font-mono">
                        {row.correctRate !== null ? `${row.correctRate}%` : '—'}
                      </td>
                      <td className="py-3 px-2 font-mono">
                        {row.discriminationIndex !== null ? row.discriminationIndex : '—'}
                      </td>
                      <td className="py-3 pl-2 whitespace-nowrap">
                        {row.qualityFlag === 'GOOD' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold text-xs">
                            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            Chất lượng tốt
                          </span>
                        ) : row.qualityFlag === 'REVIEW' ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold text-xs">
                            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                            Cần xem lại
                          </span>
                        ) : (
                          <span className="text-slate-400 text-xs">Chưa đủ mẫu</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
