import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Layers,
  Plus,
  Share2,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import {
  ExamAiFilePanel,
  type ExamAiFilePanelHandle,
  type ExtractedQuestionGroup,
} from '../components/ExamAiFilePanel';
import { MathText } from '../components/MathText';
import { formatDifficulty, formatQuestionType } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';
import {
  buildShuffledExamOrder,
  DEFAULT_PRACTICE_CONFIG,
  DEFAULT_PROCTORING_CONFIG,
  DEFAULT_TRUE_FALSE_SCORING_TABLE,
  type ExamAccessMode,
  type ExamMode,
  type PracticeConfig,
  type ProctoringConfig,
  type ShuffleMode,
} from '../utils/examLogic';

interface SubjectItem {
  id: number;
  name: string;
}

interface ClassItem {
  id: number;
  name: string;
  code: string;
}

interface BankQuestion {
  id: number;
  subjectId: number;
  type: string;
  content: string;
  difficulty: string;
  chapter: string | null;
}

interface EssayCriterionForm {
  id: string;
  title: string;
  maxPoints: number;
  description: string;
}

const DEFAULT_RUBRIC: EssayCriterionForm[] = [
  { id: 'c1', title: 'Xác định đúng yêu cầu & phương pháp giải', maxPoints: 3, description: 'Nêu đúng công thức, định hướng hoặc luận điểm chính' },
  { id: 'c2', title: 'Trình bày lập luận & tính toán chi tiết', maxPoints: 5, description: 'Các bước biến đổi logic, chính xác, đầy đủ' },
  { id: 'c3', title: 'Kết luận & trình bày khoa học', maxPoints: 2, description: 'Kết quả cuối cùng đúng đơn vị, chữ viết sạch sẽ' },
];

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function mergeExtractedGroups(
  baseGroups: { title: string; context: string }[],
  baseGroupMap: Record<number, number>,
  extracted: ExtractedQuestionGroup[],
): {
  nextGroups: { title: string; context: string }[];
  nextGroupMap: Record<number, number>;
  addedGroupCount: number;
} {
  const nextGroups = baseGroups.map((g) => ({ ...g }));
  const nextGroupMap: Record<number, number> = { ...baseGroupMap };
  let addedGroupCount = 0;

  for (const grp of extracted) {
    const cleanTitle = (grp.title ?? '').replace(/\s+/g, ' ').trim();
    const cleanContext = (grp.context ?? '').trim();
    if (!cleanTitle && !cleanContext) continue;
    const resolvedTitle = cleanTitle || 'Nhóm câu hỏi chung ngữ liệu';
    const normTitle = resolvedTitle.toLowerCase();

    let targetIdx = nextGroups.findIndex((g) => g.title.trim().toLowerCase() === normTitle);
    if (targetIdx === -1) {
      targetIdx = nextGroups.length;
      nextGroups.push({ title: resolvedTitle, context: cleanContext });
      addedGroupCount += 1;
    } else if (!nextGroups[targetIdx].context.trim() && cleanContext) {
      nextGroups[targetIdx] = { ...nextGroups[targetIdx], context: cleanContext };
    }

    for (const qId of grp.questionIds ?? []) {
      if (Number.isFinite(qId)) {
        nextGroupMap[qId] = targetIdx;
      }
    }
  }

  return { nextGroups, nextGroupMap, addedGroupCount };
}

export function TeacherExamFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { apiFetch } = useAuthStore();
  const aiPanelRef = useRef<ExamAiFilePanelHandle | null>(null);

  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [bankQuestions, setBankQuestions] = useState<BankQuestion[]>([]);
  const [orgInfo, setOrgInfo] = useState<{ id: number; name: string } | null>(null);

  const [examFormat, setExamFormat] = useState<'QUIZ' | 'ESSAY'>('QUIZ');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectId, setSubjectId] = useState<number>(1);
  const [classId, setClassId] = useState<string>('');
  const [targetClassIds, setTargetClassIds] = useState<number[]>([]);
  const [submitForApproval, setSubmitForApproval] = useState(false);
  const [accessMode, setAccessMode] = useState<ExamAccessMode>('PUBLIC');

  const [tfTable, setTfTable] = useState<Record<string, number>>({
    ...DEFAULT_TRUE_FALSE_SCORING_TABLE,
  });
  const [duration, setDuration] = useState<number>(45);
  const [maxAttempts, setMaxAttempts] = useState<number>(1);
  const [examMode, setExamMode] = useState<ExamMode>('EXAM');
  const [practiceConfig, setPracticeConfig] = useState<PracticeConfig>({
    ...DEFAULT_PRACTICE_CONFIG,
  });
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [shuffleMode, setShuffleMode] = useState<ShuffleMode>('FULL');
  const [questionSections, setQuestionSections] = useState<Record<number, string>>({});
  const [questionGroups, setQuestionGroups] = useState<{ title: string; context: string }[]>([]);
  const [questionGroupMap, setQuestionGroupMap] = useState<Record<number, number>>({});

  const [showResultMode, setShowResultMode] = useState<'IMMEDIATE' | 'AFTER_CLOSE' | 'MANUAL'>('IMMEDIATE');
  const [showLeaderboard, setShowLeaderboard] = useState(true);
  const [aiTutorEnabled, setAiTutorEnabled] = useState(true);
  const [gamificationEnabled, setGamificationEnabled] = useState(true);
  const [openAt, setOpenAt] = useState('');
  const [closeAt, setCloseAt] = useState('');

  // Proctoring & Password (Module F)
  const [examPassword, setExamPassword] = useState('');
  const [proctoringEnabled, setProctoringEnabled] = useState(false);
  const [proctoringConfig, setProctoringConfig] = useState<ProctoringConfig>({
    ...DEFAULT_PROCTORING_CONFIG,
  });

  // Essay config (Module G)
  const [essayPrompt, setEssayPrompt] = useState('');
  const [essaySampleAnswer, setEssaySampleAnswer] = useState('');
  const [essayMaxScore, setEssayMaxScore] = useState<number>(10);
  const [essayRubric, setEssayRubric] = useState<EssayCriterionForm[]>(DEFAULT_RUBRIC);

  // Community Library metadata (Module H)
  const [isPublicLibrary, setIsPublicLibrary] = useState(false);
  const [gradeLevel, setGradeLevel] = useState('Lớp 12');
  const [schoolYear, setSchoolYear] = useState('2025-2026');
  const [textbookPublisher, setTextbookPublisher] = useState('Kết nối tri thức');

  const [pickMode, setPickMode] = useState<'MANUAL' | 'AUTO' | 'AI_FILE'>(() =>
    searchParams.get('mode') === 'ai' ? 'AI_FILE' : 'MANUAL',
  );
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [aiSelectedCount, setAiSelectedCount] = useState<number>(0);
  const [autoCount, setAutoCount] = useState<number>(5);
  const [autoDifficulty, setAutoDifficulty] = useState<'ALL' | 'EASY' | 'MEDIUM' | 'HARD'>('ALL');

  const [saving, setSaving] = useState(false);
  const [loadingExam, setLoadingExam] = useState(isEdit);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [shuffleNotice, setShuffleNotice] = useState('');

  // Edit-only metadata
  const [hasPassword, setHasPassword] = useState(false);
  const [clearPassword, setClearPassword] = useState(false);
  const [submissionCount, setSubmissionCount] = useState(0);
  const [examApprovalStatus, setExamApprovalStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const init = async () => {
      if (isEdit) setLoadingExam(true);
      setLoadError('');
      try {
        const requests: Promise<Response | null>[] = [
          apiFetch('/api/subjects'),
          apiFetch('/api/classes'),
          apiFetch('/api/organization/overview').catch(() => null),
        ];
        if (isEdit && id) {
          requests.push(apiFetch(`/api/exams/${id}/edit`));
        }

        const [sRes, cRes, oRes, editRes] = await Promise.all(requests);
        if (!active) return;

        const sData = sRes ? await sRes.json() : {};
        const cData = cRes ? await cRes.json() : {};
        const subs = sData.subjects ?? [];
        setSubjects(subs);
        setClasses(cData.classes ?? []);

        if (oRes && oRes.ok) {
          const oData = await oRes.json();
          if (oData.organization?.id) {
            setOrgInfo({ id: oData.organization.id, name: oData.organization.name });
          }
        }

        if (isEdit && editRes) {
          const editData = await editRes.json();
          if (!editRes.ok) {
            throw new Error(editData.error || 'Không thể tải thông tin đề thi để chỉnh sửa.');
          }
          const ex = editData.exam;
          setExamFormat(ex.examFormat === 'ESSAY' ? 'ESSAY' : 'QUIZ');
          setTitle(ex.title ?? '');
          setDescription(ex.description ?? '');
          setSubjectId(Number(ex.subjectId) || subs[0]?.id || 1);
          setClassId(ex.classId ? String(ex.classId) : '');
          setTargetClassIds(Array.isArray(ex.targetClassIds) ? ex.targetClassIds.map(Number) : []);
          setAccessMode((ex.accessMode as ExamAccessMode) || 'PUBLIC');
          setExamApprovalStatus(ex.approvalStatus ?? null);
          setSubmitForApproval(ex.approvalStatus === 'PENDING_APPROVAL');
          setTfTable(ex.trueFalseScoringTable ?? { ...DEFAULT_TRUE_FALSE_SCORING_TABLE });
          setDuration(Number(ex.duration) || 45);
          setMaxAttempts(Number(ex.maxAttempts) || 1);
          setExamMode((ex.examMode as ExamMode) || 'EXAM');
          setPracticeConfig(ex.practiceConfig ?? { ...DEFAULT_PRACTICE_CONFIG });
          setShuffleQuestions(ex.shuffleQuestions !== false);
          setShuffleOptions(ex.shuffleOptions !== false);
          setShuffleMode((ex.shuffleMode as ShuffleMode) || 'FULL');
          setShowResultMode(ex.showResultMode || 'IMMEDIATE');
          setShowLeaderboard(ex.showLeaderboard !== false);
          setAiTutorEnabled(ex.aiTutorEnabled !== false);
          setGamificationEnabled(ex.gamificationEnabled !== false);
          setOpenAt(toDatetimeLocalValue(ex.openAt));
          setCloseAt(toDatetimeLocalValue(ex.closeAt));
          setHasPassword(Boolean(ex.hasPassword));
          setExamPassword('');
          setClearPassword(false);
          setProctoringEnabled(Boolean(ex.proctoringEnabled));
          setProctoringConfig(ex.proctoringConfig ?? { ...DEFAULT_PROCTORING_CONFIG });
          setEssayPrompt(ex.essayPrompt ?? '');
          setEssaySampleAnswer(ex.essaySampleAnswer ?? '');
          setEssayMaxScore(Number(ex.essayMaxScore) || 10);
          setEssayRubric(
            Array.isArray(ex.essayRubric) && ex.essayRubric.length > 0
              ? ex.essayRubric.map((r: EssayCriterionForm, idx: number) => ({
                  id: r.id || `c${idx + 1}`,
                  title: r.title ?? '',
                  maxPoints: Number(r.maxPoints) || 1,
                  description: r.description ?? '',
                }))
              : DEFAULT_RUBRIC,
          );
          setIsPublicLibrary(Boolean(ex.isPublicLibrary));
          if (ex.gradeLevel) setGradeLevel(ex.gradeLevel);
          if (ex.schoolYear) setSchoolYear(ex.schoolYear);
          if (ex.textbookPublisher) setTextbookPublisher(ex.textbookPublisher);
          setSubmissionCount(Number(ex.submissionCount) || 0);

          setSelectedIds(Array.isArray(editData.questionIds) ? editData.questionIds.map(Number) : []);
          const nextSections: Record<number, string> = {};
          for (const [qIdStr, sec] of Object.entries(editData.questionSections ?? {})) {
            if (typeof sec === 'string' && sec.trim()) {
              nextSections[Number(qIdStr)] = sec;
            }
          }
          setQuestionSections(nextSections);
          setQuestionGroups(
            Array.isArray(editData.questionGroups)
              ? editData.questionGroups.map((g: { title?: string; context?: string | null }) => ({
                  title: g.title ?? '',
                  context: g.context ?? '',
                }))
              : [],
          );
          const nextGroupMap: Record<number, number> = {};
          for (const [qIdStr, gIdx] of Object.entries(editData.questionGroupMap ?? {})) {
            if (typeof gIdx === 'number') {
              nextGroupMap[Number(qIdStr)] = gIdx;
            }
          }
          setQuestionGroupMap(nextGroupMap);
          setPickMode('MANUAL');
        } else if (subs.length > 0) {
          setSubjectId(subs[0].id);
        }
      } catch (err) {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu đề thi.');
        }
      } finally {
        if (active) setLoadingExam(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [apiFetch, id, isEdit]);

  const fetchBankQuestions = useCallback(
    async (targetSubjectId: number, resetSelected: boolean) => {
      try {
        const res = await apiFetch(`/api/questions?subjectId=${targetSubjectId}&limit=500`);
        const d = await res.json();
        setBankQuestions(d.questions ?? []);
        if (resetSelected) setSelectedIds([]);
      } catch {
        // ignore
      }
    },
    [apiFetch],
  );

  useEffect(() => {
    if (!subjectId) return;
    void fetchBankQuestions(subjectId, false);
  }, [fetchBankQuestions, subjectId]);

  const questionGroupsRef = useRef(questionGroups);
  useEffect(() => {
    questionGroupsRef.current = questionGroups;
  }, [questionGroups]);

  const handleSavedAiToBank = useCallback(
    (questionIdsInBank: number[], extractedGroups?: ExtractedQuestionGroup[]) => {
      if (questionIdsInBank.length > 0) {
        setSelectedIds((prev) => Array.from(new Set([...prev, ...questionIdsInBank])));
      }
      if (extractedGroups && extractedGroups.length > 0) {
        const baseGroups = questionGroupsRef.current;
        const { nextGroups, addedGroupCount } = mergeExtractedGroups(
          baseGroups,
          {},
          extractedGroups,
        );
        questionGroupsRef.current = nextGroups;
        setQuestionGroups(nextGroups);
        setQuestionGroupMap((prevMap) => {
          const mergedMap = mergeExtractedGroups(baseGroups, prevMap, extractedGroups);
          return mergedMap.nextGroupMap;
        });
        setShuffleMode((prev) => (prev === 'FULL' ? 'GROUP' : prev));
        if (addedGroupCount > 0 || extractedGroups.length > 0) {
          setShuffleNotice(
            `Đã tự động nhận diện ${extractedGroups.length} nhóm câu hỏi chung ngữ liệu từ tệp và bật chế độ giữ nguyên cụm khi đảo đề.`,
          );
        }
      }
      if (subjectId) {
        void fetchBankQuestions(subjectId, false);
      }
    },
    [fetchBankQuestions, subjectId],
  );

  const toggleSelectQuestion = (qId: number) => {
    setSelectedIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId],
    );
  };

  const toggleTargetClass = (cid: number) => {
    setTargetClassIds((prev) =>
      prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid],
    );
  };

  const addRubricRow = () => {
    setEssayRubric((prev) => [
      ...prev,
      { id: `c${Date.now()}`, title: '', maxPoints: 1, description: '' },
    ]);
  };

  const addQuestionGroup = () => {
    setQuestionGroups((prev) => [
      ...prev,
      { title: `Nhóm câu hỏi #${prev.length + 1}`, context: '' },
    ]);
  };

  const removeQuestionGroup = (removeIdx: number) => {
    setQuestionGroups((prev) => prev.filter((_, idx) => idx !== removeIdx));
    setQuestionGroupMap((prev) => {
      const next: Record<number, number> = {};
      for (const [qIdStr, gIdx] of Object.entries(prev)) {
        if (gIdx === removeIdx) continue;
        next[Number(qIdStr)] = gIdx > removeIdx ? gIdx - 1 : gIdx;
      }
      return next;
    });
  };

  const handleShuffleSelectedQuestions = () => {
    if (selectedIds.length < 2) {
      setShuffleNotice('Cần ít nhất 2 câu hỏi trong đề để đảo thứ tự.');
      return;
    }
    const effectiveMode: ShuffleMode =
      shuffleMode === 'FIXED_VARIANTS'
        ? questionGroups.length > 0
          ? 'GROUP'
          : 'FULL'
        : shuffleMode === 'FULL' && questionGroups.length > 0 && Object.keys(questionGroupMap).length > 0
          ? 'GROUP'
          : shuffleMode;

    const items = selectedIds.map((qId, idx) => ({
      questionId: qId,
      order: idx,
      section: questionSections[qId] ?? null,
      groupId:
        questionGroupMap[qId] !== undefined && questionGroups[questionGroupMap[qId]]
          ? questionGroupMap[qId]
          : null,
    }));

    const shuffled = buildShuffledExamOrder(items, {
      shuffleQuestions: true,
      shuffleMode: effectiveMode,
    });
    setSelectedIds(shuffled);
    const modeDesc =
      effectiveMode === 'GROUP'
        ? 'giữ nguyên cụm câu hỏi nhóm'
        : effectiveMode === 'PARTIAL_BY_SECTION'
          ? 'giữ nguyên từng phần / chuyên đề'
          : 'trộn toàn bộ câu hỏi';
    setShuffleNotice(`Đã đảo thứ tự ${shuffled.length} câu hỏi (${modeDesc}).`);
  };

  const moveSelectedQuestion = (idx: number, delta: -1 | 1) => {
    setSelectedIds((prev) => {
      const targetIdx = idx + delta;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[targetIdx];
      next[targetIdx] = temp;
      return next;
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      let finalQuestionIds = [...selectedIds];
      let effectiveGroups = [...questionGroups];
      let effectiveGroupMap: Record<number, number> = { ...questionGroupMap };
      let effectiveShuffleMode: ShuffleMode = shuffleMode;

      if (examFormat === 'ESSAY') {
        if (!essayPrompt.trim()) {
          throw new Error('Vui lòng nhập nội dung đề bài tự luận.');
        }
      } else if (pickMode !== 'AUTO') {
        if (aiPanelRef.current?.isProcessing()) {
          throw new Error('AI đang xử lý tệp tài liệu. Vui lòng chờ tạo câu hỏi xong trước khi giao đề.');
        }

        const aiCount = aiPanelRef.current?.getSelectedCount() ?? 0;
        if (aiCount > 0 && aiPanelRef.current) {
          const aiResult = await aiPanelRef.current.ensureSavedQuestionIds();
          finalQuestionIds = Array.from(new Set([...finalQuestionIds, ...aiResult.questionIds]));
          if (aiResult.groups.length > 0) {
            const merged = mergeExtractedGroups(effectiveGroups, effectiveGroupMap, aiResult.groups);
            effectiveGroups = merged.nextGroups;
            effectiveGroupMap = merged.nextGroupMap;
            if (effectiveShuffleMode === 'FULL') {
              effectiveShuffleMode = 'GROUP';
            }
          }
        }

        if (finalQuestionIds.length === 0) {
          throw new Error(
            pickMode === 'AI_FILE'
              ? 'Vui lòng tải tệp lên để AI tạo câu hỏi và tick chọn ít nhất 1 câu vào đề thi.'
              : 'Vui lòng chọn ít nhất 1 câu hỏi cho đề thi.',
          );
        }
      }

      const primaryClassNum = classId ? Number(classId) : targetClassIds[0] ?? null;
      const mergedTargets = Array.from(
        new Set([
          ...(primaryClassNum ? [primaryClassNum] : []),
          ...targetClassIds,
        ]),
      );

      const selectedSet = new Set(finalQuestionIds);
      const sectionPayload: Record<string, string> = {};
      for (const [qId, sec] of Object.entries(questionSections)) {
        if (sec.trim() && (pickMode === 'AUTO' || selectedSet.has(Number(qId)))) {
          sectionPayload[qId] = sec.trim();
        }
      }
      const validGroups: { title: string; context: string }[] = [];
      const oldToNewGroupIdx = new Map<number, number>();
      effectiveGroups.forEach((g, oldIdx) => {
        if (g.title.trim().length > 0) {
          oldToNewGroupIdx.set(oldIdx, validGroups.length);
          validGroups.push({ title: g.title.trim(), context: g.context });
        }
      });
      const groupMapPayload: Record<string, number> = {};
      for (const [qId, gIdx] of Object.entries(effectiveGroupMap)) {
        const mappedIdx = oldToNewGroupIdx.get(gIdx);
        if (mappedIdx !== undefined && (pickMode === 'AUTO' || selectedSet.has(Number(qId)))) {
          groupMapPayload[qId] = mappedIdx;
        }
      }

      const payload = {
        title,
        description: description || null,
        subjectId,
        classId: primaryClassNum,
        targetClassIds: mergedTargets.length > 0 ? mergedTargets : null,
        organizationId: orgInfo?.id ?? null,
        ...(isEdit
          ? submitForApproval && examApprovalStatus !== 'PENDING_APPROVAL'
            ? { submitForApproval: true }
            : {}
          : { submitForApproval: Boolean(orgInfo && submitForApproval) }),
        accessMode,
        ...(isEdit
          ? clearPassword
            ? { clearPassword: true }
            : examPassword.trim()
              ? { examPassword: examPassword.trim() }
              : {}
          : { examPassword: examPassword.trim() || null }),
        proctoringEnabled: examFormat === 'QUIZ' ? proctoringEnabled : false,
        proctoringConfig: examFormat === 'QUIZ' && proctoringEnabled ? proctoringConfig : undefined,
        examFormat,
        ...(examFormat === 'ESSAY'
          ? {
              essayPrompt: essayPrompt.trim(),
              essaySampleAnswer: essaySampleAnswer.trim() || null,
              essayMaxScore,
              essayRubric: essayRubric.filter((r) => r.title.trim().length > 0),
            }
          : {}),
        trueFalseScoringTable: tfTable,
        duration,
        maxAttempts,
        examMode: examFormat === 'ESSAY' ? 'EXAM' : examMode,
        practiceConfig,
        shuffleQuestions,
        shuffleOptions,
        shuffleMode: effectiveShuffleMode,
        questionSections: Object.keys(sectionPayload).length > 0 ? sectionPayload : undefined,
        questionGroups: validGroups,
        questionGroupMap: Object.keys(groupMapPayload).length > 0 ? groupMapPayload : undefined,
        showResultMode,
        showLeaderboard,
        aiTutorEnabled,
        gamificationEnabled,
        isPublicLibrary,
        gradeLevel: isPublicLibrary ? gradeLevel : null,
        schoolYear: isPublicLibrary ? schoolYear : null,
        textbookPublisher: isPublicLibrary ? textbookPublisher : null,
        openAt: openAt ? new Date(openAt).toISOString() : null,
        closeAt: closeAt ? new Date(closeAt).toISOString() : null,
        ...(examFormat === 'QUIZ'
          ? pickMode === 'AUTO'
            ? { autoCriteria: { count: autoCount, difficulty: autoDifficulty } }
            : { questionIds: finalQuestionIds }
          : {}),
      };

      const res = await apiFetch(isEdit ? `/api/exams/${id}` : '/api/exams', {
        method: isEdit ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || (isEdit ? 'Không thể cập nhật đề thi.' : 'Không thể tạo đề thi.'));
      }
      navigate(isEdit ? '/teacher/exams' : `/teacher/exams/${data.exam.id}/share`);
    } catch (err) {
      setError(err instanceof Error ? err.message : isEdit ? 'Lỗi cập nhật đề thi.' : 'Lỗi tạo đề thi.');
    } finally {
      setSaving(false);
    }
  };

  if (loadingExam) {
    return (
      <AppShell title="Chỉnh sửa đề thi" breadcrumb="Đề thi / Chỉnh sửa đề">
        <div className="h-96 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </AppShell>
    );
  }

  if (loadError) {
    return (
      <AppShell
        title="Chỉnh sửa đề thi"
        breadcrumb="Đề thi / Chỉnh sửa đề"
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
        <div role="alert" className="p-5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 space-y-2">
          <p>{loadError}</p>
          <Link to="/teacher/exams" className="inline-block font-semibold underline">
            Quay lại danh sách đề thi
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      title={isEdit ? 'Chỉnh sửa đề thi' : 'Tạo đề thi mới'}
      breadcrumb={isEdit ? 'Đề thi / Chỉnh sửa đề' : 'Đề thi / Thiết lập đề'}
      action={
        <div className="flex items-center gap-3">
          {isEdit && id && (
            <Link
              to={`/teacher/exams/${id}/share`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-xs font-semibold"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Chia sẻ link</span>
            </Link>
          )}
          <Link
            to="/teacher/exams"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Quay lại</span>
          </Link>
        </div>
      }
    >
      {isEdit && submissionCount > 0 && (
        <div
          role="status"
          className="mb-5 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span>
            Đề thi này đã có <strong className="font-mono">{submissionCount}</strong> bài nộp. Bạn vẫn có thể cập nhật tên, thời gian đóng đề và cấu hình; nếu thay đổi câu hỏi, hãy lưu ý việc đối chiếu kết quả cũ.
          </span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Exam Configuration */}
        <div className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-bold">Cấu hình đề thi</h2>

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Exam Format Selector: QUIZ vs ESSAY */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold">Định dạng bài thi</span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setExamFormat('QUIZ')}
                className={`py-2 px-3 rounded-md text-xs font-semibold transition-colors ${
                  examFormat === 'QUIZ'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Trắc nghiệm &amp; Tương tác
              </button>
              <button
                type="button"
                onClick={() => setExamFormat('ESSAY')}
                className={`py-2 px-3 rounded-md text-xs font-semibold transition-colors ${
                  examFormat === 'ESSAY'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Tự luận (Scan + AI/Giáo viên chấm)
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="ex-title" className="block text-xs font-semibold mb-1.5">
              Tên đề thi
            </label>
            <input
              id="ex-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={examFormat === 'ESSAY' ? 'VD: Kiểm tra Tự luận Giải tích 12' : 'VD: Kiểm tra 45 phút Giải tích'}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label htmlFor="ex-desc" className="block text-xs font-semibold mb-1.5">
              Mô tả / Hướng dẫn (tùy chọn)
            </label>
            <textarea
              id="ex-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ex-subject" className="block text-xs font-semibold mb-1.5">
                Môn học
              </label>
              <select
                id="ex-subject"
                value={subjectId}
                onChange={(e) => {
                  const nextSubjectId = Number(e.target.value);
                  if (nextSubjectId !== subjectId) {
                    setSubjectId(nextSubjectId);
                    setSelectedIds([]);
                    setQuestionSections({});
                    setQuestionGroupMap({});
                  }
                }}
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
              <label htmlFor="ex-class" className="block text-xs font-semibold mb-1.5">
                Lớp chính (hoặc chung)
              </label>
              <select
                id="ex-class"
                value={classId}
                onChange={(e) => {
                  const val = e.target.value;
                  setClassId(val);
                  if (val && accessMode === 'PUBLIC') setAccessMode('CLASS_ONLY');
                  if (!val && targetClassIds.length === 0 && accessMode === 'CLASS_ONLY') {
                    setAccessMode('PUBLIC');
                  }
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">Không giới hạn lớp</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Multi-class assignment */}
          {classes.length > 1 && (
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold">Giao đồng thời cho nhiều lớp (tùy chọn)</span>
              <div className="flex flex-wrap gap-2">
                {classes.map((c) => {
                  const checked = targetClassIds.includes(c.id) || Number(classId) === c.id;
                  return (
                    <label
                      key={c.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                        checked
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTargetClass(c.id)}
                        className="accent-blue-700"
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="ex-access-mode" className="block text-xs font-semibold mb-1.5">
              Quyền truy cập link chia sẻ
            </label>
            <select
              id="ex-access-mode"
              value={accessMode}
              onChange={(e) => setAccessMode(e.target.value as ExamAccessMode)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="PUBLIC">Công khai (Khách nhập Họ tên + Lớp không cần tài khoản)</option>
              <option value="LOGIN_REQUIRED">Yêu cầu đăng nhập tài khoản OnThi247</option>
              {(classId || targetClassIds.length > 0) && (
                <option value="CLASS_ONLY">Chỉ học sinh trong lớp đã chọn</option>
              )}
            </select>
          </div>

          {examFormat === 'QUIZ' && (
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold">Chế độ làm bài</span>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['EXAM', 'Chỉ Thi'],
                    ['PRACTICE', 'Luyện tập'],
                    ['BOTH', 'Cả hai'],
                  ] as const
                ).map(([modeVal, label]) => (
                  <button
                    key={modeVal}
                    type="button"
                    onClick={() => setExamMode(modeVal)}
                    className={`py-2 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                      examMode === modeVal
                        ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {examMode === 'PRACTICE'
                  ? 'Không giới hạn thời gian và số lần ôn. Học sinh trả lời đúng mới được qua câu tiếp theo.'
                  : examMode === 'BOTH'
                    ? 'Học sinh được tự chọn chế độ Thi tính giờ hoặc Luyện tập ghi nhớ kiến thức khi vào đề.'
                    : 'Chế độ thi truyền thống: đếm ngược thời gian và giới hạn số lượt làm.'}
              </p>
            </div>
          )}

          {examFormat === 'QUIZ' && examMode !== 'EXAM' && (
            <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 space-y-3">
              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                Cấu hình chế độ Luyện tập
              </p>

              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={practiceConfig.excludeWrongOptionAfterFail}
                    onChange={(e) =>
                      setPracticeConfig((prev) => ({
                        ...prev,
                        excludeWrongOptionAfterFail: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>Khóa đáp án vừa chọn sai ở các lần thử sau</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={practiceConfig.showExplanationAfterCorrect}
                    onChange={(e) =>
                      setPracticeConfig((prev) => ({
                        ...prev,
                        showExplanationAfterCorrect: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>Hiển thị giải thích ngay khi trả lời đúng</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={practiceConfig.shuffleOnRetryRound}
                    onChange={(e) =>
                      setPracticeConfig((prev) => ({
                        ...prev,
                        shuffleOnRetryRound: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>Xáo trộn thứ tự khi luyện lại câu sai</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label htmlFor="prac-hint-fails" className="block text-[11px] font-semibold mb-1">
                    Hiện gợi ý sau N lần sai (0 = tắt)
                  </label>
                  <input
                    id="prac-hint-fails"
                    type="number"
                    min={0}
                    max={20}
                    value={practiceConfig.showHintAfterNFails}
                    onChange={(e) =>
                      setPracticeConfig((prev) => ({
                        ...prev,
                        showHintAfterNFails: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="prac-ans-fails" className="block text-[11px] font-semibold mb-1">
                    Cho xem đáp án sau N lần sai (0 = tắt)
                  </label>
                  <input
                    id="prac-ans-fails"
                    type="number"
                    min={0}
                    max={20}
                    value={practiceConfig.showAnswerAfterNFails}
                    onChange={(e) =>
                      setPracticeConfig((prev) => ({
                        ...prev,
                        showAnswerAfterNFails: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {(examFormat === 'ESSAY' || examMode !== 'PRACTICE') && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ex-duration" className="block text-xs font-semibold mb-1.5">
                    Thời gian thi (phút)
                  </label>
                  <input
                    id="ex-duration"
                    type="number"
                    min={1}
                    max={300}
                    required
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>

                <div>
                  <label htmlFor="ex-attempts" className="block text-xs font-semibold mb-1.5">
                    Số lượt thi tối đa
                  </label>
                  <input
                    id="ex-attempts"
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>

              {examFormat === 'QUIZ' && (
                <div>
                  <label htmlFor="ex-result-mode" className="block text-xs font-semibold mb-1.5">
                    Chế độ xem đáp án bài thi
                  </label>
                  <select
                    id="ex-result-mode"
                    value={showResultMode}
                    onChange={(e) => setShowResultMode(e.target.value as typeof showResultMode)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="IMMEDIATE">Xem đáp án ngay sau khi nộp</option>
                    <option value="AFTER_CLOSE">Chỉ xem sau khi đề thi đóng</option>
                    <option value="MANUAL">Giáo viên mở đáp án thủ công</option>
                  </select>
                </div>
              )}
            </>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ex-open" className="block text-xs font-semibold mb-1.5">
                Thời gian mở đề (tùy chọn)
              </label>
              <input
                id="ex-open"
                type="datetime-local"
                value={openAt}
                onChange={(e) => setOpenAt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label htmlFor="ex-close" className="block text-xs font-semibold mb-1.5">
                Thời gian đóng đề (tùy chọn)
              </label>
              <input
                id="ex-close"
                type="datetime-local"
                value={closeAt}
                onChange={(e) => setCloseAt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          {examFormat === 'QUIZ' && (
            <>
              <div className="space-y-1.5">
                <label htmlFor="ex-shuffle-mode" className="block text-xs font-semibold">
                  Chiến lược đảo / trộn đề thi
                </label>
                <select
                  id="ex-shuffle-mode"
                  value={shuffleMode}
                  onChange={(e) => setShuffleMode(e.target.value as ShuffleMode)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="FULL">Trộn toàn bộ câu hỏi</option>
                  <option value="PARTIAL_BY_SECTION">Trộn theo từng phần / chuyên đề</option>
                  <option value="GROUP">Trộn giữ nguyên cụm câu hỏi nhóm</option>
                  <option value="FIXED_VARIANTS">Dùng bộ mã đề cố định (101, 102...)</option>
                </select>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {shuffleMode === 'GROUP'
                    ? 'Các câu hỏi chung nhóm/ngữ liệu luôn đi liền nhau khi đảo đề.'
                    : shuffleMode === 'PARTIAL_BY_SECTION'
                      ? 'Chỉ đảo câu hỏi bên trong từng phần (VD: Phần I, Phần II).'
                      : shuffleMode === 'FIXED_VARIANTS'
                        ? 'Sinh sẵn các mã đề cố định (101, 102...) sau khi tạo đề.'
                        : 'Đảo ngẫu nhiên thứ tự tất cả câu hỏi cho từng học sinh.'}
                </p>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                    className="w-4 h-4 accent-blue-700"
                  />
                  <span>Trộn thứ tự câu hỏi cho mỗi học sinh</span>
                </label>
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleOptions}
                    onChange={(e) => setShuffleOptions(e.target.checked)}
                    className="w-4 h-4 accent-blue-700"
                  />
                  <span>Trộn thứ tự phương án A, B, C, D</span>
                </label>
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showLeaderboard}
                    onChange={(e) => setShowLeaderboard(e.target.checked)}
                    className="w-4 h-4 accent-blue-700"
                  />
                  <span>Hiển thị bảng xếp hạng cho học sinh</span>
                </label>
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiTutorEnabled}
                    onChange={(e) => setAiTutorEnabled(e.target.checked)}
                    className="w-4 h-4 accent-blue-700"
                  />
                  <span>Ghi nhận lịch sử hỏi AI Gia sư (học sinh luôn dùng được khi luyện tập &amp; xem kết quả)</span>
                </label>
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gamificationEnabled}
                    onChange={(e) => setGamificationEnabled(e.target.checked)}
                    className="w-4 h-4 accent-blue-700"
                  />
                  <span>Bật XP &amp; chuỗi ngày học khi làm ở chế độ Luyện tập</span>
                </label>
              </div>

              {/* Proctoring & Password Gate (Module F) */}
              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                    <span className="text-xs font-bold text-amber-950 dark:text-amber-200">
                      Giám sát thi &amp; Mật khẩu phòng thi
                    </span>
                  </div>
                </div>

                <div>
                  <label htmlFor="ex-password" className="block text-[11px] font-semibold mb-1">
                    {isEdit && hasPassword
                      ? 'Mật khẩu mới (để trống nếu giữ nguyên mật khẩu cũ)'
                      : 'Mật khẩu vào thi (bỏ trống nếu không khóa)'}
                  </label>
                  <input
                    id="ex-password"
                    type="text"
                    value={examPassword}
                    disabled={isEdit && clearPassword}
                    onChange={(e) => setExamPassword(e.target.value)}
                    placeholder={isEdit && hasPassword ? 'Đang có mật khẩu bảo vệ' : 'VD: 247PRO'}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono disabled:opacity-50"
                  />
                  {isEdit && hasPassword && (
                    <label className="mt-1.5 flex items-center gap-2 text-[11px] text-amber-900 dark:text-amber-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearPassword}
                        onChange={(e) => {
                          setClearPassword(e.target.checked);
                          if (e.target.checked) setExamPassword('');
                        }}
                        className="accent-amber-700"
                      />
                      <span>Gỡ mật khẩu vào thi</span>
                    </label>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={proctoringEnabled}
                    onChange={(e) => setProctoringEnabled(e.target.checked)}
                    className="w-4 h-4 accent-amber-700"
                  />
                  <span>Bật giám sát chống gian lận tự động</span>
                </label>

                {proctoringEnabled && (
                  <div className="space-y-2.5 pt-1 border-t border-amber-200/70 dark:border-amber-900/60 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={proctoringConfig.requireCamera}
                        onChange={(e) =>
                          setProctoringConfig((p) => ({ ...p, requireCamera: e.target.checked }))
                        }
                        className="accent-amber-700"
                      />
                      <span>Yêu cầu bật Camera &amp; chụp ảnh định kỳ</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={proctoringConfig.lockFullscreen}
                        onChange={(e) =>
                          setProctoringConfig((p) => ({ ...p, lockFullscreen: e.target.checked }))
                        }
                        className="accent-amber-700"
                      />
                      <span>Khóa toàn màn hình (Fullscreen)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={proctoringConfig.detectTabSwitch}
                        onChange={(e) =>
                          setProctoringConfig((p) => ({ ...p, detectTabSwitch: e.target.checked }))
                        }
                        className="accent-amber-700"
                      />
                      <span>Phát hiện chuyển tab / thu nhỏ cửa sổ</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={proctoringConfig.blockCopyPaste}
                        onChange={(e) =>
                          setProctoringConfig((p) => ({ ...p, blockCopyPaste: e.target.checked }))
                        }
                        className="accent-amber-700"
                      />
                      <span>Chặn bôi đen, copy/paste &amp; chuột phải</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={proctoringConfig.singleDeviceLock}
                        onChange={(e) =>
                          setProctoringConfig((p) => ({ ...p, singleDeviceLock: e.target.checked }))
                        }
                        className="accent-amber-700"
                      />
                      <span>Giới hạn 1 thiết bị / 1 phiên làm bài</span>
                    </label>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <label htmlFor="proc-action" className="block text-[11px] font-semibold mb-1">
                          Xử lý khi vi phạm
                        </label>
                        <select
                          id="proc-action"
                          value={proctoringConfig.violationAction}
                          onChange={(e) =>
                            setProctoringConfig((p) => ({
                              ...p,
                              violationAction: e.target.value as ProctoringConfig['violationAction'],
                            }))
                          }
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        >
                          <option value="LOG_ONLY">Chỉ ghi log</option>
                          <option value="WARN">Cảnh báo thí sinh</option>
                          <option value="AUTO_SUBMIT">Tự nộp bài khi vượt ngưỡng</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="proc-maxv" className="block text-[11px] font-semibold mb-1">
                          Ngưỡng tự nộp (lần)
                        </label>
                        <input
                          id="proc-maxv"
                          type="number"
                          min={1}
                          max={20}
                          value={proctoringConfig.maxViolationsBeforeSubmit}
                          onChange={(e) =>
                            setProctoringConfig((p) => ({
                              ...p,
                              maxViolationsBeforeSubmit: Math.max(1, Number(e.target.value) || 3),
                            }))
                          }
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Configurable BGD 2025 True/False Group Scoring Table */}
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="text-xs font-semibold">
                  Thang điểm câu Đúng/Sai nhiều ý (mặc định Bộ GD&amp;ĐT 2025)
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {(['1', '2', '3', '4'] as const).map((k) => (
                    <div key={k}>
                      <label htmlFor={`tf-score-${k}`} className="block text-[11px] text-slate-500 mb-0.5">
                        Đúng {k} ý
                      </label>
                      <input
                        id={`tf-score-${k}`}
                        type="number"
                        step="0.05"
                        min={0}
                        max={10}
                        value={tfTable[k]}
                        onChange={(e) =>
                          setTfTable((prev) => ({ ...prev, [k]: Number(e.target.value) || 0 }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Community Library & Org Approval */}
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={isPublicLibrary}
                onChange={(e) => setIsPublicLibrary(e.target.checked)}
                className="w-4 h-4 accent-blue-700"
              />
              <span>Chia sẻ đề thi vào Thư viện cộng đồng</span>
            </label>

            {isPublicLibrary && (
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(e.target.value)}
                  placeholder="Khối lớp"
                  className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  type="text"
                  value={schoolYear}
                  onChange={(e) => setSchoolYear(e.target.value)}
                  placeholder="Năm học"
                  className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  type="text"
                  value={textbookPublisher}
                  onChange={(e) => setTextbookPublisher(e.target.value)}
                  placeholder="Bộ sách"
                  className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
            )}

            {orgInfo && (
              <label className="flex items-center gap-2 font-semibold cursor-pointer pt-1 border-t border-slate-200 dark:border-slate-800">
                <input
                  type="checkbox"
                  checked={submitForApproval}
                  onChange={(e) => setSubmitForApproval(e.target.checked)}
                  className="w-4 h-4 accent-blue-700"
                />
                <span>Gửi Tổ bộ môn ({orgInfo.name}) duyệt đề trước khi phát hành</span>
              </label>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60"
          >
            {saving
              ? isEdit
                ? 'Đang lưu thay đổi...'
                : 'Đang xuất bản đề thi...'
              : isEdit
                ? 'Lưu thay đổi đề thi'
                : 'Tạo & Giao đề thi'}
          </button>
        </div>

        {/* Right: ESSAY Builder OR QUIZ Question Selection */}
        {examFormat === 'ESSAY' ? (
          <div className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Nội dung đề thi Tự luận &amp; Biểu điểm chấm</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Học sinh chụp hoặc tải lên ảnh bài viết tay nhiều trang; giáo viên và AI chấm theo biểu điểm bên dưới.
                </p>
              </div>
              <div className="w-28">
                <label htmlFor="essay-max-score" className="block text-[11px] font-semibold mb-1">
                  Thang điểm tối đa
                </label>
                <input
                  id="essay-max-score"
                  type="number"
                  min={1}
                  max={100}
                  step="0.5"
                  value={essayMaxScore}
                  onChange={(e) => setEssayMaxScore(Number(e.target.value) || 10)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono font-bold"
                />
              </div>
            </div>

            <div>
              <label htmlFor="essay-prompt" className="block text-xs font-semibold mb-1.5">
                Đề bài tự luận <span className="text-red-600">*</span>
              </label>
              <textarea
                id="essay-prompt"
                rows={5}
                required
                value={essayPrompt}
                onChange={(e) => setEssayPrompt(e.target.value)}
                placeholder="Nhập câu hỏi tự luận, bài toán chứng minh hoặc yêu cầu viết luận..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm leading-relaxed"
              />
            </div>

            <div>
              <label htmlFor="essay-sample" className="block text-xs font-semibold mb-1.5">
                Đáp án mẫu / Hướng dẫn chấm cho AI &amp; Giáo viên (tùy chọn)
              </label>
              <textarea
                id="essay-sample"
                rows={4}
                value={essaySampleAnswer}
                onChange={(e) => setEssaySampleAnswer(e.target.value)}
                placeholder="Nhập lời giải chuẩn, các ý bắt buộc phải có..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm leading-relaxed"
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Tiêu chí chấm điểm (Rubric)</span>
                <button
                  type="button"
                  onClick={addRubricRow}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Thêm tiêu chí</span>
                </button>
              </div>
              <div className="space-y-2.5">
                {essayRubric.map((crit, idx) => (
                  <div
                    key={crit.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-slate-500">#{idx + 1}</span>
                      <input
                        type="text"
                        value={crit.title}
                        onChange={(e) =>
                          setEssayRubric((prev) =>
                            prev.map((c) => (c.id === crit.id ? { ...c, title: e.target.value } : c)),
                          )
                        }
                        placeholder="Tên tiêu chí (VD: Lập luận & công thức)"
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                      />
                      <input
                        type="number"
                        step="0.25"
                        min={0.25}
                        max={100}
                        value={crit.maxPoints}
                        onChange={(e) =>
                          setEssayRubric((prev) =>
                            prev.map((c) =>
                              c.id === crit.id ? { ...c, maxPoints: Number(e.target.value) || 0 } : c,
                            ),
                          )
                        }
                        aria-label={`Điểm tối đa tiêu chí ${idx + 1}`}
                        className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                      />
                      <span className="text-xs text-slate-500">đ</span>
                      {essayRubric.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEssayRubric((prev) => prev.filter((c) => c.id !== crit.id))
                          }
                          aria-label={`Xóa tiêu chí ${idx + 1}`}
                          className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={crit.description}
                      onChange={(e) =>
                        setEssayRubric((prev) =>
                          prev.map((c) =>
                            c.id === crit.id ? { ...c, description: e.target.value } : c,
                          ),
                        )
                      }
                      placeholder="Mô tả chi tiết mức đạt điểm..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-base font-bold">Chọn câu hỏi vào đề</h2>
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setPickMode('MANUAL')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                    pickMode === 'MANUAL'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Chọn thủ công ({selectedIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPickMode('AUTO')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                    pickMode === 'AUTO'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Bốc ngẫu nhiên
                </button>
                <button
                  type="button"
                  onClick={() => setPickMode('AI_FILE')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                    pickMode === 'AI_FILE'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tải file (AI){aiSelectedCount > 0 ? ` (${aiSelectedCount})` : ''}</span>
                </button>
              </div>
            </div>

            {pickMode !== 'AUTO' && (
              <div className="p-3.5 rounded-xl bg-indigo-50/45 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                      Câu hỏi nhóm (chung ngữ liệu / đoạn văn)
                      {questionGroups.length > 0 ? ` (${questionGroups.length})` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {shuffleMode !== 'GROUP' && questionGroups.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShuffleMode('GROUP')}
                        className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                      >
                        Giữ nguyên cụm khi đảo đề
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={addQuestionGroup}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Thêm nhóm</span>
                    </button>
                  </div>
                </div>

                {questionGroups.length === 0 ? (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Tải file Word/PDF qua AI sẽ tự động nhận diện các câu cùng nhóm, hoặc bấm <strong>Thêm nhóm</strong> để tự gom cụm câu hỏi đọc hiểu/chung dữ kiện.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {questionGroups.map((grp, gIdx) => {
                      const memberCount = Object.entries(questionGroupMap).filter(
                        ([qIdStr, idx]) => idx === gIdx && selectedIds.includes(Number(qIdStr)),
                      ).length;
                      return (
                        <div
                          key={gIdx}
                          className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900/70 space-y-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={grp.title}
                              onChange={(e) =>
                                setQuestionGroups((prev) =>
                                  prev.map((item, idx) =>
                                    idx === gIdx ? { ...item, title: e.target.value } : item,
                                  ),
                                )
                              }
                              placeholder="Tên nhóm (VD: Đoạn văn 1 / Dữ kiện câu 1–4)"
                              aria-label={`Tên nhóm câu hỏi ${gIdx + 1}`}
                              className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                            />
                            <span className="text-[11px] font-mono text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                              {memberCount} câu
                            </span>
                            <button
                              type="button"
                              onClick={() => removeQuestionGroup(gIdx)}
                              aria-label={`Xóa nhóm ${grp.title || gIdx + 1}`}
                              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={grp.context}
                            onChange={(e) =>
                              setQuestionGroups((prev) =>
                                prev.map((item, idx) =>
                                  idx === gIdx ? { ...item, context: e.target.value } : item,
                                ),
                              )
                            }
                            placeholder="Đoạn ngữ liệu / bài đọc / đề bài chung cho các câu trong nhóm..."
                            aria-label={`Ngữ liệu nhóm câu hỏi ${gIdx + 1}`}
                            className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {shuffleNotice && (
              <div
                role="status"
                className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{shuffleNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShuffleNotice('')}
                  aria-label="Đóng thông báo"
                  className="p-0.5 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <div className={pickMode === 'AI_FILE' ? 'block' : 'hidden'}>
              <ExamAiFilePanel
                ref={aiPanelRef}
                subjectId={subjectId}
                subjectName={subjects.find((s) => s.id === subjectId)?.name ?? ''}
                onSavedToBank={handleSavedAiToBank}
                onSelectedCountChange={setAiSelectedCount}
              />
            </div>

            {pickMode === 'AUTO' && (
              <div className="p-5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Hệ thống sẽ tự động lấy ngẫu nhiên câu hỏi từ ngân hàng môn đã chọn (hiện có{' '}
                  <strong className="font-mono">{bankQuestions.length}</strong> câu).
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="auto-count" className="block text-xs font-semibold mb-1.5">
                      Số câu cần lấy
                    </label>
                    <input
                      id="auto-count"
                      type="number"
                      min={1}
                      max={Math.max(1, bankQuestions.length)}
                      value={autoCount}
                      onChange={(e) => setAutoCount(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="auto-diff" className="block text-xs font-semibold mb-1.5">
                      Mức độ khó
                    </label>
                    <select
                      id="auto-diff"
                      value={autoDifficulty}
                      onChange={(e) => setAutoDifficulty(e.target.value as typeof autoDifficulty)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    >
                      <option value="ALL">Tất cả độ khó</option>
                      <option value="EASY">Dễ</option>
                      <option value="MEDIUM">Trung bình</option>
                      <option value="HARD">Khó</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {pickMode === 'MANUAL' && selectedIds.length > 0 && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Thứ tự câu hỏi trong đề ({selectedIds.length} câu)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {shuffleMode === 'GROUP'
                        ? 'Đang bật giữ nguyên cụm câu hỏi nhóm khi đảo đề.'
                        : shuffleMode === 'PARTIAL_BY_SECTION'
                          ? 'Đang bật đảo câu hỏi theo từng phần / chuyên đề.'
                          : 'Kéo vị trí bằng mũi tên hoặc bấm Đảo câu hỏi để trộn thứ tự đề gốc.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleShuffleSelectedQuestions}
                    disabled={selectedIds.length < 2}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Đảo câu hỏi</span>
                  </button>
                </div>

                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                  {selectedIds.map((qId, orderIdx) => {
                    const qObj = bankQuestions.find((b) => b.id === qId);
                    const gIdx = questionGroupMap[qId];
                    const activeGroup = gIdx !== undefined ? questionGroups[gIdx] : undefined;
                    const prevQId = orderIdx > 0 ? selectedIds[orderIdx - 1] : null;
                    const prevGIdx = prevQId !== null ? questionGroupMap[prevQId] : undefined;
                    const showGroupTag = activeGroup && prevGIdx !== gIdx;

                    return (
                      <div key={qId} className="space-y-1">
                        {showGroupTag && (
                          <div className="flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                            <Layers className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">{activeGroup.title || `Nhóm #${gIdx + 1}`}</span>
                          </div>
                        )}
                        <div
                          className={`flex flex-wrap items-center gap-2 px-2.5 py-2 rounded-lg border bg-white dark:bg-slate-900 text-xs ${
                            activeGroup
                              ? 'ml-2 border-indigo-200 dark:border-indigo-900 border-l-4 border-l-indigo-500'
                              : 'border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <span className="font-mono font-bold text-slate-500 w-7 shrink-0">
                            #{orderIdx + 1}
                          </span>
                          <div className="min-w-0 flex-1 truncate">
                            {qObj ? (
                              <span className="text-slate-800 dark:text-slate-200">
                                {qObj.content.replace(/\s+/g, ' ').slice(0, 90)}
                                {qObj.content.length > 90 ? '…' : ''}
                              </span>
                            ) : (
                              <span className="text-slate-500 font-mono">Câu hỏi #{qId}</span>
                            )}
                          </div>

                          {questionGroups.length > 0 && (
                            <select
                              value={gIdx !== undefined && questionGroups[gIdx] ? gIdx : -1}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setQuestionGroupMap((prev) => {
                                  const next = { ...prev };
                                  if (val < 0) delete next[qId];
                                  else next[qId] = val;
                                  return next;
                                });
                              }}
                              aria-label={`Chọn nhóm cho câu thứ ${orderIdx + 1}`}
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] max-w-[150px]"
                            >
                              <option value={-1}>Không nhóm</option>
                              {questionGroups.map((g, gi) => (
                                <option key={gi} value={gi}>
                                  {g.title || `Nhóm #${gi + 1}`}
                                </option>
                              ))}
                            </select>
                          )}

                          {shuffleMode === 'PARTIAL_BY_SECTION' && (
                            <input
                              type="text"
                              value={questionSections[qId] ?? ''}
                              onChange={(e) =>
                                setQuestionSections((prev) => ({ ...prev, [qId]: e.target.value }))
                              }
                              placeholder="Phần..."
                              aria-label={`Phần cho câu thứ ${orderIdx + 1}`}
                              className="w-24 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                            />
                          )}

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => moveSelectedQuestion(orderIdx, -1)}
                              disabled={orderIdx === 0}
                              aria-label={`Chuyển câu ${orderIdx + 1} lên trên`}
                              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveSelectedQuestion(orderIdx, 1)}
                              disabled={orderIdx === selectedIds.length - 1}
                              aria-label={`Chuyển câu ${orderIdx + 1} xuống dưới`}
                              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSelectQuestion(qId)}
                              aria-label={`Bỏ câu ${orderIdx + 1} khỏi đề`}
                              className="p-1 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {pickMode === 'MANUAL' &&
              (bankQuestions.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500 space-y-2">
                  <p>Môn học này chưa có câu hỏi nào trong ngân hàng.</p>
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setPickMode('AI_FILE')}
                      className="text-blue-700 dark:text-blue-400 font-semibold hover:underline"
                    >
                      Tải file Word/PDF tạo bằng AI
                    </button>
                    <span aria-hidden="true">·</span>
                    <Link to="/teacher/questions/new" className="text-blue-700 dark:text-blue-400 font-semibold hover:underline">
                      Tạo câu hỏi thủ công
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                  {bankQuestions.map((q) => {
                    const checked = selectedIds.includes(q.id);
                    const assignedGIdx = questionGroupMap[q.id];
                    const assignedGroup =
                      assignedGIdx !== undefined ? questionGroups[assignedGIdx] : undefined;
                    return (
                      <div
                        key={q.id}
                        className={`p-3.5 rounded-lg border transition-colors space-y-2 ${
                          checked
                            ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <label className="flex items-start gap-3 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectQuestion(q.id)}
                            className="mt-1 w-4 h-4 accent-blue-700 shrink-0"
                          />
                          <div className="min-w-0 space-y-1 flex-1">
                            <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                              <span>
                                #{q.id} · {formatQuestionType(q.type)} · {formatDifficulty(q.difficulty)}{' '}
                                {q.chapter ? `· ${q.chapter}` : ''}
                              </span>
                              {checked && assignedGroup && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold">
                                  <Layers className="w-3 h-3" aria-hidden="true" />
                                  <span>{assignedGroup.title}</span>
                                </span>
                              )}
                            </p>
                            <div className="text-sm font-medium">
                              <MathText text={q.content} />
                            </div>
                          </div>
                        </label>

                        {checked && (shuffleMode === 'PARTIAL_BY_SECTION' || questionGroups.length > 0) && (
                          <div className="pl-7 flex flex-wrap items-center gap-2">
                            {shuffleMode === 'PARTIAL_BY_SECTION' && (
                              <input
                                type="text"
                                value={questionSections[q.id] ?? ''}
                                onChange={(e) =>
                                  setQuestionSections((prev) => ({ ...prev, [q.id]: e.target.value }))
                                }
                                placeholder="Tên phần (VD: Phần I)"
                                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                              />
                            )}
                            {questionGroups.length > 0 && (
                              <select
                                value={assignedGroup ? assignedGIdx : -1}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setQuestionGroupMap((prev) => {
                                    const next = { ...prev };
                                    if (val < 0) delete next[q.id];
                                    else next[q.id] = val;
                                    return next;
                                  });
                                }}
                                aria-label={`Gán nhóm cho câu hỏi #${q.id}`}
                                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                              >
                                <option value={-1}>Không thuộc nhóm</option>
                                {questionGroups.map((g, gIdx) => (
                                  <option key={gIdx} value={gIdx}>
                                    {g.title || `Nhóm #${gIdx + 1}`}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
          </div>
        )}
      </form>
    </AppShell>
  );
}
