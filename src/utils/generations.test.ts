import { computeEffectiveGenerations } from './generations';
import type { FamilyPerson, Relationship } from '../types';

interface GenerationTestResult {
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
}

const person = (id: string, generation: number): FamilyPerson => ({
  id,
  family_id: 'test-family',
  full_name: id,
  display_name: id,
  gender: 'unspecified',
  date_precision: 'unknown',
  living_status: 'unknown',
  generation_level: generation,
  created_by: 'test',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
});

const link = (
  source: string,
  target: string,
  type: Relationship['relationship_type'],
): Relationship => ({
  id: `${source}-${type}-${target}`,
  family_id: 'test-family',
  source_person_id: source,
  target_person_id: target,
  relationship_type: type,
  relationship_status: 'verified',
  created_by: 'test',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
});

export function runGenerationsTestSuite(): {
  total: number;
  passed: number;
  failed: number;
  results: GenerationTestResult[];
} {
  const results: GenerationTestResult[] = [];
  const check = (title: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    results.push({ title, expected: e, actual: a, passed: a === e });
  };

  // gp (8) -> mother (9) -> child (10). Father married in, no parents, stored
  // at the default 1.
  const people = [
    person('gp', 8),
    person('mother', 9),
    person('father', 1),
    person('child', 1),
  ];
  const relationships = [
    link('gp', 'mother', 'parent'),
    link('mother', 'father', 'spouse'),
    link('father', 'child', 'parent'),
    link('mother', 'child', 'parent'),
  ];
  const levels = computeEffectiveGenerations(people, relationships);
  check('parentless married-in spouse takes partner generation', levels.get('father'), 9);
  check('their child sits one below', levels.get('child'), 10);

  // Spouse stored on the wrong side (target -> source) and as partner.
  const reversed = computeEffectiveGenerations(
    [person('a', 6), person('b', 1), person('ap', 5)],
    [link('ap', 'a', 'parent'), link('b', 'a', 'partner')],
  );
  check('partner link in either direction aligns', reversed.get('b'), 6);

  // Parentless person with wives at two generations takes the lower one, so
  // the other wife's children are not pushed down the tree.
  const twoWives = computeEffectiveGenerations(
    [person('h', 1), person('w1', 5), person('w1p', 4), person('w2', 7), person('w2p', 6), person('k', 6)],
    [
      link('w1p', 'w1', 'parent'),
      link('w2p', 'w2', 'parent'),
      link('h', 'w1', 'spouse'),
      link('h', 'w2', 'spouse'),
      link('h', 'k', 'parent'),
      link('w1', 'k', 'parent'),
    ],
  );
  check('two partners: takes the lower generation', [twoWives.get('h'), twoWives.get('k')], [5, 6]);

  // A spouse with recorded parents keeps their own generation.
  const both = computeEffectiveGenerations(
    [person('x', 4), person('xp', 3), person('y', 6), person('yp', 5)],
    [link('xp', 'x', 'parent'), link('yp', 'y', 'parent'), link('x', 'y', 'spouse')],
  );
  check('spouses with own parents are not moved', [both.get('x'), both.get('y')], [4, 6]);

  // Two parentless spouses keep their stored generations.
  const loose = computeEffectiveGenerations(
    [person('p', 3), person('q', 5)],
    [link('p', 'q', 'spouse')],
  );
  check('two parentless spouses stay put', [loose.get('p'), loose.get('q')], [3, 5]);

  // A stored number that is too high is corrected as well, with everyone below.
  const tooHigh = computeEffectiveGenerations(
    [person('a', 5), person('b', 9), person('c', 9)],
    [link('a', 'b', 'parent'), link('b', 'c', 'parent')],
  );
  check('child stored too far below moves up', [tooHigh.get('b'), tooHigh.get('c')], [6, 7]);

  // Long chain converges (more than the old 12 passes would allow when links
  // are listed bottom-up).
  const chainPeople = Array.from({ length: 20 }, (_, i) => person(`c${i}`, 1));
  const chainLinks = Array.from({ length: 19 }, (_, i) =>
    link(`c${18 - i}`, `c${19 - i}`, 'parent'),
  );
  check(
    '20-generation chain listed bottom-up converges',
    computeEffectiveGenerations(chainPeople, chainLinks).get('c19'),
    20,
  );

  const passed = results.filter((r) => r.passed).length;
  return { total: results.length, passed, failed: results.length - passed, results };
}
