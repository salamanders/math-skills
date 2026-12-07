import type {
  AnsweredRecord,
  DiagnosticItem,
  QuizStage,
  ScreenerPillar,
} from '../bank/types';
import {
  binaryEntropy,
  createInitialBeliefs,
  rankClustersByROI,
  updateBeliefsForResponse,
  type BeliefMap,
} from './bayesian';
import { CLUSTERS, CLUSTER_BY_ID } from './graph';

export const MIN_QUESTIONS = 11;
export const MAX_QUESTIONS = 15;

export const SCREENER_PILLAR_ORDER: ReadonlyArray<ScreenerPillar> = [
  'func_signs_frac',
  'geom_dec_meas',
  'rate_prop_linear',
  'alg_factor_exp',
  'stat_pct_prob',
];

const INITIAL_BELIEFS = createInitialBeliefs();
const INITIAL_TOTAL_ENTROPY = CLUSTERS.reduce(
  (acc, c) => acc + c.actWeight * binaryEntropy(INITIAL_BELIEFS[c.id].p),
  0,
);

export interface SelectionDecision {
  done: boolean;
  nextItem: DiagnosticItem | null;
  stage: QuizStage;
  clarityScore: number;
}

/**
 * Computes a smooth, calibrated Diagnostic Clarity score (0..100) reflecting how
 * sharply the engine has locked in the student's Top 4 ROI focus areas.
 */
export function computeClarityScore(
  beliefs: BeliefMap,
  history: ReadonlyArray<AnsweredRecord>,
): number {
  if (history.length === 0) return 0;

  const currentEntropy = CLUSTERS.reduce(
    (acc, c) => acc + c.actWeight * binaryEntropy(beliefs[c.id].p),
    0,
  );
  const entropyReductionRatio = Math.max(
    0,
    Math.min(1, 1 - currentEntropy / Math.max(1e-6, INITIAL_TOTAL_ENTROPY)),
  );

  const ranked = rankClustersByROI(beliefs);
  const top4 = ranked.slice(0, 4);
  const fifth = ranked[4];

  // Posterior decisiveness on top 4 candidates (distance from 0.5 uncertainty peak)
  const top4Decisiveness =
    top4.reduce((sum, r) => sum + Math.abs(r.belief.p - 0.5) * 2, 0) / 4;

  // Separation margin between rank #4 and rank #5
  const fourthScore = top4[3]?.roiScore ?? 0;
  const fifthScore = fifth?.roiScore ?? 0;
  const marginRatio =
    fourthScore > 1e-4 ? Math.min(1, (fourthScore - fifthScore) / (fourthScore * 0.35 + 0.05)) : 0.5;

  const confirmCount = history.filter((h) => h.stage === 'confirm' || h.phase === 2).length;
  const confirmCoverage = Math.min(1, confirmCount / 3);
  const progressEnvelope = Math.min(1, history.length / MIN_QUESTIONS);

  const raw =
    100 *
    progressEnvelope *
    (0.32 * Math.min(1, entropyReductionRatio * 2.4) +
      0.32 * top4Decisiveness +
      0.16 * Math.max(0, marginRatio) +
      0.2 * confirmCoverage);

  return Math.round(Math.max(6, Math.min(99, raw)));
}

function expectedInformationGain(item: DiagnosticItem, beliefs: BeliefMap): number {
  const ranked = rankClustersByROI(beliefs);
  const weightByCluster = new Map<string, number>();
  ranked.forEach((r, idx) => {
    // Focus information gain heavily near the Top-8 ROI frontier
    const frontierMultiplier = idx < 5 ? 2.2 : idx < 10 ? 1.45 : 0.75;
    weightByCluster.set(r.cluster.id, r.effectiveActWeight * frontierMultiplier);
  });

  const baseWeightedEntropy = CLUSTERS.reduce(
    (sum, c) => sum + (weightByCluster.get(c.id) ?? 1) * binaryEntropy(beliefs[c.id].p),
    0,
  );

  const pPrimary = beliefs[item.clusterId]?.p ?? 0.5;
  const pSec = item.secondaryClusterId ? (beliefs[item.secondaryClusterId]?.p ?? 0.7) : 0.85;
  const pSuccess = Math.max(0.08, Math.min(0.9, pPrimary * (0.35 + 0.65 * pSec)));

  // Simulate representative outcomes: correct, typical wrong distractor, rusty, unlearned
  const wrongIdx = ([0, 1, 2, 3] as const).find((idx) => idx !== item.correctIndex) ?? 0;
  const outcomes: Array<{ prob: number; next: BeliefMap }> = [
    {
      prob: pSuccess,
      next: updateBeliefsForResponse(beliefs, item, 'correct', item.correctIndex),
    },
    {
      prob: (1 - pSuccess) * 0.55,
      next: updateBeliefsForResponse(beliefs, item, 'wrong', wrongIdx),
    },
    {
      prob: (1 - pSuccess) * 0.25,
      next: updateBeliefsForResponse(beliefs, item, 'rusty', null),
    },
    {
      prob: (1 - pSuccess) * 0.2,
      next: updateBeliefsForResponse(beliefs, item, 'unlearned', null),
    },
  ];

  let expectedPostEntropy = 0;
  for (const out of outcomes) {
    const h = CLUSTERS.reduce(
      (sum, c) => sum + (weightByCluster.get(c.id) ?? 1) * binaryEntropy(out.next[c.id].p),
      0,
    );
    expectedPostEntropy += out.prob * h;
  }

  return Math.max(0, baseWeightedEntropy - expectedPostEntropy);
}

/**
 * Classic adaptive-testing difficulty matching: estimate ability from answers so far
 * (a "right setup, slipped on a basic step" answer earns partial credit) and return the
 * tier to aim at. All-correct -> Tier 4 frontier; all-blank -> Tier 1 foundations.
 */
function targetTierFor(
  history: ReadonlyArray<AnsweredRecord>,
  itemById: ReadonlyMap<string, DiagnosticItem>,
): number {
  const pts = history.reduce((sum, h) => {
    if (h.responseKind === 'correct') return sum + 1;
    if (h.responseKind === 'rusty') return sum + 0.3;
    if (h.responseKind === 'wrong' && h.selectedIndex !== null) {
      return sum + (itemById.get(h.itemId)?.choices[h.selectedIndex].creditsPrimaryConcept ? 0.6 : 0);
    }
    return sum;
  }, 0);
  return 1 + 3 * (pts / Math.max(1, history.length));
}

const tierFit = (tier: number, target: number, strength: number) =>
  1 / (1 + strength * Math.abs(tier - target));

/**
 * Selects the next optimal question across the 3-stage diagnostic funnel:
 *   1. Stage 1 ('screener', Q1-Q5): 5 cross-domain broad layered screeners
 *   2. Stage 2 ('probe', Q6-Q8/10): fast reactive isolation probes decoupling fundamentals vs. ACT concepts
 *   3. Stage 3 ('confirm', Q9/11-Q15): realistic Enhanced-ACT confirmation items on top ROI contenders
 */
export function selectNextQuestion(
  allItems: ReadonlyArray<DiagnosticItem>,
  beliefs: BeliefMap,
  history: ReadonlyArray<AnsweredRecord>,
): SelectionDecision {
  const answeredIds = new Set(history.map((h) => h.itemId));
  const itemById = new Map(allItems.map((it) => [it.id, it]));
  const clarityScore = computeClarityScore(beliefs, history);
  const count = history.length;

  const confirmCount = history.filter((h) => h.stage === 'confirm' || h.phase === 2).length;

  // Dynamic stopping check (11..15 questions)
  if (count >= MAX_QUESTIONS) {
    return { done: true, nextItem: null, stage: 'confirm', clarityScore: Math.max(clarityScore, 94) };
  }
  if (count >= MIN_QUESTIONS && confirmCount >= 3 && clarityScore >= 84) {
    return { done: true, nextItem: null, stage: 'confirm', clarityScore };
  }

  const available = allItems.filter((it) => !answeredIds.has(it.id));
  if (available.length === 0) {
    return { done: true, nextItem: null, stage: 'confirm', clarityScore };
  }

  // STAGE 1: Upfront 5-pillar broad layered screeners
  if (count < SCREENER_PILLAR_ORDER.length) {
    const answeredPillars = new Set(
      history
        .map((h) => itemById.get(h.itemId)?.screenerPillar)
        .filter((p): p is ScreenerPillar => Boolean(p)),
    );
    const nextPillar = SCREENER_PILLAR_ORDER.find((p) => !answeredPillars.has(p));
    if (nextPillar) {
      const pillarPool = available.filter((it) => it.screenerPillar === nextPillar);
      if (pillarPool.length > 0) {
        // Coverage-greedy: prioritize trapping all four Grade 4-5 foundations first, then
        // lower primary tier (so Q4 doesn't default to a Tier-3 item), then total new skill coverage.
        const touched = (it: DiagnosticItem) =>
          new Set([it.clusterId, ...it.choices.flatMap((c) => c.implicatedClusterId ?? [])]);
        const fndTraps = (it: DiagnosticItem) =>
          new Set(
            it.choices
              .filter((c) => c.creditsPrimaryConcept && c.implicatedClusterId)
              .map((c) => c.implicatedClusterId!)
              .filter((id) => CLUSTER_BY_ID.get(id)?.domain === 'FND'),
          );
        const covered = new Set(
          history.flatMap((h) => {
            const it = itemById.get(h.itemId);
            return it ? [...touched(it)] : [];
          }),
        );
        const coveredFndTraps = new Set(
          history.flatMap((h) => {
            const it = itemById.get(h.itemId);
            return it ? [...fndTraps(it)] : [];
          }),
        );
        const scoreScreener = (it: DiagnosticItem): [number, number, number] => [
          [...fndTraps(it)].filter((id) => !coveredFndTraps.has(id)).length,
          -(CLUSTER_BY_ID.get(it.clusterId)?.tier ?? 4),
          [...touched(it)].filter((id) => !covered.has(id)).length,
        ];
        const isBetter = (b: DiagnosticItem, a: DiagnosticItem): boolean => {
          const sb = scoreScreener(b);
          const sa = scoreScreener(a);
          return sb[0] !== sa[0] ? sb[0] > sa[0] : sb[1] !== sa[1] ? sb[1] > sa[1] : sb[2] > sa[2];
        };
        const best = pillarPool.reduce((a, b) => (isBetter(b, a) ? b : a));
        return { done: false, nextItem: best, stage: 'screener', clarityScore };
      }
    }
  }

  const ranked = rankClustersByROI(beliefs);
  const targetTier = targetTierFor(history, itemById);

  // Check if any fundamental skill tripped a factorized screener and hasn't been directly isolated yet
  const unverifiedStumbledFundamentals = ranked.filter(
    (r) => r.belief.stumbledFundamentalCount > 0 && r.belief.directCount === 0,
  );

  // Determine transition from Stage 2 (Probe) to Stage 3 (ACT Confirmation):
  // Move to Stage 3 starting at Question 9 (index 8) once stumbled fundamentals are decoupled, or by Question 10 (index 9)
  const shouldConfirm =
    (count >= 8 && unverifiedStumbledFundamentals.length === 0) || count >= 9;

  if (!shouldConfirm) {
    // STAGE 2: Fast Reactive Isolation Probes (Phase 1 items)
    const phase1Pool = available.filter((it) => it.phase === 1 && !it.screenerPillar);
    const candidates = phase1Pool.length > 0 ? phase1Pool : available.filter((it) => it.phase === 1);

    const domainCounts = new Map<string, number>();
    for (const h of history) {
      const c = ranked.find((r) => r.cluster.id === h.clusterId)?.cluster;
      if (c) domainCounts.set(c.domain, (domainCounts.get(c.domain) ?? 0) + 1);
    }

    let bestItem = candidates[0] ?? available[0];
    let bestScore = -Infinity;

    for (const item of candidates) {
      const cb = beliefs[item.clusterId];
      const rEntry = ranked.find((r) => r.cluster.id === item.clusterId);
      if (!cb || !rEntry) continue;

      let score =
        expectedInformationGain(item, beliefs) * tierFit(rEntry.cluster.tier, targetTier, 0.6);

      // Strong priority to decouple a stumbled fundamental spotted in Stage 1!
      if (cb.stumbledFundamentalCount > 0 && cb.directCount === 0) {
        score += 2.5;
      }
      // Avoid hammering the exact same cluster twice in Phase 1
      if (cb.directCount > 0) {
        score *= 0.35;
      }
      // Encourage domain breadth across untried branches
      const domSeen = domainCounts.get(rEntry.cluster.domain) ?? 0;
      score *= 1 + 0.18 / (1 + domSeen);

      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    return {
      done: false,
      nextItem: bestItem,
      stage: 'probe',
      clarityScore,
    };
  }

  // STAGE 3: Realistic Enhanced-ACT Confirmation (Phase 2 items targeting top ROI contenders)
  const phase2Pool = available.filter((it) => it.phase === 2);
  const topContenders = ranked.slice(0, 7);

  let bestConfirm: DiagnosticItem | null = null;
  let bestConfirmScore = -Infinity;

  for (const item of phase2Pool) {
    const rankIdx = topContenders.findIndex((r) => r.cluster.id === item.clusterId);
    if (rankIdx === -1) continue;
    const contender = topContenders[rankIdx];
    const { p } = contender.belief;
    // Don't re-confirm a cluster whose Phase-2 result is already decisive (avoids serving a
    // struggling student a second, demoralizing fractions problem they have already missed)
    if (contender.belief.phase2Tested && (p < 0.25 || p > 0.85)) continue;
    const uncertainty = p * (1 - p) * 4; // 0..1
    const unconfirmedBonus = contender.belief.phase2Tested ? 0.25 : 1.0;
    const rankWeight = 1.6 - rankIdx * 0.16;
    const score =
      contender.roiScore *
      rankWeight *
      (0.45 + 0.55 * uncertainty) *
      unconfirmedBonus *
      tierFit(contender.cluster.tier, targetTier, 0.35);
    if (score > bestConfirmScore) {
      bestConfirmScore = score;
      bestConfirm = item;
    }
  }

  if (!bestConfirm) {
    const fallbackPool = phase2Pool.length > 0 ? phase2Pool : available;
    bestConfirm = fallbackPool[0];
  }

  return {
    done: false,
    nextItem: bestConfirm,
    stage: 'confirm',
    clarityScore,
  };
}
