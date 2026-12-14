import { computeTreeLayout } from './treeLayout';
import { FamilyPerson, Relationship } from '../types';

interface TreeLayoutTestResult {
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
  notes?: string;
}

// Mirrors the card/row geometry constants in treeLayout.ts.
const CARD_WIDTH = 240;
const CARD_HEIGHT = 110;
const SPOUSE_GAP = 30;
const BASE_Y = 100;
const VERTICAL_GAP = 200;

const person = (
  id: string,
  name: string,
  generation: number,
): FamilyPerson => ({
  id,
  family_id: 'test-family',
  full_name: name,
  display_name: name,
  gender: 'unspecified',
  date_precision: 'unknown',
  living_status: 'unknown',
  generation_level: generation,
  created_by: 'test',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
});

const relationship = (
  id: string,
  source: string,
  target: string,
  type: Relationship['relationship_type'],
): Relationship => ({
  id,
  family_id: 'test-family',
  source_person_id: source,
  target_person_id: target,
  relationship_type: type,
  relationship_status: 'verified',
  created_by: 'test',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
});

export function runTreeLayoutTestSuite(): {
  total: number;
  passed: number;
  failed: number;
  results: TreeLayoutTestResult[];
} {
  const results: TreeLayoutTestResult[] = [];
  const check = (
    title: string,
    expected: string,
    actual: string,
    passed: boolean,
    notes?: string,
  ) => {
    results.push({ title, expected, actual, passed, notes });
  };

  const levelRow = (level: number, minLevel: number) =>
    BASE_Y + (level - minLevel) * VERTICAL_GAP;

  // ── Multiple spouses across generations ────────────────────────────────
  // x1 is c1's second spouse but is recorded a generation earlier. c1 also
  // has d1, a same-generation spouse, who must win the couple unit. x1 must
  // stay on its own (generation 1) row instead of being dragged to c1's row.
  const spousePeople: FamilyPerson[] = [
    person('x1', 'Second Spouse', 1),
    person('c1', 'Branch One', 2),
    person('d1', 'Branch One Spouse', 2),
  ];
  const spouseRelationships: Relationship[] = [
    relationship('spouse-c1-d1', 'c1', 'd1', 'spouse'),
    relationship('spouse-c1-x1', 'c1', 'x1', 'spouse'),
  ];

  const spouseLayout = computeTreeLayout(
    spousePeople,
    spouseRelationships,
  );
  const spouseNode = new Map(
    spouseLayout.nodes.map((node) => [node.person.id, node]),
  );
  const spouseX1 = spouseNode.get('x1')!;
  const spouseC1 = spouseNode.get('c1')!;
  const spouseD1 = spouseNode.get('d1')!;

  check(
    'Same-generation spouse wins the couple unit',
    `c1 and d1 share a row, ${CARD_WIDTH + SPOUSE_GAP}px apart`,
    `c1 y=${spouseC1.y} x=${spouseC1.x}, d1 y=${spouseD1.y} x=${spouseD1.x}`,
    spouseC1.y === spouseD1.y &&
      Math.abs(spouseD1.x - spouseC1.x) === CARD_WIDTH + SPOUSE_GAP,
  );

  check(
    'Cross-generation spouse keeps its own generation row',
    `x1 at y=${levelRow(1, 1)}, c1 at y=${levelRow(2, 1)}`,
    `x1 at y=${spouseX1.y}, c1 at y=${spouseC1.y}`,
    spouseX1.y === levelRow(1, 1) && spouseC1.y === levelRow(2, 1),
  );

  {
    const crossEdge = spouseLayout.edges.find(
      (edge) =>
        edge.label === 'Spouse' &&
        [edge.sourceId, edge.targetId].sort().join('|') === 'c1|x1',
    );
    check(
      'Cross-generation spouse line runs from the upper row to the lower row',
      `edge x1 bottom (y=${spouseX1.y + CARD_HEIGHT}) → c1 top (y=${spouseC1.y})`,
      crossEdge
        ? `edge y=${crossEdge.sourceY} → y=${crossEdge.targetY}`
        : 'no spouse edge',
      Boolean(crossEdge) &&
        crossEdge!.sourceY === spouseX1.y + CARD_HEIGHT &&
        crossEdge!.targetY === spouseC1.y,
    );
  }

  check(
    'Every card sits on its own recorded generation row',
    spousePeople
      .map((entry) => `${entry.id}@y=${levelRow(entry.generation_level, 1)}`)
      .join(', '),
    spouseLayout.nodes
      .map((node) => `${node.person.id}@y=${node.y}`)
      .join(', '),
    spouseLayout.nodes.every(
      (node) => node.y === levelRow(node.person.generation_level, 1),
    ),
  );

  const spouseRows = new Map<number, Set<number>>();
  for (const node of spouseLayout.nodes) {
    const rows = spouseRows.get(node.person.generation_level) ?? new Set<number>();
    rows.add(node.y);
    spouseRows.set(node.person.generation_level, rows);
  }
  check(
    'Multiple spouses never split a generation across rows',
    'each generation on exactly 1 row',
    [...spouseRows.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([level, rows]) => `gen ${level}: ${[...rows].join(',')}`)
      .join('; '),
    [...spouseRows.values()].every((rows) => rows.size === 1),
  );

  // ── General layout invariants ───────────────────────────────────────────
  const people: FamilyPerson[] = [];
  for (let generation = 1; generation <= 4; generation += 1) {
    for (let index = 0; index < 10; index += 1) {
      people.push(
        person(`g${generation}-${index}`, `Person ${generation}-${index}`, generation),
      );
    }
  }
  people.push(person('isolated-1', 'Isolated One', 5));
  people.push(person('isolated-2', 'Isolated Two', 5));

  const relationships: Relationship[] = [];
  for (let generation = 1; generation < 4; generation += 1) {
    for (let index = 0; index < 10; index += 1) {
      relationships.push(
        relationship(
          `p-${generation}-${index}-a`,
          `g${generation}-${index}`,
          `g${generation + 1}-${index}`,
          'parent',
        ),
      );
      relationships.push(
        relationship(
          `p-${generation}-${index}-b`,
          `g${generation}-${index}`,
          `g${generation + 1}-${(index + 1) % 10}`,
          'parent',
        ),
      );
    }
  }
  relationships.push(
    relationship('spouse-g2-0', 'g2-0', 'g2-1', 'spouse'),
  );

  const layout = computeTreeLayout(people, relationships);
  const cardRects = layout.nodes.map((node) => ({
    left: node.x,
    right: node.x + CARD_WIDTH,
    top: node.y,
    bottom: node.y + CARD_HEIGHT,
  }));

  check(
    'Tree layout keeps every person exactly once',
    `${people.length} nodes / ${people.length} unique IDs`,
    `${layout.nodes.length} nodes / ${new Set(layout.nodes.map((node) => node.person.id)).size} unique IDs`,
    layout.nodes.length === people.length &&
      new Set(layout.nodes.map((node) => node.person.id)).size === people.length,
  );

  check(
    'Tree layout keeps every card inside its bounds',
    'all cards inside bounds',
    `${layout.nodes.filter((node) => node.x < layout.bounds.minX || node.x + CARD_WIDTH > layout.bounds.maxX || node.y < layout.bounds.minY || node.y + CARD_HEIGHT > layout.bounds.maxY).length} outside`,
    layout.nodes.every(
      (node) =>
        node.x >= layout.bounds.minX &&
        node.x + CARD_WIDTH <= layout.bounds.maxX &&
        node.y >= layout.bounds.minY &&
        node.y + CARD_HEIGHT <= layout.bounds.maxY,
    ),
  );

  let overlaps = 0;
  for (let i = 0; i < cardRects.length; i += 1) {
    for (let j = i + 1; j < cardRects.length; j += 1) {
      const a = cardRects[i];
      const b = cardRects[j];
      if (
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
      ) {
        overlaps += 1;
      }
    }
  }
  check(
    'Tree layout never overlaps cards',
    '0 overlaps',
    `${overlaps} overlaps`,
    overlaps === 0,
  );

  const rowsByLevel = new Map<number, Set<number>>();
  for (const node of layout.nodes) {
    const rows = rowsByLevel.get(node.person.generation_level) ?? new Set<number>();
    rows.add(node.y);
    rowsByLevel.set(node.person.generation_level, rows);
  }
  const orderedRowLevels = [...rowsByLevel.entries()].sort((a, b) => a[0] - b[0]);
  check(
    'Tree layout puts each generation on exactly one row',
    'each generation on 1 row',
    orderedRowLevels
      .map(([level, rows]) => `gen ${level}: ${[...rows].join(',')}`)
      .join('; '),
    orderedRowLevels.every(([, rows]) => rows.size === 1),
  );
  check(
    'Tree layout keeps generation rows in order',
    'each generation row below the previous one',
    orderedRowLevels.map(([level, rows]) => `gen ${level}@${[...rows][0]}`).join(', '),
    orderedRowLevels.every(
      ([, rows], index) =>
        index === 0 || [...rows][0] > [...orderedRowLevels[index - 1][1]][0],
    ),
  );

  check(
    'Tree layout keeps every generation band',
    '5 bands / levels 1,2,3,4,5',
    `${layout.generationLevels.length} bands / levels ${layout.generationLevels.map((band) => band.level).join(',')}`,
    layout.generationLevels.length === 5 &&
      layout.generationLevels.map((band) => band.level).join(',') === '1,2,3,4,5',
  );

  const parentEdges = layout.edges.filter(
    (edge) =>
      edge.type === 'parent' ||
      edge.type === 'adoptive_parent' ||
      edge.type === 'step_parent',
  );
  check(
    'Tree layout keeps every parent edge',
    `${relationships.filter((row) => row.relationship_type === 'parent').length} parent edges`,
    `${parentEdges.length} parent edges`,
    parentEdges.length ===
      relationships.filter((row) => row.relationship_type === 'parent').length,
  );

  check(
    'Tree layout keeps spouse edges',
    '1 spouse edge',
    `${layout.edges.filter((edge) => edge.type === 'spouse').length} spouse edges`,
    layout.edges.filter((edge) => edge.type === 'spouse').length === 1,
  );

  check(
    'Tree layout includes disconnected people',
    '2 isolated nodes',
    `${layout.nodes.filter((node) => node.person.id.startsWith('isolated-')).length} isolated nodes`,
    layout.nodes.filter((node) => node.person.id.startsWith('isolated-'))
      .length === 2,
  );

  const empty = computeTreeLayout([], []);
  check(
    'Tree layout handles an empty family',
    '0 nodes / 0 edges',
    `${empty.nodes.length} nodes / ${empty.edges.length} edges`,
    empty.nodes.length === 0 && empty.edges.length === 0,
  );

  const passed = results.filter((result) => result.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
