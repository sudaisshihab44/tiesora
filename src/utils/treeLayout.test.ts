import { computeRangeLayout } from './treeLayout';
import { FamilyPerson, Relationship } from '../types';

interface TreeLayoutTestResult {
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
  notes?: string;
}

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

  const layout = computeRangeLayout(people, relationships);
  const cardRects = layout.nodes.map((node) => ({
    left: node.x,
    right: node.x + 240,
    top: node.y,
    bottom: node.y + 110,
  }));

  check(
    'Range layout keeps every person exactly once',
    `${people.length} nodes / ${people.length} unique IDs`,
    `${layout.nodes.length} nodes / ${new Set(layout.nodes.map((node) => node.person.id)).size} unique IDs`,
    layout.nodes.length === people.length &&
      new Set(layout.nodes.map((node) => node.person.id)).size === people.length,
  );

  check(
    'Range layout keeps every card inside its bounds',
    'all cards inside bounds',
    `${layout.nodes.filter((node) => node.x < layout.bounds.minX || node.x + 240 > layout.bounds.maxX || node.y < layout.bounds.minY || node.y + 110 > layout.bounds.maxY).length} outside`,
    layout.nodes.every(
      (node) =>
        node.x >= layout.bounds.minX &&
        node.x + 240 <= layout.bounds.maxX &&
        node.y >= layout.bounds.minY &&
        node.y + 110 <= layout.bounds.maxY,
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
    'Range layout never overlaps cards',
    '0 overlaps',
    `${overlaps} overlaps`,
    overlaps === 0,
  );

  check(
    'Range layout is compact instead of one wide row',
    'width under 3,000px',
    `${Math.round(layout.bounds.width)}px`,
    layout.bounds.width < 3000,
  );

  check(
    'Range layout keeps every generation band',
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
    'Range layout keeps every parent edge',
    `${relationships.filter((row) => row.relationship_type === 'parent').length} parent edges`,
    `${parentEdges.length} parent edges`,
    parentEdges.length ===
      relationships.filter((row) => row.relationship_type === 'parent').length,
  );

  check(
    'Range layout keeps spouse edges',
    '1 spouse edge',
    `${layout.edges.filter((edge) => edge.type === 'spouse').length} spouse edges`,
    layout.edges.filter((edge) => edge.type === 'spouse').length === 1,
  );

  check(
    'Range layout includes disconnected people',
    '2 isolated nodes',
    `${layout.nodes.filter((node) => node.person.id.startsWith('isolated-')).length} isolated nodes`,
    layout.nodes.filter((node) => node.person.id.startsWith('isolated-'))
      .length === 2,
  );

  const empty = computeRangeLayout([], []);
  check(
    'Range layout handles an empty family',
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
