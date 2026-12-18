import type { ExamAvailability } from '../utils/examLogic';

export function formatRoleLabel(role: string): string {
  if (role === 'ADMIN') return 'Quản trị viên';
  if (role === 'TEACHER') return 'Giáo viên';
  if (role === 'PARENT') return 'Phụ huynh';
  return 'Học sinh';
}

export function formatQuestionType(type: string): string {
  switch (type) {
    case 'SINGLE_CHOICE':
      return 'Một đáp án';
    case 'MULTI_CHOICE':
      return 'Nhiều đáp án';
    case 'TRUE_FALSE':
      return 'Đúng / Sai (cũ)';
    case 'TRUE_FALSE_GROUP':
      return 'Đúng / Sai nhiều ý';
    case 'SHORT_ANSWER_NUMBER':
      return 'Trả lời ngắn (Số)';
    case 'FILL_BLANK':
      return 'Điền khuyết';
    case 'MATCHING':
      return 'Nối cặp (Kéo thả)';
    case 'IMAGE_HOTSPOT':
      return 'Điểm nóng trên ảnh';
    default:
      return type;
  }
}

export function formatShuffleMode(mode?: string | null): string {
  switch (mode) {
    case 'PARTIAL_BY_SECTION':
      return 'Trộn theo từng phần';
    case 'GROUP':
      return 'Giữ nguyên nhóm câu';
    case 'FIXED_VARIANTS':
      return 'Mã đề cố định (101, 102...)';
    case 'FULL':
    default:
      return 'Trộn ngẫu nhiên toàn bộ';
  }
}

export function formatProctoringEventType(type: string): string {
  switch (type) {
    case 'TAB_SWITCH':
      return 'Chuyển tab / rời cửa sổ';
    case 'FULLSCREEN_EXIT':
      return 'Thoát toàn màn hình';
    case 'COPY_ATTEMPT':
      return 'Sao chép / chuột phải';
    case 'MULTIPLE_DEVICE':
      return 'Đăng nhập trùng thiết bị';
    case 'CAMERA_SNAPSHOT':
      return 'Ảnh giám sát webcam';
    case 'FACE_NOT_DETECTED':
      return 'Không phát hiện khuôn mặt';
    case 'MIC_ANOMALY':
      return 'Âm thanh bất thường';
    default:
      return type;
  }
}

export function formatAccessMode(mode: string): string {
  switch (mode) {
    case 'PUBLIC':
      return 'Công khai (Khách & Học sinh)';
    case 'LOGIN_REQUIRED':
      return 'Yêu cầu đăng nhập';
    case 'CLASS_ONLY':
      return 'Chỉ học sinh trong lớp';
    default:
      return mode;
  }
}

export function formatNumericFormat(format?: string | null): string {
  switch (format) {
    case 'INTEGER':
      return 'Số nguyên';
    case 'FRACTION':
      return 'Phân số';
    case 'DECIMAL':
      return 'Số thập phân';
    default:
      return 'Số';
  }
}

export function formatDifficulty(diff: string): string {
  switch (diff) {
    case 'EASY':
      return 'Dễ';
    case 'MEDIUM':
      return 'Trung bình';
    case 'HARD':
      return 'Khó';
    default:
      return diff;
  }
}

export function formatResultMode(mode: string): string {
  switch (mode) {
    case 'IMMEDIATE':
      return 'Xem ngay sau khi nộp';
    case 'AFTER_CLOSE':
      return 'Mở đáp án khi đề đóng';
    case 'MANUAL':
      return 'Giáo viên công bố thủ công';
    default:
      return mode;
  }
}

export function formatExamMode(mode?: string | null): string {
  switch (mode) {
    case 'PRACTICE':
      return 'Luyện tập';
    case 'BOTH':
      return 'Thi & Luyện tập';
    case 'EXAM':
    default:
      return 'Thi thử';
  }
}

export function formatAvailability(status: ExamAvailability | string): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'OPEN':
      return {
        label: 'Đang mở',
        textClass: 'text-emerald-700 dark:text-emerald-400',
      };
    case 'UPCOMING':
      return {
        label: 'Sắp diễn ra',
        textClass: 'text-amber-700 dark:text-amber-400',
      };
    case 'CLOSED':
      return {
        label: 'Đã đóng',
        textClass: 'text-slate-500 dark:text-slate-400',
      };
    default:
      return {
        label: status,
        textClass: 'text-slate-600 dark:text-slate-300',
      };
  }
}

export function formatDateTimeVi(value: string | Date | null | undefined): string {
  if (!value) return 'Không giới hạn';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatDurationSeconds(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins} phút ${String(secs).padStart(2, '0')} giây`;
}
