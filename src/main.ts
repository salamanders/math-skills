import 'katex/dist/katex.min.css';
import './styles/main.css';

import { ALL_ITEMS, ITEM_BY_ID } from './bank';
import type { AnsweredRecord, DiagnosticItem, QuizStage, ResponseKind } from './bank/types';
import { createAnswerRecord, rankClustersByROI, replayHistory } from './engine/bayesian';
import { decodeReportToken, encodeReportToken } from './engine/codec';
import { selectNextQuestion } from './engine/selector';
import { renderQuizView } from './ui/quizView';
import { renderReportView } from './ui/reportView';

const STORAGE_THEME_KEY = 'act_math_diag_theme_v1';

type ThemePref = 'auto' | 'light' | 'dark';

interface AppState {
  history: AnsweredRecord[];
  lastRunIds: Set<string>;
  runSeed: number | null;
  isSharedView: boolean;
  currentItem: DiagnosticItem | null;
  currentStage: QuizStage;
  theme: ThemePref;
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
    history: sharedHistory ?? [],
    lastRunIds: new Set(),
    runSeed: null,
    isSharedView: Boolean(sharedHistory),
    currentItem: null,
    currentStage: 'screener',
    theme: loadTheme(),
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

  const renderHeaderActions = () => {
    const themeLabel = { auto: 'Theme: Auto', light: 'Theme: Light', dark: 'Theme: Dark' }[state.theme];
    headerActionsEl.innerHTML = `<button type="button" class="btn-ghost" id="header-theme-btn">${themeLabel}</button>`;

    headerActionsEl.querySelector('#header-theme-btn')?.addEventListener('click', () => {
      const order: ThemePref[] = ['auto', 'light', 'dark'];
      state.theme = order[(order.indexOf(state.theme) + 1) % order.length];
      applyTheme(state.theme);
      renderHeaderActions();
    });
  };

  const startFreshRun = (randomizeFromPrevious: boolean) => {
    if (randomizeFromPrevious && state.history.length > 0 && !state.isSharedView) {
      state.lastRunIds = new Set(state.history.map((r) => r.itemId));
      state.runSeed = Math.floor(Math.random() * 2147483647) || 1;
    } else {
      state.lastRunIds = new Set();
      state.runSeed = null;
    }
    state.history = [];
    state.isSharedView = false;

    // Clean any shared report query/hash parameter from the URL
    if (window.location.search.includes('r=') || window.location.hash.startsWith('#r=')) {
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState(null, '', cleanUrl);
    }

    runWithTransition(() => renderApp());
  };

  const handleAnswer = (kind: ResponseKind, selectedIndex: 0 | 1 | 2 | 3 | null) => {
    if (!state.currentItem) return;
    const rec = createAnswerRecord(state.currentItem, state.currentStage, kind, selectedIndex);
    state.history.push(rec);
    runWithTransition(() => renderApp());
  };

  const handleUndo = () => {
    if (state.history.length === 0 || state.isSharedView) return;
    state.history.pop();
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
    const selectionOpts =
      state.runSeed !== null
        ? { avoidIds: state.lastRunIds, seed: state.runSeed }
        : undefined;
    const decision = state.isSharedView
      ? null
      : selectNextQuestion(ALL_ITEMS, beliefs, state.history, selectionOpts);

    if (!decision || decision.done || !decision.nextItem) {
      state.currentItem = null;
      const ranked = rankClustersByROI(beliefs);
      const gapCount = ranked.filter((r) => r.status === 'priority_top4').length;
      document.title = state.isSharedView
        ? 'Shared results · ACT Math Gap Finder'
        : gapCount === 0
          ? 'No clear gaps · ACT Math Gap Finder'
          : `Your top ${gapCount} · ACT Math Gap Finder`;
      renderReportView(mainEl, {
        history: state.history,
        ranked,
        itemById: ITEM_BY_ID,
        isSharedView: state.isSharedView,
        onRetake: () => startFreshRun(true),
        onStartOwn: () => startFreshRun(false),
        onCopyShareLink: handleCopyShareLink,
      });
      return;
    }

    state.currentItem = decision.nextItem;
    state.currentStage = decision.stage;
    const qNum = state.history.length + 1;
    document.title = `Question ${qNum} · ACT Math Gap Finder`;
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
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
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

  renderHeaderActions();
  renderApp();
}

bootstrap();
