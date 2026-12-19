import { useState, type FormEvent } from 'react';
import { Loader2, MessageCircleQuestion, Send, Sparkles, X } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { MathText } from './MathText';

interface ChatTurn {
  role: 'student' | 'tutor';
  content: string;
}

interface AiTutorDrawerProps {
  open: boolean;
  onClose: () => void;
  examId?: number | null;
  questionId: number;
  questionContent: string;
  contextMode: 'PRACTICE' | 'RESULT' | 'ADAPTIVE';
}

const QUICK_PROMPTS = [
  'Tại sao đáp án đúng lại chính xác?',
  'Vì sao các đáp án còn lại sai?',
  'Cho mình một ví dụ khác dễ hiểu hơn.',
];

export function AiTutorDrawer({
  open,
  onClose,
  examId,
  questionId,
  questionContent,
  contextMode,
}: AiTutorDrawerProps) {
  const { apiFetch } = useAuthStore();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const sendQuestion = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;
    setError('');
    setInput('');
    const nextHistory: ChatTurn[] = [...turns, { role: 'student', content: trimmed }];
    setTurns(nextHistory);
    setLoading(true);
    try {
      const res = await apiFetch('/api/tutor/ask', {
        method: 'POST',
        body: JSON.stringify({
          examId: examId ?? null,
          questionId,
          studentQuestion: trimmed,
          contextMode,
          history: turns,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gia sư AI không trả lời được.');
      setTurns([...nextHistory, { role: 'tutor', content: data.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi kết nối Gia sư AI.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gia sư AI giải thích câu hỏi"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg max-h-[85vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-blue-50/70 dark:bg-blue-950/30">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Gia sư AI giải thích câu hỏi
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                Chỉ trả lời xoay quanh câu hỏi #{questionId}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng gia sư AI"
            className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 max-h-24 overflow-y-auto">
          <MathText text={questionContent} />
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[200px]">
          {turns.length === 0 && (
            <div className="space-y-3 text-center py-4">
              <MessageCircleQuestion className="w-7 h-7 mx-auto text-blue-600/70 dark:text-blue-400/70" aria-hidden="true" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Chọn câu hỏi gợi ý hoặc tự đặt câu hỏi về phần bạn chưa rõ:
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => void sendQuestion(qp)}
                    className="px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200 text-xs font-medium hover:bg-blue-100 dark:hover:bg-blue-900/40"
                  >
                    {qp}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((turn, idx) => (
            <div
              key={idx}
              className={`flex ${turn.role === 'student' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                  turn.role === 'student'
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                }`}
              >
                <MathText text={turn.content} />
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Gia sư AI đang phân tích câu hỏi...</span>
            </div>
          )}

          {error && (
            <div role="alert" className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Nhập câu hỏi về bài này..."
            className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Gửi câu hỏi"
            className="inline-flex items-center justify-center p-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
