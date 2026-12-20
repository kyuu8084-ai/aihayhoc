import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet, Loader2, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { MathText } from '../components/MathText';
import { formatDifficulty, formatQuestionType } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface SubjectItem {
  id: number;
  name: string;
  code: string;
}

interface StatementItem {
  id: number;
  label: string;
  content: string;
  isCorrectTrue: boolean;
  explanation?: string | null;
}

interface QuestionItem {
  id: number;
  subjectId: number;
  subjectName: string;
  content: string;
  imageUrl: string | null;
  type: string;
  difficulty: string;
  chapter: string | null;
  explanation: string | null;
  correctAnswer?: number | null;
  answerFormat?: string | null;
  unit?: string | null;
  creatorName: string;
  baseImageUrl?: string | null;
  isPublicLibrary?: boolean;
  gradeLevel?: string | null;
  options: { id: number; content: string; isCorrect: boolean }[];
  statements?: StatementItem[];
  matchingPairs?: { id: number; leftItem: string; rightItem: string }[];
  hotspots?: { id: number; x: number; y: number; label: string }[];
}

export function TeacherQuestionsPage() {
  const { apiFetch } = useAuthStore();
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [subjectId, setSubjectId] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [explainingId, setExplainingId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const fetchQuestions = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (subjectId) params.set('subjectId', subjectId);
      if (difficulty) params.set('difficulty', difficulty);
      if (type) params.set('type', type);
      if (search.trim()) params.set('q', search.trim());
      const res = await apiFetch(`/api/questions?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải ngân hàng câu hỏi.');
      setQuestions(data.questions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải câu hỏi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    apiFetch('/api/subjects')
      .then((r) => r.json())
      .then((d) => setSubjects(d.subjects ?? []))
      .catch(() => {});
  }, [apiFetch]);

  useEffect(() => {
    fetchQuestions();
  }, [subjectId, difficulty, type]);

  const handleDelete = async (id: number) => {
    try {
      const res = await apiFetch(`/api/questions/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể xóa câu hỏi.');
      setQuestions((prev) => prev.filter((q) => q.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xóa câu hỏi.');
    }
  };

  const handleGenerateExplanation = async (id: number) => {
    setError('');
    setExplainingId(id);
    try {
      const res = await apiFetch(`/api/questions/${id}/generate-explanation`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tạo giải thích đáp án bằng AI.');
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === id
            ? {
                ...q,
                explanation: data.explanation ?? q.explanation,
                statements:
                  Array.isArray(data.statements) && data.statements.length > 0
                    ? data.statements
                    : q.statements,
              }
            : q,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo giải thích đáp án.');
    } finally {
      setExplainingId(null);
    }
  };

  return (
    <AppShell
      title="Ngân hàng câu hỏi"
      breadcrumb="Giáo viên / Ngân hàng câu hỏi"
      action={
        <Link
          to="/teacher/questions/new"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Thêm câu hỏi</span>
        </Link>
      }
    >
      <div className="space-y-6">
        {/* Filter Toolbar */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="lg:col-span-2 relative flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') fetchQuestions();
              }}
              placeholder="Tìm nội dung câu hỏi..."
              aria-label="Tìm kiếm câu hỏi"
              className="w-full pl-9 pr-20 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="button"
              onClick={fetchQuestions}
              className="absolute right-1.5 px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-xs font-medium hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              Tìm
            </button>
          </div>

          <select
            aria-label="Lọc theo môn học"
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">Tất cả môn học</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo độ khó"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">Tất cả độ khó</option>
            <option value="EASY">Dễ</option>
            <option value="MEDIUM">Trung bình</option>
            <option value="HARD">Khó</option>
          </select>

          <select
            aria-label="Lọc theo dạng câu hỏi"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">Tất cả dạng câu</option>
            <option value="SINGLE_CHOICE">Một đáp án</option>
            <option value="MULTI_CHOICE">Nhiều đáp án</option>
            <option value="TRUE_FALSE_GROUP">Đúng / Sai nhiều ý</option>
            <option value="SHORT_ANSWER_NUMBER">Trả lời ngắn (Số)</option>
            <option value="FILL_BLANK">Điền khuyết</option>
            <option value="MATCHING">Nối cặp (Kéo thả)</option>
            <option value="IMAGE_HOTSPOT">Điểm nóng trên ảnh</option>
            <option value="TRUE_FALSE">Đúng / Sai (cũ)</option>
          </select>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Tổng số câu hỏi hiển thị: {questions.length}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/teacher/questions/generate-from-file"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tạo câu hỏi bằng AI từ tài liệu</span>
            </Link>
            <Link
              to="/teacher/questions/import"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:underline whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Nhập hàng loạt từ Excel</span>
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
            ))}
          </div>
        ) : questions.length === 0 ? (
          <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
            <p className="text-sm font-semibold">Không tìm thấy câu hỏi phù hợp</p>
            <Link to="/teacher/questions/new" className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline">
              Tạo câu hỏi mới ngay
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {questions.map((q) => (
              <article
                key={q.id}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                      #{q.id}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-blue-700 dark:text-blue-400">{q.subjectName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatQuestionType(q.type)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDifficulty(q.difficulty)}</span>
                    {q.chapter && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{q.chapter}</span>
                      </>
                    )}
                    {q.isPublicLibrary && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          Chia sẻ cộng đồng
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      to={`/teacher/questions/${q.id}/edit`}
                      aria-label={`Sửa câu hỏi #${q.id}`}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleDelete(q.id)}
                      aria-label={`Xóa câu hỏi #${q.id}`}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-sm sm:text-base font-medium leading-relaxed">
                  <MathText text={q.content} />
                </div>
                {q.imageUrl && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 inline-block max-w-full">
                    <img
                      src={q.imageUrl}
                      alt={`Hình minh họa câu hỏi #${q.id}`}
                      loading="lazy"
                      className="max-h-64 w-auto max-w-full object-contain rounded"
                    />
                  </div>
                )}

                {q.type === 'TRUE_FALSE_GROUP' && q.statements && q.statements.length > 0 ? (
                  <div className="space-y-1.5 text-xs sm:text-sm">
                    {q.statements.map((stmt) => (
                      <div
                        key={stmt.id}
                        className="flex items-start justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50"
                      >
                        <div className="min-w-0 space-y-1">
                          <div>
                            <span className="font-mono font-bold mr-1.5">{stmt.label})</span>
                            <MathText text={stmt.content} />
                          </div>
                          {stmt.explanation && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              <MathText text={stmt.explanation} />
                            </p>
                          )}
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded font-semibold text-xs ${
                            stmt.isCorrectTrue
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {stmt.isCorrectTrue ? 'Đúng' : 'Sai'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : q.type === 'SHORT_ANSWER_NUMBER' ? (
                  <div className="inline-flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
                    <span>Đáp án số:</span>
                    <strong className="font-mono">{q.correctAnswer ?? '—'}</strong>
                    {q.unit && <span>{q.unit}</span>}
                  </div>
                ) : q.type === 'MATCHING' && q.matchingPairs && q.matchingPairs.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm">
                    {q.matchingPairs.map((pair) => (
                      <div
                        key={pair.id}
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 flex items-center justify-between gap-2"
                      >
                        <span className="font-medium truncate">{pair.leftItem}</span>
                        <span className="text-slate-400">→</span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                          {pair.rightItem}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : q.type === 'IMAGE_HOTSPOT' && q.hotspots && q.hotspots.length > 0 ? (
                  <div className="space-y-2 text-xs sm:text-sm">
                    {q.baseImageUrl && (
                      <div className="relative max-w-sm rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                        <img
                          src={q.baseImageUrl}
                          alt="Sơ đồ điểm nóng"
                          className="w-full h-36 object-contain bg-slate-50 dark:bg-slate-950"
                        />
                        {q.hotspots.map((h, idx) => (
                          <span
                            key={h.id}
                            style={{ left: `${h.x}%`, top: `${h.y}%` }}
                            className="absolute -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-full bg-blue-700 text-white text-[10px] font-mono font-bold border border-white"
                          >
                            {idx + 1}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-300">
                      {q.hotspots.map((h, idx) => (
                        <span key={h.id}>
                          <strong className="font-mono">#{idx + 1}</strong> {h.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm">
                    {q.options.map((opt) => (
                      <div
                        key={opt.id}
                        className={`px-3 py-2 rounded-lg border ${
                          opt.isCorrect
                            ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 font-medium'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <MathText text={opt.content} />
                      </div>
                    ))}
                  </div>
                )}

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1 leading-relaxed">
                    <strong className="text-slate-800 dark:text-slate-100">Giải thích: </strong>
                    {q.explanation ? (
                      <MathText text={q.explanation} />
                    ) : (
                      <span className="italic text-slate-400">Chưa có giải thích đáp án.</span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={explainingId === q.id}
                    onClick={() => handleGenerateExplanation(q.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[11px] font-semibold hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-50 shrink-0 whitespace-nowrap"
                  >
                    {explainingId === q.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>
                      {explainingId === q.id
                        ? 'Đang giải thích...'
                        : q.explanation
                          ? 'AI giải thích lại'
                          : 'AI giải thích'}
                    </span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
