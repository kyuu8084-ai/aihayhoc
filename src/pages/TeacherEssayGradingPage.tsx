import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eraser,
  PenTool,
  Save,
  Send,
  Sparkles,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatDateTimeVi } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface RubricItem {
  id: string;
  title: string;
  maxPoints: number;
  description?: string;
}

interface EssayExamDetail {
  id: number;
  title: string;
  essayPrompt: string | null;
  essaySampleAnswer: string | null;
  essayRubric: RubricItem[];
  essayMaxScore: number;
}

interface EssaySubItem {
  id: number;
  displayName: string;
  displaySubtitle: string;
  pageImages: string[];
  ocrText: string | null;
  aiSuggestedScore: number | null;
  aiSuggestedFeedback: string | null;
  aiRubricBreakdown: { title: string; score: number; comment: string }[] | null;
  teacherScore: number | null;
  teacherFeedback: string | null;
  teacherRubricScores: Record<string, number> | null;
  annotatedImages: Record<string, string> | null;
  status: 'PENDING_REVIEW' | 'AI_PROCESSING' | 'GRADED';
  submittedAt: string;
  gradedAt: string | null;
}

type DrawAction =
  | { kind: 'stroke'; points: { x: number; y: number }[] }
  | { kind: 'text'; x: number; y: number; text: string };

export function TeacherEssayGradingPage() {
  const { id } = useParams();
  const { apiFetch } = useAuthStore();

  const [exam, setExam] = useState<EssayExamDetail | null>(null);
  const [submissions, setSubmissions] = useState<EssaySubItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pageIdx, setPageIdx] = useState(0);

  const [tool, setTool] = useState<'pen' | 'text'>('pen');
  const [stampText, setStampText] = useState('Đúng ý');
  const [zoom, setZoom] = useState(1);
  const [actionsByPage, setActionsByPage] = useState<Record<string, DrawAction[]>>({});
  const [dirtyAnnotatedUrls, setDirtyAnnotatedUrls] = useState<Record<string, string>>({});

  const [scoreInput, setScoreInput] = useState<number>(0);
  const [rubricScores, setRubricScores] = useState<Record<string, number>>({});
  const [feedbackInput, setFeedbackInput] = useState('');

  const [loading, setLoading] = useState(true);
  const [aiGrading, setAiGrading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const isDrawingRef = useRef(false);
  const currentStrokeRef = useRef<{ x: number; y: number }[]>([]);

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/exams/${id}/essay-submissions`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải danh sách bài tự luận.');
      setExam(data.exam);
      setSubmissions(data.submissions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const currentSub = submissions[activeIndex] ?? null;

  // Sync right-panel form when active student changes
  useEffect(() => {
    if (!currentSub || !exam) return;
    setPageIdx(0);
    setActionsByPage({});
    setDirtyAnnotatedUrls({});
    setNotice('');
    setScoreInput(
      currentSub.teacherScore ?? currentSub.aiSuggestedScore ?? 0,
    );
    setFeedbackInput(
      currentSub.teacherFeedback ?? currentSub.aiSuggestedFeedback ?? '',
    );
    const nextRubric: Record<string, number> = {};
    for (const r of exam.essayRubric ?? []) {
      nextRubric[r.id] = currentSub.teacherRubricScores?.[r.id] ?? 0;
    }
    setRubricScores(nextRubric);
  }, [currentSub?.id, exam]);

  // Keyboard arrow navigation between student submissions
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        setActiveIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowRight') {
        setActiveIndex((prev) => Math.min(submissions.length - 1, prev + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submissions.length]);

  const pageKey = currentSub ? `${currentSub.id}:${pageIdx}` : '';
  const currentImageUrl = currentSub
    ? currentSub.annotatedImages?.[String(pageIdx)] || currentSub.pageImages[pageIdx] || ''
    : '';

  const redrawCanvas = useCallback(
    (img: HTMLImageElement, pageActions: DrawAction[]) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const maxWidth = 820;
      const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
      canvas.width = Math.max(300, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(200, Math.round(img.naturalHeight * scale));

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = '#dc2626';
      ctx.fillStyle = '#dc2626';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.font = 'bold 18px sans-serif';

      for (const act of pageActions) {
        if (act.kind === 'stroke' && act.points.length > 0) {
          ctx.beginPath();
          ctx.moveTo(act.points[0].x, act.points[0].y);
          for (let i = 1; i < act.points.length; i++) {
            ctx.lineTo(act.points[i].x, act.points[i].y);
          }
          ctx.stroke();
        } else if (act.kind === 'text') {
          ctx.fillText(act.text, act.x, act.y);
        }
      }
    },
    [],
  );

  // Load current scanned page into canvas
  useEffect(() => {
    if (!currentImageUrl) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      bgImgRef.current = img;
      redrawCanvas(img, actionsByPage[pageKey] ?? []);
    };
    img.src = currentImageUrl;
    return () => {
      cancelled = true;
    };
  }, [currentImageUrl, pageKey, actionsByPage, redrawCanvas]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const commitDirtyPageExport = () => {
    if (!canvasRef.current) return;
    const dataUrl = canvasRef.current.toDataURL('image/png');
    setDirtyAnnotatedUrls((prev) => ({ ...prev, [String(pageIdx)]: dataUrl }));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || !bgImgRef.current) return;
    const pt = getCanvasPoint(e);
    if (tool === 'text') {
      const label = stampText.trim();
      if (!label) return;
      const next = [...(actionsByPage[pageKey] ?? []), { kind: 'text' as const, x: pt.x, y: pt.y, text: label }];
      setActionsByPage((prev) => ({ ...prev, [pageKey]: next }));
      redrawCanvas(bgImgRef.current, next);
      requestAnimationFrame(commitDirtyPageExport);
      return;
    }
    isDrawingRef.current = true;
    currentStrokeRef.current = [pt];
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !bgImgRef.current || tool !== 'pen') return;
    const pt = getCanvasPoint(e);
    currentStrokeRef.current.push(pt);
    const previewActions: DrawAction[] = [
      ...(actionsByPage[pageKey] ?? []),
      { kind: 'stroke', points: currentStrokeRef.current },
    ];
    redrawCanvas(bgImgRef.current, previewActions);
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current || !bgImgRef.current) return;
    isDrawingRef.current = false;
    const pts = [...currentStrokeRef.current];
    currentStrokeRef.current = [];
    if (pts.length === 0) return;
    const next = [...(actionsByPage[pageKey] ?? []), { kind: 'stroke' as const, points: pts }];
    setActionsByPage((prev) => ({ ...prev, [pageKey]: next }));
    redrawCanvas(bgImgRef.current, next);
    requestAnimationFrame(commitDirtyPageExport);
  };

  const handleUndo = () => {
    const existing = actionsByPage[pageKey] ?? [];
    if (existing.length === 0 || !bgImgRef.current) return;
    const next = existing.slice(0, -1);
    setActionsByPage((prev) => ({ ...prev, [pageKey]: next }));
    redrawCanvas(bgImgRef.current, next);
    requestAnimationFrame(commitDirtyPageExport);
  };

  const handleClearPage = () => {
    if (!bgImgRef.current) return;
    setActionsByPage((prev) => ({ ...prev, [pageKey]: [] }));
    redrawCanvas(bgImgRef.current, []);
    setDirtyAnnotatedUrls((prev) => {
      const copy = { ...prev };
      delete copy[String(pageIdx)];
      return copy;
    });
  };

  const handleRubricScoreChange = (rubricId: string, val: number) => {
    const updated = { ...rubricScores, [rubricId]: val };
    setRubricScores(updated);
    const total = Object.values(updated).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
    setScoreInput(Math.round(total * 100) / 100);
  };

  const handleAiGrade = async () => {
    if (!currentSub || aiGrading) return;
    setAiGrading(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(`/api/essay-submissions/${currentSub.id}/ai-grade`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI chấm bài thất bại.');
      const updated = data.essaySubmission as EssaySubItem;
      setSubmissions((prev) =>
        prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
      );
      if (updated.aiSuggestedScore !== null) {
        setScoreInput(updated.aiSuggestedScore);
      }
      if (updated.aiSuggestedFeedback) {
        setFeedbackInput(updated.aiSuggestedFeedback);
      }
      setNotice('AI đã trích xuất chữ viết tay (OCR) và đề xuất điểm tham khảo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi AI OCR.');
    } finally {
      setAiGrading(false);
    }
  };

  const handleSaveGrade = async (publish: boolean) => {
    if (!currentSub || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(`/api/essay-submissions/${currentSub.id}/grade`, {
        method: 'PATCH',
        body: JSON.stringify({
          teacherScore: scoreInput,
          teacherFeedback: feedbackInput,
          teacherRubricScores: rubricScores,
          annotatedPageDataUrls:
            Object.keys(dirtyAnnotatedUrls).length > 0 ? dirtyAnnotatedUrls : undefined,
          publish,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu điểm.');
      const updated = data.essaySubmission as EssaySubItem;
      setSubmissions((prev) =>
        prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
      );
      setDirtyAnnotatedUrls({});
      setNotice(publish ? 'Đã công bố điểm & gửi thông báo cho học sinh.' : 'Đã lưu nháp bài chấm.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi lưu điểm.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title={exam ? `Chấm tự luận: ${exam.title}` : 'Chấm bài tự luận'}
      breadcrumb="Giáo viên / Chấm tự luận & Bút phê"
      action={
        <Link
          to="/teacher/exams"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại đề thi</span>
        </Link>
      }
    >
      {loading ? (
        <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : submissions.length === 0 ? (
        <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
          Chưa có học sinh nào nộp bài cho đề thi tự luận này.
        </div>
      ) : (
        <div className="space-y-4">
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-200">
              {notice}
            </div>
          )}

          {/* Student Batch Switcher Bar */}
          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto">
              {submissions.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors ${
                    idx === activeIndex
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {s.displayName} ·{' '}
                  {s.status === 'GRADED' ? `${s.teacherScore ?? 0}đ` : 'Chờ chấm'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={activeIndex === 0}
                onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                aria-label="Học sinh trước"
                className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono tabular-nums">
                {activeIndex + 1}/{submissions.length}
              </span>
              <button
                type="button"
                disabled={activeIndex >= submissions.length - 1}
                onClick={() => setActiveIndex((i) => Math.min(submissions.length - 1, i + 1))}
                aria-label="Học sinh sau"
                className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 2-Column Studio */}
          {currentSub && exam && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Canvas Pen/Text Annotation */}
              <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTool('pen')}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        tool === 'pen'
                          ? 'bg-rose-600 text-white'
                          : 'border border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Bút đỏ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTool('text')}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        tool === 'text'
                          ? 'bg-rose-600 text-white'
                          : 'border border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      <Type className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Ghi chữ</span>
                    </button>
                    {tool === 'text' && (
                      <input
                        type="text"
                        value={stampText}
                        onChange={(e) => setStampText(e.target.value)}
                        placeholder="Chữ đóng dấu..."
                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs w-36"
                      />
                    )}
                    <button
                      type="button"
                      onClick={handleUndo}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>Hoàn tác</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearPage}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-rose-600"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      <span>Xóa nét</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.75, z - 0.25))}
                      aria-label="Thu nhỏ"
                      className="p-1.5 rounded border border-slate-300 dark:border-slate-700"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-mono w-12 text-center">{Math.round(zoom * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(1.75, z + 0.25))}
                      aria-label="Phóng to"
                      className="p-1.5 rounded border border-slate-300 dark:border-slate-700"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Page tabs */}
                {currentSub.pageImages.length > 1 && (
                  <div className="flex items-center gap-2">
                    {currentSub.pageImages.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setPageIdx(idx)}
                        className={`px-3 py-1 rounded text-xs font-mono font-semibold ${
                          pageIdx === idx
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-800'
                        }`}
                      >
                        Trang {idx + 1}
                      </button>
                    ))}
                  </div>
                )}

                <div className="overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 p-2">
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerLeave={handlePointerUp}
                    style={{ width: `${Math.round(zoom * 100)}%` }}
                    className="mx-auto bg-white rounded shadow cursor-crosshair touch-none"
                  />
                </div>
              </div>

              {/* Right: AI OCR & Rubric Grading */}
              <div className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h2 className="text-base font-bold">{currentSub.displayName}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {currentSub.displaySubtitle} · Nộp {formatDateTimeVi(currentSub.submittedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={aiGrading}
                    onClick={handleAiGrade}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-60 shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{aiGrading ? 'AI đang đọc...' : 'Chấm nhanh bằng AI'}</span>
                  </button>
                </div>

                {currentSub.ocrText && (
                  <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-indigo-900 dark:text-indigo-200">
                        Văn bản trích xuất (AI OCR)
                      </span>
                      {currentSub.aiSuggestedScore !== null && (
                        <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                          AI gợi ý: {currentSub.aiSuggestedScore}/{exam.essayMaxScore}đ
                        </span>
                      )}
                    </div>
                    <p className="max-h-32 overflow-y-auto whitespace-pre-line text-slate-700 dark:text-slate-300">
                      {currentSub.ocrText}
                    </p>
                  </div>
                )}

                {/* Rubric breakdown inputs */}
                {exam.essayRubric && exam.essayRubric.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-bold">Điểm theo tiêu chí</p>
                    {exam.essayRubric.map((crit) => (
                      <div
                        key={crit.id}
                        className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold">{crit.title}</p>
                          <p className="text-[11px] text-slate-500">Tối đa {crit.maxPoints} đ</p>
                        </div>
                        <input
                          type="number"
                          step="0.25"
                          min={0}
                          max={crit.maxPoints}
                          value={rubricScores[crit.id] ?? 0}
                          onChange={(e) =>
                            handleRubricScoreChange(crit.id, Number(e.target.value) || 0)
                          }
                          className="w-20 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-right"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <label htmlFor="final-essay-score" className="block text-xs font-semibold mb-1.5">
                    Tổng điểm giáo viên (trên {exam.essayMaxScore})
                  </label>
                  <input
                    id="final-essay-score"
                    type="number"
                    step="0.25"
                    min={0}
                    max={exam.essayMaxScore}
                    value={scoreInput}
                    onChange={(e) => setScoreInput(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-mono font-bold"
                  />
                </div>

                <div>
                  <label htmlFor="essay-teacher-fb" className="block text-xs font-semibold mb-1.5">
                    Nhận xét gửi học sinh
                  </label>
                  <textarea
                    id="essay-teacher-fb"
                    rows={4}
                    value={feedbackInput}
                    onChange={(e) => setFeedbackInput(e.target.value)}
                    placeholder="Nhận xét điểm mạnh, lỗi sai cần khắc phục..."
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>

                <div className="flex items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveGrade(false)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Lưu nháp</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveGrade(true)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Công bố điểm</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
