import { describe, expect, it } from 'vitest';
import { ALL_ITEMS, ITEM_BY_ID } from '../src/bank';
import { createAnswerRecord } from '../src/engine/bayesian';
import { decodeReportToken, encodeReportToken } from '../src/engine/codec';

describe('Shareable Report URL Codec', () => {
  it('round-trips a full 12-question diagnostic history accurately without data loss', () => {
    const sample = ALL_ITEMS.slice(0, 12).map((item, i) => {
      if (i % 4 === 0) return createAnswerRecord(item, 'screener', 'correct', item.correctIndex);
      if (i % 4 === 1) {
        const wrongIdx = ([0, 1, 2, 3] as const).find((k) => k !== item.correctIndex) ?? 0;
        return createAnswerRecord(item, 'probe', 'wrong', wrongIdx);
      }
      if (i % 4 === 2) return createAnswerRecord(item, 'probe', 'rusty', null);
      return createAnswerRecord(item, 'confirm', 'unlearned', null);
    });

    const token = encodeReportToken(sample);
    expect(token.startsWith('v1_')).toBe(true);

    const decoded = decodeReportToken(token, ITEM_BY_ID);
    expect(decoded).not.toBeNull();
    expect(decoded!.length).toBe(12);

    decoded!.forEach((rec, i) => {
      expect(rec.itemId).toBe(sample[i].itemId);
      expect(rec.stage).toBe(sample[i].stage);
      expect(rec.responseKind).toBe(sample[i].responseKind);
      expect(rec.selectedIndex).toBe(sample[i].selectedIndex);
      expect(rec.clusterId).toBe(sample[i].clusterId);
    });
  });

  it('returns null safely on malformed tokens', () => {
    expect(decodeReportToken('invalid_token', ITEM_BY_ID)).toBeNull();
    expect(decodeReportToken('v1_!!!', ITEM_BY_ID)).toBeNull();
  });
});
