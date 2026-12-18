import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Library, Search } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { MathText } from '../components/MathText';
import { formatDifficulty, formatExamMode, formatQuestionType } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface SubjectOption {
  id: number;
  name: string;
}

interface LibraryQuestion {
  id: number;
  subjectName: string;
  content: string;
  type: string;
  difficulty: string;
  chapter: string | null;
  gradeLevel: string | null;
  schoolYear: string | null;
  textbookPublisher: string | null;
  sourceAttribution: string | null;
  authorName: string;
}

interface LibraryExam {
  id: number;
  title: string;
  description: string | null;
  subjectName: string;
  duration: number;
  totalQuestions: number;
  examFormat: string;
  examMode: string;
  gradeLevel: string | null;
  schoolYear: string | null;
  textbookPublisher: string | null;
  sourceAttribution: string | null;
  authorName: string;
}

export function TeacherLibraryPage() {
  const { apiFetch } = useAuthStore();
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [questions, setQuestions] = useState<LibraryQuestion[]>([]);
  const [exams, setExams] = useState<LibraryExam[]>([]);

  const [tab, setTab] = useState<'QUESTIONS' | 'EXAMS'>('QUESTIONS');
  const [subjectId, setSubjectId] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [textbookPublisher, setTextbookPublisher] = useState('');
  const [q, setQ] = useState('');

  const [loading, setLoading] = useState(true);
  const [cloningKey, setCloningKey] = useState<string | null>(null);
  const [clonedNotice, setClonedNotice] = useState('');
  const [error, setError] = useState('');

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (subjectId) params.set('subjectId', subjectId);
      if (gradeLevel) params.set('gradeLevel', gradeLevel);
      if (textbookPublisher) params.set('textbookPublisher', textbookPublisher);
      if (q.trim()) params.set('q', q.trim());

      const res = await apiFetch(`/api/library?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải thư viện chia sẻ.');
      setQuestions(data.questions ?? []);
      setExams(data.exams ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải thư viện.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, gradeLevel, q, subjectId, textbookPublisher]);

  useEffect(() => {
    apiFetch('/api/subjects')
      .then((r) => r.json())
      .then((d) => setSubjects(d.subjects ?? []))
      .catch(() => undefined);
  }, [apiFetch]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const handleFilter = (e: FormEvent) => {
    e.preventDefault();
    void loadLibrary();
  };

  const handleCloneQuestion = async (questionId: number) => {
    const key = `q-${questionId}`;
    setCloningKey(key);
    setClonedNotice('');
    setError('');
    try {
      const res = await apiFetch(`/api/library/questions/${questionId}/clone`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể sao chép câu hỏi.');
      setClonedNotice(`Đã sao chép câu hỏi #${data.question.id} vào Ngân hàng câu hỏi của bạn.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi sao chép.');
    } finally {
      setCloningKey(null);
    }
  };

  const handleCloneExam = async (examId: number) => {
    const key = `e-${examId}`;
    setCloningKey(key);
    setClonedNotice('');
    setError('');
    try {
      const res = await apiFetch(`/api/library/exams/${examId}/clone`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể sao chép đề thi.');
      setClonedNotice(`Đã sao chép đề thi "${data.exam.title}" vào danh sách Đề thi của bạn.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi sao chép đề thi.');
    } finally {
      setCloningKey(null);
    }
  };

  return (
    <AppShell
      title="Thư viện học liệu cộng đồng"
      breadcrumb="Giáo viên / Kho đề & Câu hỏi chia sẻ"
    >
      <div className="space-y-6">
        <form
          onSubmit={handleFilter}
          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
        >
          <select
            aria-label="Lọc môn học"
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
            aria-label="Lọc khối lớp"
            value={gradeLevel}
            onChange={(e) => setGradeLevel(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">Tất cả khối lớp</option>
            <option value="Lớp 12">Lớp 12</option>
            <option value="Lớp 11">Lớp 11</option>
            <option value="Lớp 10">Lớp 10</option>
            <option value="THCS">THCS</option>
          </select>

          <select
            aria-label="Lọc bộ sách"
            value={textbookPublisher}
            onChange={(e) => setTextbookPublisher(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">Tất cả bộ sách</option>
            <option value="Kết nối tri thức">Kết nối tri thức</option>
            <option value="Chân trời sáng tạo">Chân trời sáng tạo</option>
            <option value="Cánh diều">Cánh diều</option>
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Tìm từ khóa, chương..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
          >
            Lọc học liệu
          </button>
        </form>

        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {clonedNotice && (
          <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              {clonedNotice}
            </span>
            <Link
              to={tab === 'EXAMS' ? '/teacher/exams' : '/teacher/questions'}
              className="text-xs font-bold underline shrink-0"
            >
              Mở ngay
            </Link>
          </div>
        )}

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-start w-fit">
          <button
            type="button"
            onClick={() => setTab('QUESTIONS')}
            className={`px-4 py-2 rounded-md text-xs font-semibold ${
              tab === 'QUESTIONS'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Câu hỏi cộng đồng ({questions.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('EXAMS')}
            className={`px-4 py-2 rounded-md text-xs font-semibold ${
              tab === 'EXAMS'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Đề thi cộng đồng ({exams.length})
          </button>
        </div>

        {loading ? (
          <div className="h-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        ) : tab === 'QUESTIONS' ? (
          questions.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <Library className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-500">Không tìm thấy câu hỏi chia sẻ nào khớp bộ lọc.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {questions.map((item) => (
                <article
                  key={item.id}
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-blue-700 dark:text-blue-400">
                        {item.subjectName}
                      </span>{' '}
                      · {formatQuestionType(item.type)} · {formatDifficulty(item.difficulty)}
                      {item.gradeLevel ? ` · ${item.gradeLevel}` : ''}
                      {item.textbookPublisher ? ` · ${item.textbookPublisher}` : ''}
                      {' · '}Đóng góp bởi: {item.authorName}
                    </p>
                    <div className="text-sm font-medium">
                      <MathText text={item.content} />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={cloningKey === `q-${item.id}`}
                    onClick={() => handleCloneQuestion(item.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-xs font-semibold shrink-0 disabled:opacity-50"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {cloningKey === `q-${item.id}` ? 'Đang chép...' : 'Sao chép về ngân hàng'}
                    </span>
                  </button>
                </article>
              ))}
            </div>
          )
        ) : exams.length === 0 ? (
          <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
            Không tìm thấy đề thi chia sẻ nào khớp bộ lọc.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {exams.map((ex) => (
              <article
                key={ex.id}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-700 dark:text-blue-400">
                      {ex.subjectName}
                    </span>{' '}
                    · {ex.examFormat === 'ESSAY' ? 'Tự luận' : formatExamMode(ex.examMode)}
                    {ex.gradeLevel ? ` · ${ex.gradeLevel}` : ''}
                    {ex.textbookPublisher ? ` · ${ex.textbookPublisher}` : ''}
                  </p>
                  <h3 className="text-base font-bold">{ex.title}</h3>
                  {ex.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                      {ex.description}
                    </p>
                  )}
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {ex.duration} phút · {ex.totalQuestions} câu · GV: {ex.authorName}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={cloningKey === `e-${ex.id}`}
                  onClick={() => handleCloneExam(ex.id)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{cloningKey === `e-${ex.id}` ? 'Đang sao chép...' : 'Sao chép đề thi này'}</span>
                </button>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
