import { useEffect, useState } from 'react';
import { Contrast, Minus, Plus, Type, Volume2, VolumeX } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';

export interface A11yPrefs {
  fontScale: number;
  dyslexiaFont: boolean;
  highContrast: boolean;
  ttsRate: number;
}

const DEFAULT_PREFS: A11yPrefs = {
  fontScale: 1,
  dyslexiaFont: false,
  highContrast: false,
  ttsRate: 1,
};

const STORAGE_KEY = 'onthi247_a11y_prefs';

function readLocalPrefs(): A11yPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<A11yPrefs>;
    return {
      fontScale: typeof p.fontScale === 'number' ? Math.max(0.85, Math.min(1.5, p.fontScale)) : 1,
      dyslexiaFont: Boolean(p.dyslexiaFont),
      highContrast: Boolean(p.highContrast),
      ttsRate: typeof p.ttsRate === 'number' ? Math.max(0.6, Math.min(1.5, p.ttsRate)) : 1,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function applyA11yToDocument(prefs: A11yPrefs) {
  const html = document.documentElement;
  html.style.fontSize = `${Math.round(prefs.fontScale * 100)}%`;
  html.classList.toggle('font-dyslexia', prefs.dyslexiaFont);
  html.classList.toggle('high-contrast', prefs.highContrast);
}

export function AccessibilityToolbar({ readAloudText }: { readAloudText?: string }) {
  const { user, apiFetch } = useAuthStore();
  const [prefs, setPrefs] = useState<A11yPrefs>(readLocalPrefs);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    applyA11yToDocument(prefs);
  }, [prefs]);

  useEffect(() => {
    if (!user) return;
    apiFetch('/api/auth/accessibility')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.prefs) {
          setPrefs(d.prefs);
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(d.prefs));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
  }, [apiFetch, user]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const updatePrefs = (patch: Partial<A11yPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    if (user) {
      apiFetch('/api/auth/accessibility', {
        method: 'PATCH',
        body: JSON.stringify(next),
      }).catch(() => {});
    }
  };

  const handleToggleSpeak = () => {
    if (!readAloudText || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const cleanText = readAloudText.replace(/\$+/g, ' ').replace(/\s+/g, ' ').trim();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = 'vi-VN';
    utter.rate = prefs.ttsRate;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  return (
    <div
      role="toolbar"
      aria-label="Công cụ hỗ trợ đọc và trợ năng"
      className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
    >
      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
        Trợ năng:
      </span>

      <button
        type="button"
        onClick={() => updatePrefs({ fontScale: Math.max(0.85, Math.round((prefs.fontScale - 0.1) * 100) / 100) })}
        aria-label="Giảm cỡ chữ"
        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
      >
        <Minus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <span className="font-mono text-[11px] w-10 text-center tabular-nums">
        {Math.round(prefs.fontScale * 100)}%
      </span>
      <button
        type="button"
        onClick={() => updatePrefs({ fontScale: Math.min(1.4, Math.round((prefs.fontScale + 0.1) * 100) / 100) })}
        aria-label="Tăng cỡ chữ"
        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
      >
        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => updatePrefs({ dyslexiaFont: !prefs.dyslexiaFont })}
        aria-pressed={prefs.dyslexiaFont}
        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium transition-colors ${
          prefs.dyslexiaFont
            ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Type className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Font dễ đọc</span>
      </button>

      <button
        type="button"
        onClick={() => updatePrefs({ highContrast: !prefs.highContrast })}
        aria-pressed={prefs.highContrast}
        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium transition-colors ${
          prefs.highContrast
            ? 'border-slate-900 dark:border-white bg-slate-900 dark:bg-white text-white dark:text-slate-900'
            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Contrast className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Tương phản cao</span>
      </button>

      {readAloudText && (
        <button
          type="button"
          onClick={handleToggleSpeak}
          aria-pressed={speaking}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium transition-colors ${
            speaking
              ? 'border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {speaking ? (
            <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{speaking ? 'Dừng đọc' : 'Đọc câu hỏi'}</span>
        </button>
      )}
    </div>
  );
}
