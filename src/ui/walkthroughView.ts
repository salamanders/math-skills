import type { AnsweredRecord, DiagnosticItem, ResponseKind } from '../bank/types';
import { CLUSTER_BY_ID } from '../engine/graph';
import { renderDiagram } from '../diagrams/svg';
import { escapeHtml, renderMathText } from '../utils/mathRender';

const OUTCOME_LABELS: Record<ResponseKind, string> = {
  wrong: 'Missed',
  rusty: 'Rusty',
  unlearned: 'Not learned yet',
  correct: 'Correct',
};

function yourAnswerHtml(rec: AnsweredRecord, item: DiagnosticItem): string {
  if (rec.responseKind === 'rusty') {
    return `<div class="walkthrough-trap-callout" data-credited="true">
      You tapped <em>Familiar, just rusty</em> — here's the refresher.
    </div>`;
  }
  if (rec.responseKind === 'unlearned') {
    return `<div class="walkthrough-trap-callout" data-credited="false">
      You tapped <em>Never learned</em> — here's how it works.
    </div>`;
  }
  const chosen = rec.selectedIndex !== null ? item.choices[rec.selectedIndex] : undefined;
  if (rec.responseKind !== 'wrong' || !chosen) return '';
  const credited = Boolean(chosen.creditsPrimaryConcept);
  return `<div class="walkthrough-trap-callout" data-credited="${credited}">
    <strong>You picked ${escapeHtml(chosen.label)}:</strong> ${renderMathText(chosen.text)}<br />
    <strong>${credited ? 'Good setup — just a basic-step slip:' : 'What went wrong:'}</strong>
    ${renderMathText(chosen.diagnosticNote)}
  </div>`;
}

export function renderWalkthroughSection(
  history: ReadonlyArray<AnsweredRecord>,
  itemById: ReadonlyMap<string, DiagnosticItem>,
): string {
  // Missed / rusty / never-learned first so the useful explanations are on top
  const ordered = history
    .map((rec, idx) => ({ rec, qNum: idx + 1 }))
    .sort(
      (a, b) =>
        Number(a.rec.responseKind === 'correct') - Number(b.rec.responseKind === 'correct') ||
        a.qNum - b.qNum,
    );
  const toReview = history.filter((h) => h.responseKind !== 'correct').length;

  const detailsHtml = ordered
    .map(({ rec, qNum }, listIdx) => {
      const item = itemById.get(rec.itemId);
      if (!item) return '';
      const cluster = CLUSTER_BY_ID.get(item.clusterId);
      const correctChoice = item.choices[item.correctIndex];
      // Auto-open the first 2 missed/skipped questions
      const openAttr = rec.responseKind !== 'correct' && listIdx < 2 ? ' open' : '';

      return `
        <details class="walkthrough-item"${openAttr}>
          <summary class="walkthrough-summary">
            <span class="outcome-pill" data-kind="${escapeHtml(rec.responseKind)}">
              ${escapeHtml(OUTCOME_LABELS[rec.responseKind])}
            </span>
            <span><strong>Q${qNum}</strong> · ${renderMathText(cluster?.title ?? item.clusterId)}</span>
          </summary>
          <div class="walkthrough-body">
            <div class="walkthrough-stem">${renderMathText(item.stem)}</div>
            ${renderDiagram(item.diagram)}
            ${yourAnswerHtml(rec, item)}
            <div class="walkthrough-solution">
              <strong>Answer (${escapeHtml(correctChoice.label)}):</strong>
              ${renderMathText(correctChoice.text)}<br />
              <strong>How to solve it:</strong> ${renderMathText(item.solutionSteps)}
            </div>
          </div>
        </details>
      `;
    })
    .join('');

  return `
    <section class="section-block" aria-labelledby="walkthroughs-heading">
      <div class="section-header">
        <div>
          <h2 id="walkthroughs-heading" class="section-title">Review your answers</h2>
          <p class="section-subtitle">
            ${toReview} of ${history.length} worth a look — those are listed first, with step-by-step solutions.
          </p>
        </div>
        <button type="button" class="btn-ghost" id="toggle-all-walkthroughs-btn" aria-expanded="false">
          Expand all
        </button>
      </div>

      <div class="walkthrough-accordion" id="walkthrough-accordion-list">
        ${detailsHtml}
      </div>
    </section>
  `;
}
