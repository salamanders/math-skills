import type { SkillCluster } from '../bank/types';
import type { RankedCluster } from '../engine/bayesian';
import { CHILDREN_BY_ID, CLUSTER_BY_ID, DOMAINS } from '../engine/graph';
import { escapeHtml, renderMathText } from '../utils/mathRender';

const STATUS_SYMBOL: Record<RankedCluster['status'], string> = {
  priority_top4: '★',
  verified_solid: '✓',
  inferred_solid: '✓',
  secondary_gap: '•',
  frontier_later: '○',
};

const STATUS_HUMAN: Record<RankedCluster['status'], string> = {
  priority_top4: 'Top pick',
  verified_solid: 'Solid — you showed it',
  inferred_solid: 'Probably solid',
  secondary_gap: 'Review later',
  frontier_later: 'Later — building blocks first',
};

/** e.g. "≈2 ACT questions · also helps with ≈1 more" */
export function impactText(entry: RankedCluster): string {
  const direct = Math.max(1, Math.round(entry.cluster.actWeight));
  const parts = [`≈${direct} ACT question${direct === 1 ? '' : 's'}`];
  if (entry.downstreamUnlockPts >= 0.5) {
    parts.push(`also helps with ≈${Math.max(1, Math.round(entry.downstreamUnlockPts))} more`);
  }
  return parts.join(' · ');
}

export function renderChecklist(cluster: SkillCluster): string {
  const items = cluster.checklist.map((b) => `<li>${renderMathText(b)}</li>`).join('');
  return `<ul class="checklist-items">${items}</ul>`;
}

const titlesOf = (ids: ReadonlyArray<string>) =>
  ids.map((id) => CLUSTER_BY_ID.get(id)?.title ?? id).join('; ');

export function renderSkillMapSection(
  ranked: ReadonlyArray<RankedCluster>,
  selectedClusterId: string,
): string {
  const lanesHtml = DOMAINS.map((dom) => {
    const chipsHtml = ranked
      .filter((r) => r.cluster.domain === dom.id)
      .sort((a, b) => a.cluster.code.localeCompare(b.cluster.code))
      .map(
        (entry) => `<li>
          <button
            type="button"
            class="cluster-chip-btn"
            id="map-chip-${escapeHtml(entry.cluster.id)}"
            data-inspect-cluster="${escapeHtml(entry.cluster.id)}"
            data-status="${escapeHtml(entry.status)}"
            aria-pressed="${entry.cluster.id === selectedClusterId}"
          >
            <span aria-hidden="true">${STATUS_SYMBOL[entry.status]}</span>
            <span>${renderMathText(entry.cluster.title)}</span>
          </button>
        </li>`,
      )
      .join('');

    return `<div class="domain-lane">
      <div class="domain-lane-meta">
        <span class="domain-lane-name">${escapeHtml(dom.name)}</span>
        <span class="domain-lane-share">${escapeHtml(dom.actShareLabel)}</span>
      </div>
      <ul class="cluster-chips" role="list">${chipsHtml}</ul>
    </div>`;
  }).join('');

  const inspected = ranked.find((r) => r.cluster.id === selectedClusterId) ?? ranked[0];

  return `
    <section class="section-block" aria-labelledby="skill-map-heading">
      <div class="section-header">
        <div>
          <h2 id="skill-map-heading" class="section-title">Your skill map</h2>
          <p class="section-subtitle">
            All 30 skills, from 4th-grade fractions to trig. Tap one to see what it builds on.
          </p>
        </div>
        <div class="map-legend" aria-label="Skill map legend">
          <span class="legend-item"><span class="legend-swatch swatch-priority" aria-hidden="true"></span> ★ Top pick</span>
          <span class="legend-item"><span class="legend-swatch swatch-solid" aria-hidden="true"></span> ✓ Solid</span>
          <span class="legend-item"><span class="legend-swatch swatch-secondary" aria-hidden="true"></span> • Review later</span>
          <span class="legend-item"><span class="legend-swatch swatch-later" aria-hidden="true"></span> ○ Not yet</span>
        </div>
      </div>

      <div class="domain-lanes">${lanesHtml}</div>

      <div id="cluster-inspector-container">${renderClusterInspector(inspected)}</div>
    </section>
  `;
}

export function renderClusterInspector(entry: RankedCluster): string {
  const { cluster, belief, status } = entry;
  const children = CHILDREN_BY_ID.get(cluster.id) ?? [];

  return `
    <div class="cluster-inspector" role="region" aria-label="Selected skill details">
      <div class="focus-rank-row">
        <strong>${renderMathText(cluster.title)}</strong>
        <span class="focus-badge">${escapeHtml(STATUS_HUMAN[status])} · ~${Math.round(belief.p * 100)}% sure you know it</span>
      </div>
      <p class="section-subtitle">${renderMathText(cluster.summary)}</p>
      <p class="focus-impact-line">${escapeHtml(impactText(entry))}</p>
      <p class="section-subtitle">
        <strong>Builds on:</strong> ${cluster.prereqs.length ? renderMathText(titlesOf(cluster.prereqs)) : 'Nothing — it’s a starting skill'}<br />
        <strong>Leads to:</strong> ${children.length ? renderMathText(titlesOf(children)) : 'Nothing — it’s a top-level topic'}
      </p>
      <span class="focus-section-label">What to practice</span>
      ${renderChecklist(cluster)}
    </div>
  `;
}
