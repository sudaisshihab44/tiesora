import type { FamilyPerson, Relationship } from '../types';

export interface FocusTreeResult {
  people: FamilyPerson[];
  focusPerson?: FamilyPerson;
  maxAncestorDepth: number;
  maxDescendantDepth: number;
  nextAncestorCount: number;
  nextDescendantCount: number;
  parentCount: number;
  childCount: number;
  spouseCount: number;
  siblingCount: number;
  /**
   * Recorded ancestor / descendant hop depths (1 = parents / children) that
   * contain at least one person, sorted ascending. +/− controls step through
   * these lists.
   */
  ancestorDepths: number[];
  descendantDepths: number[];
  /** People per hop depth, for the "Show …" button counts. */
  ancestorCountByDepth: Map<number, number>;
  descendantCountByDepth: Map<number, number>;
}

export interface HomeOnlyTreeState {
  homeOnly: boolean;
  focusPersonId?: string;
  homePersonId?: string;
  pathNodeCount: number;
}

export function isHomeOnlyTreeView(state: HomeOnlyTreeState): boolean {
  return Boolean(
    state.homeOnly &&
      state.homePersonId &&
      state.focusPersonId === state.homePersonId &&
      state.pathNodeCount === 0,
  );
}

/** Generations shown above / below a newly focused person. */
export const FOCUS_ANCESTOR_GENERATIONS = 2;
export const FOCUS_DESCENDANT_GENERATIONS = 3;
/**
 * Readability limit: ancestor depth + descendant depth may not exceed this,
 * so at most MAX_FOCUS_DEPTH_SPAN + 1 generation steps are on screen. To go
 * further, focus a person higher or lower in the tree.
 */
export const MAX_FOCUS_DEPTH_SPAN = 6;
/**
 * The tree's root ancestor: of the people with no recorded parents, the one
 * with the most descendants. A root couple shares them all, so the tie goes to
 * the man, then to the earliest record. Undefined when no parent links exist.
 */
export function findConfiguredHomePerson(
  people: FamilyPerson[],
  relationships: Relationship[],
): FamilyPerson | undefined {
  const { parentMap, childMap } = buildFocusIndex(people, relationships);
  const countBelow = (id: string) => {
    const found = new Set<string>();
    const queue = [...(childMap.get(id) ?? [])];
    while (queue.length) {
      const next = queue.pop()!;
      if (next === id || found.has(next)) continue;
      found.add(next);
      queue.push(...(childMap.get(next) ?? []));
    }
    return found.size;
  };
  return people
    .filter((person) => !parentMap.get(person.id)?.length)
    .map((person) => ({ person, below: countBelow(person.id) }))
    .filter((root) => root.below > 0)
    .sort(
      (a, b) =>
        b.below - a.below ||
        Number(b.person.gender === 'male') - Number(a.person.gender === 'male') ||
        a.person.created_at.localeCompare(b.person.created_at) ||
        a.person.id.localeCompare(b.person.id),
    )[0]?.person;
}

interface FocusIndex {
  byId: Map<string, FamilyPerson>;
  parentMap: Map<string, string[]>;
  childMap: Map<string, string[]>;
  spouseMap: Map<string, string[]>;
}

const PARENT_TYPES = new Set(['parent', 'adoptive_parent', 'step_parent']);
const SPOUSE_TYPES = new Set(['spouse', 'partner']);

function addUnique(map: Map<string, string[]>, key: string, value: string) {
  const list = map.get(key) ?? [];
  if (!list.includes(value)) list.push(value);
  map.set(key, list);
}

function buildFocusIndex(
  people: FamilyPerson[],
  relationships: Relationship[],
): FocusIndex {
  const byId = new Map(people.map((person) => [person.id, person]));
  const parentMap = new Map<string, string[]>();
  const childMap = new Map<string, string[]>();
  const spouseMap = new Map<string, string[]>();

  for (const relationship of relationships) {
    const source = byId.get(relationship.source_person_id);
    const target = byId.get(relationship.target_person_id);
    if (!source || !target || source.id === target.id) continue;

    if (PARENT_TYPES.has(relationship.relationship_type)) {
      addUnique(parentMap, target.id, source.id);
      addUnique(childMap, source.id, target.id);
    } else if (SPOUSE_TYPES.has(relationship.relationship_type)) {
      addUnique(spouseMap, source.id, target.id);
      addUnique(spouseMap, target.id, source.id);
    }
  }

  return { byId, parentMap, childMap, spouseMap };
}

function collectDepths(
  startId: string,
  nextMap: Map<string, string[]>,
): Map<string, number> {
  const depths = new Map<string, number>();
  const queue: Array<{ id: string; depth: number }> = [{ id: startId, depth: 0 }];
  const visited = new Set<string>([startId]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    depths.set(current.id, current.depth);
    for (const next of nextMap.get(current.id) ?? []) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push({ id: next, depth: current.depth + 1 });
    }
  }

  return depths;
}

/**
 * Builds the visible subgraph for the Focus view.
 *
 * Default focus scope:
 * - the focused person
 * - their recorded parents
 * - their recorded spouse(s)
 * - their siblings (any shared parent)
 * - their children
 *
 * Additional ancestor/descendant generations are revealed one at a time.
 */
export function computeFocusTree(
  people: FamilyPerson[],
  relationships: Relationship[],
  focusPersonId: string,
  ancestorDepth: number,
  descendantDepth: number,
  includeImmediateFamily = true,
): FocusTreeResult {
  const index = buildFocusIndex(people, relationships);
  const focusPerson = index.byId.get(focusPersonId);
  if (!focusPerson) {
    return {
      people: [],
      focusPerson: undefined,
      maxAncestorDepth: 0,
      maxDescendantDepth: 0,
      nextAncestorCount: 0,
      nextDescendantCount: 0,
      parentCount: 0,
      childCount: 0,
      spouseCount: 0,
      siblingCount: 0,
      ancestorDepths: [],
      descendantDepths: [],
      ancestorCountByDepth: new Map(),
      descendantCountByDepth: new Map(),
    };
  }

  const ancestorDepths = collectDepths(focusPersonId, index.parentMap);
  const descendantDepths = collectDepths(focusPersonId, index.childMap);
  const safeAncestorDepth = Math.max(0, ancestorDepth);
  const safeDescendantDepth = Math.max(0, descendantDepth);

  const visibleIds = new Set<string>([focusPersonId]);

  for (const [id, depth] of ancestorDepths) {
    if (depth > 0 && depth <= safeAncestorDepth) visibleIds.add(id);
  }
  for (const [id, depth] of descendantDepths) {
    if (depth > 0 && depth <= safeDescendantDepth) visibleIds.add(id);
  }

  // Spouses of the focused person. The home-only view intentionally excludes
  // them from the visible set while still reporting the count to the FocusBar.
  const spouseIds = index.spouseMap.get(focusPersonId) ?? [];
  if (includeImmediateFamily) {
    for (const spouseId of spouseIds) {
      visibleIds.add(spouseId);
    }
  }

  // Siblings share at least one recorded parent with the focused person.
  const siblingIds = new Set<string>();
  for (const parentId of index.parentMap.get(focusPersonId) ?? []) {
    for (const siblingId of index.childMap.get(parentId) ?? []) {
      if (siblingId !== focusPersonId) siblingIds.add(siblingId);
    }
  }
  if (includeImmediateFamily) {
    siblingIds.forEach((siblingId) => visibleIds.add(siblingId));
  }

  const maxAncestorDepth = Math.max(0, ...ancestorDepths.values());
  const maxDescendantDepth = Math.max(0, ...descendantDepths.values());
  const nextAncestorDepth = safeAncestorDepth + 1;
  const nextDescendantDepth = safeDescendantDepth + 1;
  const nextAncestorCount = [...ancestorDepths.values()].filter(
    (depth) => depth === nextAncestorDepth,
  ).length;
  const nextDescendantCount = [...descendantDepths.values()].filter(
    (depth) => depth === nextDescendantDepth,
  ).length;

  const ancestorCounts = countByDepth(ancestorDepths);
  const descendantCounts = countByDepth(descendantDepths);

  return {
    people: people.filter((person) => visibleIds.has(person.id)),
    focusPerson,
    maxAncestorDepth,
    maxDescendantDepth,
    nextAncestorCount,
    nextDescendantCount,
    parentCount: (index.parentMap.get(focusPersonId) ?? []).length,
    childCount: (index.childMap.get(focusPersonId) ?? []).length,
    spouseCount: spouseIds.length,
    siblingCount: siblingIds.size,
    ancestorDepths: [...ancestorCounts.keys()].sort((a, b) => a - b),
    descendantDepths: [...descendantCounts.keys()].sort((a, b) => a - b),
    ancestorCountByDepth: ancestorCounts,
    descendantCountByDepth: descendantCounts,
  };
}

function countByDepth(depths: Map<string, number>): Map<number, number> {
  const counts = new Map<number, number>();
  for (const depth of depths.values()) {
    if (depth > 0) counts.set(depth, (counts.get(depth) ?? 0) + 1);
  }
  return counts;
}

/** Smallest listed depth greater than `current`, if any. */
export function nextDepthAfter(depths: number[], current: number): number | undefined {
  return depths.find((depth) => depth > current);
}

/** Largest listed depth smaller than `current`, or 0. */
export function previousDepthBefore(depths: number[], current: number): number {
  let previous = 0;
  for (const depth of depths) {
    if (depth < current) previous = depth;
  }
  return previous;
}

export interface FocusDepthControls {
  /** Depths actually drawn (≤ requested, never past what is recorded). */
  ancestorDepth: number;
  descendantDepth: number;
  /** Depth the next "Show …" click reveals; undefined when none. */
  nextAncestorDepth?: number;
  nextDescendantDepth?: number;
  canCollapseAncestors: boolean;
  canCollapseDescendants: boolean;
  /** True when more is recorded but the readability limit stops expansion. */
  ancestorLimited: boolean;
  descendantLimited: boolean;
}

/**
 * Turns requested depths into what +/− may do. Collapse keeps at least the
 * first recorded step (parents / children) visible. Expansion is refused when
 * ancestor + descendant depth would exceed MAX_FOCUS_DEPTH_SPAN.
 */
export function computeFocusDepthControls(
  ancestorSteps: number[],
  descendantSteps: number[],
  requestedAncestorDepth: number,
  requestedDescendantDepth: number,
  maxSpan: number = MAX_FOCUS_DEPTH_SPAN,
): FocusDepthControls {
  const ancestorDepth = previousDepthBefore(ancestorSteps, requestedAncestorDepth + 1);
  const descendantDepth = previousDepthBefore(
    descendantSteps,
    requestedDescendantDepth + 1,
  );
  const nextAncestor = nextDepthAfter(ancestorSteps, ancestorDepth);
  const nextDescendant = nextDepthAfter(descendantSteps, descendantDepth);
  const ancestorFits =
    nextAncestor !== undefined && nextAncestor + descendantDepth <= maxSpan;
  const descendantFits =
    nextDescendant !== undefined && ancestorDepth + nextDescendant <= maxSpan;
  return {
    ancestorDepth,
    descendantDepth,
    nextAncestorDepth: ancestorFits ? nextAncestor : undefined,
    nextDescendantDepth: descendantFits ? nextDescendant : undefined,
    canCollapseAncestors: ancestorDepth > (ancestorSteps[0] ?? 0),
    canCollapseDescendants: descendantDepth > (descendantSteps[0] ?? 0),
    ancestorLimited: nextAncestor !== undefined && !ancestorFits,
    descendantLimited: nextDescendant !== undefined && !descendantFits,
  };
}

export interface AncestorLine {
  /** The person followed by every recorded ancestor, nearest first. */
  people: FamilyPerson[];
  /** Number of ancestors (excludes the person). */
  ancestorCount: number;
  /** Deepest hop reached: 1 = parents, 2 = grandparents, … */
  depth: number;
}

/**
 * "Trace back": the person plus all recorded ancestors through parent,
 * adoptive-parent and step-parent links, however many generations up.
 * Cycle-safe; no generation limit.
 */
export function computeAncestorLine(
  people: FamilyPerson[],
  relationships: Relationship[],
  personId: string,
): AncestorLine {
  const index = buildFocusIndex(people, relationships);
  if (!index.byId.has(personId)) return { people: [], ancestorCount: 0, depth: 0 };
  const depths = collectDepths(personId, index.parentMap);
  const ordered = [...depths.entries()].sort((a, b) => a[1] - b[1]);
  return {
    people: ordered.map(([id]) => index.byId.get(id)!),
    ancestorCount: ordered.length - 1,
    depth: ordered.length > 1 ? ordered[ordered.length - 1][1] : 0,
  };
}

