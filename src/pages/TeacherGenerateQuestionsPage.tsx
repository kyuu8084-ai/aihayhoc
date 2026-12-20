import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpenCheck,
  Check,
  CheckCircle2,
  FileText,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Pencil,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatDateTimeVi, formatDifficulty, formatQuestionType } from '../components/Labels';
import { MathText } from '../components/MathText';
import { useAuthStore } from '../stores/authStore';
import { stripImageMarkers } from '../utils/aiQuestionUtils';

interface SubjectItem {
  id: number;
  name: string;
  code: string;
}

interface GeneratedOption {
  content: string;
  isCorrect: boolean;
}

interface GeneratedStatement {
  label: string;
  content: string;
  isCorrectTrue: boolean;
  explanation?: string;
}

interface GeneratedNumericConfig {
  correctAnswer: number;
  answerFormat: 'INTEGER' | 'DECIMAL' | 'FRACTION';
  decimalPlaces?: number | null;
  tolerance?: number | null;
  unit?: string | null;
}

type AiGeneratedItemType =
  | 'SINGLE_CHOICE'
  | 'MULTI_CHOICE'
  | 'TRUE_FALSE'
  | 'TRUE_FALSE_GROUP'
  | 'SHORT_ANSWER_NUMBER';

interface GeneratedQuestionItem {
  id: number;
  batchId: number;
  content: string;
  imageUrl?: string | null;
  type: AiGeneratedItemType;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  options: GeneratedOption[];
  statements?: GeneratedStatement[] | null;
  numericConfig?: GeneratedNumericConfig | null;
  explanation: string | null;
  groupTitle?: string | null;
  groupContext?: string | null;
  sourceExcerpt: string | null;
  chunkText: string | null;
  reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EDITED';
  savedQuestionId: number | null;
}

interface BatchDetail {
  id: number;
  originalFileName: string;
  extractedText: string | null;
  subjectId: number;
  subjectName: string;
  chapter: string | null;
  targetCount: number;
  config?: {
    completedChunkIndices?: number[];
    failedChunkIndices?: number[];
    totalChunks?: number;
    extractedImages?: { id: string; url: string; label: string }[];
  };
  progressStage: 'EXTRACTING' | 'ANALYZING' | 'GENERATING' | 'DONE' | 'FAILED';
  progressMessage: string | null;
  errorMessage: string | null;
  status: 'PROCESSING' | 'DONE' | 'FAILED';
  createdAt: string;
}

interface BatchSummary {
  id: number;
  originalFileName: string;
  subjectName: string;
  chapter: string | null;
  targetCount: number;
  config?: {
    completedChunkIndices?: number[];
    failedChunkIndices?: number[];
    totalChunks?: number;
  };
  progressStage: string;
  status: 'PROCESSING' | 'DONE' | 'FAILED';
  generatedCount: number;
  savedCount: number;
  createdAt: string;
}

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

function formatReviewStatus(status: GeneratedQuestionItem['reviewStatus'], savedQuestionId: number | null) {
  if (savedQuestionId) {
    return { label: 'Đã lưu vào ngân hàng', cls: 'text-emerald-700 dark:text-emerald-400' };
  }
  switch (status) {
    case 'APPROVED':
      return { label: 'Đã duyệt', cls: 'text-emerald-700 dark:text-emerald-400' };
    case 'EDITED':
      return { label: 'Đã sửa', cls: 'text-amber-700 dark:text-amber-400' };
    case 'REJECTED':
      return { label: 'Loại bỏ', cls: 'text-red-700 dark:text-red-400' };
    default:
      return { label: 'Chờ duyệt', cls: 'text-slate-600 dark:text-slate-400' };
  }
}

function getProgressStageLabel(stage: string): string {
  switch (stage) {
    case 'EXTRACTING':
      return 'Đang trích xuất nội dung...';
    case 'ANALYZING':
      return 'Đang phân tích cấu trúc tài liệu...';
    case 'GENERATING':
      return 'Đang tạo câu hỏi trắc nghiệm...';
    case 'DONE':
      return 'Hoàn tất tạo câu hỏi';
    case 'FAILED':
      return 'Xử lý thất bại';
    default:
      return 'Đang xử lý...';
  }
}

function renderHighlightedSource(fullContext: string, excerpt: string | null) {
  const cleanContext = stripImageMarkers(fullContext);
  const cleanExcerpt = stripImageMarkers(excerpt ?? '');
  if (!cleanContext) return <p className="text-slate-500">Không có nội dung gốc.</p>;
  if (!cleanExcerpt) return <p className="whitespace-pre-wrap">{cleanContext}</p>;

  const tokens = cleanExcerpt
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 80)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  if (tokens.length > 0) {
    try {
      const pattern = new RegExp(tokens.join('\\s+'), 'i');
      const match = pattern.exec(cleanContext);
      if (match && match.index >= 0) {
        const before = cleanContext.slice(0, match.index);
        const matched = match[0];
        const after = cleanContext.slice(match.index + matched.length);
        return (
          <p className="whitespace-pre-wrap leading-relaxed">
            {before}
            <mark className="bg-amber-200 dark:bg-amber-800/70 text-slate-900 dark:text-amber-100 px-1 rounded">
              {matched}
            </mark>
            {after}
          </p>
        );
      }
    } catch {
      // Fallback to plain rendering
    }
  }

  return <p className="whitespace-pre-wrap leading-relaxed">{cleanContext}</p>;
}

export function TeacherGenerateQuestionsPage() {
  const { apiFetch } = useAuthStore();

  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [recentBatches, setRecentBatches] = useState<BatchSummary[]>([]);

  // Form state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [subjectId, setSubjectId] = useState<number>(1);
  const [chapter, setChapter] = useState('');
  const [generationMode, setGenerationMode] = useState<'AUTO_ALL' | 'FIXED_COUNT'>('AUTO_ALL');
  const [count, setCount] = useState<number>(20);
  const [questionType, setQuestionType] = useState<
    'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'TRUE_FALSE_GROUP' | 'SHORT_ANSWER_NUMBER' | 'TRUE_FALSE' | 'MIXED'
  >('SINGLE_CHOICE');
  const [difficulty, setDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD' | 'MIXED'>('MIXED');
  const [scopeMode, setScopeMode] = useState<'FULL' | 'PAGES' | 'EXCERPT'>('FULL');
  const [pageRange, setPageRange] = useState('');
  const [customExcerpt, setCustomExcerpt] = useState('');
  const [extractingPreview, setExtractingPreview] = useState(false);
  const [previewFullText, setPreviewFullText] = useState('');
  const previewTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Active batch state
  const [submitting, setSubmitting] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState<number | null>(null);
  const [batchDetail, setBatchDetail] = useState<BatchDetail | null>(null);
  const [questions, setQuestions] = useState<GeneratedQuestionItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const knownQuestionIdsRef = useRef<Set<number>>(new Set());

  // Inline editing & per-card actions
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<{
    content: string;
    type: AiGeneratedItemType;
    difficulty: 'EASY' | 'MEDIUM' | 'HARD';
    options: GeneratedOption[];
    statements: GeneratedStatement[];
    numericConfig: GeneratedNumericConfig;
    explanation: string;
    groupTitle: string;
    groupContext: string;
    imageUrl: string;
  } | null>(null);
  const [savingEditId, setSavingEditId] = useState<number | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<number | null>(null);
  const [explainingId, setExplainingId] = useState<number | null>(null);
  const [savingBatch, setSavingBatch] = useState(false);
  const [retryingBatch, setRetryingBatch] = useState(false);
  const [sourceModalQuestion, setSourceModalQuestion] = useState<GeneratedQuestionItem | null>(null);

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadInitialData = useCallback(async () => {
    try {
      const [subRes, batchRes] = await Promise.all([
        apiFetch('/api/subjects'),
        apiFetch('/api/questions/generate-batches'),
      ]);
      const [subData, batchData] = await Promise.all([subRes.json(), batchRes.json()]);
      const subjectList: SubjectItem[] = subData.subjects ?? [];
      setSubjects(subjectList);
      if (subjectList.length > 0) {
        setSubjectId((prev) => (subjectList.some((s) => s.id === prev) ? prev : subjectList[0].id));
      }
      setRecentBatches(batchData.batches ?? []);
    } catch {
      // handled silently on init
    }
  }, [apiFetch]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  const fetchBatchDetail = useCallback(
    async (batchId: number, resetSelection = false) => {
      try {
        const res = await apiFetch(`/api/questions/generate-batches/${batchId}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể tải dữ liệu phiên.');
        setBatchDetail(data.batch);
        const list: GeneratedQuestionItem[] = data.questions ?? [];
        setQuestions(list);
        setRecentBatches((prev) =>
          prev.map((b) =>
            b.id === batchId
              ? {
                  ...b,
                  status: data.batch.status,
                  generatedCount: list.length,
                  savedCount: list.filter((q) => q.savedQuestionId !== null).length,
                }
              : b,
          ),
        );

        if (resetSelection) {
          knownQuestionIdsRef.current = new Set(list.map((q) => q.id));
          setSelectedIds(new Set(list.filter((q) => !q.savedQuestionId).map((q) => q.id)));
        } else {
          const newlyAddedIds: number[] = [];
          for (const q of list) {
            if (!knownQuestionIdsRef.current.has(q.id)) {
              knownQuestionIdsRef.current.add(q.id);
              if (!q.savedQuestionId) newlyAddedIds.push(q.id);
            }
          }
          if (newlyAddedIds.length > 0) {
            setSelectedIds((prev) => {
              const next = new Set(prev);
              for (const id of newlyAddedIds) next.add(id);
              return next;
            });
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Không thể tải chi tiết phiên.');
      }
    },
    [apiFetch],
  );

  // Poll while batch is PROCESSING
  useEffect(() => {
    if (!activeBatchId || batchDetail?.status !== 'PROCESSING') return;
    const timer = window.setInterval(() => {
      fetchBatchDetail(activeBatchId, false);
    }, 1200);
    return () => window.clearInterval(timer);
  }, [activeBatchId, batchDetail?.status, fetchBatchDetail]);

  // Refresh batch list when active batch finishes
  useEffect(() => {
    if (batchDetail?.status === 'DONE' || batchDetail?.status === 'FAILED') {
      apiFetch('/api/questions/generate-batches')
        .then((r) => r.json())
        .then((d) => setRecentBatches(d.batches ?? []))
        .catch(() => {});
    }
  }, [batchDetail?.status, apiFetch]);

  // Escape key to close Source Excerpt Modal
  useEffect(() => {
    if (!sourceModalQuestion) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSourceModalQuestion(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sourceModalQuestion]);

  const validateAndSelectFile = (file: File | null | undefined) => {
    setError('');
    setSuccessMsg('');
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.pdf')) {
      setError('Định dạng không hỗ trợ. Vui lòng chọn tệp Word (.docx) hoặc PDF (.pdf).');
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setError('Dung lượng tệp vượt quá 10MB. Vui lòng chọn tệp nhỏ hơn.');
      return;
    }
    setSelectedFile(file);
    setPreviewFullText('');
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    validateAndSelectFile(e.target.files?.[0]);
  };

  const handleDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragActive(false);
    validateAndSelectFile(e.dataTransfer.files?.[0]);
  };

  const handleExtractPreview = async () => {
    if (!selectedFile) {
      setError('Vui lòng chọn tệp .docx hoặc .pdf trước khi trích xuất.');
      return;
    }
    setError('');
    setExtractingPreview(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      const res = await apiFetch('/api/questions/extract-preview', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể đọc tệp.');
      setPreviewFullText(data.text || '');
      if (!customExcerpt.trim()) {
        setCustomExcerpt((data.text || '').slice(0, 3500));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi trích xuất văn bản.');
    } finally {
      setExtractingPreview(false);
    }
  };

  const handleUseHighlightedSelection = () => {
    const el = previewTextareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (end > start) {
      const picked = previewFullText.slice(start, end).trim();
      if (picked.length >= 40) {
        setCustomExcerpt(picked);
        setError('');
      } else {
        setError('Đoạn bôi đen quá ngắn (cần tối thiểu 40 ký tự).');
      }
    }
  };

  const handleGenerateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!selectedFile) {
      setError('Vui lòng tải lên tệp Word (.docx) hoặc PDF (.pdf).');
      return;
    }
    if (scopeMode === 'EXCERPT' && customExcerpt.trim().length < 40) {
      setError('Vui lòng nhập hoặc chọn đoạn nội dung tối thiểu 40 ký tự.');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('subjectId', String(subjectId));
      if (chapter.trim()) formData.append('chapter', chapter.trim());
      formData.append('generationMode', generationMode);
      formData.append('count', generationMode === 'AUTO_ALL' ? 'ALL' : String(count));
      formData.append('questionType', questionType);
      formData.append('difficulty', difficulty);
      formData.append('scopeMode', scopeMode);
      if (scopeMode === 'PAGES' && pageRange.trim()) formData.append('pageRange', pageRange.trim());
      if (scopeMode === 'EXCERPT' && customExcerpt.trim()) formData.append('customExcerpt', customExcerpt.trim());

      const res = await apiFetch('/api/questions/generate-from-file', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể bắt đầu tạo câu hỏi.');

      knownQuestionIdsRef.current = new Set();
      setActiveBatchId(data.batchId);
      setBatchDetail(data.batch);
      setQuestions([]);
      setSelectedIds(new Set());
      setEditingId(null);
      await fetchBatchDetail(data.batchId, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khởi tạo tiến trình tạo câu hỏi.');
    } finally {
      setSubmitting(false);
    }
  };

  const openExistingBatch = async (batchId: number) => {
    setError('');
    setSuccessMsg('');
    setEditingId(null);
    knownQuestionIdsRef.current = new Set();
    setActiveBatchId(batchId);
    await fetchBatchDetail(batchId, true);
  };

  const handleRetryBatch = async () => {
    if (!batchDetail) return;
    setError('');
    setSuccessMsg('');
    setRetryingBatch(true);
    try {
      const res = await apiFetch(`/api/questions/generate-batches/${batchDetail.id}/retry`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tiếp tục xử lý phiên này.');
      if (data.resumeCount === 0) {
        setSuccessMsg(data.message || 'Tất cả các phần của tài liệu đã được xử lý xong.');
        await fetchBatchDetail(batchDetail.id, false);
      } else {
        setActiveBatchId(batchDetail.id);
        setBatchDetail(data.batch);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tiếp tục xử lý phiên này.');
    } finally {
      setRetryingBatch(false);
    }
  };

  const startEditing = (q: GeneratedQuestionItem) => {
    setEditingId(q.id);
    const defaultStmts: GeneratedStatement[] = ['a', 'b', 'c', 'd'].map((lbl, idx) => ({
      label: q.statements?.[idx]?.label || lbl,
      content: q.statements?.[idx]?.content || '',
      isCorrectTrue: q.statements?.[idx]?.isCorrectTrue ?? idx % 2 === 0,
      explanation: q.statements?.[idx]?.explanation || '',
    }));
    setEditDraft({
      content: q.content,
      type: q.type,
      difficulty: q.difficulty,
      options: q.options.length > 0 ? q.options.map((o) => ({ ...o })) : [{ content: '', isCorrect: true }, { content: '', isCorrect: false }],
      statements: defaultStmts,
      numericConfig: q.numericConfig ?? {
        correctAnswer: 0,
        answerFormat: 'DECIMAL',
        decimalPlaces: null,
        tolerance: null,
        unit: null,
      },
      explanation: q.explanation ?? '',
      groupTitle: q.groupTitle ?? '',
      groupContext: q.groupContext ?? '',
      imageUrl: q.imageUrl ?? '',
    });
  };

  const handleSaveInlineEdit = async (questionId: number) => {
    if (!editDraft) return;
    setError('');
    setSavingEditId(questionId);
    try {
      const cleanOptions = editDraft.options
        .map((o) => ({ content: o.content.trim(), isCorrect: o.isCorrect }))
        .filter((o) => o.content.length > 0);

      const res = await apiFetch(`/api/questions/generated/${questionId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          content: editDraft.content.trim(),
          type: editDraft.type,
          difficulty: editDraft.difficulty,
          options:
            editDraft.type === 'TRUE_FALSE_GROUP' || editDraft.type === 'SHORT_ANSWER_NUMBER'
              ? []
              : cleanOptions,
          statements:
            editDraft.type === 'TRUE_FALSE_GROUP'
              ? editDraft.statements.map((s) => ({
                  label: s.label,
                  content: s.content.trim(),
                  isCorrectTrue: s.isCorrectTrue,
                  explanation: s.explanation?.trim() || null,
                }))
              : null,
          numericConfig:
            editDraft.type === 'SHORT_ANSWER_NUMBER' ? editDraft.numericConfig : null,
          explanation: editDraft.explanation.trim() || null,
          groupTitle: editDraft.groupTitle.trim() || null,
          groupContext: editDraft.groupContext.trim() || null,
          imageUrl: editDraft.imageUrl.trim() || null,
          reviewStatus: 'EDITED',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu chỉnh sửa.');
      setQuestions((prev) => prev.map((q) => (q.id === questionId ? data.question : q)));
      setEditingId(null);
      setEditDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi lưu chỉnh sửa.');
    } finally {
      setSavingEditId(null);
    }
  };

  const handleDeleteGenerated = async (questionId: number) => {
    setError('');
    try {
      const res = await apiFetch(`/api/questions/generated/${questionId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể xóa câu hỏi.');
      setQuestions((prev) => prev.filter((q) => q.id !== questionId));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(questionId);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xóa câu hỏi.');
    }
  };

  const handleRegenerate = async (questionId: number) => {
    setError('');
    setRegeneratingId(questionId);
    try {
      const res = await apiFetch(`/api/questions/generated/${questionId}/regenerate`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tạo lại câu hỏi.');
      setQuestions((prev) => prev.map((q) => (q.id === questionId ? data.question : q)));
      if (editingId === questionId) {
        setEditingId(null);
        setEditDraft(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo lại câu hỏi.');
    } finally {
      setRegeneratingId(null);
    }
  };

  const handleExplain = async (questionId: number) => {
    setError('');
    setExplainingId(questionId);
    try {
      const res = await apiFetch(`/api/questions/generated/${questionId}/explain`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tạo giải thích đáp án.');
      const updated: GeneratedQuestionItem = data.question;
      setQuestions((prev) => prev.map((q) => (q.id === questionId ? updated : q)));
      if (editingId === questionId) {
        setEditDraft((prev) =>
          prev
            ? {
                ...prev,
                explanation: updated.explanation ?? '',
                statements:
                  prev.type === 'TRUE_FALSE_GROUP' && updated.statements
                    ? prev.statements.map((st, idx) => ({
                        ...st,
                        explanation: updated.statements?.[idx]?.explanation ?? st.explanation,
                      }))
                    : prev.statements,
              }
            : prev,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo giải thích đáp án.');
    } finally {
      setExplainingId(null);
    }
  };

  const unsavedQuestions = useMemo(
    () => questions.filter((q) => !q.savedQuestionId),
    [questions],
  );

  const savableSelectedIds = useMemo(
    () => unsavedQuestions.filter((q) => selectedIds.has(q.id)).map((q) => q.id),
    [unsavedQuestions, selectedIds],
  );

  const detectedGroupCount = useMemo(() => {
    const keys = new Set<string>();
    for (const q of questions) {
      const t = (q.groupTitle ?? '').trim().toLowerCase();
      const c = (q.groupContext ?? '').trim().toLowerCase();
      if (t || c) keys.add(`${t}::${c}`);
    }
    return keys.size;
  }, [questions]);

  const handleSaveSelectedToBank = async () => {
    if (!batchDetail || savableSelectedIds.length === 0) return;
    setError('');
    setSuccessMsg('');
    setSavingBatch(true);
    try {
      const res = await apiFetch(`/api/questions/generate-batches/${batchDetail.id}/save`, {
        method: 'POST',
        body: JSON.stringify({ questionIds: savableSelectedIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu câu hỏi vào ngân hàng.');
      setSuccessMsg(`Đã lưu thành công ${data.savedCount} câu hỏi vào ngân hàng câu hỏi.`);
      await fetchBatchDetail(batchDetail.id, false);
      await loadInitialData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi lưu câu hỏi.');
    } finally {
      setSavingBatch(false);
    }
  };

  const toggleSelectQuestion = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const progressPct = useMemo(() => {
    if (!batchDetail) return 0;
    if (batchDetail.status === 'DONE') return 100;
    if (batchDetail.progressStage === 'EXTRACTING') return 20;
    if (batchDetail.progressStage === 'ANALYZING') return 40;
    if (batchDetail.targetCount === 0 && batchDetail.progressMessage) {
      const m = /phần\s+(\d+)\s*\/\s*(\d+)/i.exec(batchDetail.progressMessage);
      if (m) {
        const cur = Number(m[1]);
        const tot = Number(m[2]);
        if (tot > 0) return Math.min(95, 45 + Math.round(((cur - 0.5) / tot) * 50));
      }
    }
    const ratio =
      batchDetail.targetCount > 0
        ? Math.min(1, questions.length / batchDetail.targetCount)
        : 0;
    return Math.min(95, 50 + Math.round(ratio * 45));
  }, [batchDetail, questions.length]);

  return (
    <AppShell
      title="Tạo câu hỏi bằng AI từ tài liệu"
      breadcrumb="Giáo viên / Ngân hàng câu hỏi / Tạo từ tài liệu"
      action={
        <Link
          to="/teacher/questions"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại ngân hàng</span>
        </Link>
      }
    >
      <div className="space-y-6">
        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
            <Link
              to="/teacher/questions"
              className="text-xs font-semibold text-emerald-900 dark:text-emerald-300 underline"
            >
              Xem trong Ngân hàng câu hỏi
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Upload & Configuration Form */}
          <form
            onSubmit={handleGenerateSubmit}
            className="xl:col-span-5 p-5 sm:p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5"
          >
            <div className="space-y-1">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span>Tải tài liệu &amp; cấu hình sinh câu hỏi</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hỗ trợ tệp Word (.docx) hoặc PDF (.pdf, kể cả PDF scan) dung lượng tối đa 10MB.
              </p>
            </div>

            {/* Dropzone */}
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center gap-2 p-6 rounded-xl border border-dashed cursor-pointer transition-colors text-center ${
                dragActive
                  ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30'
                  : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
            >
              <Upload className="w-6 h-6 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              {selectedFile ? (
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white break-all">
                    {selectedFile.name}
                  </p>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {selectedFile.size < 1024 * 1024
                      ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB`
                      : `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`}{' '}
                    · Nhấp để đổi tệp khác
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Kéo thả hoặc chọn tệp .docx, .pdf
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Tối đa 10MB</p>
                </div>
              )}
              <input
                type="file"
                accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={handleFileInputChange}
                className="sr-only"
                aria-label="Tải lên tệp tài liệu Word hoặc PDF"
              />
            </label>

            {/* Subject & Chapter */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="ai-subject" className="block text-xs font-semibold mb-1.5">
                  Môn học
                </label>
                <select
                  id="ai-subject"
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
                <label htmlFor="ai-chapter" className="block text-xs font-semibold mb-1.5">
                  Chương / Chủ đề (nhãn)
                </label>
                <input
                  id="ai-chapter"
                  type="text"
                  value={chapter}
                  onChange={(e) => setChapter(e.target.value)}
                  placeholder="VD: Chương 1 - Đạo hàm"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>

            {/* Count, Question Type, Difficulty */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor="ai-count" className="block text-xs font-semibold mb-1.5">
                  Số lượng câu
                </label>
                <select
                  id="ai-count"
                  value={
                    generationMode === 'AUTO_ALL'
                      ? 'ALL'
                      : [10, 20, 30, 50, 100, 200, 300, 500].includes(count)
                        ? String(count)
                        : 'custom'
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'ALL') {
                      setGenerationMode('AUTO_ALL');
                    } else {
                      setGenerationMode('FIXED_COUNT');
                      if (val !== 'custom') setCount(Number(val));
                    }
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="ALL">Hết theo file</option>
                  <option value="10">10 câu</option>
                  <option value="20">20 câu</option>
                  <option value="30">30 câu</option>
                  <option value="50">50 câu</option>
                  <option value="100">100 câu</option>
                  <option value="200">200 câu</option>
                  <option value="300">300 câu</option>
                  <option value="500">500 câu</option>
                  <option value="custom">Tùy chỉnh ({count})</option>
                </select>
              </div>

              <div>
                <label htmlFor="ai-qtype" className="block text-xs font-semibold mb-1.5">
                  Loại câu hỏi
                </label>
                <select
                  id="ai-qtype"
                  value={questionType}
                  onChange={(e) => setQuestionType(e.target.value as typeof questionType)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="SINGLE_CHOICE">1 đáp án đúng</option>
                  <option value="MULTI_CHOICE">Nhiều đáp án đúng</option>
                  <option value="TRUE_FALSE_GROUP">Đúng / Sai nhiều ý (a, b, c, d)</option>
                  <option value="SHORT_ANSWER_NUMBER">Trả lời ngắn (Số)</option>
                  <option value="TRUE_FALSE">Đúng / Sai (1 ý)</option>
                  <option value="MIXED">Hỗn hợp (tự chia dạng 2025)</option>
                </select>
              </div>

              <div>
                <label htmlFor="ai-diff" className="block text-xs font-semibold mb-1.5">
                  Mức độ khó
                </label>
                <select
                  id="ai-diff"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="EASY">Dễ</option>
                  <option value="MEDIUM">Trung bình</option>
                  <option value="HARD">Khó</option>
                  <option value="MIXED">Hỗn hợp</option>
                </select>
              </div>
            </div>

            {generationMode === 'AUTO_ALL' ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Chế độ <strong className="text-slate-800 dark:text-slate-200">Hết theo file</strong>: AI sẽ đọc toàn bộ các phần của tài liệu để trích xuất và tạo đầy đủ mọi câu hỏi có thể (tối đa lên tới 1.000 câu/tệp).
              </p>
            ) : (
              <div className="flex items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
                <label htmlFor="ai-count-input" className="font-medium">
                  Hoặc nhập số câu cụ thể (1–500):
                </label>
                <input
                  id="ai-count-input"
                  type="number"
                  min={1}
                  max={500}
                  value={count}
                  onChange={(e) => setCount(Math.min(500, Math.max(1, Number(e.target.value) || 1)))}
                  className="w-24 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-right"
                />
              </div>
            )}

            {/* Scope Selector */}
            <div className="space-y-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
              <span className="block text-xs font-semibold">Phạm vi trích xuất (tùy chọn)</span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'FULL', label: 'Toàn bộ tệp' },
                  { id: 'PAGES', label: 'Theo trang PDF' },
                  { id: 'EXCERPT', label: 'Đoạn cụ thể' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setScopeMode(tab.id as typeof scopeMode)}
                    className={`px-2.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                      scopeMode === tab.id
                        ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {scopeMode === 'PAGES' && (
                <div>
                  <label htmlFor="ai-page-range" className="block text-xs text-slate-500 mb-1">
                    Nhập số trang PDF (VD: 1-3, 5):
                  </label>
                  <input
                    id="ai-page-range"
                    type="text"
                    value={pageRange}
                    onChange={(e) => setPageRange(e.target.value)}
                    placeholder="1-3, 5"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              )}

              {scopeMode === 'EXCERPT' && (
                <div className="space-y-2">
                  {selectedFile && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={extractingPreview}
                        onClick={handleExtractPreview}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                      >
                        {extractingPreview ? 'Đang trích xuất...' : 'Đọc nội dung tệp để chọn đoạn'}
                      </button>
                      {previewFullText && (
                        <button
                          type="button"
                          onClick={handleUseHighlightedSelection}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold hover:bg-slate-900"
                        >
                          Dùng đoạn đang bôi đen
                        </button>
                      )}
                    </div>
                  )}

                  {previewFullText && (
                    <div>
                      <label htmlFor="ai-full-preview" className="block text-xs text-slate-500 mb-1">
                        Bôi đen đoạn muốn tạo câu hỏi rồi nhấn "Dùng đoạn đang bôi đen":
                      </label>
                      <textarea
                        id="ai-full-preview"
                        ref={previewTextareaRef}
                        readOnly
                        rows={4}
                        value={previewFullText}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="ai-custom-excerpt" className="block text-xs text-slate-500 mb-1">
                      Đoạn văn bản dùng để tạo câu hỏi:
                    </label>
                    <textarea
                      id="ai-custom-excerpt"
                      rows={4}
                      value={customExcerpt}
                      onChange={(e) => setCustomExcerpt(e.target.value)}
                      placeholder="Dán hoặc chọn đoạn văn bản từ tài liệu..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Đang gửi tài liệu...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>Tạo câu hỏi bằng AI</span>
                </>
              )}
            </button>

            {/* Recent Batches History */}
            {recentBatches.length > 0 && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <h3 className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Các phiên tạo câu hỏi gần đây</span>
                </h3>
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {recentBatches.map((b) => {
                    const isActive = b.id === activeBatchId;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => openExistingBatch(b.id)}
                        className={`w-full text-left p-2.5 rounded-lg border text-xs transition-colors ${
                          isActive
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold truncate text-slate-900 dark:text-slate-100">
                            {b.originalFileName}
                          </span>
                          <span className="font-mono shrink-0 text-[11px] text-slate-500">
                            {b.targetCount > 0 ? `${b.generatedCount}/${b.targetCount}` : `${b.generatedCount} câu`}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="truncate">
                            {b.subjectName} · {b.status === 'PROCESSING' ? 'Đang xử lý' : b.status === 'FAILED' ? 'Lỗi' : `Đã lưu ${b.savedCount}`}
                          </span>
                          <span className="shrink-0">{formatDateTimeVi(b.createdAt)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </form>

          {/* Right Panel: Progress + Review List */}
          <div className="xl:col-span-7 space-y-4">
            {!batchDetail ? (
              <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <FileText className="w-10 h-10 text-slate-400 mx-auto" aria-hidden="true" />
                <div className="space-y-1">
                  <h2 className="text-base font-bold">Chưa chọn phiên tạo câu hỏi</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                    Tải lên tài liệu Word hoặc PDF bên cạnh để AI tự động trích xuất và biên soạn toàn bộ câu hỏi trắc nghiệm từ tài liệu, hoặc chọn lại một phiên đã tạo ở danh sách gần đây.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* Batch Status & Progress Header */}
                <section className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <h2 className="text-base font-bold truncate">{batchDetail.originalFileName}</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {batchDetail.subjectName}
                        {batchDetail.chapter ? ` · ${batchDetail.chapter}` : ''}
                        {' · '}
                        {batchDetail.targetCount > 0
                          ? `Mục tiêu: ${batchDetail.targetCount} câu`
                          : 'Chế độ: Hết theo nội dung file'}
                        {(batchDetail.config?.extractedImages?.length ?? 0) > 0
                          ? ` · ${batchDetail.config?.extractedImages?.length} hình ảnh trích xuất`
                          : ''}
                      </p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200">
                      {batchDetail.targetCount > 0
                        ? `${questions.length}/${batchDetail.targetCount} câu đã tạo`
                        : `${questions.length} câu đã tạo`}
                    </span>
                  </div>

                  {batchDetail.status === 'PROCESSING' && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between text-xs font-semibold text-blue-700 dark:text-blue-400">
                        <span className="flex items-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          <span>
                            {batchDetail.progressStage === 'GENERATING' && batchDetail.progressMessage
                              ? batchDetail.progressMessage
                              : getProgressStageLabel(batchDetail.progressStage)}
                          </span>
                        </span>
                        <span className="font-mono">{progressPct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-blue-700 dark:bg-blue-500 transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className={batchDetail.progressStage === 'EXTRACTING' ? 'font-bold text-blue-700 dark:text-blue-400' : ''}>
                          1. Trích xuất nội dung
                        </span>
                        <span aria-hidden="true">→</span>
                        <span className={batchDetail.progressStage === 'ANALYZING' ? 'font-bold text-blue-700 dark:text-blue-400' : ''}>
                          2. Phân tích tài liệu
                        </span>
                        <span aria-hidden="true">→</span>
                        <span className={batchDetail.progressStage === 'GENERATING' ? 'font-bold text-blue-700 dark:text-blue-400' : ''}>
                          3. Sinh câu hỏi ({batchDetail.targetCount > 0 ? `${questions.length}/${batchDetail.targetCount}` : `${questions.length} câu`})
                        </span>
                      </div>
                    </div>
                  )}

                  {batchDetail.status === 'FAILED' && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="font-bold">Xử lý tài liệu thất bại</p>
                        <p>{batchDetail.errorMessage || 'Quá trình xử lý tài liệu thất bại.'}</p>
                        {questions.length > 0 && (
                          <p className="text-red-800/80 dark:text-red-200/80">
                            Đã giữ lại {questions.length} câu hỏi tạo trước đó. Bạn có thể lưu ngay hoặc bấm tiếp tục để xử lý phần còn lại.
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleRetryBatch}
                        disabled={retryingBatch}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${retryingBatch ? 'animate-spin' : ''}`} aria-hidden="true" />
                        <span>
                          {retryingBatch
                            ? 'Đang khởi động...'
                            : questions.length > 0
                              ? 'Tạo tiếp phần còn lại'
                              : 'Thử lại'}
                        </span>
                      </button>
                    </div>
                  )}

                  {batchDetail.status === 'DONE' &&
                    (batchDetail.progressMessage || (batchDetail.config?.failedChunkIndices?.length ?? 0) > 0) && (
                      <div
                        className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-3 ${
                          (batchDetail.config?.failedChunkIndices?.length ?? 0) > 0 ||
                          batchDetail.progressMessage?.startsWith('Chỉ tạo được')
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
                            : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-200'
                        }`}
                      >
                        <span className="min-w-0">
                          {batchDetail.progressMessage ||
                            `Còn ${batchDetail.config?.failedChunkIndices?.length ?? 0} phần chưa hoàn tất do AI tạm thời quá tải.`}
                        </span>
                        {(batchDetail.config?.failedChunkIndices?.length ?? 0) > 0 && (
                          <button
                            type="button"
                            onClick={handleRetryBatch}
                            disabled={retryingBatch}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${retryingBatch ? 'animate-spin' : ''}`} aria-hidden="true" />
                            <span>
                              {retryingBatch
                                ? 'Đang khởi động...'
                                : `Tạo tiếp phần còn lại (${batchDetail.config?.failedChunkIndices?.length})`}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                  {/* Bulk Selection & Save Toolbar */}
                  {questions.length > 0 && (
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedIds(new Set(unsavedQuestions.map((q) => q.id)))
                          }
                          className="font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          Chọn tất cả ({unsavedQuestions.length})
                        </button>
                        <span className="text-slate-300 dark:text-slate-700">|</span>
                        <button
                          type="button"
                          onClick={() => setSelectedIds(new Set())}
                          className="font-medium text-slate-600 dark:text-slate-400 hover:underline"
                        >
                          Bỏ chọn tất cả
                        </button>
                        {detectedGroupCount > 0 && (
                          <>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="inline-flex items-center gap-1 font-medium text-indigo-700 dark:text-indigo-300">
                              <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{detectedGroupCount} nhóm/bài đã nhận diện</span>
                            </span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={savingBatch || savableSelectedIds.length === 0}
                        onClick={handleSaveSelectedToBank}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
                      >
                        <Save className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {savingBatch
                            ? 'Đang lưu...'
                            : `Lưu đã chọn vào ngân hàng (${savableSelectedIds.length} câu)`}
                        </span>
                      </button>
                    </div>
                  )}
                </section>

                {/* Generated Questions Review List */}
                <div className="space-y-4">
                  {questions.map((q, idx) => {
                    const st = formatReviewStatus(q.reviewStatus, q.savedQuestionId);
                    const isEditing = editingId === q.id && editDraft !== null;
                    const isRegenerating = regeneratingId === q.id;
                    const isSelected = selectedIds.has(q.id);
                    const qGroupTitle = (q.groupTitle ?? '').trim();
                    const qGroupContext = (q.groupContext ?? '').trim();
                    const hasGroup = Boolean(qGroupTitle || qGroupContext);
                    const groupKey = hasGroup
                      ? `${qGroupTitle.toLowerCase()}::${qGroupContext.toLowerCase()}`
                      : '';
                    const prevQ = idx > 0 ? questions[idx - 1] : null;
                    const prevGroupKey =
                      prevQ && ((prevQ.groupTitle ?? '').trim() || (prevQ.groupContext ?? '').trim())
                        ? `${(prevQ.groupTitle ?? '').trim().toLowerCase()}::${(prevQ.groupContext ?? '').trim().toLowerCase()}`
                        : '';
                    const showGroupBanner = hasGroup && groupKey !== prevGroupKey;

                    return (
                      <div key={q.id} className="space-y-2">
                        {showGroupBanner && (
                          <div className="px-4 py-3 rounded-xl bg-indigo-50/75 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-900 space-y-1">
                            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-indigo-800 dark:text-indigo-200">
                              <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>{qGroupTitle || 'Nhóm câu hỏi chung ngữ liệu'}</span>
                            </div>
                            {qGroupContext && (
                              <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed max-h-36 overflow-y-auto whitespace-pre-wrap">
                                <MathText text={qGroupContext} />
                              </div>
                            )}
                          </div>
                        )}
                        <article
                          className={`p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5 ${
                            hasGroup ? 'ml-2 sm:ml-3 border-l-4 border-l-indigo-500' : ''
                          }`}
                        >
                        {/* Header row */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2.5 text-xs">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={Boolean(q.savedQuestionId)}
                                checked={Boolean(q.savedQuestionId) || isSelected}
                                onChange={() => toggleSelectQuestion(q.id)}
                                aria-label={`Chọn câu hỏi #${idx + 1} để lưu`}
                                className="w-4 h-4 accent-emerald-600"
                              />
                              <span className="font-mono font-bold text-slate-800 dark:text-slate-100">
                                Câu {idx + 1}
                              </span>
                            </label>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="text-slate-600 dark:text-slate-300 font-medium">
                              {formatQuestionType(q.type)}
                            </span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="text-slate-600 dark:text-slate-300">
                              {formatDifficulty(q.difficulty)}
                            </span>
                            {hasGroup && (
                              <>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                                <span className="text-indigo-700 dark:text-indigo-300 font-medium truncate max-w-[200px]" title={qGroupTitle || 'Nhóm chung ngữ liệu'}>
                                  {qGroupTitle || 'Chung ngữ liệu'}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                            <span className={`font-semibold ${st.cls}`}>{st.label}</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSourceModalQuestion(q)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <BookOpenCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Xem đoạn gốc</span>
                            </button>

                            {!q.savedQuestionId && (
                              <>
                                <button
                                  type="button"
                                  disabled={isRegenerating}
                                  onClick={() => handleRegenerate(q.id)}
                                  aria-label={`Tạo lại câu ${idx + 1}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                                >
                                  <RefreshCw
                                    className={`w-3.5 h-3.5 ${isRegenerating ? 'animate-spin' : ''}`}
                                    aria-hidden="true"
                                  />
                                  <span>{isRegenerating ? 'Đang tạo lại...' : 'Tạo lại câu này'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => (isEditing ? setEditingId(null) : startEditing(q))}
                                  aria-label={`Sửa câu ${idx + 1}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{isEditing ? 'Hủy' : 'Sửa'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleDeleteGenerated(q.id)}
                                  aria-label={`Xóa câu ${idx + 1}`}
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {isEditing && editDraft ? (
                          <div className="space-y-3 pt-1">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-semibold mb-1">Loại câu hỏi</label>
                                <select
                                  value={editDraft.type}
                                  onChange={(e) => {
                                    const nextType = e.target.value as AiGeneratedItemType;
                                    setEditDraft((prev) => {
                                      if (!prev) return prev;
                                      let nextOpts = prev.options;
                                      if (nextType === 'TRUE_FALSE') {
                                        nextOpts = [
                                          { content: 'Đúng', isCorrect: true },
                                          { content: 'Sai', isCorrect: false },
                                        ];
                                      } else if (nextType === 'SINGLE_CHOICE') {
                                        let kept = false;
                                        nextOpts = prev.options.map((o) => {
                                          if (o.isCorrect && !kept) {
                                            kept = true;
                                            return o;
                                          }
                                          return { ...o, isCorrect: false };
                                        });
                                      }
                                      return { ...prev, type: nextType, options: nextOpts };
                                    });
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                                >
                                  <option value="SINGLE_CHOICE">Một đáp án</option>
                                  <option value="MULTI_CHOICE">Nhiều đáp án</option>
                                  <option value="TRUE_FALSE_GROUP">Đúng / Sai nhiều ý</option>
                                  <option value="SHORT_ANSWER_NUMBER">Trả lời ngắn (Số)</option>
                                  <option value="TRUE_FALSE">Đúng / Sai (1 ý)</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-semibold mb-1">Độ khó</label>
                                <select
                                  value={editDraft.difficulty}
                                  onChange={(e) =>
                                    setEditDraft((prev) =>
                                      prev ? { ...prev, difficulty: e.target.value as typeof prev.difficulty } : prev,
                                    )
                                  }
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                                >
                                  <option value="EASY">Dễ</option>
                                  <option value="MEDIUM">Trung bình</option>
                                  <option value="HARD">Khó</option>
                                </select>
                              </div>
                            </div>

                            <div>
                              <label className="block text-xs font-semibold mb-1">Nội dung câu hỏi</label>
                              <textarea
                                rows={3}
                                value={editDraft.content}
                                onChange={(e) =>
                                  setEditDraft((prev) => (prev ? { ...prev, content: e.target.value } : prev))
                                }
                                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                              />
                            </div>

                            {editDraft.type === 'TRUE_FALSE_GROUP' ? (
                              <div className="space-y-2">
                                <span className="block text-xs font-semibold">4 mệnh đề a, b, c, d</span>
                                {editDraft.statements.map((stmt, sIdx) => (
                                  <div key={stmt.label} className="flex items-center gap-2">
                                    <span className="font-mono font-bold text-xs w-5">{stmt.label})</span>
                                    <input
                                      type="text"
                                      value={stmt.content}
                                      onChange={(e) =>
                                        setEditDraft((prev) =>
                                          prev
                                            ? {
                                                ...prev,
                                                statements: prev.statements.map((st, i) =>
                                                  i === sIdx ? { ...st, content: e.target.value } : st,
                                                ),
                                              }
                                            : prev,
                                        )
                                      }
                                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                                    />
                                    <select
                                      value={stmt.isCorrectTrue ? 'T' : 'F'}
                                      onChange={(e) =>
                                        setEditDraft((prev) =>
                                          prev
                                            ? {
                                                ...prev,
                                                statements: prev.statements.map((st, i) =>
                                                  i === sIdx ? { ...st, isCorrectTrue: e.target.value === 'T' } : st,
                                                ),
                                              }
                                            : prev,
                                        )
                                      }
                                      aria-label={`Đáp án ý ${stmt.label}`}
                                      className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                                    >
                                      <option value="T">Đúng</option>
                                      <option value="F">Sai</option>
                                    </select>
                                  </div>
                                ))}
                              </div>
                            ) : editDraft.type === 'SHORT_ANSWER_NUMBER' ? (
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <div>
                                  <label className="block text-xs font-semibold mb-1">Đáp án số</label>
                                  <input
                                    type="number"
                                    step="any"
                                    value={editDraft.numericConfig.correctAnswer}
                                    onChange={(e) =>
                                      setEditDraft((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              numericConfig: {
                                                ...prev.numericConfig,
                                                correctAnswer: Number(e.target.value),
                                              },
                                            }
                                          : prev,
                                      )
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-semibold mb-1">Định dạng</label>
                                  <select
                                    value={editDraft.numericConfig.answerFormat}
                                    onChange={(e) =>
                                      setEditDraft((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              numericConfig: {
                                                ...prev.numericConfig,
                                                answerFormat: e.target.value as 'INTEGER' | 'DECIMAL' | 'FRACTION',
                                              },
                                            }
                                          : prev,
                                      )
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                                  >
                                    <option value="INTEGER">Số nguyên</option>
                                    <option value="DECIMAL">Thập phân</option>
                                    <option value="FRACTION">Phân số</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-xs font-semibold mb-1">Đơn vị</label>
                                  <input
                                    type="text"
                                    value={editDraft.numericConfig.unit ?? ''}
                                    onChange={(e) =>
                                      setEditDraft((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              numericConfig: {
                                                ...prev.numericConfig,
                                                unit: e.target.value || null,
                                              },
                                            }
                                          : prev,
                                      )
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                                  />
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <span className="block text-xs font-semibold">Các phương án (chọn đáp án đúng)</span>
                                {editDraft.options.map((opt, oIdx) => (
                                  <div key={oIdx} className="flex items-center gap-2">
                                    <input
                                      type={editDraft.type === 'MULTI_CHOICE' ? 'checkbox' : 'radio'}
                                      name={`edit-correct-${q.id}`}
                                      checked={opt.isCorrect}
                                      onChange={() => {
                                        setEditDraft((prev) => {
                                          if (!prev) return prev;
                                          if (prev.type === 'MULTI_CHOICE') {
                                            return {
                                              ...prev,
                                              options: prev.options.map((o, i) =>
                                                i === oIdx ? { ...o, isCorrect: !o.isCorrect } : o,
                                              ),
                                            };
                                          }
                                          return {
                                            ...prev,
                                            options: prev.options.map((o, i) => ({
                                              ...o,
                                              isCorrect: i === oIdx,
                                            })),
                                          };
                                        });
                                      }}
                                      aria-label={`Đáp án ${oIdx + 1} đúng`}
                                      className="w-4 h-4 accent-emerald-600 shrink-0"
                                    />
                                    <input
                                      type="text"
                                      value={opt.content}
                                      onChange={(e) =>
                                        setEditDraft((prev) =>
                                          prev
                                            ? {
                                                ...prev,
                                                options: prev.options.map((o, i) =>
                                                  i === oIdx ? { ...o, content: e.target.value } : o,
                                                ),
                                              }
                                            : prev,
                                        )
                                      }
                                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                                    />
                                  </div>
                                ))}
                              </div>
                            )}

                            <div>
                              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                                <label className="block text-xs font-semibold">Giải thích đáp án</label>
                                <button
                                  type="button"
                                  disabled={explainingId === q.id}
                                  onClick={() => handleExplain(q.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[11px] font-semibold hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-50"
                                >
                                  {explainingId === q.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                                  )}
                                  <span>{explainingId === q.id ? 'Đang giải thích...' : 'AI giải thích chi tiết'}</span>
                                </button>
                              </div>
                              <textarea
                                rows={3}
                                value={editDraft.explanation}
                                onChange={(e) =>
                                  setEditDraft((prev) => (prev ? { ...prev, explanation: e.target.value } : prev))
                                }
                                placeholder="Giải thích cụ thể lý do đáp án đúng..."
                                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                              />
                            </div>

                            <div className="p-3 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-900/70 space-y-2">
                              <label className="font-semibold text-xs text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5">
                                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Nhóm / Bài / Phần của câu hỏi (để trống nếu không thuộc nhóm)</span>
                              </label>
                              <input
                                type="text"
                                value={editDraft.groupTitle}
                                onChange={(e) =>
                                  setEditDraft((prev) => (prev ? { ...prev, groupTitle: e.target.value } : prev))
                                }
                                placeholder="VD: BÀI 1: ĐỐI TƯỢNG, NHIỆM VỤ, PHƯƠNG PHÁP NGHIÊN CỨU MÔN HỌC"
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                              />
                              <textarea
                                rows={2}
                                value={editDraft.groupContext}
                                onChange={(e) =>
                                  setEditDraft((prev) => (prev ? { ...prev, groupContext: e.target.value } : prev))
                                }
                                placeholder="Đoạn văn / ngữ liệu chung (nếu là nhóm câu hỏi đọc hiểu)..."
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                              />
                            </div>

                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="font-semibold text-xs text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                  <ImageIcon className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                                  <span>Hình ảnh minh họa câu hỏi</span>
                                </label>
                                {editDraft.imageUrl && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditDraft((prev) => (prev ? { ...prev, imageUrl: '' } : prev))
                                    }
                                    className="text-[11px] font-medium text-red-600 dark:text-red-400 hover:underline"
                                  >
                                    Gỡ ảnh
                                  </button>
                                )}
                              </div>
                              {editDraft.imageUrl && (
                                <img
                                  src={editDraft.imageUrl}
                                  alt="Xem trước hình ảnh câu hỏi"
                                  className="max-h-48 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 object-contain p-1"
                                />
                              )}
                              <input
                                type="text"
                                value={editDraft.imageUrl}
                                onChange={(e) =>
                                  setEditDraft((prev) => (prev ? { ...prev, imageUrl: e.target.value } : prev))
                                }
                                placeholder="Chọn ảnh trích xuất bên dưới hoặc dán đường dẫn /uploads/..."
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                              />
                              {(batchDetail?.config?.extractedImages?.length ?? 0) > 0 && (
                                <div className="space-y-1">
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Chọn nhanh từ ảnh đã trích xuất trong tệp:
                                  </p>
                                  <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
                                    {batchDetail!.config!.extractedImages!.map((img) => {
                                      const active = editDraft.imageUrl === img.url;
                                      return (
                                        <button
                                          key={img.id}
                                          type="button"
                                          onClick={() =>
                                            setEditDraft((prev) =>
                                              prev ? { ...prev, imageUrl: active ? '' : img.url } : prev,
                                            )
                                          }
                                          className={`flex flex-col items-center gap-0.5 p-1 rounded-lg border text-[10px] transition-colors ${
                                            active
                                              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                                              : 'border-slate-200 dark:border-slate-700 hover:border-blue-400'
                                          }`}
                                          title={img.label}
                                        >
                                          <img
                                            src={img.url}
                                            alt={img.label}
                                            className="w-12 h-10 object-contain rounded bg-white"
                                          />
                                          <span className="font-mono text-slate-600 dark:text-slate-300">
                                            {img.label}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingEditId === q.id}
                                onClick={() => handleSaveInlineEdit(q.id)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{savingEditId === q.id ? 'Đang lưu...' : 'Lưu chỉnh sửa'}</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="text-sm sm:text-base font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                              <MathText text={q.content} />
                            </div>
                            {q.imageUrl && (
                              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 inline-block max-w-full">
                                <img
                                  src={q.imageUrl}
                                  alt={`Hình minh họa câu ${idx + 1}`}
                                  loading="lazy"
                                  className="max-h-72 w-auto max-w-full object-contain rounded"
                                />
                              </div>
                            )}

                            {q.type === 'TRUE_FALSE_GROUP' && q.statements && q.statements.length > 0 ? (
                              <div className="space-y-1.5 text-xs sm:text-sm">
                                {q.statements.map((stmt, sIdx) => (
                                  <div
                                    key={sIdx}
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
                            ) : q.type === 'SHORT_ANSWER_NUMBER' && q.numericConfig ? (
                              <div className="inline-flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
                                <span>Đáp án số:</span>
                                <strong className="font-mono">{q.numericConfig.correctAnswer}</strong>
                                {q.numericConfig.unit && <span>{q.numericConfig.unit}</span>}
                              </div>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm">
                                {q.options.map((opt, oIdx) => (
                                  <div
                                    key={oIdx}
                                    className={`px-3 py-2 rounded-lg border ${
                                      opt.isCorrect
                                        ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 font-medium'
                                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    <span className="font-mono font-semibold mr-1.5">
                                      {String.fromCharCode(65 + oIdx)}.
                                    </span>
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
                                  <span className="italic text-slate-400">Chưa có giải thích chi tiết.</span>
                                )}
                              </div>
                              <button
                                type="button"
                                disabled={explainingId === q.id}
                                onClick={() => handleExplain(q.id)}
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
                          </>
                        )}
                        </article>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Source Excerpt Modal */}
      {sourceModalQuestion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setSourceModalQuestion(null)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="source-modal-title"
            className="relative z-10 w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <h3 id="source-modal-title" className="text-base font-bold">
                Đối chiếu trích đoạn nguồn trong tài liệu
              </h3>
              <button
                type="button"
                onClick={() => setSourceModalQuestion(null)}
                aria-label="Đóng cửa sổ trích đoạn"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-sm">
              {sourceModalQuestion.imageUrl && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 inline-block max-w-full">
                  <img
                    src={sourceModalQuestion.imageUrl}
                    alt="Hình ảnh đính kèm câu hỏi"
                    className="max-h-56 w-auto max-w-full object-contain rounded"
                  />
                </div>
              )}

              {sourceModalQuestion.sourceExcerpt && (
                <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-1">
                  <p className="text-xs font-bold text-amber-900 dark:text-amber-300">
                    Trích đoạn nguồn trực tiếp:
                  </p>
                  <p className="text-xs sm:text-sm text-amber-950 dark:text-amber-100 leading-relaxed">
                    “{stripImageMarkers(sourceModalQuestion.sourceExcerpt)}”
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  Ngữ cảnh đoạn văn bản gốc:
                </p>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                  {renderHighlightedSource(
                    sourceModalQuestion.chunkText || batchDetail?.extractedText || '',
                    sourceModalQuestion.sourceExcerpt,
                  )}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setSourceModalQuestion(null)}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold hover:bg-slate-800"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
