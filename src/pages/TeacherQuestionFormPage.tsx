import { useEffect, useState, type ChangeEvent, type FormEvent, type MouseEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, MapPin, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { MathText } from '../components/MathText';
import { ResilientImage } from '../components/ResilientImage';
import { useAuthStore } from '../stores/authStore';
import { parseNumericAnswer, type NumericAnswerFormat, type QuestionType } from '../utils/examLogic';

interface SubjectItem {
  id: number;
  name: string;
}

interface OptionDraft {
  content: string;
  isCorrect: boolean;
}

interface StatementDraft {
  label: string;
  content: string;
  isCorrectTrue: boolean;
  explanation: string;
}

interface MatchingPairDraft {
  leftItem: string;
  rightItem: string;
}

interface HotspotDraft {
  x: number;
  y: number;
  label: string;
}

const DEFAULT_STATEMENTS = (): StatementDraft[] => [
  { label: 'a', content: '', isCorrectTrue: true, explanation: '' },
  { label: 'b', content: '', isCorrectTrue: false, explanation: '' },
  { label: 'c', content: '', isCorrectTrue: true, explanation: '' },
  { label: 'd', content: '', isCorrectTrue: false, explanation: '' },
];

export function TeacherQuestionFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { apiFetch } = useAuthStore();

  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [subjectId, setSubjectId] = useState<number>(1);
  const [type, setType] = useState<QuestionType>('SINGLE_CHOICE');
  const [difficulty, setDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD'>('MEDIUM');
  const [chapter, setChapter] = useState('');
  const [content, setContent] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [baseImageUrl, setBaseImageUrl] = useState('');
  const [hint, setHint] = useState('');
  const [explanation, setExplanation] = useState('');

  // Choice & fill-blank options
  const [options, setOptions] = useState<OptionDraft[]>([
    { content: '', isCorrect: true },
    { content: '', isCorrect: false },
    { content: '', isCorrect: false },
    { content: '', isCorrect: false },
  ]);

  // TRUE_FALSE_GROUP statements (a, b, c, d)
  const [statements, setStatements] = useState<StatementDraft[]>(DEFAULT_STATEMENTS);

  // MATCHING pairs
  const [matchingPairs, setMatchingPairs] = useState<MatchingPairDraft[]>([
    { leftItem: '', rightItem: '' },
    { leftItem: '', rightItem: '' },
  ]);

  // IMAGE_HOTSPOT pins
  const [hotspotsList, setHotspotsList] = useState<HotspotDraft[]>([]);

  // SHORT_ANSWER_NUMBER config
  const [answerFormat, setAnswerFormat] = useState<NumericAnswerFormat>('DECIMAL');
  const [correctAnswerInput, setCorrectAnswerInput] = useState('');
  const [decimalPlacesInput, setDecimalPlacesInput] = useState('');
  const [toleranceInput, setToleranceInput] = useState('');
  const [unitInput, setUnitInput] = useState('');

  // Community Library metadata
  const [isPublicLibrary, setIsPublicLibrary] = useState(false);
  const [gradeLevel, setGradeLevel] = useState('');
  const [schoolYear, setSchoolYear] = useState('');
  const [textbookPublisher, setTextbookPublisher] = useState('');
  const [sourceAttribution, setSourceAttribution] = useState('');

  const [uploading, setUploading] = useState(false);
  const [uploadingBase, setUploadingBase] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generatingExplanation, setGeneratingExplanation] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/api/subjects')
      .then((r) => r.json())
      .then((d) => {
        const list = d.subjects ?? [];
        setSubjects(list);
        if (list.length > 0 && !isEdit) setSubjectId(list[0].id);
      })
      .catch(() => {});
  }, [apiFetch, isEdit]);

  useEffect(() => {
    if (!isEdit) return;
    apiFetch('/api/questions')
      .then((r) => r.json())
      .then((d) => {
        const found = (d.questions ?? []).find((q: { id: number }) => q.id === Number(id));
        if (found) {
          setSubjectId(found.subjectId);
          setType(found.type);
          setDifficulty(found.difficulty);
          setChapter(found.chapter || '');
          setContent(found.content);
          setImageUrl(found.imageUrl || '');
          setBaseImageUrl(found.baseImageUrl || '');
          setHint(found.hint || '');
          setExplanation(found.explanation || '');
          setIsPublicLibrary(Boolean(found.isPublicLibrary));
          setGradeLevel(found.gradeLevel || '');
          setSchoolYear(found.schoolYear || '');
          setTextbookPublisher(found.textbookPublisher || '');
          setSourceAttribution(found.sourceAttribution || '');
          if (Array.isArray(found.options) && found.options.length > 0) {
            setOptions(
              found.options.map((o: { content: string; isCorrect: boolean }) => ({
                content: o.content,
                isCorrect: o.isCorrect,
              })),
            );
          }
          if (Array.isArray(found.statements) && found.statements.length > 0) {
            const labels = ['a', 'b', 'c', 'd'];
            setStatements(
              labels.map((lbl, idx) => {
                const st = found.statements[idx];
                return {
                  label: st?.label || lbl,
                  content: st?.content || '',
                  isCorrectTrue: st ? Boolean(st.isCorrectTrue) : idx % 2 === 0,
                  explanation: st?.explanation || '',
                };
              }),
            );
          }
          if (Array.isArray(found.matchingPairs) && found.matchingPairs.length > 0) {
            setMatchingPairs(
              found.matchingPairs.map((p: { leftItem: string; rightItem: string }) => ({
                leftItem: p.leftItem,
                rightItem: p.rightItem,
              })),
            );
          }
          if (Array.isArray(found.hotspots) && found.hotspots.length > 0) {
            setHotspotsList(
              found.hotspots.map((h: { x: number; y: number; label: string }) => ({
                x: Number(h.x),
                y: Number(h.y),
                label: h.label,
              })),
            );
          }
          if (found.type === 'SHORT_ANSWER_NUMBER') {
            setAnswerFormat((found.answerFormat as NumericAnswerFormat) || 'DECIMAL');
            setCorrectAnswerInput(
              found.correctAnswer !== null && found.correctAnswer !== undefined
                ? String(found.correctAnswer)
                : '',
            );
            setDecimalPlacesInput(
              found.decimalPlaces !== null && found.decimalPlaces !== undefined
                ? String(found.decimalPlaces)
                : '',
            );
            setToleranceInput(
              found.tolerance !== null && found.tolerance !== undefined
                ? String(found.tolerance)
                : '',
            );
            setUnitInput(found.unit || '');
          }
        }
      })
      .catch(() => {});
  }, [apiFetch, id, isEdit]);

  const handleTypeChange = (nextType: QuestionType) => {
    setType(nextType);
    if (nextType === 'TRUE_FALSE') {
      setOptions([
        { content: 'Đúng', isCorrect: true },
        { content: 'Sai', isCorrect: false },
      ]);
    } else if (nextType === 'FILL_BLANK') {
      setOptions([{ content: options[0]?.content || '', isCorrect: true }]);
    } else if (nextType === 'SINGLE_CHOICE' || nextType === 'MULTI_CHOICE') {
      if (options.length < 2) {
        setOptions([
          { content: '', isCorrect: true },
          { content: '', isCorrect: false },
          { content: '', isCorrect: false },
          { content: '', isCorrect: false },
        ]);
      }
    }
  };

  const uploadImageAsset = async (
    file: File,
    setTargetUrl: (url: string) => void,
    setBusy: (b: boolean) => void,
  ) => {
    setError('');
    setBusy(true);
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch('/api/uploads/image', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Tải ảnh thất bại.');
      setTargetUrl(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải ảnh.');
    } finally {
      setBusy(false);
    }
  };

  const handleImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await uploadImageAsset(file, setImageUrl, setUploading);
  };

  const handleBaseImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await uploadImageAsset(file, setBaseImageUrl, setUploadingBase);
  };

  const handlePlaceHotspotPin = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
    setHotspotsList((prev) => [
      ...prev,
      {
        x: Math.max(0, Math.min(100, x)),
        y: Math.max(0, Math.min(100, y)),
        label: `Nhãn ${prev.length + 1}`,
      },
    ]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        subjectId,
        type,
        difficulty,
        chapter: chapter.trim() || null,
        content: content.trim(),
        imageUrl: imageUrl.trim() || null,
        baseImageUrl: baseImageUrl.trim() || null,
        hint: hint.trim() || null,
        explanation: explanation.trim() || null,
        isPublicLibrary,
        gradeLevel: gradeLevel.trim() || null,
        schoolYear: schoolYear.trim() || null,
        textbookPublisher: textbookPublisher.trim() || null,
        sourceAttribution: sourceAttribution.trim() || null,
      };

      if (type === 'TRUE_FALSE_GROUP') {
        const cleanStmts = statements.map((s, idx) => ({
          label: ['a', 'b', 'c', 'd'][idx] ?? s.label,
          content: s.content.trim(),
          isCorrectTrue: s.isCorrectTrue,
          explanation: s.explanation.trim() || null,
        }));
        if (cleanStmts.some((s) => !s.content)) {
          throw new Error('Vui lòng nhập đầy đủ nội dung cho cả 4 mệnh đề a, b, c, d.');
        }
        payload.statements = cleanStmts;
      } else if (type === 'SHORT_ANSWER_NUMBER') {
        const parsedAns = parseNumericAnswer(correctAnswerInput);
        if (parsedAns === null) {
          throw new Error('Vui lòng nhập đáp án đúng dạng số hợp lệ (VD: 12.5 hoặc 3/4).');
        }
        payload.correctAnswer = parsedAns;
        payload.answerFormat = answerFormat;
        payload.decimalPlaces =
          decimalPlacesInput.trim() !== '' ? Number(decimalPlacesInput) : null;
        payload.tolerance =
          toleranceInput.trim() !== '' ? Number(toleranceInput) : null;
        payload.unit = unitInput.trim() || null;
      } else if (type === 'MATCHING') {
        const cleanPairs = matchingPairs
          .map((p) => ({ leftItem: p.leftItem.trim(), rightItem: p.rightItem.trim() }))
          .filter((p) => p.leftItem.length > 0 && p.rightItem.length > 0);
        if (cleanPairs.length < 2) {
          throw new Error('Câu hỏi Nối cặp phải có ít nhất 2 cặp ghép hợp lệ.');
        }
        payload.matchingPairs = cleanPairs;
      } else if (type === 'IMAGE_HOTSPOT') {
        const targetImg = (baseImageUrl || imageUrl).trim();
        if (!targetImg) {
          throw new Error('Vui lòng cung cấp ảnh gốc cho câu hỏi Điểm nóng trên ảnh.');
        }
        const cleanSpots = hotspotsList
          .map((h) => ({ x: h.x, y: h.y, label: h.label.trim() }))
          .filter((h) => h.label.length > 0);
        if (cleanSpots.length < 1) {
          throw new Error('Vui lòng bấm lên ảnh để đặt ít nhất 1 điểm nóng và nhập nhãn.');
        }
        payload.baseImageUrl = targetImg;
        payload.hotspots = cleanSpots;
      } else {
        const cleanOptions = options
          .map((o) => ({ content: o.content.trim(), isCorrect: o.isCorrect }))
          .filter((o) => o.content.length > 0);
        payload.options = cleanOptions;
      }

      const res = await apiFetch(isEdit ? `/api/questions/${id}` : '/api/questions', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu câu hỏi.');
      navigate('/teacher/questions');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi lưu câu hỏi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title={isEdit ? `Chỉnh sửa câu hỏi #${id}` : 'Tạo câu hỏi mới'}
      breadcrumb="Ngân hàng câu hỏi / Soạn thảo"
      action={
        <Link
          to="/teacher/questions"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại</span>
        </Link>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5"
        >
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="q-subject" className="block text-xs font-semibold mb-1.5">
                Môn học
              </label>
              <select
                id="q-subject"
                value={subjectId}
                onChange={(e) => setSubjectId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="q-type" className="block text-xs font-semibold mb-1.5">
                Loại câu hỏi
              </label>
              <select
                id="q-type"
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as QuestionType)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="SINGLE_CHOICE">Một đáp án</option>
                <option value="MULTI_CHOICE">Nhiều đáp án</option>
                <option value="TRUE_FALSE_GROUP">Đúng / Sai nhiều ý (a, b, c, d)</option>
                <option value="SHORT_ANSWER_NUMBER">Trả lời ngắn (Điền số)</option>
                <option value="FILL_BLANK">Điền khuyết (Chữ)</option>
                <option value="MATCHING">Nối cặp (Kéo thả)</option>
                <option value="IMAGE_HOTSPOT">Điểm nóng trên ảnh</option>
                {isEdit && type === 'TRUE_FALSE' && (
                  <option value="TRUE_FALSE">Đúng / Sai (1 ý cũ)</option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="q-diff" className="block text-xs font-semibold mb-1.5">
                Độ khó
              </label>
              <select
                id="q-diff"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="EASY">Dễ</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HARD">Khó</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="q-chapter" className="block text-xs font-semibold mb-1.5">
              Chuyên đề / Chương (tùy chọn)
            </label>
            <input
              id="q-chapter"
              type="text"
              value={chapter}
              onChange={(e) => setChapter(e.target.value)}
              placeholder="VD: Nguyên hàm - Tích phân"
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label htmlFor="q-content" className="block text-xs font-semibold mb-1.5">
              {type === 'TRUE_FALSE_GROUP'
                ? 'Đoạn dẫn / Đề bài chung cho 4 ý a, b, c, d (hỗ trợ $LaTeX$)'
                : 'Nội dung câu hỏi (hỗ trợ **in đậm** và công thức LaTeX trong dấu $...$)'}
            </label>
            <textarea
              id="q-content"
              required
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                type === 'TRUE_FALSE_GROUP'
                  ? 'VD: Cho hàm số $f(x) = x^3 - 3x + 2$. Xét tính đúng sai của các mệnh đề sau:'
                  : 'VD: Tính giá trị $I = \\int_0^1 x^2\\,dx$.'
              }
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="q-image" className="block text-xs font-semibold">
              Ảnh minh họa (URL hoặc tải ảnh lên)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="q-image"
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://... hoặc tải tệp ảnh"
                className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <label className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{uploading ? 'Đang tải...' : 'Tải ảnh'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleImageFile} className="sr-only" />
              </label>
            </div>
          </div>

          {/* Type-specific Editor */}
          {type === 'TRUE_FALSE_GROUP' ? (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  4 mệnh đề Đúng / Sai (định dạng đề thi 2025)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mỗi ý chọn Đúng hoặc Sai độc lập
                </span>
              </div>

              <div className="space-y-3">
                {statements.map((stmt, idx) => (
                  <div
                    key={stmt.label}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100">
                        Ý {stmt.label})
                      </span>
                      <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
                        <button
                          type="button"
                          onClick={() =>
                            setStatements((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, isCorrectTrue: true } : s)),
                            )
                          }
                          aria-label={`Ý ${stmt.label} là Đúng`}
                          className={`px-3 py-1 text-xs font-semibold transition-colors ${
                            stmt.isCorrectTrue
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          Đúng
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setStatements((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, isCorrectTrue: false } : s)),
                            )
                          }
                          aria-label={`Ý ${stmt.label} là Sai`}
                          className={`px-3 py-1 text-xs font-semibold transition-colors ${
                            !stmt.isCorrectTrue
                              ? 'bg-rose-600 text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          Sai
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      required
                      value={stmt.content}
                      onChange={(e) =>
                        setStatements((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, content: e.target.value } : s)),
                        )
                      }
                      placeholder={`Nội dung mệnh đề ${stmt.label})...`}
                      aria-label={`Nội dung mệnh đề ${stmt.label}`}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />

                    <input
                      type="text"
                      value={stmt.explanation}
                      onChange={(e) =>
                        setStatements((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, explanation: e.target.value } : s)),
                        )
                      }
                      placeholder={`Giải thích ngắn cho ý ${stmt.label} (tùy chọn)`}
                      aria-label={`Giải thích mệnh đề ${stmt.label}`}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : type === 'SHORT_ANSWER_NUMBER' ? (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="num-format" className="block text-xs font-semibold mb-1.5">
                    Định dạng đáp án
                  </label>
                  <select
                    id="num-format"
                    value={answerFormat}
                    onChange={(e) => setAnswerFormat(e.target.value as NumericAnswerFormat)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="INTEGER">Số nguyên (VD: 12, -5)</option>
                    <option value="DECIMAL">Số thập phân (VD: 12.5 hoặc 12,5)</option>
                    <option value="FRACTION">Phân số (VD: 3/4)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="num-correct" className="block text-xs font-semibold mb-1.5">
                    Đáp án đúng (nhập số hoặc phân số)
                  </label>
                  <input
                    id="num-correct"
                    type="text"
                    required
                    value={correctAnswerInput}
                    onChange={(e) => setCorrectAnswerInput(e.target.value)}
                    placeholder={answerFormat === 'FRACTION' ? 'VD: 3/4 hoặc 0.75' : 'VD: 12.5'}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="num-decimals" className="block text-xs font-semibold mb-1.5">
                    Làm tròn (chữ số TP)
                  </label>
                  <input
                    id="num-decimals"
                    type="number"
                    min={0}
                    max={6}
                    value={decimalPlacesInput}
                    onChange={(e) => setDecimalPlacesInput(e.target.value)}
                    placeholder="Tùy chọn (VD: 2)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                  />
                </div>

                <div>
                  <label htmlFor="num-tolerance" className="block text-xs font-semibold mb-1.5">
                    Sai số cho phép (±)
                  </label>
                  <input
                    id="num-tolerance"
                    type="number"
                    step="any"
                    min={0}
                    value={toleranceInput}
                    onChange={(e) => setToleranceInput(e.target.value)}
                    placeholder="VD: 0.01"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                  />
                </div>

                <div>
                  <label htmlFor="num-unit" className="block text-xs font-semibold mb-1.5">
                    Đơn vị tính (tùy chọn)
                  </label>
                  <input
                    id="num-unit"
                    type="text"
                    value={unitInput}
                    onChange={(e) => setUnitInput(e.target.value)}
                    placeholder="VD: cm, km/h, mol"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>
            </div>
          ) : type === 'MATCHING' ? (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Các cặp ghép nối (Vế trái — Vế phải tương ứng)</span>
                <button
                  type="button"
                  onClick={() => setMatchingPairs((prev) => [...prev, { leftItem: '', rightItem: '' }])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Thêm cặp</span>
                </button>
              </div>
              <div className="space-y-2.5">
                {matchingPairs.map((pair, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-center">
                    <input
                      type="text"
                      required
                      value={pair.leftItem}
                      onChange={(e) =>
                        setMatchingPairs((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, leftItem: e.target.value } : p)),
                        )
                      }
                      placeholder={`Vế trái #${idx + 1}`}
                      className="sm:col-span-5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm"
                    />
                    <input
                      type="text"
                      required
                      value={pair.rightItem}
                      onChange={(e) =>
                        setMatchingPairs((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, rightItem: e.target.value } : p)),
                        )
                      }
                      placeholder={`Đáp án nối #${idx + 1}`}
                      className="sm:col-span-5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm"
                    />
                    <div className="sm:col-span-1 flex justify-end">
                      {matchingPairs.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setMatchingPairs((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label={`Xóa cặp ${idx + 1}`}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : type === 'IMAGE_HOTSPOT' ? (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-4">
              <div className="space-y-2">
                <label htmlFor="hotspot-base-img" className="block text-xs font-semibold">
                  Ảnh nền sơ đồ / hình vẽ để đặt điểm nóng
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="hotspot-base-img"
                    type="text"
                    value={baseImageUrl}
                    onChange={(e) => setBaseImageUrl(e.target.value)}
                    placeholder="https://... hoặc /uploads/..."
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{uploadingBase ? 'Đang tải...' : 'Tải ảnh gốc'}</span>
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleBaseImageFile} className="sr-only" />
                  </label>
                </div>
              </div>

              {(baseImageUrl || imageUrl) && (
                <div className="space-y-2">
                  <p className="text-xs text-blue-700 dark:text-blue-400 font-medium">
                    Nhấp trực tiếp lên ảnh bên dưới để thêm điểm nóng mới (x%, y%):
                  </p>
                  <div
                    onClick={handlePlaceHotspotPin}
                    className="relative rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 cursor-crosshair bg-white dark:bg-slate-900"
                  >
                    <img
                      src={baseImageUrl || imageUrl}
                      alt="Đặt điểm nóng"
                      className="w-full h-auto max-h-72 object-contain mx-auto block select-none"
                    />
                    {hotspotsList.map((spot, idx) => (
                      <span
                        key={idx}
                        style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-700 text-white text-[11px] font-mono font-bold shadow border border-white pointer-events-none"
                      >
                        <MapPin className="w-3 h-3" aria-hidden="true" />
                        <span>{idx + 1}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <span className="block text-xs font-semibold">
                  Danh sách điểm nóng ({hotspotsList.length})
                </span>
                {hotspotsList.map((spot, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold w-16 shrink-0 text-slate-500">
                      #{idx + 1} ({spot.x}%, {spot.y}%)
                    </span>
                    <input
                      type="text"
                      required
                      value={spot.label}
                      onChange={(e) =>
                        setHotspotsList((prev) =>
                          prev.map((h, i) => (i === idx ? { ...h, label: e.target.value } : h)),
                        )
                      }
                      placeholder={`Tên bộ phận / nhãn #${idx + 1}`}
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setHotspotsList((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Xóa điểm nóng ${idx + 1}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  {type === 'FILL_BLANK' ? 'Đáp án đúng cần điền' : 'Các phương án trả lời'}
                </span>
                {type !== 'FILL_BLANK' && type !== 'TRUE_FALSE' && (
                  <button
                    type="button"
                    onClick={() => setOptions((prev) => [...prev, { content: '', isCorrect: false }])}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Thêm phương án</span>
                  </button>
                )}
              </div>

              {options.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2.5">
                  {type !== 'FILL_BLANK' && (
                    <input
                      type={type === 'MULTI_CHOICE' ? 'checkbox' : 'radio'}
                      name="correct-opt"
                      aria-label={`Đánh dấu đáp án ${idx + 1} đúng`}
                      checked={opt.isCorrect}
                      onChange={() => {
                        if (type === 'MULTI_CHOICE') {
                          setOptions((prev) =>
                            prev.map((o, i) => (i === idx ? { ...o, isCorrect: !o.isCorrect } : o)),
                          );
                        } else {
                          setOptions((prev) =>
                            prev.map((o, i) => ({ ...o, isCorrect: i === idx })),
                          );
                        }
                      }}
                      className="w-4 h-4 accent-emerald-600 shrink-0"
                    />
                  )}
                  <input
                    type="text"
                    required
                    value={opt.content}
                    onChange={(e) =>
                      setOptions((prev) =>
                        prev.map((o, i) => (i === idx ? { ...o, content: e.target.value } : o)),
                      )
                    }
                    placeholder={type === 'FILL_BLANK' ? 'Đáp án chính xác' : `Phương án ${idx + 1}`}
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  {type !== 'FILL_BLANK' && type !== 'TRUE_FALSE' && options.length > 2 && (
                    <button
                      type="button"
                      aria-label={`Xóa phương án ${idx + 1}`}
                      onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 rounded-lg text-slate-500 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div>
            <label htmlFor="q-hint" className="block text-xs font-semibold mb-1.5">
              Gợi ý trả lời (tùy chọn — tự động hiện khi học sinh luyện tập sai nhiều lần)
            </label>
            <input
              id="q-hint"
              type="text"
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="VD: Hãy tìm nghiệm của đạo hàm f'(x) = 0 trước khi xét dấu..."
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label htmlFor="q-explanation" className="block text-xs font-semibold">
                Giải thích đáp án chung (hiển thị khi xem lại bài hoặc trả lời đúng)
              </label>
              <button
                type="button"
                disabled={generatingExplanation || !content.trim()}
                onClick={async () => {
                  setError('');
                  setGeneratingExplanation(true);
                  try {
                    const subjectName = subjects.find((s) => s.id === subjectId)?.name || null;
                    const numericParsed =
                      type === 'SHORT_ANSWER_NUMBER' ? parseNumericAnswer(correctAnswerInput) : null;
                    const res = await apiFetch('/api/questions/explain-draft', {
                      method: 'POST',
                      body: JSON.stringify({
                        content: content.trim(),
                        type,
                        subjectName,
                        chapter: chapter.trim() || null,
                        options:
                          type === 'SINGLE_CHOICE' ||
                          type === 'MULTI_CHOICE' ||
                          type === 'TRUE_FALSE' ||
                          type === 'FILL_BLANK'
                            ? options
                                .filter((o) => o.content.trim().length > 0)
                                .map((o) => ({ content: o.content.trim(), isCorrect: o.isCorrect }))
                            : undefined,
                        statements:
                          type === 'TRUE_FALSE_GROUP'
                            ? statements
                                .filter((s) => s.content.trim().length > 0)
                                .map((s) => ({
                                  label: s.label,
                                  content: s.content.trim(),
                                  isCorrectTrue: s.isCorrectTrue,
                                }))
                            : undefined,
                        numericConfig:
                          type === 'SHORT_ANSWER_NUMBER' &&
                          numericParsed !== null &&
                          Number.isFinite(numericParsed)
                            ? {
                                correctAnswer: numericParsed,
                                answerFormat,
                                decimalPlaces: decimalPlacesInput ? Number(decimalPlacesInput) : null,
                                tolerance: toleranceInput ? Number(toleranceInput) : null,
                                unit: unitInput.trim() || null,
                              }
                            : undefined,
                        matchingPairs:
                          type === 'MATCHING'
                            ? matchingPairs
                                .filter((p) => p.leftItem.trim() && p.rightItem.trim())
                                .map((p) => ({
                                  leftItem: p.leftItem.trim(),
                                  rightItem: p.rightItem.trim(),
                                }))
                            : undefined,
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Không thể tạo giải thích đáp án bằng AI.');
                    if (data.explanation) setExplanation(data.explanation);
                    if (
                      type === 'TRUE_FALSE_GROUP' &&
                      Array.isArray(data.statementExplanations) &&
                      data.statementExplanations.length > 0
                    ) {
                      const map = new Map<string, string>(
                        data.statementExplanations.map((item: { label: string; explanation: string }) => [
                          item.label.toLowerCase(),
                          item.explanation,
                        ]),
                      );
                      setStatements((prev) =>
                        prev.map((s) => ({
                          ...s,
                          explanation: map.get(s.label.toLowerCase()) || s.explanation,
                        })),
                      );
                    }
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Lỗi tạo giải thích đáp án.');
                  } finally {
                    setGeneratingExplanation(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-50"
              >
                {generatingExplanation ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{generatingExplanation ? 'Đang viết giải thích...' : 'AI giải thích chi tiết'}</span>
              </button>
            </div>
            <textarea
              id="q-explanation"
              rows={4}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="Hướng dẫn giải chi tiết lý do đáp án đúng..."
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          {/* Community Library Metadata */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-3">
            <label className="flex items-center gap-2.5 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={isPublicLibrary}
                onChange={(e) => setIsPublicLibrary(e.target.checked)}
                className="w-4 h-4 accent-blue-700"
              />
              <span>Chia sẻ câu hỏi này lên Thư viện cộng đồng giáo viên</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                placeholder="Khối lớp (VD: Lớp 12)"
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
              <input
                type="text"
                value={schoolYear}
                onChange={(e) => setSchoolYear(e.target.value)}
                placeholder="Năm học (VD: 2025-2026)"
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
              <input
                type="text"
                value={textbookPublisher}
                onChange={(e) => setTextbookPublisher(e.target.value)}
                placeholder="Bộ sách (VD: Kết nối tri thức)"
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            {isPublicLibrary && (
              <input
                type="text"
                value={sourceAttribution}
                onChange={(e) => setSourceAttribution(e.target.value)}
                placeholder="Nguồn trích dẫn / Tác giả biên soạn..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60"
          >
            {saving ? 'Đang lưu...' : isEdit ? 'Cập nhật câu hỏi' : 'Lưu vào ngân hàng'}
          </button>
        </form>

        {/* Live LaTeX Preview Panel */}
        <aside className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 sticky top-6">
          <h2 className="text-sm font-bold">Xem trước hiển thị học sinh</h2>
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="text-sm sm:text-base font-medium leading-relaxed">
              {content.trim() ? (
                <MathText text={content} />
              ) : (
                <span className="text-slate-400">Nhập nội dung câu hỏi để xem trước công thức LaTeX...</span>
              )}
            </div>
            {imageUrl && (
              <ResilientImage
                src={imageUrl}
                alt="Xem trước hình minh họa"
                className="w-full max-h-48 object-contain rounded border border-slate-200 dark:border-slate-700"
              />
            )}

            {type === 'TRUE_FALSE_GROUP' ? (
              <div className="space-y-2 pt-2">
                {statements.map((stmt) => (
                  <div
                    key={stmt.label}
                    className="flex items-start justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-bold mr-1.5">{stmt.label})</span>
                      {stmt.content.trim() ? (
                        <MathText text={stmt.content} />
                      ) : (
                        <span className="text-slate-400">Nội dung ý {stmt.label}...</span>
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
            ) : type === 'SHORT_ANSWER_NUMBER' ? (
              <div className="pt-2 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-500">
                    Ô nhập đáp án số của thí sinh...
                  </div>
                  {unitInput.trim() && (
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {unitInput.trim()}
                    </span>
                  )}
                </div>
                <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono">
                  Đáp án chuẩn: {correctAnswerInput || '—'}
                  {toleranceInput ? ` (±${toleranceInput})` : ''}
                </p>
              </div>
            ) : type === 'MATCHING' ? (
              <div className="space-y-1.5 pt-2">
                {matchingPairs.map((pair, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
                  >
                    <span className="font-medium truncate">{pair.leftItem || `Vế trái #${idx + 1}`}</span>
                    <span className="text-slate-400">↔</span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                      {pair.rightItem || `Vế phải #${idx + 1}`}
                    </span>
                  </div>
                ))}
              </div>
            ) : type === 'IMAGE_HOTSPOT' ? (
              <div className="pt-2 space-y-2">
                {(baseImageUrl || imageUrl) && (
                  <div className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <ResilientImage
                      src={baseImageUrl || imageUrl}
                      alt="Xem trước ảnh điểm nóng"
                      className="w-full max-h-48 object-contain"
                    />
                    {hotspotsList.map((spot, idx) => (
                      <span
                        key={idx}
                        style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-full bg-blue-700 text-white text-[10px] font-mono font-bold border border-white"
                      >
                        {idx + 1}
                      </span>
                    ))}
                  </div>
                )}
                <div className="space-y-1 text-xs">
                  {hotspotsList.map((spot, idx) => (
                    <p key={idx} className="text-slate-600 dark:text-slate-300">
                      <span className="font-mono font-bold">#{idx + 1}:</span> {spot.label}
                    </p>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 pt-2">
                {options
                  .filter((o) => o.content.trim())
                  .map((opt, idx) => (
                    <div
                      key={idx}
                      className={`px-3 py-2 rounded-lg border text-xs sm:text-sm ${
                        opt.isCorrect
                          ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <MathText text={opt.content} />
                    </div>
                  ))}
              </div>
            )}

            {explanation.trim() && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                <strong>Giải thích: </strong>
                <MathText text={explanation} />
              </div>
            )}
          </div>
        </aside>
      </div>
    </AppShell>
  );
}
