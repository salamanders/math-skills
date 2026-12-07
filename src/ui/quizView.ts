import type { DiagnosticItem, QuizStage, ResponseKind } from '../bank/types';
import { DOMAIN_BY_ID, CLUSTER_BY_ID } from '../engine/graph';
import { MAX_QUESTIONS, MIN_QUESTIONS } from '../engine/selector';
import { renderDiagram } from '../diagrams/svg';
import { escapeHtml, renderMathText } from '../utils/mathRender';

export interface QuizViewProps {
  item: DiagnosticItem;
  questionNumber: number;
  stage: QuizStage;
  clarityScore?: number;
  canUndo: boolean;
  onAnswer: (kind: ResponseKind, selectedIndex: 0 | 1 | 2 | 3 | null) => void;
  onUndo: () => void;
}

const STAGE_LABELS: Record<QuizStage, string> = {
  screener: 'Part 1 of 3 · Quick mix',
  probe: 'Part 2 of 3 · Zooming in',
  confirm: 'Part 3 of 3 · Real ACT-style',
};

export function renderQuizView(container: HTMLElement, props: QuizViewProps): void {
  const { item, questionNumber, stage, canUndo, onAnswer, onUndo } = props;
  const cluster = CLUSTER_BY_ID.get(item.clusterId);
  const domainLabel = (cluster && DOMAIN_BY_ID.get(cluster.domain)?.shortName) ?? 'ACT Math';
  const answeredCount = Math.max(0, questionNumber - 1);
  const percentComplete =
    answeredCount === 0 ? 0 : Math.min(95, Math.round((answeredCount / MAX_QUESTIONS) * 100));

  const choicesHtml = item.choices
    .map(
      (choice, idx) => `
      <button type="button" class="choice-btn" id="choice-btn-${idx}" data-choice-idx="${idx}">
        <span class="choice-key" aria-hidden="true">${escapeHtml(choice.label)}</span>
        <span class="choice-text">${renderMathText(choice.text)}</span>
      </button>`,
    )
    .join('');

  const firstQuestionTipHtml =
    questionNumber === 1
      ? `<p class="quiz-tip-strip" id="quiz-ground-rules"><strong>Quick tip:</strong> Grab scratch paper, skip the calculator — and tap <em>Just rusty</em> or <em>Never learned</em> anytime instead of guessing.</p>`
      : '';

  container.innerHTML = `
    <div class="quiz-shell">
      <div class="quiz-intro-strip">
        <h1 id="main-heading" class="quiz-heading" tabindex="-1">Find your top 4 ACT math fixes</h1>
        <p class="quiz-subnote">${MIN_QUESTIONS}–${MAX_QUESTIONS} questions · ~10–15 min · no grades, no timer, no calculator</p>
      </div>

      ${firstQuestionTipHtml}

      <div class="clarity-bar-card" role="status" aria-label="Quiz progress">
        <div class="clarity-meta-row">
          <span class="stage-tag">${escapeHtml(STAGE_LABELS[stage])}</span>
          <span class="clarity-readout">
            Percent Complete: <span class="clarity-pct">${percentComplete}%</span>
          </span>
        </div>
        <div class="clarity-track" aria-hidden="true">
          <div class="clarity-fill" style="--clarity-width: ${percentComplete}%;"></div>
        </div>
      </div>

      <article class="question-card" aria-labelledby="q-number-label">
        <div class="question-topline">
          <span id="q-number-label" class="q-counter">Question ${questionNumber}</span>
          <span>${escapeHtml(domainLabel)}</span>
        </div>

        <div class="question-stem">${renderMathText(item.stem)}</div>

        ${renderDiagram(item.diagram)}

        <div class="choices-grid" role="group" aria-label="Answer choices">
          ${choicesHtml}
        </div>

        <div class="escape-divider">Don't remember how to start? Skip guessing — tap one of these</div>

        <div class="escape-row">
          <button type="button" class="escape-btn" id="escape-rusty-btn">
            <span class="escape-title">
              <span>Familiar, just rusty</span>
              <span class="kbd-hint" aria-hidden="true">R</span>
            </span>
            <span class="escape-hint">I've seen this, just forgot how</span>
          </button>

          <button type="button" class="escape-btn" id="escape-unlearned-btn">
            <span class="escape-title">
              <span>Never learned / No idea</span>
              <span class="kbd-hint" aria-hidden="true">N</span>
            </span>
            <span class="escape-hint">Haven't learned this yet — totally fine</span>
          </button>
        </div>
      </article>

      <div class="quiz-footer-row">
        <button type="button" class="btn-ghost" id="undo-prev-btn" ${canUndo ? '' : 'disabled'}>
          ← Back
        </button>
        <span>Keys: <kbd class="kbd-hint">A</kbd>–<kbd class="kbd-hint">D</kbd>, <kbd class="kbd-hint">R</kbd>, <kbd class="kbd-hint">N</kbd></span>
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-choice-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.choiceIdx) as 0 | 1 | 2 | 3;
      onAnswer(idx === item.correctIndex ? 'correct' : 'wrong', idx);
    });
  });
  container.querySelector('#escape-rusty-btn')?.addEventListener('click', () => onAnswer('rusty', null));
  container
    .querySelector('#escape-unlearned-btn')
    ?.addEventListener('click', () => onAnswer('unlearned', null));
  container.querySelector('#undo-prev-btn')?.addEventListener('click', () => {
    if (canUndo) onUndo();
  });
}
