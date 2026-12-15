import { describe, expect, it } from 'vitest';
import { ALL_ITEMS } from '../src/bank';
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
  it('renders a quiz card and a minimalist report without throwing', async () => {
    const el = document.createElement('div');
    let beliefs = createInitialBeliefs();
    const history: AnsweredRecord[] = [];
    let prevPct = -1;
    for (;;) {
      const d = selectNextQuestion(ALL_ITEMS, beliefs, history);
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
        expect(el.querySelector('#quiz-ground-rules')?.textContent).toContain('scratch paper');
        expect(el.querySelector('.quiz-subnote')?.textContent).toContain('no calculator');
      } else {
        expect(pct).toBeGreaterThan(prevPct);
        expect(pct).toBeLessThanOrEqual(95);
        expect(el.querySelector('#quiz-ground-rules')).toBeNull();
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

    let copied = 0;
    renderReportView(el, {
      ranked: rankClustersByROI(beliefs),
      isSharedView: false,
      onCopyShareLink: async () => {
        copied += 1;
        return true;
      },
    });
    const items = el.querySelectorAll('.gap-item');
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(4);
    items.forEach((item) => {
      expect(item.querySelector('.gap-title')?.textContent?.trim()).toBeTruthy();
      expect(item.querySelector('.gap-summary')?.textContent?.trim()).toBeTruthy();
      expect(item.querySelector('.gap-example')?.textContent?.trim()).toContain('Example:');
    });
    expect(el.querySelector('#copy-share-link-btn')).not.toBeNull();
    expect(el.querySelectorAll('.cluster-chip-btn')).toHaveLength(0);
    expect(el.querySelectorAll('.walkthrough-item')).toHaveLength(0);
    expect(el.querySelector('#print-report-btn')).toBeNull();
    expect(el.querySelector('#retake-fresh-btn')).toBeNull();
    expect(el.textContent).not.toMatch(/undefined|NaN/);

    el.querySelector<HTMLButtonElement>('#copy-share-link-btn')!.click();
    await new Promise((r) => setTimeout(r, 30));
    expect(copied).toBe(1);
    expect(el.querySelector('#share-toast')?.textContent).toBe('Copied');
  });

  it('renders an honest zero-gap report when every question is answered correctly', () => {
    const el = document.createElement('div');
    let beliefs = createInitialBeliefs();
    const history: AnsweredRecord[] = [];
    for (;;) {
      const d = selectNextQuestion(ALL_ITEMS, beliefs, history);
      if (d.done || !d.nextItem) break;
      const item = d.nextItem;
      beliefs = updateBeliefsForResponse(beliefs, item, 'correct', item.correctIndex);
      history.push(createAnswerRecord(item, d.stage, 'correct', item.correctIndex));
    }

    renderReportView(el, {
      ranked: rankClustersByROI(beliefs),
      isSharedView: false,
      onCopyShareLink: async () => true,
    });

    expect(el.querySelectorAll('.gap-item')).toHaveLength(0);
    expect(el.querySelector('#main-heading')?.textContent).toBe('No clear gaps found');
    expect(el.querySelector('#copy-share-link-btn')).not.toBeNull();
  });

  it('renders a shared report header and Take it yourself action when shared', () => {
    const el = document.createElement('div');
    const beliefs = createInitialBeliefs();
    const item = ALL_ITEMS[0];
    const nextBeliefs = updateBeliefsForResponse(beliefs, item, 'unlearned', null);
    let startedOwn = 0;

    renderReportView(el, {
      ranked: rankClustersByROI(nextBeliefs),
      isSharedView: true,
      onStartOwn: () => {
        startedOwn += 1;
      },
      onCopyShareLink: async () => true,
    });

    expect(el.textContent).toContain('Shared results');
    const ownBtn = el.querySelector<HTMLButtonElement>('#start-own-quiz-btn');
    expect(ownBtn).not.toBeNull();
    ownBtn!.click();
    expect(startedOwn).toBe(1);
  });
});
