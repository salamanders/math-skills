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

export interface SelectionOptions {
  /** Item IDs from the previous run to softly deprioritize on retake. */
  avoidIds?: ReadonlySet<string>;
  /** Per-run seed enabling smart retake randomization while keeping Undo/Back deterministic. */
  seed?: number;
}

/** Small deterministic PRNG (mulberry32) keyed by (seed, step) so Undo/Back replays identically. */
function makeStepRng(seed: number, step: number): () => number {
  let a = (seed ^ Math.imul(step + 1, 0x9e3779b1)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: ReadonlyArray<T>, rng: () => number): T[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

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
  options?: SelectionOptions,
): SelectionDecision {
  const answeredIds = new Set(history.map((h) => h.itemId));
  const itemById = new Map(allItems.map((it) => [it.id, it]));
  const clarityScore = computeClarityScore(beliefs, history);
  const count = history.length;
  const avoidIds = options?.avoidIds;
  const seed = options?.seed;
  const rng = seed !== undefined ? makeStepRng(seed, count) : undefined;
  const jitter = () => (rng ? 0.86 + 0.28 * rng() : 1);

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
    // On retakes, shuffle the pillar order once per run (step 0) so Undo/Back stays consistent
    const pillarOrder =
      seed !== undefined ? shuffled(SCREENER_PILLAR_ORDER, makeStepRng(seed, 0)) : SCREENER_PILLAR_ORDER;
    const nextPillar = pillarOrder.find((p) => !answeredPillars.has(p));
    if (nextPillar) {
      const rawPool = available.filter((it) => it.screenerPillar === nextPillar);
      const freshPool = avoidIds ? rawPool.filter((it) => !avoidIds.has(it.id)) : [];
      const pillarPool = freshPool.length > 0 ? freshPool : rawPool;
      if (pillarPool.length > 0) {
        // Coverage-greedy: prioritize trapping all five Tier-1 foundations (FND1-FND4 + IES1),
        // then lower primary tier (all Tier-2), then total new skill coverage, then trap depth.
        const touched = (it: DiagnosticItem) =>
          new Set([it.clusterId, ...it.choices.flatMap((c) => c.implicatedClusterId ?? [])]);
        const tier1Traps = (it: DiagnosticItem) =>
          new Set(
            it.choices
              .filter((c) => c.creditsPrimaryConcept && c.implicatedClusterId)
              .map((c) => c.implicatedClusterId!)
              .filter((id) => CLUSTER_BY_ID.get(id)?.tier === 1),
          );
        const tier1TrapChoices = (it: DiagnosticItem) =>
          it.choices.filter(
            (c) =>
              c.creditsPrimaryConcept &&
              c.implicatedClusterId &&
              CLUSTER_BY_ID.get(c.implicatedClusterId)?.tier === 1,
          ).length;
        const covered = new Set(
          history.flatMap((h) => {
            const it = itemById.get(h.itemId);
            return it ? [...touched(it)] : [];
          }),
        );
        const coveredTier1Traps = new Set(
          history.flatMap((h) => {
            const it = itemById.get(h.itemId);
            return it ? [...tier1Traps(it)] : [];
          }),
        );
        const orderedPool = rng ? shuffled(pillarPool, rng) : pillarPool;
        const scoreScreener = (it: DiagnosticItem): [number, number, number, number] => [
          [...tier1Traps(it)].filter((id) => !coveredTier1Traps.has(id)).length,
          -(CLUSTER_BY_ID.get(it.clusterId)?.tier ?? 4),
          [...touched(it)].filter((id) => !covered.has(id)).length,
          tier1TrapChoices(it),
        ];
        const isBetter = (b: DiagnosticItem, a: DiagnosticItem): boolean => {
          const sb = scoreScreener(b);
          const sa = scoreScreener(a);
          for (let i = 0; i < sb.length; i++) {
            if (sb[i] !== sa[i]) return sb[i] > sa[i];
          }
          return false;
        };
        const best = orderedPool.reduce((a, b) => (isBetter(b, a) ? b : a));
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
    const baseCandidates = phase1Pool.length > 0 ? phase1Pool : available.filter((it) => it.phase === 1);
    const unskippedCandidates = baseCandidates.filter((it) => {
      const cb = beliefs[it.clusterId];
      return cb && !cb.unlearned && !cb.rusty;
    });
    const candidates = unskippedCandidates.length > 0 ? unskippedCandidates : baseCandidates;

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
      // On retakes, softly deprioritize items from the previous run and add gentle jitter
      if (avoidIds?.has(item.id)) score *= 0.55;
      score *= jitter();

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

  const pickBestConfirm = (contenders: typeof ranked): DiagnosticItem | null => {
    let best: DiagnosticItem | null = null;
    let bestScore = -Infinity;

    for (const item of phase2Pool) {
      const rankIdx = contenders.findIndex((r) => r.cluster.id === item.clusterId);
      if (rankIdx === -1) continue;
      const contender = contenders[rankIdx];
      const { p, rusty, unlearned, phase2Tested } = contender.belief;
      // Don't re-ask a topic the student already tapped "Familiar, just rusty" or "Never learned" on,
      // or a cluster whose Phase-2 result is already decisive.
      if (unlearned || rusty) continue;
      if (phase2Tested && (p < 0.25 || p > 0.85)) continue;
      const uncertainty = p * (1 - p) * 4; // 0..1
      const unconfirmedBonus = phase2Tested ? 0.25 : 1.0;
      const rankWeight = Math.max(0.5, 1.6 - rankIdx * 0.16);
      const freshness = avoidIds?.has(item.id) ? 0.55 : 1.0;
      const score =
        contender.roiScore *
        rankWeight *
        (0.45 + 0.55 * uncertainty) *
        unconfirmedBonus *
        tierFit(contender.cluster.tier, targetTier, 0.35) *
        freshness *
        jitter();
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  };

  let bestConfirm = pickBestConfirm(ranked.slice(0, 7)) ?? pickBestConfirm(ranked);

  if (!bestConfirm) {
    const rawFallback = phase2Pool.length > 0 ? phase2Pool : available;
    const freshFallback = avoidIds ? rawFallback.filter((it) => !avoidIds.has(it.id)) : [];
    const fallbackPool = freshFallback.length > 0 ? freshFallback : rawFallback;
    bestConfirm = rng ? fallbackPool[Math.floor(rng() * fallbackPool.length)] : fallbackPool[0];
  }

  return {
    done: false,
    nextItem: bestConfirm,
    stage: 'confirm',
    clarityScore,
  };
}
