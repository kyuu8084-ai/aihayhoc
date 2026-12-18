import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { formatDateTimeVi, formatDurationSeconds } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface HistoryItem {
  id: number;
  examId: number;
  examTitle: string;
  subjectName: string;
  score: number;
  correctCount: number;
  totalCount: number;
  startedAt: string;
  submittedAt: string | null;
  tabSwitchCount: number;
  status: string;
}

export function HistoryPage() {
  const { apiFetch } = useAuthStore();
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await apiFetch('/api/submissions/history');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể tải lịch sử.');
        if (!cancelled) setItems(data.submissions ?? []);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi tải lịch sử.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [apiFetch]);

  return (
    <AppShell title="Lịch sử làm bài" breadcrumb="Học sinh / Lịch sử">
      <div className="space-y-4">
        {error && (
          <div role="alert" className="p-4 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="h-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        ) : items.length === 0 ? (
          <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
            <p className="text-sm font-semibold">Bạn chưa hoàn thành bài thi nào</p>
            <Link to="/dashboard" className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline">
              Xem danh sách đề thi đang mở
            </Link>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Đề thi</th>
                  <th className="py-3 px-4">Môn học</th>
                  <th className="py-3 px-4 text-right">Điểm</th>
                  <th className="py-3 px-4 text-right">Số câu đúng</th>
                  <th className="py-3 px-4">Thời gian</th>
                  <th className="py-3 px-4">Nộp bài lúc</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {items.map((item) => {
                  const durationSec = item.submittedAt
                    ? (new Date(item.submittedAt).getTime() - new Date(item.startedAt).getTime()) / 1000
                    : 0;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {item.examTitle}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {item.subjectName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-blue-400">
                        {item.status === 'SUBMITTED' ? item.score.toFixed(2) : 'Đang làm'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {item.correctCount}/{item.totalCount}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {item.submittedAt ? formatDurationSeconds(durationSec) : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                        {item.submittedAt ? formatDateTimeVi(item.submittedAt) : 'Chưa nộp'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {item.status === 'SUBMITTED' ? (
                          <Link
                            to={`/submissions/${item.id}/result`}
                            className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                          >
                            Xem chi tiết
                          </Link>
                        ) : (
                          <Link
                            to={`/exam/${item.examId}/take`}
                            className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap"
                          >
                            Làm tiếp
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
