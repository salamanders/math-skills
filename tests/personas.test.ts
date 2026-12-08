import { describe, expect, it } from 'vitest';
import { ALL_ITEMS } from '../src/bank';
import type { AnsweredRecord, DiagnosticItem, ResponseKind } from '../src/bank/types';
import {
  createAnswerRecord,
  createInitialBeliefs,
  rankClustersByROI,
  updateBeliefsForResponse,
  type RankedCluster,
} from '../src/engine/bayesian';
import { CLUSTER_BY_ID } from '../src/engine/graph';
import { MAX_QUESTIONS, MIN_QUESTIONS, selectNextQuestion } from '../src/engine/selector';

/**
 * Synthetic persona consistency tests: idealized answer patterns are played through the
 * selector and Bayesian engine to verify routing and ranking rules (not empirical accuracy
 * against real students).
 */

type Resp = { kind: ResponseKind; idx: 0 | 1 | 2 | 3 | null };
type Persona = (item: DiagnosticItem) => Resp;

const tier = (id: string) => CLUSTER_BY_ID.get(id)!.tier;
const correct = (it: DiagnosticItem): Resp => ({ kind: 'correct', idx: it.correctIndex });
const RUSTY: Resp = { kind: 'rusty', idx: null };
const NEVER: Resp = { kind: 'unlearned', idx: null };

/** Pick a wrong choice, preferring one whose trap implicates a skill in `prefer`. */
function wrong(it: DiagnosticItem, prefer = new Set<string>()): Resp {
  const others = [0, 1, 2, 3].filter((i) => i !== it.correctIndex) as Array<0 | 1 | 2 | 3>;
  const idx =
    others.find((i) => prefer.has(it.choices[i].implicatedClusterId ?? '')) ??
    others.find((i) => !it.choices[i].creditsPrimaryConcept) ??
    others[0];
  return { kind: 'wrong', idx };
}

/** (a) COVID-cohort "Swiss cheese": fine with whole-number HS setups, trips on fractions/decimals/units. */
const SWISS_GAPS = new Set(['FND1', 'FND2', 'FND4']);
const swissCheese: Persona = (it) => {
  if (SWISS_GAPS.has(it.clusterId)) return wrong(it, SWISS_GAPS);
  const slip = it.choices.findIndex(
    (c) => c.creditsPrimaryConcept && SWISS_GAPS.has(c.implicatedClusterId ?? ''),
  );
  if (slip >= 0) return { kind: 'wrong', idx: slip as 0 | 1 | 2 | 3 };
  const t = tier(it.clusterId);
  return t <= 2 ? correct(it) : t === 3 ? RUSTY : NEVER;
};

/** (b) Mid-20s rusty test-taker: solid foundations, "Familiar, just rusty" on Tier 2-3 Alg/Geo/Functions. */
const rustyAdult: Persona = (it) => {
  const c = CLUSTER_BY_ID.get(it.clusterId)!;
  if (c.tier === 1 || it.clusterId === 'ALG1') return correct(it);
  if (c.tier === 4) return NEVER;
  return ['ALG', 'GEO', 'FNC'].includes(c.domain) ? RUSTY : correct(it);
};

/** (c) 31+ contender: aces Tier 1-2 and fast Tier-3 probes; misses full ACT-style Tier 3 and all Tier 4. */
const highScorer: Persona = (it) => {
  const t = tier(it.clusterId);
  if (t <= 2 || (t === 3 && it.phase === 1)) return correct(it);
  return wrong(it);
};

/** (d) Overwhelmed 16yo: "Never learned" on anything past Grade 6, shaky on the basics. */
const overwhelmed: Persona = (it) => {
  if (tier(it.clusterId) > 1) return NEVER;
  return it.phase === 1 && it.clusterId === 'FND4' ? correct(it) : wrong(it);
};

function simulate(persona: Persona, rand?: () => number, slip = 0) {
  let beliefs = createInitialBeliefs();
  const history: AnsweredRecord[] = [];
  const asked: Array<{ item: DiagnosticItem; stage: string }> = [];
  for (;;) {
    const d = selectNextQuestion(ALL_ITEMS, beliefs, history);
    if (d.done || !d.nextItem) break;
    const item = d.nextItem;
    let r = persona(item);
    if (rand && rand() < slip) {
      // careless slip on a known item, or a lucky guess on an unknown one
      r = r.kind === 'correct' ? wrong(item) : correct(item);
    }
    beliefs = updateBeliefsForResponse(beliefs, item, r.kind, r.idx);
    history.push(createAnswerRecord(item, d.stage, r.kind, r.idx));
    asked.push({ item, stage: d.stage });
  }
  const ranked = rankClustersByROI(beliefs);
  const top = ranked.filter((r) => r.status === 'priority_top4');
  return { history, asked, ranked, top };
}

const ids = (rs: RankedCluster[]) => rs.map((r) => r.cluster.id);
const TIER4 = ['NQ3', 'FNC6', 'GEO7'];

function seeded(seed: number) {
  return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}

describe('Persona simulations', () => {
  it('opening screeners trap all five Tier-1 foundations across all five core ACT domains on a first run', () => {
    const { asked } = simulate(correct);
    const screeners = asked.filter((a) => a.stage === 'screener').map((a) => a.item);
    expect(screeners).toHaveLength(5);
    const trapped = new Set(
      screeners.flatMap((s) =>
        s.choices.filter((c) => c.creditsPrimaryConcept).map((c) => c.implicatedClusterId),
      ),
    );
    for (const fnd of ['FND1', 'FND2', 'FND3', 'FND4', 'IES1']) expect(trapped.has(fnd)).toBe(true);
    for (const s of screeners) expect(tier(s.clusterId)).toBeLessThanOrEqual(2);
    const domains = new Set(screeners.map((s) => CLUSTER_BY_ID.get(s.clusterId)!.domain));
    expect(domains).toEqual(new Set(['FNC', 'GEO', 'IES', 'ALG', 'STP']));
  });

  it('(a) Swiss-cheese COVID cohort: surfaces the planted fraction/decimal/unit gaps, not advanced topics', () => {
    const { history, top } = simulate(swissCheese);
    expect(history.length).toBeGreaterThanOrEqual(MIN_QUESTIONS);
    expect(history.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    const found = ids(top).filter((id) => SWISS_GAPS.has(id));
    expect(found.length).toBeGreaterThanOrEqual(2);
    expect(top[0].cluster.domain).toBe('FND');
    expect(top.some((r) => r.belief.stumbledFundamentalCount > 0)).toBe(true);
    expect(ids(top).some((id) => TIER4.includes(id))).toBe(false);
  });

  it('(b) Rusty test-taker: Top 4 are rusty Tier 2-3 quick wins, never foundations', () => {
    const { top } = simulate(rustyAdult);
    expect(top).toHaveLength(4);
    expect(top.filter((r) => r.badgeLabel.startsWith('Quick win')).length).toBeGreaterThanOrEqual(3);
    for (const r of top) {
      expect(r.cluster.domain).not.toBe('FND');
      expect([2, 3]).toContain(r.cluster.tier);
    }
  });

  it('(c) 31+ contender: climbs into Tier 3-4 and recommends only upper-level topics', () => {
    const { asked, top } = simulate(highScorer);
    const probes = asked.filter((a) => a.stage === 'probe');
    expect(probes.some((a) => tier(a.item.clusterId) >= 3)).toBe(true);
    expect(asked.some((a) => tier(a.item.clusterId) === 4)).toBe(true);
    expect(top.length).toBeGreaterThanOrEqual(3);
    for (const r of top) expect(r.cluster.tier).toBeGreaterThanOrEqual(3);
  });

  it('(d) Overwhelmed 16yo: no Matrices/Logs/Unit-circle ahead of core algebra & ratios', () => {
    const { ranked, top } = simulate(overwhelmed);
    expect(ids(top).some((id) => TIER4.includes(id))).toBe(false);
    for (const r of top) expect(r.cluster.tier).toBeLessThanOrEqual(2);
    const rank = (id: string) => ids(ranked).indexOf(id);
    for (const adv of TIER4) {
      expect(rank(adv)).toBeGreaterThan(rank('ALG1'));
      expect(rank(adv)).toBeGreaterThan(rank('IES2'));
    }
  });

  it('never puts a skill in the Top 4 right after the student answered it correctly', () => {
    for (const p of [swissCheese, rustyAdult, highScorer, overwhelmed]) {
      for (const r of simulate(p).top) {
        expect(r.belief.evidence.at(-1)?.kind).not.toBe('verified_solid');
      }
    }
  });

  it('assigns zero fake Top-4 fixes when a student aces every question (15/15)', () => {
    const { history, top } = simulate(correct);
    expect(history.length).toBe(MAX_QUESTIONS);
    expect(top).toHaveLength(0);
  });

  it('never re-tests a skill the student already marked rusty or unlearned in Stage 2/3', () => {
    for (const persona of [rustyAdult, overwhelmed]) {
      const { asked, history } = simulate(persona);
      const escaped = new Set<string>();
      asked.forEach(({ item, stage }, idx) => {
        if (stage !== 'screener') {
          expect(escaped.has(item.clusterId)).toBe(false);
        }
        const kind = history[idx].responseKind;
        if (kind === 'rusty' || kind === 'unlearned') {
          escaped.add(item.clusterId);
        }
      });
    }
  });

  it('surfaces an isolated common-denominator/fraction-division (FND1) gap at #1 even when simple fractions are known', () => {
    const onlyFnd1: Persona = (it) => {
      if (it.clusterId === 'FND1') return wrong(it, new Set(['FND1']));
      const slip = it.choices.findIndex(
        (c) => c.creditsPrimaryConcept && c.implicatedClusterId === 'FND1',
      );
      return slip >= 0 ? { kind: 'wrong', idx: slip as 0 | 1 | 2 | 3 } : correct(it);
    };
    const { top } = simulate(onlyFnd1);
    expect(top[0]?.cluster.id).toBe('FND1');
    expect(top[0]?.belief.stumbledFundamentalCount).toBeGreaterThan(0);
  });

  it('surfaces an isolated PEMDAS/grouping (IES1) gap at #1 from the opening function screener', () => {
    const onlyIes1: Persona = (it) => {
      if (it.clusterId === 'IES1') return wrong(it, new Set(['IES1']));
      const slip = it.choices.findIndex(
        (c) => c.creditsPrimaryConcept && c.implicatedClusterId === 'IES1',
      );
      return slip >= 0 ? { kind: 'wrong', idx: slip as 0 | 1 | 2 | 3 } : correct(it);
    };
    const { top } = simulate(onlyIes1);
    expect(top[0]?.cluster.id).toBe('IES1');
    expect(top[0]?.belief.stumbledFundamentalCount).toBeGreaterThan(0);
  });

  it('stays consistent under 10% careless slips / lucky guesses (30 seeded runs)', () => {
    const runs = 30;
    const rand = seeded(2026);
    let swissHit = 0;
    let overwhelmedTier4 = 0;
    for (let i = 0; i < runs; i++) {
      if (simulate(swissCheese, rand, 0.1).top.some((r) => SWISS_GAPS.has(r.cluster.id))) swissHit++;
      if (simulate(overwhelmed, rand, 0.1).top.some((r) => r.cluster.tier === 4)) overwhelmedTier4++;
    }
    expect(swissHit / runs).toBeGreaterThanOrEqual(0.8);
    expect(overwhelmedTier4).toBe(0);
  });
});
