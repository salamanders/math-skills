import { describe, expect, it } from 'vitest';
import { ALL_ITEMS, ITEM_BY_ID } from '../src/bank';
import type { AnsweredRecord } from '../src/bank/types';
import {
  applyLogOddsShift,
  createAnswerRecord,
  createInitialBeliefs,
  rankClustersByROI,
  updateBeliefsForResponse,
} from '../src/engine/bayesian';
import { CLUSTERS, CLUSTER_BY_ID } from '../src/engine/graph';
import { MAX_QUESTIONS, MIN_QUESTIONS, selectNextQuestion } from '../src/engine/selector';

describe('Enhanced ACT Bayesian Prerequisite-Graph Engine', () => {
  it('loads 30 acyclic Grade 4-12 clusters summing to 41.0 Enhanced ACT scored points and >=120 items', () => {
    expect(CLUSTERS.length).toBe(30);
    const weightSum = CLUSTERS.reduce((acc, c) => acc + c.actWeight, 0);
    expect(weightSum).toBeCloseTo(41.0, 4);
    expect(ALL_ITEMS.length).toBeGreaterThanOrEqual(120);
  });

  it('starts every cold-start run with 5 distinct broad layered screeners across all 5 pillars', () => {
    let beliefs = createInitialBeliefs();
    const history: AnsweredRecord[] = [];
    const pillarsSeen = new Set<string>();

    for (let step = 0; step < 5; step++) {
      const decision = selectNextQuestion(ALL_ITEMS, beliefs, history);
      expect(decision.done).toBe(false);
      expect(decision.stage).toBe('screener');
      expect(decision.nextItem?.screenerPillar).toBeTruthy();
      pillarsSeen.add(decision.nextItem!.screenerPillar!);

      const item = decision.nextItem!;
      beliefs = updateBeliefsForResponse(beliefs, item, 'correct', item.correctIndex);
      history.push(createAnswerRecord(item, decision.stage, 'correct', item.correctIndex));
    }

    expect(pillarsSeen.size).toBe(5);
  });

  it('credits the primary ACT concept while flagging the fundamental skill on a factorized screener slip', () => {
    const screener = ALL_ITEMS.find(
      (it) =>
        it.screenerPillar !== undefined &&
        it.choices.some((ch) => ch.creditsPrimaryConcept && ch.implicatedClusterId),
    );
    expect(screener).toBeDefined();

    const slipIdx = screener!.choices.findIndex(
      (ch) => ch.creditsPrimaryConcept && ch.implicatedClusterId,
    ) as 0 | 1 | 2 | 3;
    const impId = screener!.choices[slipIdx].implicatedClusterId!;

    const before = createInitialBeliefs();
    const after = updateBeliefsForResponse(before, screener!, 'wrong', slipIdx);

    // Primary concept receives positive credit rather than penalty!
    expect(after[screener!.clusterId].p).toBeGreaterThan(before[screener!.clusterId].p);
    // Underlying fundamental receives strong gap suspicion + stumbled counter!
    expect(after[impId].p).toBeLessThan(before[impId].p - 0.2);
    expect(after[impId].stumbledFundamentalCount).toBe(1);
  });

  it('converges within 11-15 questions and surfaces root foundation gaps', () => {
    // Simulated "COVID-cohort Swiss-cheese" student: knows whole-number setups, weak on FND1/FND2
    const weakSet = new Set(['FND1', 'FND2', 'IES2', 'ALG6']);
    let beliefs = createInitialBeliefs();
    const history1: AnsweredRecord[] = [];

    while (true) {
      const dec = selectNextQuestion(ALL_ITEMS, beliefs, history1);
      if (dec.done || !dec.nextItem) break;
      const item = dec.nextItem;

      // Check if an FND1/FND2 factorized trap exists
      const trapIdx = item.choices.findIndex(
        (c) => c.implicatedClusterId && weakSet.has(c.implicatedClusterId),
      );
      if (weakSet.has(item.clusterId)) {
        beliefs = updateBeliefsForResponse(beliefs, item, 'rusty', null);
        history1.push(createAnswerRecord(item, dec.stage, 'rusty', null));
      } else if (trapIdx !== -1) {
        const idx = trapIdx as 0 | 1 | 2 | 3;
        beliefs = updateBeliefsForResponse(beliefs, item, 'wrong', idx);
        history1.push(createAnswerRecord(item, dec.stage, 'wrong', idx));
      } else {
        beliefs = updateBeliefsForResponse(beliefs, item, 'correct', item.correctIndex);
        history1.push(createAnswerRecord(item, dec.stage, 'correct', item.correctIndex));
      }
    }

    expect(history1.length).toBeGreaterThanOrEqual(MIN_QUESTIONS);
    expect(history1.length).toBeLessThanOrEqual(MAX_QUESTIONS);

    const ranked = rankClustersByROI(beliefs);
    const top4Ids = ranked.slice(0, 4).map((r) => r.cluster.id);
    // Foundational root bottlenecks FND1 or FND2 should surface directly in Top 4!
    expect(top4Ids.some((id) => id === 'FND1' || id === 'FND2')).toBe(true);
  });

  it('never recommends advanced Tier-4 Matrices/Logs ahead of unmastered core Algebra/Foundations for a struggling student', () => {
    let beliefs = createInitialBeliefs();
    const history: AnsweredRecord[] = [];

    while (true) {
      const dec = selectNextQuestion(ALL_ITEMS, beliefs, history);
      if (dec.done || !dec.nextItem) break;
      beliefs = updateBeliefsForResponse(beliefs, dec.nextItem, 'unlearned', null);
      history.push(createAnswerRecord(dec.nextItem, dec.stage, 'unlearned', null));
    }

    const top4 = rankClustersByROI(beliefs).slice(0, 4);
    for (const entry of top4) {
      const tier = CLUSTER_BY_ID.get(entry.cluster.id)!.tier;
      expect(tier).toBeLessThanOrEqual(2);
    }
  });

  it('does not double-credit a secondaryClusterId that is also an upstream ancestor', () => {
    for (const [id, secId] of [
      ['ALG1-P1-1', 'FND1'],
      ['STP2_P1_1', 'FND3'],
    ] as const) {
      const item = ITEM_BY_ID.get(id)!;
      const before = createInitialBeliefs();
      const after = updateBeliefsForResponse(before, item, 'correct', item.correctIndex);

      expect(after[secId].p).toBeCloseTo(applyLogOddsShift(before[secId].p, 1.15), 6);
    }
  });

  it('credits the primary concept when creditsPrimaryConcept is set without an implicatedClusterId', () => {
    const item = ITEM_BY_ID.get('GEO1_P1_1')!;
    const before = createInitialBeliefs();
    const after = updateBeliefsForResponse(before, item, 'wrong', 2);

    expect(after.GEO1.p).toBeGreaterThan(before.GEO1.p);
    expect(after.GEO1.evidence.some((e) => e.kind === 'misconception')).toBe(false);
  });

  it('splits rusty/unlearned uncertainty onto secondaryClusterId only on layered screeners', () => {
    const screener = ITEM_BY_ID.get('GEO2_P1_1')!;
    const nonScreener = ITEM_BY_ID.get('NQ3-P1-2')!;
    const before = createInitialBeliefs();

    const afterRusty = updateBeliefsForResponse(before, screener, 'rusty', null);
    expect(afterRusty.FND2.p).toBeLessThan(before.FND2.p);
    expect(afterRusty.FND2.rusty).toBe(false);

    const afterUnlearned = updateBeliefsForResponse(before, screener, 'unlearned', null);
    expect(afterUnlearned.FND2.p).toBeLessThan(afterRusty.FND2.p);
    expect(afterUnlearned.FND2.unlearned).toBe(false);

    const afterNonScreener = updateBeliefsForResponse(before, nonScreener, 'unlearned', null);
    expect(afterNonScreener.IES1.p).toBe(before.IES1.p);
  });

  it('never re-asks a cluster in Stage 2 or Stage 3 after the student already marked it rusty or unlearned', () => {
    for (const kind of ['rusty', 'unlearned'] as const) {
      let beliefs = createInitialBeliefs();
      const history: AnsweredRecord[] = [];
      const markedClusters = new Set<string>();

      while (true) {
        const dec = selectNextQuestion(ALL_ITEMS, beliefs, history);
        if (dec.done || !dec.nextItem) break;
        const item = dec.nextItem;
        if (dec.stage !== 'screener') {
          expect(markedClusters.has(item.clusterId)).toBe(false);
        }
        markedClusters.add(item.clusterId);
        beliefs = updateBeliefsForResponse(beliefs, item, kind, null);
        history.push(createAnswerRecord(item, dec.stage, kind, null));
      }
      expect(history.length).toBeGreaterThanOrEqual(MIN_QUESTIONS);
    }
  });

  it('serves fresh shuffled screeners on retake and stays deterministic per seed for Undo/Back', () => {
    // Run 1 (default deterministic)
    let beliefs1 = createInitialBeliefs();
    const history1: AnsweredRecord[] = [];
    for (let i = 0; i < 5; i++) {
      const dec = selectNextQuestion(ALL_ITEMS, beliefs1, history1);
      const item = dec.nextItem!;
      beliefs1 = updateBeliefsForResponse(beliefs1, item, 'correct', item.correctIndex);
      history1.push(createAnswerRecord(item, dec.stage, 'correct', item.correctIndex));
    }
    const run1Ids = new Set(history1.map((h) => h.itemId));

    // Run 2 (seeded retake avoiding Run 1 IDs)
    const retakeOpts = { avoidIds: run1Ids, seed: 4242 };
    let beliefs2 = createInitialBeliefs();
    const history2: AnsweredRecord[] = [];
    for (let i = 0; i < 5; i++) {
      const dec = selectNextQuestion(ALL_ITEMS, beliefs2, history2, retakeOpts);
      expect(dec.nextItem).toBeTruthy();
      expect(run1Ids.has(dec.nextItem!.id)).toBe(false);
      // Same seed + history replays the exact same pick (Undo/Back stability)
      const replay = selectNextQuestion(ALL_ITEMS, beliefs2, history2, retakeOpts);
      expect(replay.nextItem?.id).toBe(dec.nextItem!.id);

      beliefs2 = updateBeliefsForResponse(
        beliefs2,
        dec.nextItem!,
        'correct',
        dec.nextItem!.correctIndex,
      );
      history2.push(
        createAnswerRecord(dec.nextItem!, dec.stage, 'correct', dec.nextItem!.correctIndex),
      );
    }

    // Different seed changes the pillar ordering
    const orderA = history2.map((h) => h.itemId);
    const firstB = selectNextQuestion(ALL_ITEMS, createInitialBeliefs(), [], {
      avoidIds: run1Ids,
      seed: 99991,
    }).nextItem!.id;
    const firstC = selectNextQuestion(ALL_ITEMS, createInitialBeliefs(), [], {
      avoidIds: run1Ids,
      seed: 1337,
    }).nextItem!.id;
    expect(new Set([orderA[0], firstB, firstC]).size).toBeGreaterThan(1);
  });

  it('validates that ITEM_BY_ID indexes every item uniquely', () => {
    expect(ITEM_BY_ID.size).toBe(ALL_ITEMS.length);
  });
});
