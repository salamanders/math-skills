import { describe, expect, it } from 'vitest';
import { ALL_ITEMS, ITEM_BY_ID } from '../src/bank';
import type { AnsweredRecord } from '../src/bank/types';
import {
  createAnswerRecord,
  createInitialBeliefs,
  rankClustersByROI,
  updateBeliefsForResponse,
} from '../src/engine/bayesian';
import { selectNextQuestion } from '../src/engine/selector';
import { renderQuizView } from '../src/ui/quizView';
import { renderReportView } from '../src/ui/reportView';

describe('UI smoke (jsdom)', () => {
  it('renders a quiz card and a full report without throwing', () => {
    const el = document.createElement('div');
    let beliefs = createInitialBeliefs();
    const history: AnsweredRecord[] = [];
    let prevPct = -1;
    for (;;) {
      const d = selectNextQuestion(ALL_ITEMS, beliefs, history, new Set());
      if (d.done || !d.nextItem) break;
      const answered: string[] = [];
      renderQuizView(el, {
        item: d.nextItem,
        questionNumber: history.length + 1,
        stage: d.stage,
        clarityScore: d.clarityScore,
        canUndo: history.length > 0,
        onAnswer: (k) => answered.push(k),
        onUndo: () => {},
      });
      expect(el.querySelectorAll('.choice-btn')).toHaveLength(4);
      expect(el.textContent).not.toContain('Results clarity');
      expect(el.querySelector('.clarity-bar-card')?.getAttribute('aria-label')).toBe(
        'Quiz progress',
      );
      expect(el.querySelector('.clarity-readout')?.textContent).toContain('Percent Complete:');

      const pctText = el.querySelector('.clarity-pct')?.textContent ?? '';
      const pctMatch = pctText.match(/^(\d+)%$/);
      expect(pctMatch).not.toBeNull();
      const pct = Number(pctMatch![1]);
      expect(el.querySelector('.clarity-fill')?.getAttribute('style')).toContain(
        `--clarity-width: ${pct}%;`,
      );

      if (history.length === 0) {
        expect(pctText).toBe('0%');
        expect(pct).toBe(0);
      } else {
        expect(pct).toBeGreaterThan(prevPct);
        expect(pct).toBeLessThanOrEqual(95);
      }
      prevPct = pct;

      // Alternate "Never learned" and choice A so the report has a mix of outcomes
      const btn =
        history.length % 2
          ? el.querySelector<HTMLButtonElement>('#escape-unlearned-btn')!
          : el.querySelector<HTMLButtonElement>('#choice-btn-0')!;
      btn.click();
      expect(answered).toHaveLength(1);
      const kind = answered[0] as 'correct' | 'wrong' | 'unlearned';
      const idx = kind === 'unlearned' ? null : 0;
      beliefs = updateBeliefsForResponse(beliefs, d.nextItem, kind, idx);
      history.push(createAnswerRecord(d.nextItem, d.stage, kind, idx));
    }

    renderReportView(el, {
      history,
      ranked: rankClustersByROI(beliefs),
      itemById: ITEM_BY_ID,
      isSharedView: false,
      onRetake: () => {},
      onCopyShareLink: async () => true,
    });
    const cards = el.querySelectorAll('.focus-card');
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.length).toBeLessThanOrEqual(4);
    expect(el.querySelectorAll('.cluster-chip-btn')).toHaveLength(30);
    expect(el.querySelectorAll('.walkthrough-item')).toHaveLength(history.length);
    expect(el.textContent).not.toMatch(/undefined|NaN/);
  });
});
