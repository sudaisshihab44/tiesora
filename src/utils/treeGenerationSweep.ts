/**
 * Focused-view depth sweep harness.
 *
 * Builds a synthetic 10-generation family that includes the awkward data the
 * importer can produce (multiple spouses, half-siblings, adoptive/step parents,
 * a disconnected branch, a null generation level, levels that disagree with
 * parent links, a cousin marriage and duplicate display names) and then runs
 * the same depth pipeline FamilyTreeCanvas uses for every focus person.
 *
 * There is no generation window any more. A focus shows its recorded
 * ancestors/descendants hop by hop (1 = parents / children), bounded by
 * MAX_FOCUS_DEPTH_SPAN. The sweep starts at the default depths, clicks expand
 * to the stop point, clicks collapse back, and checks the layout invariants of
 * every visible set it reaches.
 *
 * Run with: npx tsx src/utils/treeGenerationSweep.ts
 */
import type { FamilyPerson, Relationship } from '../types';
import {
  FOCUS_ANCESTOR_GENERATIONS,
  FOCUS_DESCENDANT_GENERATIONS,
  MAX_FOCUS_DEPTH_SPAN,
  computeFocusDepthControls,
  computeFocusTree,
  previousDepthBefore,
} from './focusTree';
import type { FocusDepthControls, FocusTreeResult } from './focusTree';
import { computeTreeLayout } from './treeLayout';
import type { TreeLayoutResult } from './treeLayout';
import { buildGenerationOptions, computeEffectiveGenerations } from './generations';

export interface TreeGenerationSweepViolation {
  focusId?: string;
  rule: string;
  detail: string;
}

export interface TreeGenerationSweepResult {
  checks: number;
  violations: TreeGenerationSweepViolation[];
}

interface SweepFixture {
  people: FamilyPerson[];
  relationships: Relationship[];
}

interface FamilyMaps {
  peopleById: Map<string, FamilyPerson>;
  parentsOf: Map<string, string[]>;
  childrenOf: Map<string, string[]>;
  spousesOf: Map<string, string[]>;
}

// Mirrors the card geometry constants in treeLayout.ts.
const CARD_WIDTH = 240;
const CARD_HEIGHT = 110;
const OVERLAP_EPSILON = 0.5;

const FAMILY_ID = 'sweep-family';
const FIXED_DATE = '2026-01-01T00:00:00.000Z';
const PARENT_TYPES = new Set(['parent', 'adoptive_parent', 'step_parent']);
const SPOUSE_TYPES = new Set(['spouse', 'partner']);

/** Explorer path nodes from the disconnected branch, unioned into the view. */
const PATH_NODE_IDS = ['x2', 'x3'];

function makePerson(
  id: string,
  displayName: string,
  generation: number | null | undefined,
  gender: FamilyPerson['gender'] = 'unspecified',
  branch?: string,
): FamilyPerson {
  return {
    id,
    family_id: FAMILY_ID,
    full_name: displayName,
    display_name: displayName,
    gender,
    date_precision: 'unknown',
    living_status: 'living',
    generation_level: generation as number,
    branch,
    created_by: 'sweep',
    created_at: FIXED_DATE,
    updated_at: FIXED_DATE,
  };
}

function buildSweepFixture(): SweepFixture {
  const people: FamilyPerson[] = [
    // Generation 1
    makePerson('a1', 'Elder Same', 1, 'male', 'Paternal'),
    makePerson('a2', 'Elder Two', 1, 'female', 'Paternal'),
    // Second spouse of c1 whose recorded generation does not match their partner.
    makePerson('x1', 'Second Spouse', 1, 'female', 'Paternal'),
    // Generation 2
    makePerson('c1', 'Branch One', 2, 'male', 'Paternal'),
    makePerson('d1', 'Branch One Spouse', 2, 'female', 'Paternal'),
    makePerson('c2', 'Branch Two', 2, 'female', 'Maternal'),
    makePerson('e1', 'Branch Two Spouse', 2, 'male', 'Maternal'),
    // Generation 3 (f1 and h1 are half-siblings with duplicate display names)
    makePerson('f1', 'Asha Rao', 3, 'male', 'Paternal'),
    makePerson('g1', 'Asha Rao', 3, 'female', 'Paternal'),
    makePerson('h1', 'Asha Rao', 3, 'male', 'Paternal'),
    makePerson('q3', 'Side Cousin', 3, 'male', 'Maternal'),
    // Generation 4
    makePerson('i1', 'Fourth One', 4, 'male', 'Paternal'),
    makePerson('j0', 'First Wife', 4, 'female', 'Paternal'),
    makePerson('j1', 'Second Wife', 4, 'female', 'Paternal'),
    // Generation 5 (m1 is a childless leaf in the middle generations)
    makePerson('k1', 'Fifth One', 5, 'female', 'Paternal'),
    makePerson('l1', 'Fifth Spouse', 5, 'male', 'Paternal'),
    makePerson('m1', 'Childless Leaf', 5, 'male', 'Paternal'),
    // Generation 6
    makePerson('n1', 'Sixth One', 6, 'male', 'Paternal'),
    makePerson('o1', 'Sixth Spouse', 6, 'female', 'Paternal'),
    // Recorded level disagrees with parent links (parents are generation 2).
    makePerson('q2', 'Drifted Level', 6, 'female', 'Maternal'),
    // Disconnected branch, including a missing generation level.
    makePerson('x2', 'Island One', 6, 'male', 'Isolated'),
    makePerson('x3', 'Island Two', null, 'female', 'Isolated'),
    // Generation 7
    makePerson('p1', 'Seventh One', 7, 'female', 'Paternal'),
    makePerson('q1', 'Seventh Spouse', 7, 'male', 'Paternal'),
    makePerson('p2', 'Seventh Sibling', 7, 'male', 'Paternal'),
    makePerson('x4', 'Island Child', 7, 'male', 'Isolated'),
    // Generation 8 (recorded level 1, repaired by parent links; nul/nlx have no level)
    makePerson('r1', 'Eighth One', 1, 'male', 'Paternal'),
    makePerson('t1', 'Eighth Cousin', 8, 'female', 'Paternal'),
    makePerson('nul', 'No Level Undefined', undefined, 'male', 'Paternal'),
    makePerson('nlx', 'No Level Null', null, 'female', 'Paternal'),
    // Generation 9
    makePerson('u1', 'Ninth One', 9, 'female', 'Paternal'),
    makePerson('v1', 'Ninth Spouse', 9, 'male', 'Paternal'),
    // Generation 10
    makePerson('w1', 'Tenth One', 10, 'male', 'Paternal'),
    makePerson('w2', 'Tenth Adopted', 10, 'female', 'Paternal'),
  ];

  let counter = 0;
  const rel = (
    source: string,
    target: string,
    type: Relationship['relationship_type'] = 'parent',
  ): Relationship => {
    counter += 1;
    return {
      id: `rel-${counter}`,
      family_id: FAMILY_ID,
      source_person_id: source,
      target_person_id: target,
      relationship_type: type,
      relationship_status: 'verified',
      created_by: 'sweep',
      created_at: FIXED_DATE,
      updated_at: FIXED_DATE,
    };
  };

  const relationships: Relationship[] = [
    // Generation 1 -> 2
    rel('a1', 'c1'),
    rel('a2', 'c1'),
    rel('a1', 'c2'),
    rel('a2', 'c2'),
    // Generation 2 -> 3 (h1 shares only c1 with f1: half-siblings)
    rel('c1', 'f1'),
    rel('d1', 'f1'),
    rel('c1', 'h1'),
    rel('x1', 'h1'),
    rel('c2', 'q3'),
    rel('e1', 'q3'),
    rel('c2', 'q2'),
    rel('e1', 'q2'),
    // Generation 3 -> 4
    rel('f1', 'i1'),
    rel('g1', 'i1'),
    // Generation 4 -> 5
    rel('i1', 'k1'),
    rel('j0', 'k1'),
    rel('i1', 'm1'),
    rel('j1', 'm1'),
    // Generation 5 -> 6
    rel('k1', 'n1'),
    rel('l1', 'n1'),
    // Generation 6 -> 7
    rel('n1', 'p1'),
    rel('o1', 'p1'),
    rel('n1', 'p2'),
    rel('o1', 'p2'),
    // Generation 7 -> 8 (r1's recorded level is wrong; parent links repair it)
    rel('p1', 'r1'),
    rel('q1', 'r1'),
    rel('p2', 't1'),
    rel('q1', 'nul'),
    rel('p2', 'nlx'),
    // Generation 8 -> 9
    rel('r1', 'u1'),
    rel('t1', 'u1'),
    // Generation 9 -> 10
    rel('u1', 'w1'),
    rel('v1', 'w1'),
    rel('u1', 'w2'),
    rel('v1', 'w2', 'adoptive_parent'),
    // Disconnected branch
    rel('x2', 'x4'),
    rel('x3', 'x4'),
    // Step parent: j1 raises k1, who already has recorded parents.
    rel('j1', 'k1', 'step_parent'),
    // Spouse pairs (c1 and i1 both have multiple spouses).
    rel('a1', 'a2', 'spouse'),
    rel('c1', 'd1', 'spouse'),
    rel('c1', 'x1', 'spouse'),
    rel('c2', 'e1', 'spouse'),
    rel('f1', 'g1', 'spouse'),
    rel('i1', 'j0', 'spouse'),
    rel('i1', 'j1', 'spouse'),
    rel('k1', 'l1', 'spouse'),
    rel('n1', 'o1', 'spouse'),
    rel('x2', 'x3', 'spouse'),
    rel('p1', 'q1', 'spouse'),
    // Cousin marriage: r1 and t1 share grandparents n1/o1.
    rel('r1', 't1', 'partner'),
    rel('u1', 'v1', 'spouse'),
    // Relationship types the layout intentionally ignores.
    rel('f1', 'c1', 'child'),
    rel('a1', 'h1', 'guardian'),
  ];

  return { people, relationships };
}

function addUnique(map: Map<string, string[]>, key: string, value: string): void {
  const values = map.get(key) ?? [];
  if (!values.includes(value)) values.push(value);
  map.set(key, values);
}

function buildFamilyMaps(people: FamilyPerson[], relationships: Relationship[]): FamilyMaps {
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const parentsOf = new Map<string, string[]>();
  const childrenOf = new Map<string, string[]>();
  const spousesOf = new Map<string, string[]>();

  for (const relationship of relationships) {
    const source = peopleById.get(relationship.source_person_id);
    const target = peopleById.get(relationship.target_person_id);
    if (!source || !target || source.id === target.id) continue;
    if (PARENT_TYPES.has(relationship.relationship_type)) {
      addUnique(childrenOf, source.id, target.id);
      addUnique(parentsOf, target.id, source.id);
    } else if (SPOUSE_TYPES.has(relationship.relationship_type)) {
      addUnique(spousesOf, source.id, target.id);
      addUnique(spousesOf, target.id, source.id);
    }
  }

  return { peopleById, parentsOf, childrenOf, spousesOf };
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
 * Independent statement of what the focus view is allowed to show: the focus
 * person, ancestors/descendants within the drawn depths, spouses of the focus
 * person and siblings sharing a recorded parent. No generation window.
 */
function computeFocusScopeIds(
  focusId: string,
  maps: FamilyMaps,
  ancestorDepth: number,
  descendantDepth: number,
): Set<string> {
  const scope = new Set<string>([focusId]);
  for (const [id, depth] of collectDepths(focusId, maps.parentsOf)) {
    if (depth > 0 && depth <= ancestorDepth) scope.add(id);
  }
  for (const [id, depth] of collectDepths(focusId, maps.childrenOf)) {
    if (depth > 0 && depth <= descendantDepth) scope.add(id);
  }
  for (const spouseId of maps.spousesOf.get(focusId) ?? []) scope.add(spouseId);
  for (const parentId of maps.parentsOf.get(focusId) ?? []) {
    for (const siblingId of maps.childrenOf.get(parentId) ?? []) {
      if (siblingId !== focusId) scope.add(siblingId);
    }
  }
  return scope;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function sortedIds(people: FamilyPerson[]): string {
  return people
    .map((person) => person.id)
    .sort()
    .join(',');
}

function layoutSignature(layout: TreeLayoutResult): string {
  return JSON.stringify({
    nodes: layout.nodes.map((node) => [node.person.id, node.x, node.y]),
    edges: layout.edges.map((edge) => [
      edge.id,
      edge.sourceId,
      edge.targetId,
      edge.sourceX,
      edge.sourceY,
      edge.targetX,
      edge.targetY,
    ]),
    generations: layout.generationLevels.map((entry) => [entry.level, entry.y]),
    bounds: [
      layout.bounds.minX,
      layout.bounds.maxX,
      layout.bounds.minY,
      layout.bounds.maxY,
      layout.bounds.width,
      layout.bounds.height,
    ],
  });
}

interface LayoutContext {
  focusId: string;
  stateLabel: string;
  expectedIds: Set<string>;
  spouseIds: string[];
  relById: Map<string, Relationship>;
}

type Reporter = (ok: boolean, violation: TreeGenerationSweepViolation) => void;

function inspectLayout(
  layout: TreeLayoutResult,
  rerun: TreeLayoutResult,
  context: LayoutContext,
  report: Reporter,
): void {
  const base: Omit<TreeGenerationSweepViolation, 'rule' | 'detail'> = {
    focusId: context.focusId,
  };
  const check = (ok: boolean, rule: string, detail: string) => {
    report(ok, { ...base, rule, detail });
  };

  const nodes = layout.nodes;
  const nodeIds = new Set(nodes.map((node) => node.person.id));

  // ── Non-empty and complete ──────────────────────────────────────────────
  check(nodes.length > 0, 'layout-nonempty', `layout has 0 cards at ${context.stateLabel}`);
  check(
    nodes.length === context.expectedIds.size,
    'layout-card-count',
    `${context.stateLabel}: ${nodes.length} cards for ${context.expectedIds.size} visible people`,
  );

  // ── Card overlap ────────────────────────────────────────────────────────
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i];
      const b = nodes[j];
      const overlapX =
        Math.min(a.x + CARD_WIDTH, b.x + CARD_WIDTH) - Math.max(a.x, b.x);
      const overlapY =
        Math.min(a.y + CARD_HEIGHT, b.y + CARD_HEIGHT) - Math.max(a.y, b.y);
      const overlaps = overlapX > OVERLAP_EPSILON && overlapY > OVERLAP_EPSILON;
      check(
        !overlaps,
        'card-overlap',
        `${a.person.id} overlaps ${b.person.id} by ${round(overlapX)}x${round(overlapY)}px at ${context.stateLabel}`,
      );
    }
  }

  // ── Finite coordinates ──────────────────────────────────────────────────
  for (const node of nodes) {
    check(
      Number.isFinite(node.x) && Number.isFinite(node.y),
      'finite-coordinates',
      `card ${node.person.id} has position (${node.x}, ${node.y})`,
    );
  }
  for (const edge of layout.edges) {
    check(
      [edge.sourceX, edge.sourceY, edge.targetX, edge.targetY].every((value) =>
        Number.isFinite(value),
      ),
      'finite-coordinates',
      `edge ${edge.id} has non-finite endpoints`,
    );
  }
  check(
    [layout.bounds.minX, layout.bounds.maxX, layout.bounds.minY, layout.bounds.maxY, layout.bounds.width, layout.bounds.height].every(
      (value) => Number.isFinite(value),
    ),
    'finite-coordinates',
    'layout bounds contain a non-finite value',
  );

  // ── Visibility scope (no generation filtering) ──────────────────────────
  for (const node of nodes) {
    const level = node.person.generation_level || 1;
    check(
      context.expectedIds.has(node.person.id),
      'visible-in-focus-view',
      `card ${node.person.id} (gen ${level}) is outside the visible set of ${context.focusId} at ${context.stateLabel}`,
    );
  }
  check(
    nodeIds.has(context.focusId),
    'focus-visible',
    `focus person ${context.focusId} has no card at ${context.stateLabel}`,
  );
  for (const spouseId of context.spouseIds) {
    check(
      nodeIds.has(spouseId),
      'spouse-visible',
      `spouse ${spouseId} of ${context.focusId} has no card at ${context.stateLabel}`,
    );
  }

  // ── Edges ───────────────────────────────────────────────────────────────
  for (const edge of layout.edges) {
    check(
      nodeIds.has(edge.sourceId) && nodeIds.has(edge.targetId),
      'edge-endpoints',
      `edge ${edge.id} (${edge.type} ${edge.sourceId}->${edge.targetId}) has an endpoint without a card`,
    );
    const relationship = context.relById.get(edge.id);
    check(
      Boolean(relationship) &&
        relationship!.source_person_id === edge.sourceId &&
        relationship!.target_person_id === edge.targetId &&
        relationship!.relationship_type === edge.type,
      'edge-in-input',
      `edge ${edge.id} (${edge.type} ${edge.sourceId}->${edge.targetId}) has no matching input relationship`,
    );
  }

  // ── Generation rows ─────────────────────────────────────────────────────
  const byLevel = new Map<number, number[]>();
  for (const node of nodes) {
    const level = node.person.generation_level || 1;
    const values = byLevel.get(level) ?? [];
    values.push(node.y);
    byLevel.set(level, values);
  }
  const orderedLevels = [...byLevel.entries()].sort((a, b) => a[0] - b[0]);
  for (const [level, ys] of orderedLevels) {
    const uniqueRows = [...new Set(ys.map(round))];
    check(
      uniqueRows.length <= 1,
      'generation-single-row',
      `generation ${level} renders on ${uniqueRows.length} rows: y=${uniqueRows.join(', ')} at ${context.stateLabel}`,
    );
  }
  for (let index = 1; index < orderedLevels.length; index += 1) {
    const [previousLevel, previousYs] = orderedLevels[index - 1];
    const [level, ys] = orderedLevels[index];
    const previousMax = Math.max(...previousYs);
    const currentMin = Math.min(...ys);
    check(
      previousMax < currentMin,
      'generation-row-order',
      `generation ${previousLevel} reaches y=${round(previousMax)} but generation ${level} starts at y=${round(currentMin)} at ${context.stateLabel}`,
    );
  }

  // ── Determinism ─────────────────────────────────────────────────────────
  check(
    layoutSignature(layout) === layoutSignature(rerun),
    'deterministic-layout',
    `a second run produced a different layout at ${context.stateLabel}`,
  );
}

/**
 * Negative control: two cards deliberately placed on top of each other must
 * produce exactly one card-overlap violation, so a clean sweep is meaningful.
 */
function runOverlapSelfTest(): { checks: number; ok: boolean; detail: string } {
  const people = [
    makePerson('self-a', 'Self A', 1),
    makePerson('self-b', 'Self B', 1),
  ];
  const layout: TreeLayoutResult = {
    nodes: people.map((person, index) => ({
      person,
      x: 100 + index * 100,
      y: 100,
      parents: [],
      spouses: [],
      children: [],
      collapsed: false,
    })),
    edges: [],
    bounds: { minX: 0, maxX: 800, minY: 0, maxY: 600, width: 800, height: 600 },
    generationLevels: [
      {
        level: 1,
        label: 'Generation 1',
        y: 55,
        labelX: 16,
        labelWidth: 188,
      },
    ],
  };
  const found: TreeGenerationSweepViolation[] = [];
  let checks = 0;
  const report: Reporter = (ok, violation) => {
    checks += 1;
    if (!ok) found.push(violation);
  };
  inspectLayout(
    layout,
    layout,
    {
      focusId: 'self-a',
      stateLabel: 'self-test',
      expectedIds: new Set(people.map((person) => person.id)),
      spouseIds: [],
      relById: new Map(),
    },
    report,
  );
  const overlaps = found.filter(
    (violation) => violation.rule === 'card-overlap',
  );
  return {
    checks,
    ok: overlaps.length === 1 && found.length === 1,
    detail: `expected exactly 1 card-overlap violation, got ${found.length} (${found.map((violation) => violation.rule).join(', ') || 'none'})`,
  };
}

interface DepthState {
  requestedAncestor: number;
  requestedDescendant: number;
  probe: FocusTreeResult;
  controls: FocusDepthControls;
  visiblePeople: FamilyPerson[];
  key: string;
}

export function runTreeGenerationSweep(): TreeGenerationSweepResult {
  const { people, relationships } = buildSweepFixture();
  const violations: TreeGenerationSweepViolation[] = [];
  let checks = 0;

  const report: Reporter = (ok, violation) => {
    checks += 1;
    if (!ok) violations.push(violation);
  };

  // ── Detector self-test: a clean sweep only means something if the checks
  // can actually fail. ─────────────────────────────────────────────────────
  const selfTest = runOverlapSelfTest();
  checks += selfTest.checks;
  if (!selfTest.ok) {
    violations.push({
      rule: 'harness-self-test',
      detail: `overlap detector negative control failed: ${selfTest.detail}`,
    });
  }

  // ── Mirror FamilyTreeCanvas's data pipeline ─────────────────────────────
  const generationLevels = computeEffectiveGenerations(people, relationships);
  const layoutPeople = people.map((person) => ({
    ...person,
    generation_level:
      generationLevels.get(person.id) ?? person.generation_level ?? 1,
  }));
  const availableLevels = [...new Set(generationLevels.values())].sort(
    (a, b) => a - b,
  );
  const relById = new Map(relationships.map((entry) => [entry.id, entry]));
  const maps = buildFamilyMaps(layoutPeople, relationships);
  const peopleById = new Map(layoutPeople.map((person) => [person.id, person]));
  const emptyCollapsed = new Set<string>();
  const levelOf = (person: FamilyPerson): number =>
    generationLevels.get(person.id) ?? person.generation_level ?? 1;

  // ── Fixture shape (guards the coverage promised by the brief) ───────────
  const fixtureCheck = (ok: boolean, rule: string, detail: string) => {
    checks += 1;
    if (!ok) violations.push({ rule: `${rule}-fixture`, detail });
  };
  fixtureCheck(
    availableLevels.length === 10 &&
      Math.min(...availableLevels) === 1 &&
      Math.max(...availableLevels) === 10,
    'fixture-shape',
    `expected effective generations 1..10, got ${availableLevels.join(',')}`,
  );
  const names = people.map((person) => person.display_name);
  fixtureCheck(
    names.length !== new Set(names).size,
    'fixture-shape',
    'fixture has no duplicate display names',
  );
  fixtureCheck(
    people.some(
      (person) =>
        person.generation_level === null ||
        (person.generation_level as number | undefined) === undefined,
    ),
    'fixture-shape',
    'fixture has no person with a null/undefined generation_level',
  );
  const rawLevel = (id: string) =>
    people.find((person) => person.id === id)!.generation_level;
  fixtureCheck(
    relationships.some(
      (entry) =>
        SPOUSE_TYPES.has(entry.relationship_type) &&
        rawLevel(entry.source_person_id) !== rawLevel(entry.target_person_id),
    ),
    'fixture-shape',
    'fixture has no spouse pair with differing recorded generation levels',
  );
  fixtureCheck(
    relationships.some(
      (entry) => entry.relationship_type === 'adoptive_parent',
    ) &&
      relationships.some((entry) => entry.relationship_type === 'step_parent'),
    'fixture-shape',
    'fixture is missing an adoptive or step parent relationship',
  );
  const f1Parents = new Set(maps.parentsOf.get('f1') ?? []);
  const h1Parents = new Set(maps.parentsOf.get('h1') ?? []);
  fixtureCheck(
    [...f1Parents].filter((id) => h1Parents.has(id)).length === 1 &&
      f1Parents.size === 2 &&
      h1Parents.size === 2,
    'fixture-shape',
    'fixture is missing a half-sibling pair',
  );

  const reachable = new Set<string>();
  const stack = [people[0].id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (reachable.has(current)) continue;
    reachable.add(current);
    for (const entry of relationships) {
      if (entry.source_person_id === current) stack.push(entry.target_person_id);
      if (entry.target_person_id === current) stack.push(entry.source_person_id);
    }
  }
  fixtureCheck(
    reachable.size < people.length,
    'fixture-shape',
    'fixture has no disconnected branch',
  );

  const labelsFor = (focus: FamilyPerson): Record<number, string> => {
    const labels: Record<number, string> = {};
    for (const option of buildGenerationOptions(
      layoutPeople,
      generationLevels,
      levelOf(focus),
    )) {
      labels[option.level] = `Generation ${option.level} · ${option.relativeLabel}`;
    }
    return labels;
  };

  const spouseIdsOf = (focusId: string): string[] =>
    maps.spousesOf.get(focusId) ?? [];

  // ── Depth state, exactly as the canvas resolves it ──────────────────────
  const resolveState = (
    focusId: string,
    requestedAncestor: number,
    requestedDescendant: number,
    pathIds: string[] = [],
  ): DepthState => {
    const probe = computeFocusTree(
      layoutPeople,
      relationships,
      focusId,
      requestedAncestor,
      requestedDescendant,
      true,
    );
    const controls = computeFocusDepthControls(
      probe.ancestorDepths,
      probe.descendantDepths,
      requestedAncestor,
      requestedDescendant,
    );
    const tree = computeFocusTree(
      layoutPeople,
      relationships,
      focusId,
      controls.ancestorDepth,
      controls.descendantDepth,
      true,
    );
    const byId = new Map(tree.people.map((person) => [person.id, person]));
    for (const pathId of pathIds) {
      const person = peopleById.get(pathId);
      if (person) byId.set(pathId, person);
    }
    const visiblePeople = [...byId.values()];
    return {
      requestedAncestor,
      requestedDescendant,
      probe,
      controls,
      visiblePeople,
      key: sortedIds(visiblePeople),
    };
  };

  const checkState = (
    focus: FamilyPerson,
    state: DepthState,
    stage: string,
    pathIds: string[],
  ): void => {
    const { controls, probe } = state;
    const label = `${stage} a=${controls.ancestorDepth} d=${controls.descendantDepth}`;
    const focusId = focus.id;

    // Depth span never exceeds the readability limit.
    report(
      controls.ancestorDepth + controls.descendantDepth <= MAX_FOCUS_DEPTH_SPAN,
      {
        focusId,
        rule: 'depth-span',
        detail: `${label}: ${controls.ancestorDepth} + ${controls.descendantDepth} > ${MAX_FOCUS_DEPTH_SPAN}`,
      },
    );

    // A limited flag is only allowed to be set when more is actually recorded.
    const ancestorHasMore = probe.maxAncestorDepth > controls.ancestorDepth;
    const descendantHasMore = probe.maxDescendantDepth > controls.descendantDepth;
    report(
      controls.ancestorLimited ===
        (ancestorHasMore && controls.nextAncestorDepth === undefined),
      {
        focusId,
        rule: 'ancestor-limited-flag',
        detail: `${label}: limited=${controls.ancestorLimited} more=${ancestorHasMore} next=${String(controls.nextAncestorDepth)}`,
      },
    );
    report(
      controls.descendantLimited ===
        (descendantHasMore && controls.nextDescendantDepth === undefined),
      {
        focusId,
        rule: 'descendant-limited-flag',
        detail: `${label}: limited=${controls.descendantLimited} more=${descendantHasMore} next=${String(controls.nextDescendantDepth)}`,
      },
    );

    // The offered next steps are recorded hop depths.
    if (controls.nextAncestorDepth !== undefined) {
      report(
        probe.ancestorDepths.includes(controls.nextAncestorDepth),
        {
          focusId,
          rule: 'next-ancestor-recorded',
          detail: `${label}: next ancestor ${controls.nextAncestorDepth} not in ${probe.ancestorDepths.join(',')}`,
        },
      );
    }
    if (controls.nextDescendantDepth !== undefined) {
      report(
        probe.descendantDepths.includes(controls.nextDescendantDepth),
        {
          focusId,
          rule: 'next-descendant-recorded',
          detail: `${label}: next descendant ${controls.nextDescendantDepth} not in ${probe.descendantDepths.join(',')}`,
        },
      );
    }

    const expectedIds = computeFocusScopeIds(
      focusId,
      maps,
      controls.ancestorDepth,
      controls.descendantDepth,
    );
    for (const pathId of pathIds) expectedIds.add(pathId);

    const layout = computeTreeLayout(
      state.visiblePeople,
      relationships,
      emptyCollapsed,
      labelsFor(focus),
    );
    const rerun = computeTreeLayout(
      state.visiblePeople,
      relationships,
      emptyCollapsed,
      labelsFor(focus),
    );
    inspectLayout(
      layout,
      rerun,
      {
        focusId,
        stateLabel: label,
        expectedIds,
        spouseIds: spouseIdsOf(focusId),
        relById,
      },
      report,
    );
  };

  const initialRequestedDescendant = Math.min(
    FOCUS_DESCENDANT_GENERATIONS,
    MAX_FOCUS_DEPTH_SPAN,
  );
  const initialRequestedAncestor = Math.min(
    FOCUS_ANCESTOR_GENERATIONS,
    MAX_FOCUS_DEPTH_SPAN - initialRequestedDescendant,
  );

  let expandClicks = 0;
  let collapseClicks = 0;

  const expandFailure = (
    focusId: string,
    axis: string,
    detail: string,
  ): void => {
    report(false, {
      focusId,
      rule: 'expand-until-stop',
      detail: `${axis}: ${detail}`,
    });
  };

  // Clicking "show more" must always add cards and respect the depth span.
  const expandStep = (
    focus: FamilyPerson,
    state: DepthState,
    axis: 'ancestor' | 'descendant',
    stage: string,
  ): DepthState => {
    const nextDepth =
      axis === 'ancestor'
        ? state.controls.nextAncestorDepth
        : state.controls.nextDescendantDepth;
    if (nextDepth === undefined) return state;
    expandClicks += 1;
    const next =
      axis === 'ancestor'
        ? resolveState(focus.id, nextDepth, state.requestedDescendant)
        : resolveState(focus.id, state.requestedAncestor, nextDepth);
    report(next.key !== state.key, {
      focusId: focus.id,
      rule: 'expand-changes-visible',
      detail: `${stage}: click to ${axis} depth ${nextDepth} left the visible set unchanged`,
    });
    report(
      next.controls.ancestorDepth + next.controls.descendantDepth <=
        MAX_FOCUS_DEPTH_SPAN,
      {
        focusId: focus.id,
        rule: 'depth-span',
        detail: `${stage}: click to ${axis} depth ${nextDepth} gives ${next.controls.ancestorDepth} + ${next.controls.descendantDepth} > ${MAX_FOCUS_DEPTH_SPAN}`,
      },
    );
    checkState(focus, next, stage, []);
    return next;
  };

  const walkAncestors = (focus: FamilyPerson, initial: DepthState): void => {
    let state = initial;
    for (let guard = 0; guard <= MAX_FOCUS_DEPTH_SPAN + 2; guard += 1) {
      if (state.controls.nextAncestorDepth === undefined) return;
      state = expandStep(focus, state, 'ancestor', 'expand-ancestors');
    }
    expandFailure(focus.id, 'ancestors', 'expansion did not stop');
  };

  const walkDescendants = (focus: FamilyPerson, initial: DepthState): void => {
    let state = initial;
    for (let guard = 0; guard <= MAX_FOCUS_DEPTH_SPAN + 2; guard += 1) {
      if (state.controls.nextDescendantDepth === undefined) return;
      state = expandStep(focus, state, 'descendant', 'expand-descendants');
    }
    expandFailure(focus.id, 'descendants', 'expansion did not stop');
  };

  const walkCombined = (
    focus: FamilyPerson,
    initial: DepthState,
  ): DepthState => {
    let state = initial;
    for (let guard = 0; guard <= (MAX_FOCUS_DEPTH_SPAN + 2) * 2; guard += 1) {
      const nextAncestor = state.controls.nextAncestorDepth;
      const nextDescendant = state.controls.nextDescendantDepth;
      let axis: 'ancestor' | 'descendant' | undefined;
      if (guard % 2 === 0 && nextAncestor !== undefined) axis = 'ancestor';
      else if (nextDescendant !== undefined) axis = 'descendant';
      else if (nextAncestor !== undefined) axis = 'ancestor';
      if (axis === undefined) return state;
      state = expandStep(focus, state, axis, 'expand-combined');
    }
    expandFailure(focus.id, 'combined', 'expansion did not stop');
    return state;
  };

  const checkCollapseKeepsFirstStep = (
    focus: FamilyPerson,
    state: DepthState,
    stage: string,
  ): void => {
    const visible = new Set(state.visiblePeople.map((person) => person.id));
    const required = [
      ...(maps.parentsOf.get(focus.id) ?? []),
      ...(maps.childrenOf.get(focus.id) ?? []),
    ];
    for (const id of required) {
      report(visible.has(id), {
        focusId: focus.id,
        rule: 'collapse-keeps-family',
        detail: `${stage}: collapsing hid ${id}, a parent/child of ${focus.id}`,
      });
    }
  };

  const walkCollapse = (focus: FamilyPerson, initial: DepthState): void => {
    let state = initial;
    // Ancestors collapse to the first recorded step, then descendants do.
    while (state.controls.canCollapseAncestors) {
      const floor = state.probe.ancestorDepths[0] ?? 0;
      const requested = Math.max(
        previousDepthBefore(
          state.probe.ancestorDepths,
          state.controls.ancestorDepth,
        ),
        floor,
      );
      const next = resolveState(focus.id, requested, state.requestedDescendant);
      collapseClicks += 1;
      checkCollapseKeepsFirstStep(focus, next, 'collapse-ancestors');
      checkState(focus, next, 'collapse-ancestors', []);
      state = next;
    }
    while (state.controls.canCollapseDescendants) {
      const floor = state.probe.descendantDepths[0] ?? 0;
      const requested = Math.max(
        previousDepthBefore(
          state.probe.descendantDepths,
          state.controls.descendantDepth,
        ),
        floor,
      );
      const next = resolveState(focus.id, state.requestedAncestor, requested);
      collapseClicks += 1;
      checkCollapseKeepsFirstStep(focus, next, 'collapse-descendants');
      checkState(focus, next, 'collapse-descendants', []);
      state = next;
    }
  };

  // ── Every focus person: initial, expand to the stop point on each axis and
  // in combination, collapse back, then union an explorer path. ────────────
  for (const focus of layoutPeople) {
    const initial = resolveState(
      focus.id,
      initialRequestedAncestor,
      initialRequestedDescendant,
    );
    checkState(focus, initial, 'initial', []);
    walkAncestors(focus, initial);
    walkDescendants(focus, initial);
    const combined = walkCombined(focus, initial);
    walkCollapse(focus, combined);

    const withPath = resolveState(
      focus.id,
      initialRequestedAncestor,
      initialRequestedDescendant,
      PATH_NODE_IDS,
    );
    checkState(focus, withPath, 'path-union', PATH_NODE_IDS);
  }

  fixtureCheck(
    expandClicks >= layoutPeople.length,
    'sweep-workout',
    `expected at least ${layoutPeople.length} expansion clicks across the focus sweep, got ${expandClicks}`,
  );
  fixtureCheck(
    collapseClicks > 0,
    'sweep-workout',
    `expected at least one collapse click across the focus sweep, got ${collapseClicks}`,
  );

  return { checks, violations };
}

// ───────────────────────────────────────────────────────────────────────────
// Direct-run reporting
// ───────────────────────────────────────────────────────────────────────────

function formatViolation(violation: TreeGenerationSweepViolation): string {
  const focus = violation.focusId ? ` focus=${violation.focusId}` : '';
  return `[${violation.rule}]${focus}: ${violation.detail}`;
}

function printSweepReport(result: TreeGenerationSweepResult): void {
  const { people, relationships } = buildSweepFixture();
  const generationLevels = computeEffectiveGenerations(people, relationships);
  const levels = [...generationLevels.values()];
  const minLevel = Math.min(...levels);
  const maxLevel = Math.max(...levels);

  const grouped = new Map<string, TreeGenerationSweepViolation[]>();
  for (const violation of result.violations) {
    const list = grouped.get(violation.rule) ?? [];
    list.push(violation);
    grouped.set(violation.rule, list);
  }

  console.log('Focus depth sweep');
  console.log(
    `  fixture: ${people.length} people, ${relationships.length} relationships, effective generations ${minLevel}..${maxLevel}`,
  );
  console.log(
    `  focus persons: ${people.length}; walks: initial, expand ancestors, expand descendants, combined expand, collapse, explorer-path union`,
  );
  console.log(
    `  defaults: ${FOCUS_ANCESTOR_GENERATIONS} generations up / ${FOCUS_DESCENDANT_GENERATIONS} down, max span ${MAX_FOCUS_DEPTH_SPAN}`,
  );
  console.log(`  checks: ${result.checks}`);
  const selfTestFailed = result.violations.some(
    (violation) => violation.rule === 'harness-self-test',
  );
  console.log(
    `  detector self-test (synthetic overlapping cards): ${selfTestFailed ? 'FAILED' : 'passed'}`,
  );
  console.log(
    `  violations: ${result.violations.length} across ${grouped.size} rule(s)`,
  );
  console.log('');

  if (result.violations.length === 0) {
    console.log('No violations.');
  } else {
    console.log('All violations:');
    for (const violation of result.violations) {
      console.log(`  ${formatViolation(violation)}`);
    }
  }

  console.log('');
  console.log('Summary by rule:');
  const rules = [...grouped.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  );
  if (rules.length === 0) {
    console.log('  none');
  }
  for (const [rule, list] of rules) {
    console.log(`  ${rule}: ${list.length}`);
    for (const violation of list.slice(0, 2)) {
      console.log(`    e.g. ${formatViolation(violation)}`);
    }
    if (list.length > 2) {
      console.log(`    ... ${list.length - 2} more`);
    }
  }
  console.log('');
  console.log(
    result.violations.length === 0
      ? 'Result: PASS (0 violations) — exit 0'
      : `Result: ${result.violations.length} violations reported — exit 0 (harness reports, it does not throw)`,
  );
}

const invokedFile = (
  globalThis as { process?: { argv?: string[] } }
).process?.argv?.[1];
const invokedName = invokedFile
  ? invokedFile.replace(/\\/g, '/').split('/').pop()
  : undefined;

if (invokedName && /^treeGenerationSweep\.(ts|tsx|js|mjs|cjs)$/.test(invokedName)) {
  printSweepReport(runTreeGenerationSweep());
}
