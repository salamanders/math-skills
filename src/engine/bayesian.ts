import type {
  AnsweredRecord,
  DiagnosticItem,
  QuizStage,
  ResponseKind,
  SkillCluster,
} from '../bank/types';
import {
  ANCESTORS_BY_ID,
  CLUSTERS,
  CLUSTER_BY_ID,
  COLD_START_PRIOR_BY_TIER,
  DESCENDANTS_BY_ID,
} from './graph';

export interface EvidenceEntry {
  itemId: string;
  kind: 'misconception' | 'rusty' | 'unlearned' | 'fundamental_stumble' | 'verified_solid';
  note: string;
}

export interface ClusterBelief {
  clusterId: string;
  /** Posterior mastery probability in [0.02, 0.98] */
  p: number;
  directCount: number;
  phase2Tested: boolean;
  rusty: boolean;
  unlearned: boolean;
  /** Count of times student knew an advanced setup but tripped on this underlying skill */
  stumbledFundamentalCount: number;
  /** True if directly verified correct at least once */
  directlyVerified: boolean;
  evidence: EvidenceEntry[];
}

export type BeliefMap = Record<string, ClusterBelief>;

export interface RankedCluster {
  cluster: SkillCluster;
  belief: ClusterBelief;
  gapProb: number;
  /** Direct ACT weight + discounted threatened downstream ACT weight */
  effectiveActWeight: number;
  /** Downstream ACT points unlocked by fixing this skill */
  downstreamUnlockPts: number;
  /** Knowledge-Space outer-fringe readiness in (0, 1] */
  readiness: number;
  /** Combined Expected ACT Score ROI ranking score */
  roiScore: number;
  /** Diagnostic classification for visual mastery map & focus badges */
  status: 'priority_top4' | 'verified_solid' | 'inferred_solid' | 'secondary_gap' | 'frontier_later';
  badgeLabel: string;
}

const MIN_P = 0.02;
const MAX_P = 0.98;
/** A cluster only counts as a study "gap" (eligible for the Top 4) below this mastery estimate. */
export const GAP_THRESHOLD = 0.75;

export function clampProb(p: number): number {
  return Math.min(MAX_P, Math.max(MIN_P, p));
}

export function applyLogOddsShift(p: number, deltaLogOdds: number): number {
  const safe = clampProb(p);
  const logOdds = Math.log(safe / (1 - safe)) + deltaLogOdds;
  return clampProb(1 / (1 + Math.exp(-logOdds)));
}

export function binaryEntropy(p: number): number {
  const s = clampProb(p);
  return -(s * Math.log2(s) + (1 - s) * Math.log2(1 - s));
}

export function createInitialBeliefs(): BeliefMap {
  const map: BeliefMap = {};
  for (const c of CLUSTERS) {
    map[c.id] = {
      clusterId: c.id,
      p: COLD_START_PRIOR_BY_TIER[c.tier],
      directCount: 0,
      phase2Tested: false,
      rusty: false,
      unlearned: false,
      stumbledFundamentalCount: 0,
      directlyVerified: false,
      evidence: [],
    };
  }
  return map;
}

export function cloneBeliefs(beliefs: BeliefMap): BeliefMap {
  const copy: BeliefMap = {};
  for (const [k, v] of Object.entries(beliefs)) {
    copy[k] = { ...v, evidence: [...v.evidence] };
  }
  return copy;
}

/** Shift every strict descendant of `clusterId` by `base * decay^(distance-1)` log-odds. */
function propagateDown(next: BeliefMap, clusterId: string, base: number, decay: number): void {
  for (const desc of DESCENDANTS_BY_ID.get(clusterId) ?? []) {
    const db = next[desc.id];
    if (db) db.p = applyLogOddsShift(db.p, base * Math.pow(decay, desc.distance - 1));
  }
}

/**
 * Applies a single student response (4 choices A-D, "Familiar, just rusty", or "Never learned")
 * to a cloned BeliefMap using Bayesian log-odds updates, factorized distractor decoupling,
 * and prerequisite DAG propagation.
 */
export function updateBeliefsForResponse(
  beliefs: BeliefMap,
  item: DiagnosticItem,
  responseKind: ResponseKind,
  selectedIndex: 0 | 1 | 2 | 3 | null,
): BeliefMap {
  const next = cloneBeliefs(beliefs);
  const primary = next[item.clusterId];
  if (!primary) return next;
  const primaryCluster = CLUSTER_BY_ID.get(item.clusterId)!;

  primary.directCount += 1;
  if (item.phase === 2) primary.phase2Tested = true;

  const secondary =
    item.secondaryClusterId && item.secondaryClusterId !== item.clusterId
      ? next[item.secondaryClusterId]
      : undefined;

  if (responseKind === 'correct') {
    primary.p = applyLogOddsShift(primary.p, item.phase === 2 ? 1.9 : 1.7);
    primary.directlyVerified = true;
    // A clean Phase-2 solve clears an earlier "rusty" self-report
    if (item.phase === 2) primary.rusty = false;
    primary.evidence.push({ itemId: item.id, kind: 'verified_solid', note: 'You got this one right.' });

    if (secondary) secondary.p = applyLogOddsShift(secondary.p, 1.15);

    // Upstream prerequisite credit propagation
    for (const anc of ANCESTORS_BY_ID.get(item.clusterId) ?? []) {
      if (anc.id === item.secondaryClusterId) continue;
      const ancCluster = CLUSTER_BY_ID.get(anc.id);
      const ancBelief = next[anc.id];
      if (!ancBelief || !ancCluster) continue;
      // Swiss-cheese guard: whole-number algebra success says little about Grade 4-5 fraction/decimal skills
      const guard = ancCluster.domain === 'FND' ? 0.55 : 1.0;
      ancBelief.p = applyLogOddsShift(ancBelief.p, Math.pow(0.55, anc.distance - 1) * guard);
    }
    return next;
  }

  if (responseKind === 'rusty') {
    if (item.screenerPillar && secondary) {
      primary.p = applyLogOddsShift(primary.p, -1.3);
      secondary.p = applyLogOddsShift(secondary.p, -0.35);
    } else {
      primary.p = applyLogOddsShift(primary.p, -1.5);
    }
    primary.rusty = true;
    primary.evidence.push({
      itemId: item.id,
      kind: 'rusty',
      note: 'You said this looked familiar but rusty.',
    });
    // Mild downward damping on strict descendants; upstream stays intact
    propagateDown(next, item.clusterId, -0.45, 0.5);
    return next;
  }

  if (responseKind === 'unlearned') {
    if (item.screenerPillar && secondary) {
      primary.p = applyLogOddsShift(primary.p, -2.0);
      secondary.p = applyLogOddsShift(secondary.p, -0.65);
    } else {
      primary.p = applyLogOddsShift(primary.p, -2.4);
    }
    primary.unlearned = true;
    primary.evidence.push({
      itemId: item.id,
      kind: 'unlearned',
      note: "You said you haven't learned this yet.",
    });
    // Strong downward propagation prunes advanced dependent branches immediately
    propagateDown(next, item.clusterId, -1.55, 0.68);
    return next;
  }

  // Wrong answer with specific misconception distractor selected
  const choice = selectedIndex !== null ? item.choices[selectedIndex] : undefined;
  const impId = choice?.implicatedClusterId;
  const implicated = impId ? next[impId] : undefined;

  if (choice?.creditsPrimaryConcept) {
    // Student demonstrated the primary ACT setup and only slipped on an underlying/arithmetic step
    primary.p = applyLogOddsShift(primary.p, 0.55);
    primary.evidence.push({
      itemId: item.id,
      kind: 'verified_solid',
      note: 'Your setup was right on this one.',
    });
    if (implicated && impId !== item.clusterId) {
      implicated.p = applyLogOddsShift(implicated.p, -1.65);
      implicated.stumbledFundamentalCount += 1;
      implicated.evidence.push({
        itemId: item.id,
        kind: 'fundamental_stumble',
        note: `Your setup was right, but this basic step tripped you up: ${choice.diagnosticNote}`,
      });
    }
    return next;
  }

  // Standard or creditsSecondarySkill wrong choice: primary concept has a gap
  primary.p = applyLogOddsShift(primary.p, item.phase === 2 ? -1.8 : -1.6);
  if (choice) {
    primary.evidence.push({ itemId: item.id, kind: 'misconception', note: choice.diagnosticNote });
  }

  if (choice?.creditsSecondarySkill && secondary) {
    secondary.p = applyLogOddsShift(secondary.p, 0.75);
  }

  if (implicated && impId !== item.clusterId) {
    implicated.p = applyLogOddsShift(implicated.p, -1.15);
    if (choice) {
      implicated.evidence.push({
        itemId: item.id,
        kind: 'misconception',
        note: `Came up in another question: ${choice.diagnosticNote}`,
      });
    }
  }

  // Missing a Grade 4-5 foundation (fractions, decimals, units) is a weak signal that a student
  // lacks the *high-school concept* built on it, so damp FND -> descendant propagation (mirrors
  // the swiss-cheese guard on upward credit). Fixing the foundation is the actionable step.
  propagateDown(next, item.clusterId, primaryCluster.domain === 'FND' ? -0.4 : -0.75, 0.55);

  return next;
}

export function replayHistory(
  history: ReadonlyArray<AnsweredRecord>,
  itemById: ReadonlyMap<string, DiagnosticItem>,
): BeliefMap {
  let beliefs = createInitialBeliefs();
  for (const rec of history) {
    const item = itemById.get(rec.itemId);
    if (!item) continue;
    beliefs = updateBeliefsForResponse(beliefs, item, rec.responseKind, rec.selectedIndex);
  }
  return beliefs;
}

function badgeFor(cluster: SkillCluster, belief: ClusterBelief): string {
  if (belief.stumbledFundamentalCount > 0) return 'Basic skill slip';
  if (cluster.domain === 'FND') return 'Building block';
  if (belief.rusty && !belief.unlearned) return 'Quick win · just rusty';
  if (belief.unlearned) return 'New topic';
  return 'Core ACT topic';
}

/**
 * Ranks all 30 clusters by Expected ACT Score ROI:
 *   ROI(i) = (1 - p_i) * EffectiveActWeight(i) * OuterFringeReadiness(i) * Modifiers(i)
 */
export function rankClustersByROI(beliefs: BeliefMap): RankedCluster[] {
  // Knowledge-Space "outer fringe" readiness, inherited down the whole prerequisite chain:
  // you aren't ready for Logs if you aren't ready for Exponentials, which needs Exponents...
  // Direct prereqs are averaged (not multiplied) so skills with many prereqs aren't over-penalized.
  const readinessMemo = new Map<string, number>();
  const readinessOf = (id: string): number => {
    const cached = readinessMemo.get(id);
    if (cached !== undefined) return cached;
    const pre = CLUSTER_BY_ID.get(id)?.prereqs ?? [];
    let r = 1;
    if (pre.length > 0) {
      const meanP = pre.reduce((s, p) => s + (beliefs[p]?.p ?? 0.5), 0) / pre.length;
      const inherited = Math.min(...pre.map(readinessOf));
      r = (0.25 + 0.75 * meanP) * (0.5 + 0.5 * inherited);
    }
    readinessMemo.set(id, r);
    return r;
  };

  const rawList: Omit<RankedCluster, 'status' | 'badgeLabel'>[] = CLUSTERS.map((cluster) => {
    const belief = beliefs[cluster.id];
    const gapProb = 1 - belief.p;

    let downstreamUnlockPts = 0;
    for (const desc of DESCENDANTS_BY_ID.get(cluster.id) ?? []) {
      const descCluster = CLUSTER_BY_ID.get(desc.id);
      const descBelief = beliefs[desc.id];
      if (!descCluster || !descBelief) continue;
      downstreamUnlockPts +=
        0.38 * descCluster.actWeight * (1 - descBelief.p) * Math.pow(0.65, desc.distance - 1);
    }

    const effectiveActWeight = cluster.actWeight + downstreamUnlockPts;
    const readiness = readinessOf(cluster.id);

    const rustyBoost = belief.rusty && !belief.unlearned ? 1.28 : 1.0;
    const fundamentalStumbleBoost = belief.stumbledFundamentalCount > 0 ? 1.24 : 1.0;
    // Slight preference toward skills with direct or implicated evidence when ties occur
    const evidenceConfidence =
      belief.directCount > 0 || belief.stumbledFundamentalCount > 0 ? 1.08 : 0.94;
    // Never tell a student to study what they just solved: if the most recent direct
    // observation was a correct answer, sharply demote it.
    const lastEvidence = belief.evidence[belief.evidence.length - 1];
    const justProven = lastEvidence?.kind === 'verified_solid' ? 0.35 : 1.0;

    const roiScore =
      gapProb *
      effectiveActWeight *
      readiness *
      rustyBoost *
      fundamentalStumbleBoost *
      evidenceConfidence *
      justProven;

    return { cluster, belief, gapProb, effectiveActWeight, downstreamUnlockPts, readiness, roiScore };
  });

  const sorted = rawList.sort((a, b) => b.roiScore - a.roiScore);
  // Top 4 = the four highest-ROI clusters with actual gap evidence (direct miss/rusty/unlearned,
  // implicated basic-step slip, or meaningful drop below cold-start prior from shaky prerequisites).
  // Untouched cold-start priors are excluded so a student who aces the quiz isn't assigned fake fixes.
  const top4Ids = new Set(
    sorted
      .filter((r) => {
        if (r.belief.p >= GAP_THRESHOLD) return false;
        const lastEv = r.belief.evidence[r.belief.evidence.length - 1];
        if (lastEv?.kind === 'verified_solid') return false;
        const hasNegativeEvidence = r.belief.evidence.some((e) => e.kind !== 'verified_solid');
        const droppedBelowPrior = r.belief.p < COLD_START_PRIOR_BY_TIER[r.cluster.tier] - 0.05;
        return hasNegativeEvidence || droppedBelowPrior;
      })
      .slice(0, 4)
      .map((r) => r.cluster.id),
  );

  return sorted.map((entry) => {
    const { belief, cluster, readiness } = entry;
    let status: RankedCluster['status'];
    if (top4Ids.has(cluster.id)) {
      status = 'priority_top4';
    } else if (belief.p >= 0.74 && belief.directlyVerified) {
      status = 'verified_solid';
    } else if (belief.p >= 0.68) {
      status = 'inferred_solid';
    } else if (readiness < 0.52 || cluster.tier === 4) {
      status = 'frontier_later';
    } else {
      status = 'secondary_gap';
    }
    return { ...entry, status, badgeLabel: badgeFor(cluster, belief) };
  });
}

export function createAnswerRecord(
  item: DiagnosticItem,
  stage: QuizStage,
  responseKind: ResponseKind,
  selectedIndex: 0 | 1 | 2 | 3 | null,
): AnsweredRecord {
  return {
    itemId: item.id,
    clusterId: item.clusterId,
    phase: item.phase,
    stage,
    responseKind,
    selectedIndex,
  };
}
