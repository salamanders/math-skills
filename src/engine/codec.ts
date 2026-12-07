import type { AnsweredRecord, DiagnosticItem, QuizStage, ResponseKind } from '../bank/types';
import { createAnswerRecord } from './bayesian';

const KIND_TO_CODE: Record<ResponseKind, string> = {
  correct: 'c',
  wrong: 'w',
  rusty: 'r',
  unlearned: 'u',
};

const CODE_TO_KIND: Record<string, ResponseKind> = {
  c: 'correct',
  w: 'wrong',
  r: 'rusty',
  u: 'unlearned',
};

const STAGE_TO_CODE: Record<QuizStage, string> = {
  screener: 's',
  probe: 'p',
  confirm: 'a',
};

const CODE_TO_STAGE: Record<string, QuizStage> = {
  s: 'screener',
  p: 'probe',
  a: 'confirm',
};

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url: string): string {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Encodes a completed diagnostic run into a compact URL-safe token (~90-140 chars)
 * so students can share their exact Top-4 diagnostic report & walkthroughs with a tutor or parent
 * without any backend database or user login.
 */
export function encodeReportToken(history: ReadonlyArray<AnsweredRecord>): string {
  const compact = history
    .map((h) => {
      const idxPart = h.selectedIndex === null ? '-' : String(h.selectedIndex);
      return `${h.itemId}.${STAGE_TO_CODE[h.stage]}.${KIND_TO_CODE[h.responseKind]}.${idxPart}`;
    })
    .join(';');
  return `v1_${toBase64Url(compact)}`;
}

export function decodeReportToken(
  token: string,
  itemById: ReadonlyMap<string, DiagnosticItem>,
): AnsweredRecord[] | null {
  try {
    if (!token.startsWith('v1_')) return null;
    const raw = fromBase64Url(token.slice(3));
    if (!raw) return null;

    const entries = raw.split(';');
    const records: AnsweredRecord[] = [];
    for (const entry of entries) {
      const [itemId, stageCode, kindCode, idxStr] = entry.split('.');
      const item = itemById.get(itemId);
      const stage = CODE_TO_STAGE[stageCode];
      const responseKind = CODE_TO_KIND[kindCode];
      if (!item || !stage || !responseKind) continue;

      let selectedIndex: 0 | 1 | 2 | 3 | null = null;
      if (idxStr !== '-' && idxStr !== undefined) {
        const parsed = Number(idxStr);
        if (parsed === 0 || parsed === 1 || parsed === 2 || parsed === 3) {
          selectedIndex = parsed;
        }
      }

      records.push(createAnswerRecord(item, stage, responseKind, selectedIndex));
    }
    return records.length > 0 ? records : null;
  } catch {
    return null;
  }
}
