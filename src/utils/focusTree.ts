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
   * Ancestor / descendant hop depths (1 = parents / children) that contain at
   * least one person inside the generation window. A hop can be empty when
   * generations skip (a child recorded two levels below one parent) or when
   * the window cuts it off, so +/− controls step through these lists instead
   * of plain +1 / −1.
   */
  ancestorDepthsInWindow: number[];
  descendantDepthsInWindow: number[];
  /** In-window people per hop depth, for the "Show …" button counts. */
  ancestorCountByDepthInWindow: Map<number, number>;
  descendantCountByDepthInWindow: Map<number, number>;
}

export const MAX_GENERATION_RANGE_SPAN = 5;

export interface GenerationRange {
  from: number;
  to: number;
}

export interface NormalizedGenerationRange extends GenerationRange {
  adjusted: boolean;
  note?: string;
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

export const FOCUS_ANCESTOR_GENERATIONS = 2;
export const FOCUS_DESCENDANT_GENERATIONS = 3;
// Dashboard summary remains the previously requested five-generation label.
export const TREE_GENERATION_END = 5;
export const DEFAULT_HOME_PERSON_NAME = 'Darvesh Mohammed';

export function findConfiguredHomePerson(
  people: FamilyPerson[],
): FamilyPerson | undefined {
  const normalized = DEFAULT_HOME_PERSON_NAME.trim().toLowerCase();
  const matches = people.filter(
    (person) =>
      person.full_name.trim().toLowerCase() === normalized ||
      person.display_name.trim().toLowerCase() === normalized,
  );
  if (matches.length === 0) return undefined;
  const firstGeneration = matches.filter((person) => person.generation_level === 1);
  if (firstGeneration.length === 1) return firstGeneration[0];
  if (matches.length === 1) return matches[0];
  return undefined;
}

function clampGeneration(level: number, maxGeneration: number): number {
  return Math.min(Math.max(1, Math.round(level)), Math.max(1, maxGeneration));
}

/**
 * Enforces From <= To and the five-generation maximum span. The `changed`
 * argument decides which box moves when the range has to be repaired.
 */
export function normalizeGenerationRange(
  from: number,
  to: number,
  maxGeneration: number,
  changed: 'from' | 'to' | 'preset' = 'from',
): NormalizedGenerationRange {
  let nextFrom = clampGeneration(from, maxGeneration);
  let nextTo = clampGeneration(to, maxGeneration);
  let note: string | undefined;

  if (nextFrom > nextTo) {
    if (changed === 'to') {
      nextFrom = nextTo;
    } else {
      nextTo = nextFrom;
    }
    note = 'From cannot be greater than To.';
  }

  if (nextTo - nextFrom + 1 > MAX_GENERATION_RANGE_SPAN) {
    if (changed === 'to') {
      nextFrom = Math.max(1, nextTo - MAX_GENERATION_RANGE_SPAN + 1);
    } else {
      nextTo = Math.min(
        maxGeneration,
        nextFrom + MAX_GENERATION_RANGE_SPAN - 1,
      );
    }
    note = 'Range is capped at 5 generations.';
  }

  return {
    from: nextFrom,
    to: nextTo,
    adjusted: Boolean(note),
    note,
  };
}

export function isGenerationInRange(
  level: number,
  range: GenerationRange,
): boolean {
  return level >= range.from && level <= range.to;
}

/** Centered five-generation window that contains the requested level. */
export function rangeForGeneration(
  level: number,
  maxGeneration: number,
): GenerationRange {
  const max = Math.max(1, maxGeneration);
  const target = clampGeneration(level, max);
  let from = Math.max(
    1,
    Math.min(target - Math.floor(MAX_GENERATION_RANGE_SPAN / 2), max - 4),
  );
  let to = Math.min(max, from + MAX_GENERATION_RANGE_SPAN - 1);
  if (target < from) {
    from = target;
    to = Math.min(max, from + MAX_GENERATION_RANGE_SPAN - 1);
  }
  if (target > to) {
    to = target;
    from = Math.max(1, to - MAX_GENERATION_RANGE_SPAN + 1);
  }
  return { from, to };
}

/**
 * Best five-generation window for a set of levels. Used by path jumps. When a
 * path spans more than five generations, the window that covers the most path
 * levels is selected, preferring one that contains the anchor (usually the
 * first path node).
 */
export function rangeForGenerations(
  levels: Iterable<number>,
  maxGeneration: number,
  anchorLevel?: number,
): GenerationRange {
  const max = Math.max(1, maxGeneration);
  const unique = [
    ...new Set(
      [...levels]
        .filter((level) => Number.isFinite(level))
        .map((level) => clampGeneration(level, max)),
    ),
  ].sort((a, b) => a - b);

  if (unique.length === 0) {
    return { from: 1, to: Math.min(max, MAX_GENERATION_RANGE_SPAN) };
  }

  const min = unique[0];
  const maxLevel = unique[unique.length - 1];
  if (maxLevel - min + 1 <= MAX_GENERATION_RANGE_SPAN) {
    return { from: min, to: maxLevel };
  }

  const anchor =
    anchorLevel === undefined ? undefined : clampGeneration(anchorLevel, max);
  let best = { from: 1, to: Math.min(max, MAX_GENERATION_RANGE_SPAN) };
  let bestCount = -1;
  let bestIncludesAnchor = false;
  let bestDistance = Number.POSITIVE_INFINITY;
  const lastStart = Math.max(1, max - MAX_GENERATION_RANGE_SPAN + 1);

  for (let from = 1; from <= lastStart; from += 1) {
    const to = Math.min(max, from + MAX_GENERATION_RANGE_SPAN - 1);
    const count = unique.filter((level) => level >= from && level <= to).length;
    const includesAnchor =
      anchor === undefined || (anchor >= from && anchor <= to);
    const distance =
      anchor === undefined ? 0 : Math.abs((from + to) / 2 - anchor);

    if (
      count > bestCount ||
      (count === bestCount && includesAnchor && !bestIncludesAnchor) ||
      (count === bestCount &&
        includesAnchor === bestIncludesAnchor &&
        distance < bestDistance)
    ) {
      best = { from, to };
      bestCount = count;
      bestIncludesAnchor = includesAnchor;
      bestDistance = distance;
    }
  }

  return best;
}

/**
 * Deterministic nearest-person choice when a range no longer contains the
 * focused person. Ties prefer the same branch, then name and ID order.
 */
export function findNearestPersonInRange(
  people: FamilyPerson[],
  levels: Map<string, number>,
  focusPerson: FamilyPerson | undefined,
  range: GenerationRange,
): FamilyPerson | undefined {
  const candidates = people.filter((person) => {
    const level = levels.get(person.id) ?? person.generation_level ?? 1;
    return isGenerationInRange(level, range);
  });
  if (candidates.length === 0) return undefined;

  const focusLevel = focusPerson
    ? levels.get(focusPerson.id) ?? focusPerson.generation_level ?? 1
    : undefined;
  const focusBranch = focusPerson?.branch ?? null;
  if (focusPerson && focusLevel !== undefined && isGenerationInRange(focusLevel, range)) {
    return focusPerson;
  }

  return [...candidates].sort((a, b) => {
    const aLevel = levels.get(a.id) ?? a.generation_level ?? 1;
    const bLevel = levels.get(b.id) ?? b.generation_level ?? 1;
    const aDistance =
      focusLevel === undefined ? 0 : Math.abs(aLevel - focusLevel);
    const bDistance =
      focusLevel === undefined ? 0 : Math.abs(bLevel - focusLevel);
    if (aDistance !== bDistance) return aDistance - bDistance;

    const aBranch = focusBranch && a.branch === focusBranch ? 0 : 1;
    const bBranch = focusBranch && b.branch === focusBranch ? 0 : 1;
    if (aBranch !== bBranch) return aBranch - bBranch;

    return (
      a.display_name.localeCompare(b.display_name) || a.id.localeCompare(b.id)
    );
  })[0];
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
  /** Whether a person lies inside the selected generation window. */
  inWindow: (personId: string) => boolean = () => true,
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
      ancestorDepthsInWindow: [],
      descendantDepthsInWindow: [],
      ancestorCountByDepthInWindow: new Map(),
      descendantCountByDepthInWindow: new Map(),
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

  const ancestorCounts = countByDepthInWindow(ancestorDepths, inWindow);
  const descendantCounts = countByDepthInWindow(descendantDepths, inWindow);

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
    ancestorDepthsInWindow: [...ancestorCounts.keys()].sort((a, b) => a - b),
    descendantDepthsInWindow: [...descendantCounts.keys()].sort((a, b) => a - b),
    ancestorCountByDepthInWindow: ancestorCounts,
    descendantCountByDepthInWindow: descendantCounts,
  };
}

function countByDepthInWindow(
  depths: Map<string, number>,
  inWindow: (personId: string) => boolean,
): Map<number, number> {
  const counts = new Map<number, number>();
  for (const [id, depth] of depths) {
    if (depth > 0 && inWindow(id)) counts.set(depth, (counts.get(depth) ?? 0) + 1);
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
