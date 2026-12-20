import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  BarChart3,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Lock,
  RefreshCw,
  Share2,
  Users,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { IrisRobotBackdrop } from '../components/IrisRobotBackdrop';
import { formatAvailability, formatDateTimeVi } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';
import type { ExamAccessMode } from '../utils/examLogic';

const QR_CENTER_ORB_DATA_URI = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="g" cx="32%" cy="28%" r="72%"><stop offset="0%" stop-color="#c9b8ff"/><stop offset="38%" stop-color="#8b6cff"/><stop offset="72%" stop-color="#5b3df0"/><stop offset="100%" stop-color="#3a24b8"/></radialGradient></defs><rect width="64" height="64" rx="18" fill="#0b0b11"/><circle cx="32" cy="32" r="22" fill="url(#g)"/></svg>',
)}`;

interface ShareDetail {
  id: number;
  title: string;
  description: string | null;
  subjectName: string;
  classId: number | null;
  className: string | null;
  examCode: string;
  accessMode: ExamAccessMode;
  linkActive: boolean;
  duration: number;
  totalQuestions: number;
  maxAttempts: number;
  openAt: string | null;
  closeAt: string | null;
  availability: string;
  sharePath: string;
}

interface ClassItem {
  id: number;
  name: string;
  code: string;
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TeacherExamSharePage() {
  const { id } = useParams();
  const { apiFetch } = useAuthStore();

  const [share, setShare] = useState<ShareDetail | null>(null);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const [accessMode, setAccessMode] = useState<ExamAccessMode>('PUBLIC');
  const [classId, setClassId] = useState<string>('');
  const [linkActive, setLinkActive] = useState(true);
  const [openAt, setOpenAt] = useState('');
  const [closeAt, setCloseAt] = useState('');

  const [saving, setSaving] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadShareData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [shareRes, clsRes] = await Promise.all([
        apiFetch(`/api/exams/${id}/share`),
        apiFetch('/api/classes'),
      ]);
      const shareData = await shareRes.json();
      const clsData = await clsRes.json();
      if (!shareRes.ok) throw new Error(shareData.error || 'Không thể tải cấu hình chia sẻ.');

      const detail: ShareDetail = shareData.share;
      setShare(detail);
      setClasses(clsData.classes ?? []);
      setAccessMode(detail.accessMode || 'PUBLIC');
      setClassId(detail.classId ? String(detail.classId) : '');
      setLinkActive(detail.linkActive !== false);
      setOpenAt(toDatetimeLocalValue(detail.openAt));
      setCloseAt(toDatetimeLocalValue(detail.closeAt));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải cấu hình chia sẻ.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, id]);

  useEffect(() => {
    void loadShareData();
  }, [loadShareData]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const fullShareUrl = share
    ? `${window.location.origin}/exam/${share.examCode}/intro`
    : '';

  const handleCopyLink = async () => {
    if (!fullShareUrl) return;
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(fullShareUrl);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = fullShareUrl;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setToast('Đã sao chép');
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      setError('Trình duyệt không cho phép tự động sao chép, hãy copy trực tiếp từ ô liên kết.');
    }
  };

  const handleWebShare = async () => {
    if (!fullShareUrl || !share || !('share' in navigator)) return;
    try {
      await navigator.share({
        title: `Làm bài thi: ${share.title}`,
        text: `Tham gia làm đề thi "${share.title}" trên OnThi247`,
        url: fullShareUrl,
      });
    } catch {
      // user cancelled native share
    }
  };

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (!share) return;
    setError('');
    setSaving(true);
    try {
      const res = await apiFetch(`/api/exams/${share.id}/share`, {
        method: 'PATCH',
        body: JSON.stringify({
          accessMode,
          classId: classId ? Number(classId) : null,
          linkActive,
          openAt: openAt ? new Date(openAt).toISOString() : null,
          closeAt: closeAt ? new Date(closeAt).toISOString() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu cấu hình liên kết.');
      setShare((prev) =>
        prev
          ? {
              ...prev,
              accessMode: data.share.accessMode,
              classId: data.share.classId,
              linkActive: data.share.linkActive,
              openAt: data.share.openAt,
              closeAt: data.share.closeAt,
              availability: data.share.availability,
            }
          : prev,
      );
      setToast('Đã cập nhật cấu hình liên kết đề thi');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi lưu cấu hình.');
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerateCode = async () => {
    if (!share) return;
    setError('');
    setRegenerating(true);
    try {
      const res = await apiFetch(`/api/exams/${share.id}/regenerate-code`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tạo lại mã liên kết.');
      setShare((prev) =>
        prev
          ? {
              ...prev,
              examCode: data.examCode,
              linkActive: data.linkActive,
              sharePath: data.sharePath,
            }
          : prev,
      );
      setLinkActive(Boolean(data.linkActive));
      setConfirmRegenerate(false);
      setToast(`Đã tạo lại link mới (${data.examCode}). Link cũ đã bị vô hiệu hóa.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo lại mã link.');
    } finally {
      setRegenerating(false);
    }
  };

  const zaloShareHref = `https://zalo.me/share?url=${encodeURIComponent(fullShareUrl)}`;
  const messengerShareHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(fullShareUrl)}`;

  return (
    <AppShell
      title="Chia sẻ đề thi & Mã QR"
      breadcrumb="Đề thi / Link chia sẻ"
      immersiveBackdrop={<IrisRobotBackdrop className="fixed inset-0 z-0 lg:left-64" />}
      action={
        <div className="flex items-center gap-2">
          {share && (
            <Link
              to={`/teacher/exams/${share.id}/report`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/[0.06] text-white text-xs sm:text-sm font-medium hover:bg-white/[0.12] whitespace-nowrap"
            >
              <BarChart3 className="w-4 h-4" aria-hidden="true" />
              <span>Báo cáo &amp; Điểm</span>
            </Link>
          )}
          <Link
            to="/teacher/exams"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#c8c8d4] hover:text-white whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Danh sách đề</span>
          </Link>
        </div>
      }
    >
      {loading ? (
        <div className="h-64 rounded-xl bg-[#12131a]/75 border border-white/[0.08] animate-pulse" />
      ) : !share ? (
        <div role="alert" className="p-6 rounded-xl bg-red-950/75 border border-red-500/30 text-red-200">
          {error || 'Không tìm thấy đề thi.'}
        </div>
      ) : (
        <div className="space-y-6">
          {toast && (
            <div
              role="status"
              aria-live="polite"
              className="p-3.5 rounded-lg bg-emerald-950/75 border border-emerald-500/35 text-sm font-medium text-emerald-200 flex items-center gap-2"
            >
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{toast}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-950/75 border border-red-500/35 text-sm text-red-200"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Link + QR + Social Share */}
            <section className="lg:col-span-6 p-6 rounded-2xl bg-[#12131a]/72 border border-white/[0.09] text-white space-y-5 shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#a3a3b2]">
                  <span className={`font-semibold ${formatAvailability(share.availability).textClass}`}>
                    {formatAvailability(share.availability).label}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{share.subjectName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{share.totalQuestions} câu · {share.duration} phút</span>
                </div>
                <h2 className="text-xl font-bold text-white">{share.title}</h2>
              </div>

              {/* Exam Share Code + Full URL */}
              <div className="p-4 rounded-xl bg-[#0b0b11]/75 border border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#a3a3b2]">
                    Mã đề chia sẻ
                  </span>
                  <span className="font-mono text-base font-bold tracking-widest px-2.5 py-0.5 rounded bg-[#7c4dff]/20 border border-[#8f66ff]/35 text-[#c9b8ff]">
                    {share.examCode}
                  </span>
                </div>

                <div>
                  <label htmlFor="share-url-input" className="block text-xs font-semibold text-[#c8c8d4] mb-1.5">
                    Liên kết gửi cho học sinh
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="share-url-input"
                      type="text"
                      readOnly
                      value={fullShareUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="flex-1 px-3 py-2 rounded-lg border border-white/10 bg-[#12131a] text-white text-xs sm:text-sm font-mono focus:outline-none focus:border-[#8f66ff]"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-b from-[#8f66ff] to-[#7c4dff] hover:brightness-110 text-white text-xs sm:text-sm font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-transform hover:-translate-y-0.5 whitespace-nowrap shrink-0"
                    >
                      {copied ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
                      <span>{copied ? 'Đã sao chép' : 'Copy link'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* QR Code & Social Intents (Iris Violet Theme) */}
              <div className="flex flex-col sm:flex-row items-center gap-6 p-4 rounded-2xl bg-[#0e0f17]/78 border border-[#8f66ff]/25">
                <div className="relative p-2.5 rounded-2xl bg-gradient-to-b from-[#1e1836] to-[#110e1f] border border-[#8f66ff]/45 shadow-[0_0_32px_rgba(124,77,255,0.32)] shrink-0">
                  <div className="p-2.5 bg-white rounded-xl ring-1 ring-[#c9b8ff]/60">
                    <QRCodeSVG
                      value={fullShareUrl}
                      size={152}
                      level="H"
                      bgColor="#ffffff"
                      fgColor="#1f1147"
                      imageSettings={{
                        src: QR_CENTER_ORB_DATA_URI,
                        height: 30,
                        width: 30,
                        excavate: true,
                      }}
                      aria-label={`Mã QR dẫn tới đề thi ${share.title}`}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        background:
                          'radial-gradient(circle at 32% 28%, #c9b8ff 0%, #8b6cff 38%, #5b3df0 72%, #3a24b8 100%)',
                        boxShadow: '0 0 10px rgba(124,77,255,0.7)',
                      }}
                      aria-hidden="true"
                    />
                    <span className="font-mono text-[11px] font-semibold tracking-widest text-[#c9b8ff]">
                      {share.examCode}
                    </span>
                  </div>
                </div>
                <div className="space-y-3 flex-1 min-w-0 text-center sm:text-left">
                  <div>
                    <p className="text-sm font-bold text-white">Quét mã QR để vào thi nhanh</p>
                    <p className="text-xs text-[#a3a3b2] mt-0.5">
                      Học sinh dùng camera điện thoại hoặc Zalo quét mã để mở trang làm bài ngay lập tức.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    <a
                      href={zaloShareHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#8f66ff]/35 bg-[#7c4dff]/15 text-[#c9b8ff] text-xs font-semibold hover:bg-[#7c4dff]/25"
                    >
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Chia sẻ qua Zalo</span>
                    </a>

                    <a
                      href={messengerShareHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-400/30 bg-indigo-500/15 text-indigo-200 text-xs font-semibold hover:bg-indigo-500/25"
                    >
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Chia sẻ qua Messenger</span>
                    </a>

                    {'share' in navigator && (
                      <button
                        type="button"
                        onClick={handleWebShare}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.05] text-[#c8c8d4] text-xs font-semibold hover:bg-white/[0.1] hover:text-white"
                      >
                        <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Chia sẻ khác</span>
                      </button>
                    )}

                    <Link
                      to={`/exam/${share.examCode}/intro`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.05] text-[#c8c8d4] text-xs font-semibold hover:bg-white/[0.1] hover:text-white"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Xem thử link học sinh</span>
                    </Link>
                  </div>
                </div>
              </div>

              {/* Regenerate Link */}
              <div className="pt-3 border-t border-white/[0.08]">
                {!confirmRegenerate ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[#a3a3b2]">
                      Nếu lộ đề ngoài ý muốn, bạn có thể đổi sang mã link mới để vô hiệu hóa link cũ.
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmRegenerate(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-400/40 bg-amber-500/10 text-amber-200 text-xs font-semibold hover:bg-amber-500/20 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tạo lại link mới</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-lg bg-amber-950/60 border border-amber-500/35 space-y-2.5">
                    <p className="text-xs font-medium text-amber-200">
                      Liên kết cũ (<span className="font-mono font-bold">{share.examCode}</span>) sẽ ngừng hoạt động ngay lập tức. Xác nhận tạo lại link mới?
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={regenerating}
                        onClick={handleRegenerateCode}
                        className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-60"
                      >
                        {regenerating ? 'Đang tạo...' : 'Xác nhận tạo link mới'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRegenerate(false)}
                        className="px-3 py-1.5 rounded-lg border border-white/15 text-[#c8c8d4] text-xs font-medium hover:bg-white/10"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Right: Access Mode & Validity Form */}
            <form
              onSubmit={handleSaveConfig}
              className="lg:col-span-6 p-6 rounded-2xl bg-[#12131a]/72 border border-white/[0.09] text-white space-y-5 shadow-[0_20px_50px_rgba(0,0,0,0.45)]"
            >
              <h2 className="text-base font-bold text-white">Cấu hình quyền truy cập &amp; hiệu lực link</h2>

              <div className="space-y-2.5">
                <span className="block text-xs font-semibold text-[#c8c8d4]">Đối tượng được phép vào làm bài</span>

                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    accessMode === 'PUBLIC'
                      ? 'border-[#8f66ff] bg-[#7c4dff]/15'
                      : 'border-white/[0.08] bg-[#0b0b11]/50 hover:bg-white/[0.05]'
                  }`}
                >
                  <input
                    type="radio"
                    name="access-mode"
                    checked={accessMode === 'PUBLIC'}
                    onChange={() => setAccessMode('PUBLIC')}
                    className="mt-1 w-4 h-4 accent-[#7c4dff]"
                  />
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                      <Globe className="w-4 h-4 text-[#a98bff]" aria-hidden="true" />
                      <span>Công khai (Khách không cần tài khoản)</span>
                    </div>
                    <p className="text-xs text-[#a3a3b2]">
                      Ai có link cũng làm được, thí sinh tự nhập Họ tên + Lớp trước khi bắt đầu.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    accessMode === 'LOGIN_REQUIRED'
                      ? 'border-[#8f66ff] bg-[#7c4dff]/15'
                      : 'border-white/[0.08] bg-[#0b0b11]/50 hover:bg-white/[0.05]'
                  }`}
                >
                  <input
                    type="radio"
                    name="access-mode"
                    checked={accessMode === 'LOGIN_REQUIRED'}
                    onChange={() => setAccessMode('LOGIN_REQUIRED')}
                    className="mt-1 w-4 h-4 accent-[#7c4dff]"
                  />
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                      <Lock className="w-4 h-4 text-[#a98bff]" aria-hidden="true" />
                      <span>Yêu cầu đăng nhập</span>
                    </div>
                    <p className="text-xs text-[#a3a3b2]">
                      Học sinh phải đăng nhập tài khoản OnThi247 mới làm được bài qua link.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    accessMode === 'CLASS_ONLY'
                      ? 'border-[#8f66ff] bg-[#7c4dff]/15'
                      : 'border-white/[0.08] bg-[#0b0b11]/50 hover:bg-white/[0.05]'
                  }`}
                >
                  <input
                    type="radio"
                    name="access-mode"
                    checked={accessMode === 'CLASS_ONLY'}
                    onChange={() => setAccessMode('CLASS_ONLY')}
                    className="mt-1 w-4 h-4 accent-[#7c4dff]"
                  />
                  <div className="space-y-2 flex-1">
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                        <Users className="w-4 h-4 text-[#a98bff]" aria-hidden="true" />
                        <span>Chỉ học sinh trong lớp chỉ định</span>
                      </div>
                      <p className="text-xs text-[#a3a3b2]">
                        Giới hạn học sinh đã tham gia lớp mới truy cập được đề thi này.
                      </p>
                    </div>
                    {accessMode === 'CLASS_ONLY' && (
                      <select
                        value={classId}
                        onChange={(e) => setClassId(e.target.value)}
                        required
                        aria-label="Chọn lớp học được phép làm bài"
                        className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#0b0b11] text-white text-xs sm:text-sm focus:outline-none focus:border-[#8f66ff]"
                      >
                        <option value="">-- Chọn lớp học --</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </label>
              </div>

              {/* Time Validity */}
              <div className="space-y-3 pt-2 border-t border-white/[0.08]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#c8c8d4]">Thời gian hiệu lực (đồng bộ lịch mở/đóng đề)</span>
                  {(openAt || closeAt) && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenAt('');
                        setCloseAt('');
                      }}
                      className="text-xs font-semibold text-[#a98bff] hover:underline"
                    >
                      Đặt không giới hạn
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="share-open-at" className="block text-xs text-[#a3a3b2] mb-1">
                      Mở từ lúc
                    </label>
                    <input
                      id="share-open-at"
                      type="datetime-local"
                      value={openAt}
                      onChange={(e) => setOpenAt(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-white/10 bg-[#0b0b11] text-white text-xs [color-scheme:dark] focus:outline-none focus:border-[#8f66ff]"
                    />
                  </div>
                  <div>
                    <label htmlFor="share-close-at" className="block text-xs text-[#a3a3b2] mb-1">
                      Đóng vào lúc
                    </label>
                    <input
                      id="share-close-at"
                      type="datetime-local"
                      value={closeAt}
                      onChange={(e) => setCloseAt(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-white/10 bg-[#0b0b11] text-white text-xs [color-scheme:dark] focus:outline-none focus:border-[#8f66ff]"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-[#a3a3b2]">
                  Hiện tại: Mở {formatDateTimeVi(share.openAt)} · Đóng {formatDateTimeVi(share.closeAt)}
                </p>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-[#e4e4ee] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={linkActive}
                  onChange={(e) => setLinkActive(e.target.checked)}
                  className="w-4 h-4 accent-[#7c4dff]"
                />
                <span>Cho phép truy cập liên kết này</span>
              </label>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 px-4 rounded-full bg-gradient-to-b from-[#8f66ff] to-[#7c4dff] hover:brightness-110 text-white text-sm font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-transform hover:-translate-y-0.5 disabled:opacity-60"
              >
                {saving ? 'Đang lưu cấu hình...' : 'Lưu cấu hình chia sẻ'}
              </button>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
