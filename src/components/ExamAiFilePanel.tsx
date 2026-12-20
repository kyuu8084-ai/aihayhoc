import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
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
import { MathText } from './MathText';
import { formatDifficulty, formatQuestionType } from './Labels';
import { useAuthStore } from '../stores/authStore';
import { splitSourceHighlight, stripImageMarkers } from '../utils/aiQuestionUtils';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const PRESET_COUNTS = [10, 20, 30, 50, 100, 200, 300, 500];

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
}

export interface ExtractedQuestionGroup {
  title: string;
  context: string | null;
  questionIds: number[];
}

export interface SaveAiBatchResult {
  questionIds: number[];
  groups: ExtractedQuestionGroup[];
}

export interface ExamAiFilePanelHandle {
  isProcessing: () => boolean;
  getSelectedCount: () => number;
  /**
   * Saves any unsaved checked AI questions into the question bank and returns
   * the corresponding bank question IDs plus any grouped-question metadata.
   */
  ensureSavedQuestionIds: () => Promise<SaveAiBatchResult>;
}

interface ExamAiFilePanelProps {
  subjectId: number;
  subjectName: string;
  onSavedToBank: (questionIdsInBank: number[], extractedGroups?: ExtractedQuestionGroup[]) => void;
  onSelectedCountChange?: (count: number) => void;
}

function stageLabel(stage: BatchDetail['progressStage']): string {
  switch (stage) {
    case 'EXTRACTING':
      return 'Đang trích xuất nội dung...';
    case 'ANALYZING':
      return 'Đang phân tích cấu trúc tài liệu...';
    case 'GENERATING':
      return 'Đang tạo câu hỏi bằng AI...';
    case 'DONE':
      return 'Hoàn tất tạo câu hỏi';
    case 'FAILED':
      return 'Quá trình xử lý thất bại';
  }
}

export const ExamAiFilePanel = forwardRef<ExamAiFilePanelHandle, ExamAiFilePanelProps>(
  function ExamAiFilePanel({ subjectId, subjectName, onSavedToBank, onSelectedCountChange }, ref) {
    const { apiFetch } = useAuthStore();

    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [dragActive, setDragActive] = useState(false);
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

    const [submitting, setSubmitting] = useState(false);
    const [activeBatchId, setActiveBatchId] = useState<number | null>(null);
    const [batchDetail, setBatchDetail] = useState<BatchDetail | null>(null);
    const [questions, setQuestions] = useState<GeneratedQuestionItem[]>([]);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
    const knownQuestionIdsRef = useRef<Set<number>>(new Set());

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
    const [noticeMsg, setNoticeMsg] = useState('');

    useEffect(() => {
      onSelectedCountChange?.(selectedIds.size);
    }, [selectedIds.size, onSelectedCountChange]);

    useEffect(() => {
      if (!sourceModalQuestion) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setSourceModalQuestion(null);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [sourceModalQuestion]);

    const fetchBatchDetail = useCallback(
      async (batchId: number, resetSelection = false) => {
        try {
          const res = await apiFetch(`/api/questions/generate-batches/${batchId}`);
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Không thể tải dữ liệu phiên.');
          setBatchDetail(data.batch);
          const list: GeneratedQuestionItem[] = data.questions ?? [];
          setQuestions(list);

          if (resetSelection) {
            knownQuestionIdsRef.current = new Set(list.map((q) => q.id));
            setSelectedIds(new Set(list.map((q) => q.id)));
          } else {
            const newlyAddedIds: number[] = [];
            for (const q of list) {
              if (!knownQuestionIdsRef.current.has(q.id)) {
                knownQuestionIdsRef.current.add(q.id);
                newlyAddedIds.push(q.id);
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
          setError(err instanceof Error ? err.message : 'Không thể tải tiến trình tạo câu hỏi.');
        }
      },
      [apiFetch],
    );

    useEffect(() => {
      if (!activeBatchId || batchDetail?.status !== 'PROCESSING') return;
      const timer = window.setInterval(() => {
        void fetchBatchDetail(activeBatchId, false);
      }, 1200);
      return () => window.clearInterval(timer);
    }, [activeBatchId, batchDetail?.status, fetchBatchDetail]);

    const validateAndSelectFile = (file: File | null | undefined) => {
      setError('');
      setNoticeMsg('');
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
      e.target.value = '';
    };

    const handleDrop = (e: DragEvent<HTMLLabelElement>) => {
      e.preventDefault();
      setDragActive(false);
      validateAndSelectFile(e.dataTransfer.files?.[0]);
    };

    const handleExtractPreview = async () => {
      if (!selectedFile) {
        setError('Vui lòng chọn tệp .docx hoặc .pdf trước khi đọc nội dung.');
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
        if (!res.ok) throw new Error(data.error || 'Không thể đọc nội dung tệp.');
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

    const handleStartGenerate = async () => {
      setError('');
      setNoticeMsg('');
      if (!selectedFile) {
        setError('Vui lòng tải lên tệp Word (.docx) hoặc PDF (.pdf).');
        return;
      }
      if (scopeMode === 'EXCERPT' && customExcerpt.trim().length < 40) {
        setError('Vui lòng nhập đoạn nội dung tối thiểu 40 ký tự.');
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

    const ensureSavedQuestionIds = useCallback(async (): Promise<SaveAiBatchResult> => {
      if (!activeBatchId) return { questionIds: [], groups: [] };
      const chosenIds = questions.filter((q) => selectedIds.has(q.id)).map((q) => q.id);
      if (chosenIds.length === 0) return { questionIds: [], groups: [] };

      const res = await apiFetch(`/api/questions/generate-batches/${activeBatchId}/save`, {
        method: 'POST',
        body: JSON.stringify({ questionIds: chosenIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu câu hỏi AI vào ngân hàng.');

      const bankIds: number[] = Array.isArray(data.questionIdsInBank) ? data.questionIdsInBank : [];
      const extractedGroups: ExtractedQuestionGroup[] = Array.isArray(data.groups) ? data.groups : [];
      await fetchBatchDetail(activeBatchId, false);
      onSavedToBank(bankIds, extractedGroups);
      return { questionIds: bankIds, groups: extractedGroups };
    }, [activeBatchId, questions, selectedIds, apiFetch, fetchBatchDetail, onSavedToBank]);

    useImperativeHandle(
      ref,
      () => ({
        isProcessing: () => batchDetail?.status === 'PROCESSING',
        getSelectedCount: () => questions.filter((q) => selectedIds.has(q.id)).length,
        ensureSavedQuestionIds,
      }),
      [batchDetail?.status, questions, selectedIds, ensureSavedQuestionIds],
    );

    const handleSaveToBankAndAttach = async () => {
      setError('');
      setNoticeMsg('');
      setSavingBatch(true);
      try {
        const result = await ensureSavedQuestionIds();
        const grpSuffix =
          result.groups.length > 0
            ? ` (tự động nhận diện ${result.groups.length} nhóm câu hỏi chung ngữ liệu)`
            : '';
        setNoticeMsg(`Đã lưu và gắn ${result.questionIds.length} câu hỏi vào đề thi${grpSuffix}.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Lỗi lưu câu hỏi.');
      } finally {
        setSavingBatch(false);
      }
    };

    const handleRetryBatch = async () => {
      if (!batchDetail) return;
      setError('');
      setNoticeMsg('');
      setRetryingBatch(true);
      try {
        const res = await apiFetch(`/api/questions/generate-batches/${batchDetail.id}/retry`, {
          method: 'POST',
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể tiếp tục xử lý phiên này.');
        if (data.resumeCount === 0) {
          setNoticeMsg(data.message || 'Tất cả các phần của tài liệu đã được xử lý xong.');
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

    const toggleSelectQuestion = (id: number) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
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
        options:
          q.options.length > 0
            ? q.options.map((o) => ({ ...o }))
            : [{ content: '', isCorrect: true }, { content: '', isCorrect: false }],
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
        const res = await apiFetch(`/api/questions/generated/${questionId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            content: editDraft.content,
            type: editDraft.type,
            difficulty: editDraft.difficulty,
            options:
              editDraft.type === 'TRUE_FALSE_GROUP' || editDraft.type === 'SHORT_ANSWER_NUMBER'
                ? []
                : editDraft.options,
            statements:
              editDraft.type === 'TRUE_FALSE_GROUP' ? editDraft.statements : null,
            numericConfig:
              editDraft.type === 'SHORT_ANSWER_NUMBER' ? editDraft.numericConfig : null,
            explanation: editDraft.explanation || null,
            groupTitle: editDraft.groupTitle.trim() || null,
            groupContext: editDraft.groupContext.trim() || null,
            imageUrl: editDraft.imageUrl.trim() || null,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể lưu chỉnh sửa.');
        setQuestions((prev) => prev.map((q) => (q.id === questionId ? data.question : q)));
        setEditingId(null);
        setEditDraft(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Lỗi cập nhật câu hỏi.');
      } finally {
        setSavingEditId(null);
      }
    };

    const handleRegenerateSingle = async (questionId: number) => {
      setError('');
      setRegeneratingId(questionId);
      try {
        const res = await apiFetch(`/api/questions/generated/${questionId}/regenerate`, {
          method: 'POST',
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể tạo lại câu hỏi.');
        setQuestions((prev) => prev.map((q) => (q.id === questionId ? data.question : q)));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Lỗi tạo lại câu hỏi.');
      } finally {
        setRegeneratingId(null);
      }
    };

    const handleExplainSingle = async (questionId: number) => {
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

    const handleDeleteSingle = async (questionId: number) => {
      setError('');
      try {
        const res = await apiFetch(`/api/questions/generated/${questionId}`, { method: 'DELETE' });
        if (!res.ok) {
          const d = await res.json();
          throw new Error(d.error || 'Không thể xóa câu hỏi.');
        }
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

    const progressPercent = useMemo(() => {
      if (!batchDetail) return 0;
      if (batchDetail.status === 'DONE') return 100;
      if (batchDetail.progressStage === 'EXTRACTING') return 15;
      if (batchDetail.progressStage === 'ANALYZING') return 30;
      const chunkMatch = batchDetail.progressMessage?.match(/phần\s+(\d+)\/(\d+)/i);
      if (chunkMatch) {
        const cur = Number(chunkMatch[1]);
        const total = Math.max(1, Number(chunkMatch[2]));
        return Math.min(95, 35 + Math.round((cur / total) * 58));
      }
      if (batchDetail.targetCount > 0) {
        return Math.min(95, 35 + Math.round((questions.length / Math.max(1, batchDetail.targetCount)) * 55));
      }
      return 55;
    }, [batchDetail, questions.length]);

    const selectedQuestions = useMemo(
      () => questions.filter((q) => selectedIds.has(q.id)),
      [questions, selectedIds],
    );
    const unsavedSelectedCount = useMemo(
      () => selectedQuestions.filter((q) => !q.savedQuestionId).length,
      [selectedQuestions],
    );
    const detectedGroupsSummary = useMemo(() => {
      const groupKeys = new Map<string, number>();
      let groupedQuestions = 0;
      for (const q of questions) {
        const t = (q.groupTitle ?? '').trim();
        const c = (q.groupContext ?? '').trim();
        if (!t && !c) continue;
        groupedQuestions += 1;
        const key = `${t.toLowerCase()}::${c.toLowerCase()}`;
        groupKeys.set(key, (groupKeys.get(key) ?? 0) + 1);
      }
      return { groupCount: groupKeys.size, groupedQuestions };
    }, [questions]);

    const isCustomCount = generationMode === 'FIXED_COUNT' && !PRESET_COUNTS.includes(count);

    return (
      <div className="space-y-4">
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Môn học áp dụng: <strong className="text-slate-900 dark:text-white">{subjectName || 'Đã chọn'}</strong>{' '}
              (đồng bộ theo cấu hình đề thi bên trái)
            </p>
            <span className="text-[11px] font-mono text-slate-500">Hỗ trợ .docx, .pdf (tối đa 10MB)</span>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {noticeMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{noticeMsg}</span>
            </div>
          )}

          {/* Upload Dropzone */}
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center gap-1.5 p-5 rounded-xl border border-dashed cursor-pointer transition-colors text-center ${
              dragActive
                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
            }`}
          >
            <Upload className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            {selectedFile ? (
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-slate-900 dark:text-white break-all">{selectedFile.name}</p>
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
                  Kéo thả hoặc chọn tệp bài giảng / đề ôn (.docx, .pdf)
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  AI sẽ trích xuất toàn bộ câu hỏi và cho phép chọn trực tiếp vào đề thi
                </p>
              </div>
            )}
            <input
              type="file"
              accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={handleFileInputChange}
              className="sr-only"
              aria-label="Tải lên tệp Word hoặc PDF để tạo đề thi"
            />
          </label>

          {/* Compact Configuration */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="exam-ai-count" className="block text-xs font-semibold mb-1">
                Số lượng câu
              </label>
              <select
                id="exam-ai-count"
                value={generationMode === 'AUTO_ALL' ? 'ALL' : isCustomCount ? 'custom' : String(count)}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'ALL') {
                    setGenerationMode('AUTO_ALL');
                  } else {
                    setGenerationMode('FIXED_COUNT');
                    if (val !== 'custom') setCount(Number(val));
                  }
                }}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="ALL">Hết theo file</option>
                {PRESET_COUNTS.map((n) => (
                  <option key={n} value={String(n)}>
                    {n} câu
                  </option>
                ))}
                <option value="custom">Tùy chỉnh...</option>
              </select>
            </div>

            <div>
              <label htmlFor="exam-ai-type" className="block text-xs font-semibold mb-1">
                Loại câu hỏi
              </label>
              <select
                id="exam-ai-type"
                value={questionType}
                onChange={(e) => setQuestionType(e.target.value as typeof questionType)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="SINGLE_CHOICE">1 đáp án đúng</option>
                <option value="MULTI_CHOICE">Nhiều đáp án đúng</option>
                <option value="TRUE_FALSE_GROUP">Đúng / Sai nhiều ý (a-d)</option>
                <option value="SHORT_ANSWER_NUMBER">Trả lời ngắn (Số)</option>
                <option value="TRUE_FALSE">Đúng / Sai (1 ý)</option>
                <option value="MIXED">Hỗn hợp (2025)</option>
              </select>
            </div>

            <div>
              <label htmlFor="exam-ai-diff" className="block text-xs font-semibold mb-1">
                Mức độ khó
              </label>
              <select
                id="exam-ai-diff"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="MIXED">Hỗn hợp</option>
                <option value="EASY">Dễ</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HARD">Khó</option>
              </select>
            </div>

            <div>
              <label htmlFor="exam-ai-chapter" className="block text-xs font-semibold mb-1">
                Chương / Chủ đề
              </label>
              <input
                id="exam-ai-chapter"
                type="text"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="Tùy chọn"
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
          </div>

          {generationMode === 'FIXED_COUNT' && isCustomCount && (
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="exam-ai-count-input" className="font-semibold">
                Nhập số câu muốn tạo (1–500):
              </label>
              <input
                id="exam-ai-count-input"
                type="number"
                min={1}
                max={500}
                value={count}
                onChange={(e) => setCount(Math.min(500, Math.max(1, Number(e.target.value) || 1)))}
                className="w-24 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
            </div>
          )}

          {/* Scope Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 mr-1">Phạm vi:</span>
              {(
                [
                  { id: 'FULL', label: 'Toàn bộ tệp' },
                  { id: 'PAGES', label: 'Theo trang PDF' },
                  { id: 'EXCERPT', label: 'Đoạn cụ thể' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScopeMode(tab.id)}
                  className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                    scopeMode === tab.id
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleStartGenerate}
              disabled={submitting || batchDetail?.status === 'PROCESSING' || !selectedFile}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold disabled:opacity-50"
            >
              {submitting || batchDetail?.status === 'PROCESSING' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Đang xử lý...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>Tải lên &amp; tạo câu hỏi bằng AI</span>
                </>
              )}
            </button>
          </div>

          {scopeMode === 'PAGES' && (
            <div className="pt-1">
              <input
                type="text"
                value={pageRange}
                onChange={(e) => setPageRange(e.target.value)}
                placeholder="Nhập trang PDF (VD: 1-4, 7)"
                aria-label="Phạm vi trang PDF"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
              />
            </div>
          )}

          {scopeMode === 'EXCERPT' && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-600 dark:text-slate-400">
                  Dán đoạn văn bản hoặc đọc trước từ tệp:
                </span>
                <button
                  type="button"
                  onClick={handleExtractPreview}
                  disabled={!selectedFile || extractingPreview}
                  className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline disabled:opacity-50"
                >
                  {extractingPreview ? 'Đang đọc tệp...' : 'Đọc nội dung từ tệp'}
                </button>
              </div>
              {previewFullText && (
                <p className="text-[11px] text-slate-500">
                  Đã trích {previewFullText.length.toLocaleString('vi-VN')} ký tự — chỉnh sửa đoạn muốn dùng bên dưới:
                </p>
              )}
              <textarea
                rows={3}
                value={customExcerpt}
                onChange={(e) => setCustomExcerpt(e.target.value)}
                placeholder="Dán đoạn kiến thức muốn tạo câu hỏi (tối thiểu 40 ký tự)..."
                aria-label="Đoạn nội dung nguồn để tạo câu hỏi"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
          )}
        </div>

        {/* Batch Status & Results */}
        {batchDetail && (
          <div className="space-y-3">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{batchDetail.originalFileName}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {batchDetail.targetCount > 0
                      ? `Mục tiêu: ${batchDetail.targetCount} câu`
                      : 'Chế độ: Hết theo nội dung file'}
                  </p>
                </div>
                <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200">
                  {questions.length} câu đã tạo
                </span>
              </div>

              {batchDetail.status === 'PROCESSING' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-blue-700 dark:text-blue-400">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>{batchDetail.progressMessage || stageLabel(batchDetail.progressStage)}</span>
                    </span>
                    <span className="font-mono">{progressPercent}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-blue-700 transition-all duration-300"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {batchDetail.status === 'FAILED' && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p>{batchDetail.errorMessage || 'Không thể xử lý tài liệu này.'}</p>
                    {questions.length > 0 && (
                      <p className="text-red-800/80 dark:text-red-200/80">
                        Đã giữ lại {questions.length} câu hỏi tạo trước đó.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleRetryBatch}
                    disabled={retryingBatch}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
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
                (batchDetail.config?.failedChunkIndices?.length ?? 0) > 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0">
                      {batchDetail.progressMessage ||
                        `Còn ${batchDetail.config?.failedChunkIndices?.length ?? 0} phần chưa hoàn tất do AI tạm thời quá tải.`}
                    </span>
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
                  </div>
                )}

              {batchDetail.status === 'DONE' && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set(questions.map((q) => q.id)))}
                      className="font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Chọn tất cả ({questions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="font-medium text-slate-500 hover:underline"
                    >
                      Bỏ chọn
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveToBankAndAttach}
                    disabled={savingBatch || selectedQuestions.length === 0 || unsavedSelectedCount === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {savingBatch
                        ? 'Đang lưu...'
                        : unsavedSelectedCount === 0 && selectedQuestions.length > 0
                          ? `Đã lưu vào ngân hàng (${selectedQuestions.length})`
                          : `Lưu vào ngân hàng & thêm vào đề (${unsavedSelectedCount})`}
                    </span>
                  </button>
                </div>
              )}

              {questions.length > 0 && detectedGroupsSummary.groupCount > 0 && (
                <div className="px-3 py-2 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 text-xs text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Đã phát hiện <strong className="font-mono">{detectedGroupsSummary.groupCount}</strong> nhóm câu hỏi (
                    <strong className="font-mono">{detectedGroupsSummary.groupedQuestions}</strong> câu chung ngữ liệu) từ tệp. Khi lưu vào đề, các câu cùng nhóm sẽ tự động được gom cụm và giữ nguyên thứ tự khi trộn đề.
                  </span>
                </div>
              )}

              {questions.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Các câu hỏi được tick chọn bên dưới ({selectedQuestions.length} câu) sẽ tự động được lưu và đưa vào đề thi khi bạn bấm <strong>Tạo &amp; Giao đề thi</strong>.
                </p>
              )}
            </div>

            {questions.length > 0 && (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {questions.map((q, idx) => {
                  const isChecked = selectedIds.has(q.id);
                  const isEditing = editingId === q.id && editDraft !== null;
                  const isRegen = regeneratingId === q.id;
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
                    <div key={q.id} className="space-y-1.5">
                      {showGroupBanner && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-900 space-y-1">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-800 dark:text-indigo-200">
                            <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{qGroupTitle || 'Nhóm câu hỏi chung ngữ liệu'}</span>
                          </div>
                          {qGroupContext && (
                            <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed max-h-28 overflow-y-auto whitespace-pre-wrap">
                              <MathText text={qGroupContext} />
                            </div>
                          )}
                        </div>
                      )}
                      <article
                        className={`p-4 rounded-xl border transition-colors ${
                          hasGroup ? 'ml-2 border-l-4 border-l-indigo-500 ' : ''
                        }${
                          isChecked
                            ? 'bg-white dark:bg-slate-900 border-blue-500/60'
                            : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-85'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                          <label className="inline-flex flex-wrap items-center gap-2 cursor-pointer text-xs">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelectQuestion(q.id)}
                              className="w-4 h-4 accent-blue-700"
                              aria-label={`Chọn câu hỏi AI #${idx + 1} vào đề`}
                            />
                            <span className="font-bold text-slate-900 dark:text-white">Câu {idx + 1}</span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-600 dark:text-slate-300">{formatQuestionType(q.type)}</span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-600 dark:text-slate-300">{formatDifficulty(q.difficulty)}</span>
                            {hasGroup && (
                              <>
                                <span className="text-slate-400">·</span>
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold text-[11px]">
                                  <Layers className="w-3 h-3" aria-hidden="true" />
                                  <span className="max-w-[160px] truncate">{qGroupTitle || 'Câu hỏi nhóm'}</span>
                                </span>
                              </>
                            )}
                            {q.savedQuestionId && (
                              <>
                                <span className="text-slate-400">·</span>
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                  Đã lưu #{q.savedQuestionId}
                                </span>
                              </>
                            )}
                          </label>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSourceModalQuestion(q)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <BookOpen className="w-3 h-3" aria-hidden="true" />
                            <span>Xem đoạn gốc</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRegenerateSingle(q.id)}
                            disabled={isRegen || Boolean(q.savedQuestionId)}
                            aria-label={`Tạo lại câu AI ${idx + 1}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                          >
                            <RefreshCw className={`w-3 h-3 ${isRegen ? 'animate-spin' : ''}`} aria-hidden="true" />
                            <span>Tạo lại</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => (isEditing ? setEditingId(null) : startEditing(q))}
                            disabled={Boolean(q.savedQuestionId)}
                            aria-label={`Sửa câu AI ${idx + 1}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                          >
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                            <span>Sửa</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteSingle(q.id)}
                            aria-label={`Xóa câu AI ${idx + 1}`}
                            className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditing && editDraft ? (
                        <div className="pt-3 space-y-2.5 text-xs">
                          <textarea
                            rows={2}
                            value={editDraft.content}
                            onChange={(e) => setEditDraft({ ...editDraft, content: e.target.value })}
                            aria-label={`Nội dung câu hỏi AI ${idx + 1}`}
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                          />
                          {editDraft.type === 'TRUE_FALSE_GROUP' ? (
                            <div className="space-y-1.5">
                              {editDraft.statements.map((stmt, sIdx) => (
                                <div key={stmt.label} className="flex items-center gap-2">
                                  <span className="font-mono font-bold w-4">{stmt.label})</span>
                                  <input
                                    type="text"
                                    value={stmt.content}
                                    onChange={(e) =>
                                      setEditDraft({
                                        ...editDraft,
                                        statements: editDraft.statements.map((st, i) =>
                                          i === sIdx ? { ...st, content: e.target.value } : st,
                                        ),
                                      })
                                    }
                                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                                  />
                                  <select
                                    value={stmt.isCorrectTrue ? 'T' : 'F'}
                                    onChange={(e) =>
                                      setEditDraft({
                                        ...editDraft,
                                        statements: editDraft.statements.map((st, i) =>
                                          i === sIdx ? { ...st, isCorrectTrue: e.target.value === 'T' } : st,
                                        ),
                                      })
                                    }
                                    className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                                  >
                                    <option value="T">Đúng</option>
                                    <option value="F">Sai</option>
                                  </select>
                                </div>
                              ))}
                            </div>
                          ) : editDraft.type === 'SHORT_ANSWER_NUMBER' ? (
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="number"
                                step="any"
                                value={editDraft.numericConfig.correctAnswer}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    numericConfig: {
                                      ...editDraft.numericConfig,
                                      correctAnswer: Number(e.target.value),
                                    },
                                  })
                                }
                                placeholder="Đáp án số"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                              />
                              <input
                                type="text"
                                value={editDraft.numericConfig.unit ?? ''}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    numericConfig: {
                                      ...editDraft.numericConfig,
                                      unit: e.target.value || null,
                                    },
                                  })
                                }
                                placeholder="Đơn vị (tùy chọn)"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                              />
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              {editDraft.options.map((opt, optIdx) => (
                                <div key={optIdx} className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={opt.isCorrect}
                                    aria-label={`Đáp án đúng ${String.fromCharCode(65 + optIdx)}`}
                                    onChange={(e) => {
                                      const nextOpts = editDraft.options.map((o, i) => {
                                        if (editDraft.type === 'SINGLE_CHOICE' || editDraft.type === 'TRUE_FALSE') {
                                          return { ...o, isCorrect: i === optIdx };
                                        }
                                        return i === optIdx ? { ...o, isCorrect: e.target.checked } : o;
                                      });
                                      setEditDraft({ ...editDraft, options: nextOpts });
                                    }}
                                    className="w-3.5 h-3.5 accent-emerald-600"
                                  />
                                  <input
                                    type="text"
                                    value={opt.content}
                                    onChange={(e) => {
                                      const nextOpts = editDraft.options.map((o, i) =>
                                        i === optIdx ? { ...o, content: e.target.value } : o,
                                      );
                                      setEditDraft({ ...editDraft, options: nextOpts });
                                    }}
                                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <label className="font-semibold text-[11px]">Giải thích đáp án</label>
                              <button
                                type="button"
                                disabled={explainingId === q.id}
                                onClick={() => handleExplainSingle(q.id)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[11px] font-semibold hover:bg-blue-100 disabled:opacity-50"
                              >
                                {explainingId === q.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                                )}
                                <span>{explainingId === q.id ? 'Đang tạo...' : 'AI giải thích'}</span>
                              </button>
                            </div>
                            <textarea
                              rows={2}
                              value={editDraft.explanation}
                              onChange={(e) => setEditDraft({ ...editDraft, explanation: e.target.value })}
                              placeholder="Giải thích cụ thể lý do đáp án đúng..."
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                            />
                          </div>
                          <div className="p-2.5 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-900/70 space-y-1.5">
                            <label className="font-semibold text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center gap-1">
                              <Layers className="w-3 h-3" aria-hidden="true" />
                              <span>Nhóm câu hỏi chung ngữ liệu (để trống nếu là câu đơn)</span>
                            </label>
                            <input
                              type="text"
                              value={editDraft.groupTitle}
                              onChange={(e) => setEditDraft({ ...editDraft, groupTitle: e.target.value })}
                              placeholder="Tên nhóm (VD: Đoạn văn 1 / Dữ kiện câu 1–4)"
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                            />
                            <textarea
                              rows={2}
                              value={editDraft.groupContext}
                              onChange={(e) => setEditDraft({ ...editDraft, groupContext: e.target.value })}
                              placeholder="Đoạn văn / đề bài chung cho các câu trong nhóm..."
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                            />
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="font-semibold text-[11px] text-slate-700 dark:text-slate-200 flex items-center gap-1">
                                <ImageIcon className="w-3 h-3 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                                <span>Hình ảnh minh họa câu hỏi</span>
                              </label>
                              {editDraft.imageUrl && (
                                <button
                                  type="button"
                                  onClick={() => setEditDraft({ ...editDraft, imageUrl: '' })}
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
                                className="max-h-40 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 object-contain p-1"
                              />
                            )}
                            <input
                              type="text"
                              value={editDraft.imageUrl}
                              onChange={(e) => setEditDraft({ ...editDraft, imageUrl: e.target.value })}
                              placeholder="Chọn ảnh trích xuất bên dưới hoặc dán đường dẫn /uploads/..."
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                            />
                            {(batchDetail?.config?.extractedImages?.length ?? 0) > 0 && (
                              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                                {batchDetail!.config!.extractedImages!.map((img) => {
                                  const active = editDraft.imageUrl === img.url;
                                  return (
                                    <button
                                      key={img.id}
                                      type="button"
                                      onClick={() =>
                                        setEditDraft({ ...editDraft, imageUrl: active ? '' : img.url })
                                      }
                                      className={`flex flex-col items-center gap-0.5 p-1 rounded border text-[10px] ${
                                        active
                                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                                          : 'border-slate-200 dark:border-slate-700 hover:border-blue-400'
                                      }`}
                                      title={img.label}
                                    >
                                      <img
                                        src={img.url}
                                        alt={img.label}
                                        className="w-11 h-9 object-contain rounded bg-white"
                                      />
                                      <span className="font-mono text-slate-600 dark:text-slate-300">
                                        {img.label}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditDraft(null);
                              }}
                              className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 font-medium"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              disabled={savingEditId === q.id}
                              onClick={() => handleSaveInlineEdit(q.id)}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-blue-700 text-white font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{savingEditId === q.id ? 'Đang lưu...' : 'Lưu sửa'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="pt-3 space-y-2.5">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            <MathText text={q.content} />
                          </div>
                          {q.imageUrl && (
                            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-1.5 inline-block max-w-full">
                              <img
                                src={q.imageUrl}
                                alt={`Hình minh họa câu ${idx + 1}`}
                                loading="lazy"
                                className="max-h-60 w-auto max-w-full object-contain rounded"
                              />
                            </div>
                          )}

                          {q.type === 'TRUE_FALSE_GROUP' && q.statements && q.statements.length > 0 ? (
                            <div className="space-y-1 text-xs">
                              {q.statements.map((stmt, sIdx) => (
                                <div
                                  key={sIdx}
                                  className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div>
                                      <span className="font-mono font-bold mr-1">{stmt.label})</span>
                                      <MathText text={stmt.content} />
                                    </div>
                                    {stmt.explanation && (
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        <MathText text={stmt.explanation} />
                                      </p>
                                    )}
                                  </div>
                                  <span
                                    className={`shrink-0 px-1.5 py-0.5 rounded font-semibold ${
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
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-500/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200">
                              <span>Đáp án số:</span>
                              <strong className="font-mono">{q.numericConfig.correctAnswer}</strong>
                              {q.numericConfig.unit && <span>{q.numericConfig.unit}</span>}
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {q.options.map((opt, optIdx) => (
                                <div
                                  key={optIdx}
                                  className={`flex items-start gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                                    opt.isCorrect
                                      ? 'border-emerald-500/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 font-medium'
                                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="font-mono font-bold shrink-0">
                                    {String.fromCharCode(65 + optIdx)}.
                                  </span>
                                  <div className="min-w-0">
                                    <MathText text={opt.content} />
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-2 rounded-lg flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 leading-relaxed">
                              <strong>Giải thích:</strong>{' '}
                              {q.explanation ? (
                                <MathText text={q.explanation} />
                              ) : (
                                <span className="italic text-slate-400">Chưa có giải thích.</span>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={explainingId === q.id}
                              onClick={() => handleExplainSingle(q.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[11px] font-semibold hover:bg-blue-100 disabled:opacity-50 shrink-0 whitespace-nowrap"
                            >
                              {explainingId === q.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <Sparkles className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>
                                {explainingId === q.id
                                  ? 'Đang tạo...'
                                  : q.explanation
                                    ? 'AI giải thích lại'
                                    : 'AI giải thích'}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}
                      </article>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Source Excerpt Modal */}
        {sourceModalQuestion && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="exam-source-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60"
            onClick={() => setSourceModalQuestion(null)}
          >
            <div
              className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h2 id="exam-source-modal-title" className="text-sm font-bold flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <span>Trích đoạn nguồn trong tài liệu</span>
                </h2>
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
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                  <p className="font-semibold text-slate-600 dark:text-slate-300">Câu hỏi đang đối chiếu:</p>
                  <MathText text={sourceModalQuestion.content} />
                  {sourceModalQuestion.imageUrl && (
                    <img
                      src={sourceModalQuestion.imageUrl}
                      alt="Hình ảnh đính kèm câu hỏi"
                      className="max-h-48 w-auto max-w-full object-contain rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1"
                    />
                  )}
                </div>

                {(() => {
                  const context = sourceModalQuestion.chunkText || batchDetail?.extractedText || '';
                  const seg = splitSourceHighlight(context, sourceModalQuestion.sourceExcerpt);
                  return (
                    <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-200 bg-slate-50/70 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                      {seg.match ? (
                        <p className="whitespace-pre-wrap">
                          {seg.before}
                          <mark className="bg-amber-200 dark:bg-amber-800/70 text-slate-900 dark:text-amber-100 px-1 rounded">
                            {seg.match}
                          </mark>
                          {seg.after}
                        </p>
                      ) : (
                        <>
                          {sourceModalQuestion.sourceExcerpt && (
                            <p className="mb-3 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200">
                              <strong>Trích đoạn đối chiếu:</strong> {stripImageMarkers(sourceModalQuestion.sourceExcerpt)}
                            </p>
                          )}
                          <p className="whitespace-pre-wrap">{seg.before}</p>
                        </>
                      )}
                    </div>
                  );
                })()}
              </div>
              <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setSourceModalQuestion(null)}
                  className="px-4 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  },
);
