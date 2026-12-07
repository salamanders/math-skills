import type { AnsweredRecord, DiagnosticItem } from '../bank/types';
import type { RankedCluster } from '../engine/bayesian';
import { ANCESTORS_BY_ID, CLUSTER_BY_ID } from '../engine/graph';
import { escapeHtml, renderMathText } from '../utils/mathRender';
import {
  impactText,
  renderChecklist,
  renderClusterInspector,
  renderSkillMapSection,
} from './skillMapView';
import { renderWalkthroughSection } from './walkthroughView';

export interface ReportViewProps {
  history: ReadonlyArray<AnsweredRecord>;
  ranked: ReadonlyArray<RankedCluster>;
  itemById: ReadonlyMap<string, DiagnosticItem>;
  isSharedView: boolean;
  onRetake: () => void;
  onStartOwn?: () => void;
  onCopyShareLink: () => Promise<boolean>;
}

/** "Why it's on your list": real evidence first, otherwise an honest note that it was inferred. */
function evidenceNotes(entry: RankedCluster, ranked: ReadonlyArray<RankedCluster>): string[] {
  const notes = entry.belief.evidence.filter((e) => e.kind !== 'verified_solid').map((e) => e.note);
  if (notes.length > 0) return notes.slice(0, 2);

  const prefix = entry.belief.directCount > 0 ? 'Flagged through related skills.' : 'Not asked directly.';
  const pOf = (id: string) => ranked.find((r) => r.cluster.id === id)?.belief.p ?? 1;
  const shakyDirect = [...entry.cluster.prereqs]
    .filter((id) => pOf(id) < 0.5)
    .sort((a, b) => pOf(a) - pOf(b))[0];
  const shakyAncestor =
    shakyDirect ??
    [...(ANCESTORS_BY_ID.get(entry.cluster.id) ?? [])]
      .filter((a) => pOf(a.id) < 0.5)
      .sort((a, b) => a.distance - b.distance || pOf(a.id) - pOf(b.id))[0]?.id;
  if (shakyAncestor) {
    const title = CLUSTER_BY_ID.get(shakyAncestor)?.title ?? shakyAncestor;
    return [`${prefix} It builds on ${title}, which looks shaky — so this probably is too.`];
  }
  if (entry.downstreamUnlockPts >= 0.5) {
    return [`${prefix} It is a building block for other topics you missed.`];
  }
  return [`${prefix} It's a common ACT topic we couldn't rule out in a short quiz.`];
}

export function renderReportView(container: HTMLElement, props: ReportViewProps): void {
  const { history, ranked, itemById, isSharedView, onRetake, onStartOwn, onCopyShareLink } = props;

  const top = ranked.filter((r) => r.status === 'priority_top4');
  const inspectedClusterId = (top[0] ?? ranked[0]).cluster.id;

  const focusCardsHtml = top
    .map((entry, idx) => {
      const { cluster, belief, badgeLabel } = entry;
      const tone =
        belief.stumbledFundamentalCount > 0 || cluster.domain === 'FND'
          ? 'foundation'
          : belief.rusty
            ? 'rusty'
            : 'default';
      const notesHtml = evidenceNotes(entry, ranked)
        .map((n) => `<li>${renderMathText(n)}</li>`)
        .join('');

      return `
        <li class="focus-card" id="focus-card-${idx + 1}">
          <div class="focus-card-header">
            <div class="focus-rank-row">
              <span class="focus-rank-num">#${idx + 1}</span>
              <span class="focus-badge" data-tone="${tone}">${escapeHtml(badgeLabel)}</span>
            </div>
            <h2 class="focus-title">${renderMathText(cluster.title)}</h2>
            <p class="focus-impact-line">${escapeHtml(impactText(entry))}</p>
          </div>

          <div class="focus-evidence-box">
            <span class="focus-section-label">Why it's on your list</span>
            <ul class="checklist-items">${notesHtml}</ul>
          </div>

          <div>
            <span class="focus-section-label">What to practice</span>
            ${renderChecklist(cluster)}
          </div>
        </li>
      `;
    })
    .join('');

  let reportHeading = 'Your top 4 ACT math fixes';
  let reportLead =
    'Based on your answers, these look like the 4 highest-value math skills to review first. Start with #1 tonight — each one is about 1–2 hours of review.';

  if (top.length === 0) {
    reportHeading = 'No clear gaps showed up!';
    reportLead =
      'You handled everything this quiz threw at you — no obvious fixes to assign. To spot any remaining blind spots, tap an untested topic in the skill map below or retake with fresh questions.';
  } else if (top.length < 4) {
    reportHeading =
      top.length === 1 ? 'Your top ACT math fix' : `Your top ${top.length} ACT math fixes`;
    reportLead = `Only ${top.length} clear gap${top.length === 1 ? '' : 's'} showed up — nice work. Start with #1 tonight (about 1–2 hours of review), or tap any untested skill in the map below.`;
  }

  const untestedStretch = ranked
    .filter((r) => r.belief.directCount === 0 && r.cluster.tier >= 3)
    .slice(0, 3);

  const stretchHint =
    untestedStretch.length > 0
      ? ` Optional stretch topics not asked in this run: ${untestedStretch
          .map((r) => renderMathText(r.cluster.title))
          .join(', ')}.`
      : '';

  const prioritySectionHtml =
    top.length > 0
      ? `<section class="section-block" aria-label="Your top study priorities">
          <ol class="focus-list" role="list">
            ${focusCardsHtml}
          </ol>
        </section>`
      : `<section class="section-block" aria-label="Quiz summary">
          <div class="focus-empty-card">
            <p><strong>Strong run:</strong> Nothing you tried flagged a gap worth drilling right now.${stretchHint}</p>
          </div>
        </section>`;

  const sharedBannerHtml = isSharedView
    ? `<div class="shared-banner">
        <span><strong>Shared results:</strong> someone sent you their ACT math report.</span>
        <button type="button" class="btn-primary" id="start-own-quiz-btn">Take the quiz yourself</button>
      </div>`
    : '';

  container.innerHTML = `
    <div class="report-shell">
      ${sharedBannerHtml}

      <div class="report-hero">
        <div class="report-hero-copy">
          <span class="report-eyebrow">Done · ${history.length} questions</span>
          <h1 id="main-heading" class="report-heading" tabindex="-1">${escapeHtml(reportHeading)}</h1>
          <p class="report-lead">${escapeHtml(reportLead)}</p>
        </div>

        <div class="report-toolbar">
          <button type="button" class="btn-primary" id="copy-share-link-btn">Copy link to share</button>
          <button type="button" class="btn-ghost" id="print-report-btn">Print / PDF</button>
          <button type="button" class="btn-ghost" id="retake-fresh-btn">Retake with new questions</button>
          <span id="share-toast" class="toast-banner" role="status" aria-live="polite"></span>
        </div>
      </div>

      ${prioritySectionHtml}

      ${renderSkillMapSection(ranked, inspectedClusterId)}

      ${renderWalkthroughSection(history, itemById)}
    </div>
  `;

  container.querySelector('#retake-fresh-btn')?.addEventListener('click', onRetake);
  container.querySelector('#start-own-quiz-btn')?.addEventListener('click', onStartOwn ?? onRetake);
  container.querySelector('#print-report-btn')?.addEventListener('click', () => window.print());

  const toast = container.querySelector<HTMLElement>('#share-toast');
  container.querySelector('#copy-share-link-btn')?.addEventListener('click', async () => {
    const ok = await onCopyShareLink();
    if (!toast) return;
    toast.textContent = ok ? 'Link copied!' : 'Link is in your address bar — copy it from there.';
    setTimeout(() => (toast.textContent = ''), 3500);
  });

  // Skill-map chips swap the inspector panel
  const inspectorContainer = container.querySelector<HTMLElement>('#cluster-inspector-container');
  const chips = container.querySelectorAll<HTMLButtonElement>('[data-inspect-cluster]');
  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const cid = chip.dataset.inspectCluster;
      const entry = ranked.find((r) => r.cluster.id === cid);
      if (!entry || !inspectorContainer) return;
      chips.forEach((other) =>
        other.setAttribute('aria-pressed', String(other.dataset.inspectCluster === cid)),
      );
      inspectorContainer.innerHTML = renderClusterInspector(entry);
    });
  });

  // Expand/collapse-all button, kept in sync with individual <details> toggles
  const toggleAllBtn = container.querySelector<HTMLButtonElement>('#toggle-all-walkthroughs-btn');
  const accordionList = container.querySelector<HTMLElement>('#walkthrough-accordion-list');
  if (toggleAllBtn && accordionList) {
    const details = () => Array.from(accordionList.querySelectorAll('details'));
    const sync = () => {
      const allOpen = details().length > 0 && details().every((d) => d.open);
      toggleAllBtn.setAttribute('aria-expanded', String(allOpen));
      toggleAllBtn.textContent = allOpen ? 'Collapse all' : 'Expand all';
    };
    sync();
    toggleAllBtn.addEventListener('click', () => {
      const open = toggleAllBtn.getAttribute('aria-expanded') !== 'true';
      details().forEach((d) => (d.open = open));
      sync();
    });
    accordionList.addEventListener('toggle', sync, { capture: true });
  }
}
