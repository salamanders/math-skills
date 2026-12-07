import rawGraph from './graph.json';
import type { ActDomainId, DomainMeta, SkillCluster, SkillGraphData } from '../bank/types';

export const SKILL_GRAPH: SkillGraphData = rawGraph as SkillGraphData;

export const CLUSTERS: ReadonlyArray<SkillCluster> = SKILL_GRAPH.clusters;
export const DOMAINS: ReadonlyArray<DomainMeta> = SKILL_GRAPH.domains;

export const CLUSTER_BY_ID: ReadonlyMap<string, SkillCluster> = new Map(
  CLUSTERS.map((c) => [c.id, c]),
);

export const DOMAIN_BY_ID: ReadonlyMap<ActDomainId, DomainMeta> = new Map(
  DOMAINS.map((d) => [d.id, d]),
);

export interface GraphRelative {
  id: string;
  distance: number;
}

const CHILDREN = new Map<string, string[]>(CLUSTERS.map((c) => [c.id, []]));
for (const c of CLUSTERS) {
  for (const pre of c.prereqs) CHILDREN.get(pre)?.push(c.id);
}

/** Breadth-first walk returning every reachable node with its shortest hop distance. */
function reachable(start: string, neighbors: (id: string) => ReadonlyArray<string>): GraphRelative[] {
  const dist = new Map<string, number>();
  const queue = neighbors(start).map((id) => ({ id, d: 1 }));
  while (queue.length > 0) {
    const { id, d } = queue.shift()!;
    if (dist.has(id)) continue;
    dist.set(id, d);
    for (const n of neighbors(id)) if (!dist.has(n)) queue.push({ id: n, d: d + 1 });
  }
  return Array.from(dist, ([id, distance]) => ({ id, distance }));
}

const prereqsOf = (id: string) => CLUSTER_BY_ID.get(id)?.prereqs ?? [];
const childrenOf = (id: string) => CHILDREN.get(id) ?? [];

export const ANCESTORS_BY_ID: ReadonlyMap<string, ReadonlyArray<GraphRelative>> = new Map(
  CLUSTERS.map((c) => [c.id, reachable(c.id, prereqsOf)]),
);
export const DESCENDANTS_BY_ID: ReadonlyMap<string, ReadonlyArray<GraphRelative>> = new Map(
  CLUSTERS.map((c) => [c.id, reachable(c.id, childrenOf)]),
);
export const CHILDREN_BY_ID: ReadonlyMap<string, ReadonlyArray<string>> = CHILDREN;

export const COLD_START_PRIOR_BY_TIER: Record<1 | 2 | 3 | 4, number> = {
  1: 0.72,
  2: 0.54,
  3: 0.4,
  4: 0.28,
};
