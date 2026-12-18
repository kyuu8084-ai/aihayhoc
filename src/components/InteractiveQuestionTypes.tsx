import { useState, type DragEvent } from 'react';
import { CheckCircle2, GripVertical, Link2, MapPin, X, XCircle } from 'lucide-react';
import { MathText } from './MathText';
import { ResilientImage } from './ResilientImage';
import { parseKeyedTextSelections } from '../utils/examLogic';

export interface MatchingPairItem {
  id: number;
  leftItem: string;
  rightItem?: string;
}

export function MatchingQuestionControl({
  pairs,
  rightOptions,
  selectedValues,
  onChange,
  disabled = false,
  revealAnswers = false,
}: {
  pairs: MatchingPairItem[];
  rightOptions: string[];
  selectedValues: string[];
  onChange?: (nextValues: string[]) => void;
  disabled?: boolean;
  revealAnswers?: boolean;
}) {
  const [activeLeftId, setActiveLeftId] = useState<number | null>(null);
  const [draggedRight, setDraggedRight] = useState<string | null>(null);

  const selectionMap = parseKeyedTextSelections(selectedValues);

  const assignPair = (pairId: number, rightText: string) => {
    if (disabled || !onChange) return;
    const nextMap = new Map(selectionMap);
    // If another left row already holds this exact right option text (when unique), swap or clear it
    for (const [k, v] of nextMap.entries()) {
      if (k !== pairId && v === rightText) {
        nextMap.delete(k);
      }
    }
    nextMap.set(pairId, rightText);
    const nextArr = Array.from(nextMap.entries()).map(([id, val]) => `${id}:${val}`);
    onChange(nextArr);
    setActiveLeftId(null);
  };

  const clearPair = (pairId: number) => {
    if (disabled || !onChange) return;
    const nextMap = new Map(selectionMap);
    nextMap.delete(pairId);
    onChange(Array.from(nextMap.entries()).map(([id, val]) => `${id}:${val}`));
  };

  const usedValues = new Set(Array.from(selectionMap.values()));

  return (
    <div className="space-y-4">
      {!disabled && (
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Kéo thẻ bên dưới thả vào vế tương ứng, hoặc bấm chọn vế trái rồi bấm thẻ cần nối:
          </p>
          <div className="flex flex-wrap gap-2">
            {rightOptions.map((optText, idx) => {
              const isUsed = usedValues.has(optText);
              return (
                <button
                  key={`${optText}-${idx}`}
                  type="button"
                  draggable={!disabled}
                  onDragStart={(e: DragEvent<HTMLButtonElement>) => {
                    setDraggedRight(optText);
                    e.dataTransfer.setData('text/plain', optText);
                  }}
                  onDragEnd={() => setDraggedRight(null)}
                  onClick={() => {
                    if (activeLeftId !== null) {
                      assignPair(activeLeftId, optText);
                    } else {
                      const firstEmpty = pairs.find((p) => !selectionMap.has(p.id));
                      if (firstEmpty) assignPair(firstEmpty.id, optText);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs sm:text-sm font-medium transition-colors cursor-grab active:cursor-grabbing ${
                    isUsed
                      ? 'border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500'
                  }`}
                >
                  <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <MathText text={optText} />
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        {pairs.map((pair, idx) => {
          const picked = selectionMap.get(pair.id);
          const isMatchedRight =
            revealAnswers &&
            pair.rightItem !== undefined &&
            picked !== undefined &&
            picked.trim().toLowerCase() === pair.rightItem.trim().toLowerCase();

          return (
            <div
              key={pair.id}
              onDragOver={(e) => {
                if (!disabled) e.preventDefault();
              }}
              onDrop={(e) => {
                if (disabled) return;
                e.preventDefault();
                const dropped = e.dataTransfer.getData('text/plain') || draggedRight;
                if (dropped) assignPair(pair.id, dropped);
                setDraggedRight(null);
              }}
              className={`grid grid-cols-1 md:grid-cols-12 gap-2.5 items-stretch p-3 rounded-xl border transition-colors ${
                revealAnswers
                  ? isMatchedRight
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20'
                  : activeLeftId === pair.id
                    ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/25'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
              }`}
            >
              <button
                type="button"
                disabled={disabled}
                onClick={() => !disabled && setActiveLeftId(activeLeftId === pair.id ? null : pair.id)}
                className="md:col-span-5 text-left flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100"
              >
                <span className="w-6 h-6 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-mono font-bold flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <MathText text={pair.leftItem} />
                </span>
              </button>

              <div className="md:col-span-1 flex items-center justify-center text-slate-400">
                <Link2 className="w-4 h-4" aria-hidden="true" />
              </div>

              <div className="md:col-span-6 flex items-center justify-between gap-2">
                {disabled ? (
                  <div className="flex-1 text-xs sm:text-sm space-y-1">
                    <div className="flex items-center gap-1.5">
                      {revealAnswers &&
                        (isMatchedRight ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                        ))}
                      <span className="font-medium">
                        {picked ? <MathText text={picked} /> : <em className="text-slate-400">(Chưa nối)</em>}
                      </span>
                    </div>
                    {revealAnswers && !isMatchedRight && pair.rightItem && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        Đáp án đúng: <strong>{pair.rightItem}</strong>
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    <select
                      aria-label={`Chọn cặp nối cho mục ${idx + 1}`}
                      value={picked ?? ''}
                      onChange={(e) => {
                        if (e.target.value) assignPair(pair.id, e.target.value);
                        else clearPair(pair.id);
                      }}
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                    >
                      <option value="">-- Chọn hoặc thả đáp án --</option>
                      {rightOptions.map((optText, oIdx) => (
                        <option key={`${optText}-${oIdx}`} value={optText}>
                          {optText}
                        </option>
                      ))}
                    </select>
                    {picked && (
                      <button
                        type="button"
                        onClick={() => clearPair(pair.id)}
                        aria-label={`Bỏ chọn mục ${idx + 1}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface HotspotPinItem {
  id: number;
  x: number;
  y: number;
  label?: string;
}

export function HotspotQuestionControl({
  baseImageUrl,
  hotspots,
  labelChoices,
  selectedValues,
  onChange,
  disabled = false,
  revealAnswers = false,
}: {
  baseImageUrl: string | null | undefined;
  hotspots: HotspotPinItem[];
  labelChoices: string[];
  selectedValues: string[];
  onChange?: (nextValues: string[]) => void;
  disabled?: boolean;
  revealAnswers?: boolean;
}) {
  const [activeSpotId, setActiveSpotId] = useState<number | null>(hotspots[0]?.id ?? null);
  const selectionMap = parseKeyedTextSelections(selectedValues);

  const assignLabel = (spotId: number, labelText: string) => {
    if (disabled || !onChange) return;
    const nextMap = new Map(selectionMap);
    nextMap.set(spotId, labelText);
    onChange(Array.from(nextMap.entries()).map(([id, val]) => `${id}:${val}`));
  };

  return (
    <div className="space-y-4">
      {baseImageUrl && (
        <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 select-none">
          <ResilientImage
            src={baseImageUrl}
            alt="Hình ảnh điểm nóng cần gán nhãn"
            className="w-full h-auto max-h-[420px] object-contain mx-auto"
          />
          {hotspots.map((spot, idx) => {
            const picked = selectionMap.get(spot.id);
            const isSelected = activeSpotId === spot.id;
            const isRight =
              revealAnswers &&
              spot.label &&
              picked &&
              picked.trim().toLowerCase() === spot.label.trim().toLowerCase();

            return (
              <button
                key={spot.id}
                type="button"
                onClick={() => setActiveSpotId(spot.id)}
                style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
                aria-label={`Điểm ${idx + 1}${picked ? `: ${picked}` : ''}`}
                className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 px-2 py-1 rounded-full text-xs font-mono font-bold shadow-md border-2 transition-transform ${
                  revealAnswers
                    ? isRight
                      ? 'bg-emerald-600 text-white border-white'
                      : 'bg-rose-600 text-white border-white'
                    : isSelected
                      ? 'bg-blue-700 text-white border-white scale-110 ring-2 ring-blue-400'
                      : picked
                        ? 'bg-emerald-600 text-white border-white'
                        : 'bg-amber-500 text-white border-white'
                }`}
              >
                <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{idx + 1}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-2">
        {hotspots.map((spot, idx) => {
          const picked = selectionMap.get(spot.id);
          const isRight =
            revealAnswers &&
            spot.label &&
            picked &&
            picked.trim().toLowerCase() === spot.label.trim().toLowerCase();

          return (
            <div
              key={spot.id}
              onClick={() => setActiveSpotId(spot.id)}
              className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                revealAnswers
                  ? isRight
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20'
                  : activeSpotId === spot.id
                    ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
              }`}
            >
              <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100">
                Vị trí #{idx + 1}
              </span>

              {disabled ? (
                <div className="text-xs sm:text-sm flex flex-wrap items-center gap-2">
                  <span>
                    Bạn chọn: <strong>{picked || '(Bỏ trống)'}</strong>
                  </span>
                  {revealAnswers && spot.label && (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      · Đáp án: <strong>{spot.label}</strong>
                    </span>
                  )}
                </div>
              ) : (
                <select
                  aria-label={`Nhãn cho vị trí ${idx + 1}`}
                  value={picked ?? ''}
                  onChange={(e) => {
                    if (e.target.value) assignLabel(spot.id, e.target.value);
                  }}
                  className="sm:w-72 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                >
                  <option value="">-- Chọn nhãn chú thích --</option>
                  {labelChoices.map((lbl, lIdx) => (
                    <option key={`${lbl}-${lIdx}`} value={lbl}>
                      {lbl}
                    </option>
                  ))}
                </select>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
