import { equivalentRelationshipIds, isAlreadyLinked, linkProblem, siblingProblem } from './relationshipLinks';
import { searchMembers } from './personSearch';
import type { FamilyPerson, Relationship } from '../types';

interface LinkTestResult {
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
}

const link = (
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

const person = (id: string, name: string, generation = 1): FamilyPerson => ({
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

export function runRelationshipLinksTestSuite(): {
  total: number;
  passed: number;
  failed: number;
  results: LinkTestResult[];
} {
  const results: LinkTestResult[] = [];
  const check = (title: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    results.push({ title, expected: e, actual: a, passed: a === e });
  };

  const links = [
    link('s1', 'wife', 'husband', 'spouse'),
    link('s2', 'husband', 'wife', 'spouse'),
    link('s3', 'other', 'wife', 'spouse'),
    link('p1', 'wife', 'child', 'parent'),
    link('p2', 'wife', 'child', 'step_parent'),
  ];
  check('unlinking a couple stored twice removes both records', equivalentRelationshipIds(links, 's1'), ['s1', 's2']);
  check('another spouse is left alone', equivalentRelationshipIds(links, 's3'), ['s3']);
  check('parent link removes only the same type', equivalentRelationshipIds(links, 'p1'), ['p1']);
  check('unknown link falls back to its own id', equivalentRelationshipIds(links, 'x'), ['x']);
  check('spouse link is found in either direction', isAlreadyLinked(links, 'wife', 'other', 'spouse'), true);
  check('parent link is directional', isAlreadyLinked(links, 'child', 'wife', 'parent'), false);

  const people = [
    person('1', 'Arlo Fernhill', 6),
    person('2', 'Bram  Fernhill', 7),
    person('3', 'Fernhill', 1),
  ];
  const ids = (query: string) => searchMembers(people, query).map((p) => p.id);
  check('exact name first, then starts-with, then contains', ids('fernhill'), ['3', '1', '2']);
  check('extra spaces are ignored', ids('bram fernhill'), ['2']);
  check('search by generation', ids('gen 6'), ['1']);

  // Orrin's family: the son is linked to his father only.
  const family = [
    link('f1', 'orrin', 'wife', 'spouse'),
    link('f2', 'orrin', 'son', 'parent'),
    link('f3', 'grandfather', 'orrin', 'parent'),
  ];
  const problem = (s: string, t: string, type: Relationship['relationship_type']) =>
    linkProblem(family, s, t, type, (id) => id);
  const blocked = (s: string, t: string, type: Relationship['relationship_type']) =>
    problem(s, t, type) !== null;
  check('son can be linked to his father\'s wife', problem('wife', 'son', 'parent'), null);
  check('mother as child of her son is refused', blocked('son', 'wife', 'parent'), true);
  check('father as child of his son is refused', blocked('son', 'orrin', 'parent'), true);
  check('grandfather as child of grandson is refused', blocked('son', 'grandfather', 'parent'), true);
  check('father and son cannot be spouses', blocked('orrin', 'son', 'spouse'), true);
  check('spouses cannot be parent and child', blocked('wife', 'orrin', 'parent'), true);
  check('same parent with another type is refused', blocked('orrin', 'son', 'step_parent'), true);
  check('second wife is allowed', problem('orrin', 'wife2', 'spouse'), null);

  const sibling = (a: string, b: string) => siblingProblem(family, a, b, (id) => id) !== null;
  check('spouses cannot be connected as siblings', sibling('orrin', 'wife'), true);
  check('father and son cannot be siblings', sibling('orrin', 'son'), true);
  check('grandson and grandfather cannot be siblings', sibling('son', 'grandfather'), true);
  check('unlinked people can be siblings', sibling('son', 'cousin'), false);

  const passed = results.filter((r) => r.passed).length;
  return { total: results.length, passed, failed: results.length - passed, results };
}
