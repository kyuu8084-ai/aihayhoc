import { create } from 'zustand';
import type { ProctoringConfig, QuestionType } from '../utils/examLogic';

export interface ActiveExamStatement {
  id: number;
  label: string;
  content: string;
  order: number;
}

export interface ActiveExamMatchingPair {
  id: number;
  leftItem: string;
  order: number;
}

export interface ActiveExamHotspot {
  id: number;
  x: number;
  y: number;
  order: number;
}

export interface ActiveExamQuestion {
  id: number;
  content: string;
  imageUrl: string | null;
  baseImageUrl?: string | null;
  type: QuestionType;
  difficulty: string;
  chapter: string | null;
  section?: string | null;
  group?: { id: number; title: string; context: string | null };
  points: number;
  options: { id: number; content: string; order: number }[];
  statements?: ActiveExamStatement[];
  matchingPairs?: ActiveExamMatchingPair[];
  shuffledRightOptions?: string[];
  hotspots?: ActiveExamHotspot[];
  shuffledHotspotLabels?: string[];
  answerFormat?: string | null;
  unit?: string | null;
}

interface ExamTakeState {
  submissionId: number | null;
  examCode: string | null;
  examTitle: string;
  durationMinutes: number;
  guestToken: string | null;
  proctoringEnabled: boolean;
  proctoringConfig: ProctoringConfig | null;
  deviceToken: string | null;
  variantCode: string | null;
  violationCount: number;
  questions: ActiveExamQuestion[];
  currentIndex: number;
  answers: Record<string, string[]>;
  flagged: number[];
  tabSwitchCount: number;
  secondsLeft: number;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  initSession: (payload: {
    submissionId: number;
    examCode?: string | null;
    examTitle: string;
    durationMinutes: number;
    startedAt: string;
    guestToken?: string | null;
    proctoringEnabled?: boolean;
    proctoringConfig?: ProctoringConfig | null;
    deviceToken?: string | null;
    variantCode?: string | null;
    violationCount?: number;
    questions: ActiveExamQuestion[];
    serverAnswers: Record<string, string[]>;
    serverFlagged: number[];
    serverTabSwitchCount: number;
  }) => void;
  setCurrentIndex: (index: number) => void;
  setAnswer: (questionId: number, values: string[]) => void;
  toggleFlag: (questionId: number) => void;
  incrementTabSwitch: () => number;
  setViolationCount: (count: number) => void;
  tickSecond: () => number;
  setSaveStatus: (status: 'idle' | 'saving' | 'saved' | 'error') => void;
  clearSession: (submissionId?: number) => void;
}

function getDraftKey(subId: number): string {
  return `onthi247_draft_${subId}`;
}

export function getGuestTokenStorageKey(subId: number | string): string {
  return `onthi247_guest_token_${subId}`;
}

export function getGuestExamCodeStorageKey(subId: number | string): string {
  return `onthi247_guest_exam_${subId}`;
}

export function loadStoredGuestToken(subId: number | string): string | null {
  try {
    return sessionStorage.getItem(getGuestTokenStorageKey(subId));
  } catch {
    return null;
  }
}

export function saveStoredGuestToken(
  subId: number | string,
  token: string,
  examCode?: string | null,
): void {
  try {
    sessionStorage.setItem(getGuestTokenStorageKey(subId), token);
    if (examCode) {
      sessionStorage.setItem(getGuestExamCodeStorageKey(subId), examCode);
    }
  } catch {
    // ignore storage errors
  }
}

function persistDraft(
  subId: number,
  answers: Record<string, string[]>,
  flagged: number[],
  tabSwitchCount: number,
) {
  try {
    localStorage.setItem(
      getDraftKey(subId),
      JSON.stringify({ answers, flagged, tabSwitchCount, updatedAt: Date.now() }),
    );
  } catch {
    // ignore quota error
  }
}

export const useExamStore = create<ExamTakeState>((set, get) => ({
  submissionId: null,
  examCode: null,
  examTitle: '',
  durationMinutes: 45,
  guestToken: null,
  proctoringEnabled: false,
  proctoringConfig: null,
  deviceToken: null,
  variantCode: null,
  violationCount: 0,
  questions: [],
  currentIndex: 0,
  answers: {},
  flagged: [],
  tabSwitchCount: 0,
  secondsLeft: 0,
  saveStatus: 'idle',

  initSession: ({
    submissionId,
    examCode = null,
    examTitle,
    durationMinutes,
    startedAt,
    guestToken = null,
    proctoringEnabled = false,
    proctoringConfig = null,
    deviceToken = null,
    variantCode = null,
    violationCount = 0,
    questions,
    serverAnswers,
    serverFlagged,
    serverTabSwitchCount,
  }) => {
    let mergedAnswers = { ...serverAnswers };
    let mergedFlagged = [...serverFlagged];
    let mergedTabSwitches = serverTabSwitchCount;

    const resolvedGuestToken = guestToken ?? loadStoredGuestToken(submissionId);
    if (resolvedGuestToken) {
      saveStoredGuestToken(submissionId, resolvedGuestToken, examCode);
    }

    try {
      const raw = localStorage.getItem(getDraftKey(submissionId));
      if (raw) {
        const draft = JSON.parse(raw) as {
          answers?: Record<string, string[]>;
          flagged?: number[];
          tabSwitchCount?: number;
        };
        if (draft.answers) {
          mergedAnswers = { ...mergedAnswers, ...draft.answers };
        }
        if (Array.isArray(draft.flagged) && draft.flagged.length > mergedFlagged.length) {
          mergedFlagged = draft.flagged;
        }
        if (typeof draft.tabSwitchCount === 'number' && draft.tabSwitchCount > mergedTabSwitches) {
          mergedTabSwitches = draft.tabSwitchCount;
        }
      }
    } catch {
      // ignore invalid draft
    }

    const elapsedSec = Math.max(
      0,
      Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000),
    );
    const totalSec = durationMinutes * 60;
    const remaining = Math.max(0, totalSec - elapsedSec);

    set({
      submissionId,
      examCode,
      examTitle,
      durationMinutes,
      guestToken: resolvedGuestToken,
      proctoringEnabled: Boolean(proctoringEnabled),
      proctoringConfig: proctoringConfig ?? null,
      deviceToken: deviceToken ?? null,
      variantCode: variantCode ?? null,
      violationCount: violationCount ?? 0,
      questions,
      currentIndex: 0,
      answers: mergedAnswers,
      flagged: mergedFlagged,
      tabSwitchCount: mergedTabSwitches,
      secondsLeft: remaining,
      saveStatus: 'idle',
    });
  },

  setCurrentIndex: (index) => set({ currentIndex: index }),

  setAnswer: (questionId, values) => {
    const { submissionId, answers, flagged, tabSwitchCount } = get();
    const nextAnswers = { ...answers, [String(questionId)]: values };
    set({ answers: nextAnswers, saveStatus: 'saving' });
    if (submissionId) {
      persistDraft(submissionId, nextAnswers, flagged, tabSwitchCount);
    }
  },

  toggleFlag: (questionId) => {
    const { submissionId, answers, flagged, tabSwitchCount } = get();
    const nextFlagged = flagged.includes(questionId)
      ? flagged.filter((id) => id !== questionId)
      : [...flagged, questionId];
    set({ flagged: nextFlagged, saveStatus: 'saving' });
    if (submissionId) {
      persistDraft(submissionId, answers, nextFlagged, tabSwitchCount);
    }
  },

  incrementTabSwitch: () => {
    const { submissionId, answers, flagged, tabSwitchCount } = get();
    const next = tabSwitchCount + 1;
    set({ tabSwitchCount: next });
    if (submissionId) {
      persistDraft(submissionId, answers, flagged, next);
    }
    return next;
  },

  setViolationCount: (violationCount) => set({ violationCount }),

  tickSecond: () => {
    const next = Math.max(0, get().secondsLeft - 1);
    set({ secondsLeft: next });
    return next;
  },

  setSaveStatus: (saveStatus) => set({ saveStatus }),

  clearSession: (subId) => {
    const targetId = subId ?? get().submissionId;
    if (targetId) {
      try {
        localStorage.removeItem(getDraftKey(targetId));
      } catch {
        // ignore
      }
    }
    set({
      submissionId: null,
      examCode: null,
      guestToken: null,
      proctoringEnabled: false,
      proctoringConfig: null,
      deviceToken: null,
      variantCode: null,
      violationCount: 0,
      questions: [],
      answers: {},
      flagged: [],
      tabSwitchCount: 0,
      secondsLeft: 0,
      saveStatus: 'idle',
    });
  },
}));
