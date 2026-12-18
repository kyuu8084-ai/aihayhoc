import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Layers, Printer, RefreshCw } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { MathText } from '../components/MathText';
import { formatDifficulty, formatQuestionType } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface VariantOption {
  id: number;
  content: string;
}

interface VariantQuestion {
  index: number;
  questionId: number;
  content: string;
  type: string;
  difficulty: string;
  section: string | null;
  points: number;
  options: VariantOption[];
}

interface ExamVariantItem {
  id: number;
  code: string;
  createdAt: string;
  questions: VariantQuestion[];
}

export function TeacherExamVariantsPage() {
  const { id } = useParams();
  const { apiFetch } = useAuthStore();

  const [examTitle, setExamTitle] = useState('');
  const [duration, setDuration] = useState(45);
  const [variants, setVariants] = useState<ExamVariantItem[]>([]);
  const [activeCode, setActiveCode] = useState('');
  const [count, setCount] = useState(4);
  const [startCode, setStartCode] = useState(101);

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  const loadVariants = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/exams/${id}/variants`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải danh sách mã đề.');
      setExamTitle(data.exam?.title || '');
      setDuration(data.exam?.duration || 45);
      const list = data.variants ?? [];
      setVariants(list);
      if (list.length > 0) setActiveCode((prev) => prev || list[0].code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải mã đề.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, id]);

  useEffect(() => {
    void loadVariants();
  }, [loadVariants]);

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!id || generating) return;
    setGenerating(true);
    setError('');
    try {
      const res = await apiFetch(`/api/exams/${id}/variants`, {
        method: 'POST',
        body: JSON.stringify({ count, startCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể sinh mã đề.');
      await loadVariants();
      if (data.variants?.[0]?.code) setActiveCode(data.variants[0].code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi sinh mã đề.');
    } finally {
      setGenerating(false);
    }
  };

  const activeVariant = variants.find((v) => v.code === activeCode) ?? variants[0] ?? null;
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

  return (
    <AppShell
      title={`Quản lý mã đề cố định: ${examTitle}`}
      breadcrumb="Giáo viên / Trộn mã đề thi"
      action={
        <Link
          to="/teacher/exams"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại</span>
        </Link>
      }
    >
      <div className="space-y-6">
        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form
          onSubmit={handleGenerate}
          className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-4 print:hidden"
        >
          <div>
            <label htmlFor="var-count" className="block text-xs font-semibold mb-1">
              Số lượng mã đề (1–20)
            </label>
            <input
              id="var-count"
              type="number"
              min={1}
              max={20}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(20, Number(e.target.value) || 4)))}
              className="w-32 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="var-start" className="block text-xs font-semibold mb-1">
              Mã bắt đầu
            </label>
            <input
              id="var-start"
              type="number"
              min={100}
              max={999}
              value={startCode}
              onChange={(e) => setStartCode(Number(e.target.value) || 101)}
              className="w-32 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={generating}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{generating ? 'Đang trộn mã đề...' : 'Sinh bộ mã đề cố định'}</span>
          </button>

          {activeVariant && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 ml-auto"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>In mã đề {activeVariant.code}</span>
            </button>
          )}
        </form>

        {loading ? (
          <div className="h-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        ) : variants.length === 0 ? (
          <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
            <Layers className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold">Đề thi chưa có bộ mã đề cố định</p>
            <p className="text-xs text-slate-500">
              Nhấn &ldquo;Sinh bộ mã đề cố định&rdquo; ở trên để tạo nhanh các mã đề 101, 102... dùng cho thi trực tiếp hoặc trên máy.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 print:hidden">
              {variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setActiveCode(v.code)}
                  className={`px-4 py-2 rounded-lg text-xs font-mono font-bold border transition-colors ${
                    activeVariant?.code === v.code
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Mã đề {v.code}
                </button>
              ))}
            </div>

            {activeVariant && (
              <div className="p-6 sm:p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h2 className="text-lg font-bold">{examTitle}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Thời gian làm bài: {duration} phút · Tổng số câu: {activeVariant.questions.length}
                    </p>
                  </div>
                  <div className="px-4 py-2 rounded-lg border-2 border-slate-900 dark:border-slate-200 font-mono text-base font-bold">
                    MÃ ĐỀ: {activeVariant.code}
                  </div>
                </div>

                <div className="space-y-5">
                  {activeVariant.questions.map((q) => (
                    <article key={q.questionId} className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800 last:border-none">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        <strong className="text-slate-900 dark:text-white">Câu {q.index}.</strong>{' '}
                        {formatQuestionType(q.type)} · {formatDifficulty(q.difficulty)}
                        {q.section ? ` · ${q.section}` : ''}
                      </p>
                      <div className="text-sm sm:text-base font-medium">
                        <MathText text={q.content} />
                      </div>
                      {q.options.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                          {q.options.map((opt, idx) => (
                            <div key={opt.id} className="flex items-start gap-2 text-sm">
                              <span className="font-mono font-bold text-slate-600 dark:text-slate-400">
                                {letters[idx] ?? idx + 1}.
                              </span>
                              <MathText text={opt.content} />
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
