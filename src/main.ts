import 'katex/dist/katex.min.css';
import './styles/main.css';

import { ALL_ITEMS, ITEM_BY_ID } from './bank';
import type { AnsweredRecord, DiagnosticItem, QuizStage, ResponseKind } from './bank/types';
import { createAnswerRecord, rankClustersByROI, replayHistory } from './engine/bayesian';
import { decodeReportToken, encodeReportToken } from './engine/codec';
import { selectNextQuestion } from './engine/selector';
import { renderQuizView } from './ui/quizView';
import { renderReportView } from './ui/reportView';

const STORAGE_ACTIVE_KEY = 'act_math_diag_active_v1';
const STORAGE_SEEN_KEY = 'act_math_diag_seen_v1';
const STORAGE_THEME_KEY = 'act_math_diag_theme_v1';

type ThemePref = 'auto' | 'light' | 'dark';

interface AppState {
  history: AnsweredRecord[];
  seenIds: Set<string>;
  isSharedView: boolean;
  currentItem: DiagnosticItem | null;
  currentStage: QuizStage;
  theme: ThemePref;
  confirmingRestart: boolean;
}

function loadSeenIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_SEEN_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function saveSeenIds(seen: Set<string>): void {
  try {
    // Keep most recent 95 items so pool rotates cleanly after multiple retakes
    const arr = Array.from(seen).slice(-95);
    localStorage.setItem(STORAGE_SEEN_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

function loadActiveHistory(): AnsweredRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_ACTIVE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((rec) => rec && typeof rec.itemId === 'string' && ITEM_BY_ID.has(rec.itemId));
    }
  } catch {
    // ignore
  }
  return [];
}

function saveActiveHistory(history: AnsweredRecord[]): void {
  try {
    localStorage.setItem(STORAGE_ACTIVE_KEY, JSON.stringify(history));
  } catch {
    // ignore
  }
}

function loadTheme(): ThemePref {
  try {
    const t = localStorage.getItem(STORAGE_THEME_KEY);
    if (t === 'light' || t === 'dark' || t === 'auto') return t;
  } catch {
    // ignore
  }
  return 'auto';
}

function applyTheme(pref: ThemePref): void {
  if (pref === 'auto') {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = pref;
  }
  try {
    localStorage.setItem(STORAGE_THEME_KEY, pref);
  } catch {
    // ignore
  }
}

function extractSharedTokenFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const qToken = params.get('r');
  if (qToken) return qToken;
  if (window.location.hash.startsWith('#r=')) {
    return decodeURIComponent(window.location.hash.slice(3));
  }
  return null;
}

function bootstrap(): void {
  const mainEl = document.getElementById('app-main');
  const headerActionsEl = document.getElementById('header-actions');
  if (!mainEl || !headerActionsEl) return;

  const sharedToken = extractSharedTokenFromUrl();
  const sharedHistory = sharedToken ? decodeReportToken(sharedToken, ITEM_BY_ID) : null;

  const state: AppState = {
    history: sharedHistory ?? loadActiveHistory(),
    seenIds: loadSeenIds(),
    isSharedView: Boolean(sharedHistory),
    currentItem: null,
    currentStage: 'screener',
    theme: loadTheme(),
    confirmingRestart: false,
  };

  applyTheme(state.theme);

  const runWithTransition = (mutator: () => void, focusHeading = true) => {
    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    if (!docWithVT.startViewTransition) {
      mutator();
      if (focusHeading) {
        document.getElementById('main-heading')?.focus();
      }
      return;
    }
    const transition = docWithVT.startViewTransition(() => {
      mutator();
    });
    transition.finished.finally(() => {
      if (focusHeading) {
        document.getElementById('main-heading')?.focus();
      }
    });
  };

  const renderHeaderActions = (inQuiz: boolean) => {
    const themeLabel = { auto: 'Theme: Auto', light: 'Theme: Light', dark: 'Theme: Dark' }[state.theme];

    const showRestart = inQuiz && state.history.length > 0;
    const restartText = state.confirmingRestart ? 'Tap again to start over' : 'Start over';

    headerActionsEl.innerHTML = `
      ${
        showRestart
          ? `<button type="button" class="btn-ghost" id="header-reset-btn">${restartText}</button>`
          : ''
      }
      <button type="button" class="btn-ghost" id="header-theme-btn">${themeLabel}</button>
    `;

    headerActionsEl.querySelector('#header-theme-btn')?.addEventListener('click', () => {
      const order: ThemePref[] = ['auto', 'light', 'dark'];
      state.theme = order[(order.indexOf(state.theme) + 1) % order.length];
      applyTheme(state.theme);
      renderHeaderActions(inQuiz);
    });

    headerActionsEl.querySelector('#header-reset-btn')?.addEventListener('click', () => {
      if (!state.confirmingRestart) {
        state.confirmingRestart = true;
        renderHeaderActions(inQuiz);
        setTimeout(() => {
          if (state.confirmingRestart) {
            state.confirmingRestart = false;
            renderHeaderActions(state.currentItem !== null);
          }
        }, 3000);
        return;
      }
      state.confirmingRestart = false;
      startFreshRun();
    });
  };

  const commitSeenFromHistory = (records: ReadonlyArray<AnsweredRecord>) => {
    for (const r of records) {
      state.seenIds.add(r.itemId);
    }
    saveSeenIds(state.seenIds);
  };

  const startFreshRun = () => {
    if (state.history.length > 0 && !state.isSharedView) {
      commitSeenFromHistory(state.history);
    }
    state.history = [];
    state.isSharedView = false;
    saveActiveHistory([]);

    // Clean any shared report query/hash parameter from the URL
    if (window.location.search.includes('r=') || window.location.hash.startsWith('#r=')) {
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState(null, '', cleanUrl);
    }

    runWithTransition(() => renderApp());
  };

  const handleAnswer = (kind: ResponseKind, selectedIndex: 0 | 1 | 2 | 3 | null) => {
    if (!state.currentItem) return;
    state.confirmingRestart = false;
    const rec = createAnswerRecord(state.currentItem, state.currentStage, kind, selectedIndex);
    state.history.push(rec);
    saveActiveHistory(state.history);
    runWithTransition(() => renderApp());
  };

  const handleUndo = () => {
    if (state.history.length === 0 || state.isSharedView) return;
    state.confirmingRestart = false;
    state.history.pop();
    saveActiveHistory(state.history);
    runWithTransition(() => renderApp());
  };

  const handleCopyShareLink = async (): Promise<boolean> => {
    const token = encodeReportToken(state.history);
    const shareUrl = `${window.location.origin}${window.location.pathname}?r=${encodeURIComponent(token)}`;
    window.history.replaceState(null, '', shareUrl);
    try {
      await navigator.clipboard.writeText(shareUrl);
      return true;
    } catch {
      return false;
    }
  };

  const renderApp = () => {
    const beliefs = replayHistory(state.history, ITEM_BY_ID);
    const decision = state.isSharedView
      ? null
      : selectNextQuestion(ALL_ITEMS, beliefs, state.history, state.seenIds);

    if (!decision || decision.done || !decision.nextItem) {
      state.currentItem = null;
      if (!state.isSharedView) commitSeenFromHistory(state.history);
      document.title = state.isSharedView
        ? 'Shared results · ACT Math Gap Finder'
        : 'Your top 4 · ACT Math Gap Finder';
      renderHeaderActions(false);
      renderReportView(mainEl, {
        history: state.history,
        ranked: rankClustersByROI(beliefs),
        itemById: ITEM_BY_ID,
        isSharedView: state.isSharedView,
        onRetake: startFreshRun,
        onCopyShareLink: handleCopyShareLink,
      });
      return;
    }

    state.currentItem = decision.nextItem;
    state.currentStage = decision.stage;
    const qNum = state.history.length + 1;
    document.title = `Question ${qNum} · ACT Math Gap Finder`;
    renderHeaderActions(true);
    renderQuizView(mainEl, {
      item: decision.nextItem,
      questionNumber: qNum,
      stage: decision.stage,
      clarityScore: decision.clarityScore,
      canUndo: state.history.length > 0,
      onAnswer: handleAnswer,
      onUndo: handleUndo,
    });
  };

  // Global single-key shortcuts during active quiz
  document.addEventListener('keydown', (e) => {
    if (!state.currentItem) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

    const key = e.key.toLowerCase();
    const keyMap: Record<string, 0 | 1 | 2 | 3> = {
      a: 0,
      '1': 0,
      b: 1,
      '2': 1,
      c: 2,
      '3': 2,
      d: 3,
      '4': 3,
    };

    if (key in keyMap) {
      e.preventDefault();
      const idx = keyMap[key];
      const isCorrect = idx === state.currentItem.correctIndex;
      handleAnswer(isCorrect ? 'correct' : 'wrong', idx);
    } else if (key === 'r') {
      e.preventDefault();
      handleAnswer('rusty', null);
    } else if (key === 'n') {
      e.preventDefault();
      handleAnswer('unlearned', null);
    }
  });

  renderApp();
}

bootstrap();
