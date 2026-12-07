import type { DiagnosticItem } from './types';
import fndIes from './data/fnd_ies.json';
import nq from './data/nq.json';
import alg from './data/alg.json';
import fnc from './data/fnc.json';
import geo from './data/geo.json';
import stp from './data/stp.json';

export const ALL_ITEMS: ReadonlyArray<DiagnosticItem> = [
  ...(fndIes as unknown as DiagnosticItem[]),
  ...(nq as unknown as DiagnosticItem[]),
  ...(alg as unknown as DiagnosticItem[]),
  ...(fnc as unknown as DiagnosticItem[]),
  ...(geo as unknown as DiagnosticItem[]),
  ...(stp as unknown as DiagnosticItem[]),
];

export const ITEM_BY_ID: ReadonlyMap<string, DiagnosticItem> = new Map(
  ALL_ITEMS.map((item) => [item.id, item]),
);
