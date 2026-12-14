/**
 * Generation sweep harness.
 *
 * Builds a synthetic 10-generation family that includes the awkward data the
 * importer can produce (multiple spouses, half-siblings, adoptive/step parents,
 * a disconnected branch, a null generation level, levels that disagree with
 * parent links, a cousin marriage and duplicate display names) and then runs
 * the same pipeline FamilyTreeCanvas uses for every generation range and every
 * focus person, checking layout invariants and printing every violation.
 *
 * Run with: npx tsx src/utils/treeGenerationSweep.ts
 */
import type { FamilyPerson, Relationship } from '../types';
import {
  FOCUS_ANCESTOR_GENERATIONS,
  FOCUS_DESCENDANT_GENERATIONS,
  MAX_GENERATION_RANGE_SPAN,
  computeFocusTree,
  findNearestPersonInRange,
  isGenerationInRange,
  normalizeGenerationRange,
  rangeForGeneration,
} from './focusTree';
import type { GenerationRange } from './focusTree';
import { computeTreeLayout } from './treeLayout';
import type { TreeLayoutResult } from './treeLayout';
import { buildGenerationOptions, computeEffectiveGenerations } from './generations';

export interface TreeGenerationSweepViolation {
  range: string;
  view: 'focus' | 'range';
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

const SWEEP_RANGES: GenerationRange[] = [
  { from: 1, to: 5 },
  { from: 2, to: 6 },
  { from: 3, to: 7 },
  { from: 4, to: 8 },
  { from: 5, to: 9 },
  { from: 6, to: 10 },
  { from: 1, to: 1 },
  { from: 2, to: 2 },
  { from: 3, to: 3 },
  { from: 4, to: 4 },
  { from: 5, to: 5 },
  { from: 6, to: 6 },
  { from: 7, to: 7 },
  { from: 8, to: 8 },
  { from: 9, to: 9 },
  { from: 10, to: 10 },
  { from: 0, to: 4 },
  { from: 8, to: 12 },
  { from: 7, to: 3 },
];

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
 * person, ancestors/descendants within the depth limits, spouses of the focus
 * person and siblings sharing a recorded parent.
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
  view: 'focus' | 'range';
  rangeLabel: string;
  range: GenerationRange;
  focusId?: string;
  focusScope?: Set<string>;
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
    range: context.rangeLabel,
    view: context.view,
  };
  if (context.focusId) base.focusId = context.focusId;
  const fail = (rule: string, detail: string) => report(false, { ...base, rule, detail });
  const check = (ok: boolean, rule: string, detail: string) => {
    if (!ok) fail(rule, detail);
    else report(true, { ...base, rule, detail });
  };

  const nodes = layout.nodes;
  const nodeIds = new Set(nodes.map((node) => node.person.id));

  // ── Non-empty ───────────────────────────────────────────────────────────
  check(nodes.length > 0, 'layout-nonempty', `layout has 0 cards for ${context.rangeLabel}`);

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
        `${a.person.id} overlaps ${b.person.id} by ${round(overlapX)}x${round(overlapY)}px`,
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

  // ── Visibility scope ────────────────────────────────────────────────────
  for (const node of nodes) {
    const level = node.person.generation_level || 1;
    if (context.view === 'range') {
      check(
        isGenerationInRange(level, context.range),
        'visible-in-range',
        `card ${node.person.id} (gen ${level}) is visible outside range ${context.rangeLabel}`,
      );
    } else if (context.focusScope) {
      check(
        context.focusScope.has(node.person.id),
        'visible-in-focus-scope',
        `card ${node.person.id} (gen ${level}) is outside the focus scope of ${context.focusId}`,
      );
    }
  }
  if (context.view === 'focus' && context.focusId) {
    check(
      nodeIds.has(context.focusId),
      'focus-visible',
      `focus person ${context.focusId} has no card`,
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
      `generation ${level} renders on ${uniqueRows.length} rows: y=${uniqueRows.join(', ')}`,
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
      `generation ${previousLevel} reaches y=${round(previousMax)} but generation ${level} starts at y=${round(currentMin)}`,
    );
  }

  // ── Determinism ─────────────────────────────────────────────────────────
  check(
    layoutSignature(layout) === layoutSignature(rerun),
    'deterministic-layout',
    `a second run produced a different layout for ${context.rangeLabel} (${context.view})`,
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
      view: 'range',
      rangeLabel: 'self-test',
      range: { from: 1, to: 5 },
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

function focusLabelsFor(
  layoutPeople: FamilyPerson[],
  generationLevels: Map<string, number>,
  focusLevel: number,
): Record<number, string> {
  const labels: Record<number, string> = {};
  for (const option of buildGenerationOptions(layoutPeople, generationLevels, focusLevel)) {
    labels[option.level] = `Generation ${option.level} · ${option.relativeLabel}`;
  }
  return labels;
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
      range: 'harness',
      view: 'range',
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
  const generationMax = Math.max(1, ...generationLevels.values());
  const availableLevels = [...new Set(generationLevels.values())].sort(
    (a, b) => a - b,
  );
  const relById = new Map(relationships.map((entry) => [entry.id, entry]));
  const maps = buildFamilyMaps(layoutPeople, relationships);
  const levelOf = (person: FamilyPerson): number =>
    generationLevels.get(person.id) ?? person.generation_level ?? 1;

  // ── Fixture shape (guards the coverage promised by the brief) ───────────
  const fixtureBase: Omit<TreeGenerationSweepViolation, 'rule' | 'detail'> = {
    range: 'fixture',
    view: 'range',
  };
  const fixtureCheck = (ok: boolean, rule: string, detail: string) => {
    checks += 1;
    if (!ok) violations.push({ ...fixtureBase, rule, detail });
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
  const halfSiblingParents = (id: string) =>
    new Set(maps.parentsOf.get(id) ?? []);
  const f1Parents = halfSiblingParents('f1');
  const h1Parents = halfSiblingParents('h1');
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

  // ── Range normalization / window selection ──────────────────────────────
  const normalizationReport = (
    input: GenerationRange,
    ok: boolean,
    detail: string,
  ) => {
    checks += 1;
    if (!ok) {
      violations.push({
        range: `${input.from}-${input.to}`,
        view: 'range',
        rule: 'range-normalization',
        detail,
      });
    }
  };
  for (const input of SWEEP_RANGES) {
    const normalized = normalizeGenerationRange(
      input.from,
      input.to,
      generationMax,
      'from',
    );
    const inBounds =
      input.from >= 1 &&
      input.to <= generationMax &&
      input.from <= input.to &&
      input.to - input.from + 1 <= MAX_GENERATION_RANGE_SPAN;
    const sane =
      normalized.from >= 1 &&
      normalized.to <= generationMax &&
      normalized.from <= normalized.to &&
      normalized.to - normalized.from + 1 <= MAX_GENERATION_RANGE_SPAN;
    normalizationReport(
      input,
      sane,
      `normalize(${input.from}-${input.to}) -> ${normalized.from}-${normalized.to}, outside 1..${generationMax} or span > ${MAX_GENERATION_RANGE_SPAN}`,
    );
    if (inBounds) {
      normalizationReport(
        input,
        normalized.from === input.from && normalized.to === input.to,
        `normalize(${input.from}-${input.to}) changed an in-bounds range to ${normalized.from}-${normalized.to}`,
      );
    }
  }
  for (let level = 1; level <= generationMax; level += 1) {
    const window = rangeForGeneration(level, generationMax);
    checks += 1;
    const ok =
      isGenerationInRange(level, window) &&
      window.from >= 1 &&
      window.to <= generationMax &&
      window.from <= window.to &&
      window.to - window.from + 1 <= MAX_GENERATION_RANGE_SPAN;
    if (!ok) {
      violations.push({
        range: `${level}-${level}`,
        view: 'range',
        rule: 'range-for-generation',
        detail: `rangeForGeneration(${level}) -> ${window.from}-${window.to}`,
      });
    }
  }

  const emptyCollapsed = new Set<string>();
  const focusIdsChecked = new Set<string>();

  // One focus-view case for a given range and focus person, mirroring the
  // canvas: clamp the depth controls to the range, build the focus tree, strip
  // people outside the window, then lay the result out.
  const checkFocusCase = (
    range: GenerationRange,
    rangeLabel: string,
    focus: FamilyPerson,
  ): void => {
    focusIdsChecked.add(focus.id);
    const focusLevel = levelOf(focus);
    const ancestorLimit = Math.max(0, focusLevel - range.from);
    const descendantLimit = Math.max(0, range.to - focusLevel);
    const ancestorDepth = Math.min(FOCUS_ANCESTOR_GENERATIONS, ancestorLimit);
    const descendantDepth = Math.min(
      FOCUS_DESCENDANT_GENERATIONS,
      descendantLimit,
    );

    const focusTree = computeFocusTree(
      layoutPeople,
      relationships,
      focus.id,
      ancestorDepth,
      descendantDepth,
      true,
    );
    const focusVisible = focusTree.people.filter((candidate) =>
      isGenerationInRange(levelOf(candidate), range),
    );
    const focusScope = computeFocusScopeIds(
      focus.id,
      maps,
      ancestorDepth,
      descendantDepth,
    );
    const labels = focusLabelsFor(layoutPeople, generationLevels, focusLevel);

    const focusLayout = computeTreeLayout(
      focusVisible,
      relationships,
      emptyCollapsed,
      labels,
    );
    const focusLayoutRerun = computeTreeLayout(
      focusVisible,
      relationships,
      emptyCollapsed,
      labels,
    );
    inspectLayout(
      focusLayout,
      focusLayoutRerun,
      {
        view: 'focus',
        rangeLabel,
        range,
        focusId: focus.id,
        focusScope,
        relById,
      },
      report,
    );
  };

  for (const input of SWEEP_RANGES) {
    const normalized = normalizeGenerationRange(
      input.from,
      input.to,
      generationMax,
      'from',
    );
    const range: GenerationRange = { from: normalized.from, to: normalized.to };
    const rangeLabel = `${input.from}-${input.to}`;

    // ── Focus view: every focus person in every generation ───────────────
    for (const person of layoutPeople) {
      let focus = person;
      if (!isGenerationInRange(levelOf(person), range)) {
        // Range-change path: pick an in-window focus, as the canvas does when
        // the user narrows the selected generations.
        const nearest = findNearestPersonInRange(
          layoutPeople,
          generationLevels,
          person,
          range,
        );
        checks += 1;
        if (!nearest || !isGenerationInRange(levelOf(nearest), range)) {
          violations.push({
            range: rangeLabel,
            view: 'focus',
            focusId: person.id,
            rule: 'nearest-in-range',
            detail: `findNearestPersonInRange(${person.id}) -> ${nearest ? `${nearest.id} (gen ${levelOf(nearest)})` : 'undefined'} for range ${range.from}-${range.to}`,
          });
        }
        if (nearest) focus = nearest;
      }
      checkFocusCase(range, rangeLabel, focus);
    }
  }

  // ── Focus-change path: a newly focused person pulls the range to a window
  // that contains them (rangeForGeneration). Every person's natural window is
  // one of SWEEP_RANGES, so the loops above already exercise that state with
  // the person as focus; assert that coverage explicitly instead of repeating
  // identical layouts. ───────────────────────────────────────────────────────
  for (const person of layoutPeople) {
    checks += 1;
    if (!focusIdsChecked.has(person.id)) {
      violations.push({
        range: 'coverage',
        view: 'focus',
        focusId: person.id,
        rule: 'focus-coverage',
        detail: `focus person ${person.id} was never used as a focus in any sweep range`,
      });
    }
  }

  return { checks, violations };
}

// ───────────────────────────────────────────────────────────────────────────
// Direct-run reporting
// ───────────────────────────────────────────────────────────────────────────

function formatViolation(violation: TreeGenerationSweepViolation): string {
  const focus = violation.focusId ? ` focus=${violation.focusId}` : '';
  return `[${violation.rule}] range ${violation.range} view ${violation.view}${focus}: ${violation.detail}`;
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

  console.log('Tree generation sweep');
  console.log(
    `  fixture: ${people.length} people, ${relationships.length} relationships, effective generations ${minLevel}..${maxLevel}`,
  );
  console.log(
    `  ranges: ${SWEEP_RANGES.length} (6 five-generation, 10 single-generation, 3 out-of-bounds), focus persons: ${people.length}`,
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
