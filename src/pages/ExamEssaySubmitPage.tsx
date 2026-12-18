import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  CheckCircle2,
  Contrast,
  FilePenLine,
  RotateCw,
  Send,
  Trash2,
  Upload,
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

interface EssayExamInfo {
  id: number;
  title: string;
  description: string | null;
  subjectName: string;
  examFormat: string;
  essayPrompt: string | null;
  essayRubric: RubricItem[] | null;
  essayMaxScore: number;
  openAt: string | null;
  closeAt: string | null;
  availability: 'UPCOMING' | 'OPEN' | 'CLOSED';
}

interface EssaySubmissionRow {
  id: number;
  pageImages: string[];
  ocrText: string | null;
  teacherScore: number | null;
  teacherFeedback: string | null;
  teacherRubricScores: Record<string, number> | null;
  annotatedImages: Record<string, string> | null;
  status: 'PENDING_REVIEW' | 'AI_PROCESSING' | 'GRADED';
  submittedAt: string;
  gradedAt: string | null;
}

interface DraftPage {
  id: string;
  dataUrl: string;
  highContrast: boolean;
}

async function transformImageDataUrl(
  srcDataUrl: string,
  opts: { rotate90?: boolean; highContrast?: boolean },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const rotate = Boolean(opts.rotate90);
      const canvas = document.createElement('canvas');
      canvas.width = rotate ? img.height : img.width;
      canvas.height = rotate ? img.width : img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(srcDataUrl);
        return;
      }
      if (rotate) {
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
      } else {
        ctx.drawImage(img, 0, 0);
      }

      if (opts.highContrast) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const contrast = Math.min(255, Math.max(0, (gray - 128) * 1.45 + 135));
          d[i] = contrast;
          d[i + 1] = contrast;
          d[i + 2] = contrast;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => reject(new Error('Không thể xử lý ảnh.'));
    img.src = srcDataUrl;
  });
}

export function ExamEssaySubmitPage() {
  const { id } = useParams();
  const { apiFetch } = useAuthStore();

  const [exam, setExam] = useState<EssayExamInfo | null>(null);
  const [submission, setSubmission] = useState<EssaySubmissionRow | null>(null);
  const [pages, setPages] = useState<DraftPage[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resubmitMode, setResubmitMode] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/exams/${id}/essay/my-submission`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải bài thi tự luận.');
      setExam(data.exam);
      setSubmission(data.essaySubmission ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, id]);

  useEffect(() => {
    void loadData();
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [loadData]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError('');
    const nextPages: DraftPage[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Không đọc được file ảnh.'));
        reader.readAsDataURL(file);
      });
      nextPages.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        dataUrl,
        highContrast: false,
      });
    }
    setPages((prev) => [...prev, ...nextPages].slice(0, 15));
  };

  const toggleWebcam = async () => {
    if (cameraOpen) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setCameraOpen(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Trình duyệt không hỗ trợ truy cập camera.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      });
    } catch {
      setError('Không thể bật camera. Vui lòng dùng nút chọn file ảnh từ máy.');
    }
  };

  const captureFromWebcam = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    setPages((prev) => [
      ...prev,
      { id: `${Date.now()}-cam`, dataUrl, highContrast: false },
    ]);
  };

  const rotatePage = async (pageId: string) => {
    const target = pages.find((p) => p.id === pageId);
    if (!target) return;
    const rotated = await transformImageDataUrl(target.dataUrl, { rotate90: true });
    setPages((prev) => prev.map((p) => (p.id === pageId ? { ...p, dataUrl: rotated } : p)));
  };

  const toggleContrast = async (pageId: string) => {
    const target = pages.find((p) => p.id === pageId);
    if (!target) return;
    if (!target.highContrast) {
      const enhanced = await transformImageDataUrl(target.dataUrl, { highContrast: true });
      setPages((prev) =>
        prev.map((p) => (p.id === pageId ? { ...p, dataUrl: enhanced, highContrast: true } : p)),
      );
    }
  };

  const movePage = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= pages.length) return;
    setPages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleSubmit = async () => {
    if (!exam || pages.length === 0 || submitting) return;
    setSubmitting(true);
    setError('');
    setSuccessMsg('');
    try {
      const uploadedUrls: string[] = [];
      for (const page of pages) {
        const upRes = await apiFetch('/api/uploads/essay-page', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: page.dataUrl }),
        });
        const upData = await upRes.json();
        if (!upRes.ok) throw new Error(upData.error || 'Tải trang ảnh lên thất bại.');
        uploadedUrls.push(upData.url);
      }

      const subRes = await apiFetch(`/api/exams/${exam.id}/essay/submit`, {
        method: 'POST',
        body: JSON.stringify({ pageImages: uploadedUrls }),
      });
      const subData = await subRes.json();
      if (!subRes.ok) throw new Error(subData.error || 'Không thể nộp bài tự luận.');

      setSubmission(subData.essaySubmission);
      setPages([]);
      setResubmitMode(false);
      setSuccessMsg('Đã nộp bài tự luận thành công! Giáo viên sẽ chấm và trả bài sớm.');
      if (cameraOpen) await toggleWebcam();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi nộp bài.');
    } finally {
      setSubmitting(false);
    }
  };

  const showSubmitter = !submission || resubmitMode;

  return (
    <AppShell
      title={exam?.title || 'Làm bài thi Tự luận'}
      breadcrumb="Tự luận / Nộp bài viết tay"
      action={
        <Link
          to={`/exam/${id}/intro`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Về thông tin đề</span>
        </Link>
      }
    >
      {loading ? (
        <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : !exam ? (
        <div role="alert" className="p-6 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error || 'Không tìm thấy đề thi tự luận.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Prompt & Rubric */}
          <div className="lg:col-span-5 space-y-5">
            <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{exam.subjectName}</span>
                <span className="font-mono font-bold text-indigo-700 dark:text-indigo-400">
                  Thang điểm {exam.essayMaxScore}
                </span>
              </div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <FilePenLine className="w-4 h-4 text-indigo-600" aria-hidden="true" />
                <span>Đề bài tự luận</span>
              </h2>
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm leading-relaxed whitespace-pre-line">
                {exam.essayPrompt || exam.description}
              </div>
            </section>

            {exam.essayRubric && exam.essayRubric.length > 0 && (
              <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-sm font-bold">Biểu điểm chấm tham khảo</h3>
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {exam.essayRubric.map((r, i) => (
                    <div key={r.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold">
                          {i + 1}. {r.title}
                        </p>
                        {r.description && (
                          <p className="text-slate-500 dark:text-slate-400 mt-0.5">{r.description}</p>
                        )}
                      </div>
                      <span className="font-mono font-bold text-slate-700 dark:text-slate-200 shrink-0">
                        {r.maxPoints} đ
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Upload / Camera Capture OR Submitted & Graded View */}
          <div className="lg:col-span-7 space-y-5">
            {error && (
              <div role="alert" className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            {successMsg && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{successMsg}</span>
              </div>
            )}

            {showSubmitter ? (
              <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold">Chụp &amp; Tải ảnh bài làm viết tay</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Hỗ trợ tối đa 15 trang ảnh. Có thể xoay chiều &amp; tăng độ tương phản để AI đọc rõ chữ.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer">
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Chọn ảnh từ máy</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="sr-only"
                        onChange={(e) => {
                          void handleFilesSelected(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={toggleWebcam}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{cameraOpen ? 'Tắt Camera' : 'Chụp từ Camera'}</span>
                    </button>
                  </div>
                </div>

                {cameraOpen && (
                  <div className="p-4 rounded-xl bg-slate-950 text-white space-y-3">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full max-h-72 object-contain rounded-lg bg-black"
                    />
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={captureFromWebcam}
                        className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold"
                      >
                        Chụp trang này
                      </button>
                    </div>
                  </div>
                )}

                {pages.length === 0 ? (
                  <div className="p-10 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 text-center text-sm text-slate-500 dark:text-slate-400">
                    Chưa có trang bài làm nào. Chọn ảnh bài làm hoặc chụp trực tiếp bằng camera ở trên.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {pages.map((p, idx) => (
                      <div
                        key={p.id}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-mono font-bold">Trang {idx + 1}</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => movePage(idx, -1)}
                              aria-label="Đưa trang lên"
                              className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === pages.length - 1}
                              onClick={() => movePage(idx, 1)}
                              aria-label="Đưa trang xuống"
                              className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => rotatePage(p.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                            >
                              <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Xoay 90°</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleContrast(p.id)}
                              disabled={p.highContrast}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium disabled:opacity-50"
                            >
                              <Contrast className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{p.highContrast ? 'Đã tăng nét' : 'Tăng nét chữ'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPages((prev) => prev.filter((item) => item.id !== p.id))}
                              aria-label="Xóa trang"
                              className="p-1.5 rounded border border-red-200 dark:border-red-900 text-red-600 bg-white dark:bg-slate-900"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <img
                          src={p.dataUrl}
                          alt={`Trang bài làm ${idx + 1}`}
                          className="w-full max-h-96 object-contain rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  {submission && (
                    <button
                      type="button"
                      onClick={() => setResubmitMode(false)}
                      className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      Hủy nộp lại
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={submitting || pages.length === 0 || exam.availability !== 'OPEN'}
                    onClick={handleSubmit}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>{submitting ? 'Đang tải & nộp bài...' : `Nộp bài (${pages.length} trang)`}</span>
                  </button>
                </div>
              </section>
            ) : (
              <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Nộp lúc: {formatDateTimeVi(submission.submittedAt)}
                    </p>
                    <h2 className="text-lg font-bold mt-0.5">
                      {submission.status === 'GRADED'
                        ? `Điểm chính thức: ${submission.teacherScore ?? 0} / ${exam.essayMaxScore}`
                        : 'Bài làm đang chờ giáo viên chấm điểm'}
                    </h2>
                  </div>

                  {submission.status !== 'GRADED' && exam.availability === 'OPEN' && (
                    <button
                      type="button"
                      onClick={() => setResubmitMode(true)}
                      className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Nộp lại bản mới
                    </button>
                  )}
                </div>

                {submission.status === 'GRADED' && (
                  <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-2.5">
                    <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                      Nhận xét của giáo viên
                    </p>
                    <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line">
                      {submission.teacherFeedback || 'Giáo viên đã hoàn tất chấm bài.'}
                    </p>
                    {submission.teacherRubricScores && exam.essayRubric && (
                      <div className="pt-2 border-t border-emerald-200 dark:border-emerald-900 space-y-1 text-xs">
                        {exam.essayRubric.map((r) => (
                          <div key={r.id} className="flex items-center justify-between">
                            <span>{r.title}</span>
                            <span className="font-mono font-bold">
                              {submission.teacherRubricScores?.[r.id] ?? 0} / {r.maxPoints} đ
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-4">
                  <h3 className="text-sm font-bold">
                    Các trang bài làm ({submission.pageImages.length} trang
                    {submission.annotatedImages ? ' · Có bút phê giáo viên' : ''})
                  </h3>
                  {submission.pageImages.map((imgUrl, idx) => {
                    const annotated = submission.annotatedImages?.[String(idx)];
                    return (
                      <div key={imgUrl} className="space-y-2">
                        <p className="text-xs font-mono text-slate-500">
                          Trang {idx + 1} {annotated ? '· Bản đã chấm mực đỏ' : ''}
                        </p>
                        <img
                          src={annotated || imgUrl}
                          alt={`Trang ${idx + 1}`}
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white object-contain max-h-[540px]"
                        />
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
