import {
  computeFocusTree,
  findConfiguredHomePerson,
  findNearestPersonInRange,
  isHomeOnlyTreeView,
  nextDepthAfter,
  normalizeGenerationRange,
  previousDepthBefore,
  rangeForGeneration,
  rangeForGenerations,
} from './focusTree';
import type { FamilyPerson, Relationship } from '../types';

interface FocusTestResult {
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
  notes?: string;
}

const FAMILY = 'fam_focus';

function person(
  id: string,
  displayName: string,
  gender: FamilyPerson['gender'],
  generation: number,
): FamilyPerson {
  return {
    id,
    family_id: FAMILY,
    full_name: displayName,
    display_name: displayName,
    gender,
    date_precision: 'unknown',
    living_status: 'living',
    generation_level: generation,
    created_by: 'test',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function relationship(
  id: string,
  source: string,
  target: string,
  type: Relationship['relationship_type'] = 'parent',
): Relationship {
  return {
    id,
    family_id: FAMILY,
    source_person_id: source,
    target_person_id: target,
    relationship_type: type,
    relationship_status: 'verified',
    created_by: 'test',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

const PEOPLE: FamilyPerson[] = [
  person('f', 'Focus Person', 'female', 4),
  person('p1', 'Father', 'male', 3),
  person('p2', 'Mother', 'female', 3),
  person('s1', 'Husband', 'male', 4),
  person('s2', 'Second Husband', 'male', 4),
  person('sib', 'Sibling', 'male', 4),
  person('c1', 'Child One', 'female', 5),
  person('c2', 'Child Two', 'male', 5),
  person('gp1', 'Grandfather', 'male', 2),
  person('gp2', 'Grandmother', 'female', 2),
  person('ggp', 'Great-Grandfather', 'male', 1),
  person('gc1', 'Grandchild One', 'male', 6),
  person('aunt', 'Aunt', 'female', 3),
  person('orphan', 'Orphan', 'unspecified', 8),
];

const RELATIONSHIPS: Relationship[] = [
  relationship('r_p1_f', 'p1', 'f'),
  relationship('r_p2_f', 'p2', 'f'),
  relationship('r_p1_sib', 'p1', 'sib'),
  relationship('r_p2_sib', 'p2', 'sib'),
  relationship('r_f_s1', 'f', 's1', 'spouse'),
  relationship('r_f_s2', 'f', 's2', 'spouse'),
  relationship('r_f_c1', 'f', 'c1'),
  relationship('r_f_c2', 'f', 'c2'),
  relationship('r_gp1_p1', 'gp1', 'p1'),
  relationship('r_gp2_p1', 'gp2', 'p1'),
  relationship('r_ggp_gp1', 'ggp', 'gp1'),
  relationship('r_c1_gc1', 'c1', 'gc1'),
  relationship('r_gp1_aunt', 'gp1', 'aunt'),
];

export function runFocusTreeTestSuite(): {
  total: number;
  passed: number;
  failed: number;
  results: FocusTestResult[];
} {
  const results: FocusTestResult[] = [];
  const ids = (depthUp: number, depthDown: number) =>
    computeFocusTree(PEOPLE, RELATIONSHIPS, 'f', depthUp, depthDown).people
      .map((item) => item.id)
      .sort();

  {
    const result = computeFocusTree(PEOPLE, RELATIONSHIPS, 'f', 1, 1);
    const visible = result.people.map((item) => item.id).sort();
    const expected = ['c1', 'c2', 'f', 'p1', 'p2', 's1', 's2', 'sib'];
    results.push({
      title: 'Focus default scope includes parents, spouses, siblings and children',
      expected: expected.join(','),
      actual: visible.join(','),
      passed: visible.join(',') === expected.join(','),
      notes: `Counts: ${result.parentCount} parents, ${result.spouseCount} spouses, ${result.siblingCount} siblings, ${result.childCount} children`,
    });
  }

  {
    const result = computeFocusTree(PEOPLE, RELATIONSHIPS, 'f', 1, 1);
    results.push({
      title: 'Focus family counts',
      expected: '2 parents / 2 spouses / 1 sibling / 2 children',
      actual: `${result.parentCount} / ${result.spouseCount} / ${result.siblingCount} / ${result.childCount}`,
      passed:
        result.parentCount === 2 &&
        result.spouseCount === 2 &&
        result.siblingCount === 1 &&
        result.childCount === 2,
    });
  }

  {
    const result = computeFocusTree(PEOPLE, RELATIONSHIPS, 'f', 1, 1);
    results.push({
      title: 'One-generation ancestor expansion cue',
      expected: 'max 3 / next 2',
      actual: `max ${result.maxAncestorDepth} / next ${result.nextAncestorCount}`,
      passed: result.maxAncestorDepth === 3 && result.nextAncestorCount === 2,
    });
  }

  {
    const result = computeFocusTree(PEOPLE, RELATIONSHIPS, 'f', 1, 1);
    results.push({
      title: 'One-generation descendant expansion cue',
      expected: 'max 2 / next 1',
      actual: `max ${result.maxDescendantDepth} / next ${result.nextDescendantCount}`,
      passed: result.maxDescendantDepth === 2 && result.nextDescendantCount === 1,
    });
  }

  {
    const visible = ids(2, 1);
    results.push({
      title: 'Show grandparents adds one ancestor generation only',
      expected: 'grandparents present, great-grandfather absent, grandchild absent',
      actual: `gp1=${visible.includes('gp1')} gp2=${visible.includes('gp2')} ggp=${visible.includes('ggp')} gc1=${visible.includes('gc1')}`,
      passed:
        visible.includes('gp1') &&
        visible.includes('gp2') &&
        !visible.includes('ggp') &&
        !visible.includes('gc1'),
    });
  }

  {
    const visible = ids(1, 2);
    results.push({
      title: 'Show grandchildren adds one descendant generation only',
      expected: 'grandchild present, great-grandfather absent',
      actual: `gc1=${visible.includes('gc1')} ggp=${visible.includes('ggp')}`,
      passed: visible.includes('gc1') && !visible.includes('ggp'),
    });
  }

  {
    const visible = ids(3, 1);
    results.push({
      title: 'Repeated ancestor expansion reaches great-grandfather',
      expected: 'great-grandfather present',
      actual: `ggp=${visible.includes('ggp')}`,
      passed: visible.includes('ggp'),
    });
  }

  {
    const result = computeFocusTree(PEOPLE, RELATIONSHIPS, 'orphan', 1, 1);
    results.push({
      title: 'Focus person without relationships still renders safely',
      expected: '1 person / 0 ancestors / 0 descendants',
      actual: `${result.people.length} person / ${result.maxAncestorDepth} ancestors / ${result.maxDescendantDepth} descendants`,
      passed:
        result.people.length === 1 &&
        result.people[0].id === 'orphan' &&
        result.maxAncestorDepth === 0 &&
        result.maxDescendantDepth === 0,
    });
  }

  {
    const result = computeFocusTree(PEOPLE, RELATIONSHIPS, 'f', 2, 2);
    const unique = new Set(result.people.map((item) => item.id));
    results.push({
      title: 'Expanded focus set contains no duplicate people',
      expected: 'unique count equals array length',
      actual: `${unique.size} unique / ${result.people.length} total`,
      passed: unique.size === result.people.length,
    });
  }

  {
    const result = computeFocusTree(PEOPLE, RELATIONSHIPS, 'f', 1, 1);
    results.push({
      title: 'Aunt is not pulled into the default focus scope',
      expected: 'aunt absent',
      actual: `aunt=${result.people.some((item) => item.id === 'aunt')}`,
      passed: !result.people.some((item) => item.id === 'aunt'),
    });
  }

  {
    const homeRange = rangeForGeneration(1, 10);
    const middleRange = rangeForGeneration(3, 10);
    const lateRange = rangeForGeneration(7, 10);
    const bottomRange = rangeForGeneration(10, 10);
    results.push({
      title: 'Generation range defaults to a centered five-level window',
      expected: '1-5 / 1-5 / 5-9 / 6-10',
      actual: `${homeRange.from}-${homeRange.to} / ${middleRange.from}-${middleRange.to} / ${lateRange.from}-${lateRange.to} / ${bottomRange.from}-${bottomRange.to}`,
      passed:
        homeRange.from === 1 &&
        homeRange.to === 5 &&
        middleRange.from === 1 &&
        middleRange.to === 5 &&
        lateRange.from === 5 &&
        lateRange.to === 9 &&
        bottomRange.from === 6 &&
        bottomRange.to === 10,
    });
  }

  {
    const tooWideFrom = normalizeGenerationRange(1, 8, 10, 'from');
    const tooWideTo = normalizeGenerationRange(3, 10, 10, 'to');
    const invertedFrom = normalizeGenerationRange(6, 4, 10, 'from');
    const invertedTo = normalizeGenerationRange(6, 4, 10, 'to');
    results.push({
      title: 'Range selector caps spans at five generations',
      expected: '1-5 capped / 6-10 capped',
      actual: `${tooWideFrom.from}-${tooWideFrom.to} ${tooWideFrom.note} / ${tooWideTo.from}-${tooWideTo.to} ${tooWideTo.note}`,
      passed:
        tooWideFrom.from === 1 &&
        tooWideFrom.to === 5 &&
        Boolean(tooWideFrom.note) &&
        tooWideTo.from === 6 &&
        tooWideTo.to === 10 &&
        Boolean(tooWideTo.note),
    });
    results.push({
      title: 'Range selector prevents From being greater than To',
      expected: '6-6 / 4-4',
      actual: `${invertedFrom.from}-${invertedFrom.to} / ${invertedTo.from}-${invertedTo.to}`,
      passed:
        invertedFrom.from === 6 &&
        invertedFrom.to === 6 &&
        invertedTo.from === 4 &&
        invertedTo.to === 4,
    });
  }

  {
    const small = rangeForGeneration(2, 3);
    results.push({
      title: 'Small families use their available generation range',
      expected: '1-3',
      actual: `${small.from}-${small.to}`,
      passed: small.from === 1 && small.to === 3,
    });
  }

  {
    const pathRange = rangeForGenerations([1, 2, 3, 4, 5, 8], 10, 1);
    const shortPath = rangeForGenerations([4, 5, 6], 10, 4);
    results.push({
      title: 'Path ranges cover the path when it fits in five levels',
      expected: '1-5 best-effort / 4-6 exact',
      actual: `${pathRange.from}-${pathRange.to} / ${shortPath.from}-${shortPath.to}`,
      passed:
        pathRange.from === 1 &&
        pathRange.to === 5 &&
        shortPath.from === 4 &&
        shortPath.to === 6,
    });
  }

  {
    const rangePeople = [
      person('p1', 'Person One', 'male', 1),
      person('p3a', 'Person Three A', 'female', 3),
      person('p3b', 'Person Three B', 'male', 3),
      person('p5', 'Person Five', 'female', 5),
    ];
    const rangeLevels = new Map(
      rangePeople.map((item) => [item.id, item.generation_level]),
    );
    const focus = person('p8', 'Person Eight', 'male', 8);
    const nearest = findNearestPersonInRange(
      rangePeople,
      rangeLevels,
      focus,
      { from: 1, to: 5 },
    );
    results.push({
      title: 'Range change chooses the nearest person, never a random one',
      expected: 'p5',
      actual: nearest?.id ?? 'missing',
      passed: nearest?.id === 'p5',
    });
  }

  {
    const darvesh = person('darvesh', 'Darvesh Mohammed', 'male', 1);
    const other = person('other', 'Someone Else', 'female', 1);
    const found = findConfiguredHomePerson([other, darvesh]);
    results.push({
      title: 'Configured Darvesh home person is resolved by stable name',
      expected: 'darvesh',
      actual: found?.id ?? 'missing',
      passed: found?.id === 'darvesh',
    });

    const duplicate1 = person('dup-1', 'Darvesh Mohammed', 'male', 1);
    const duplicate2 = person('dup-2', 'Darvesh Mohammed', 'male', 1);
    const ambiguous = findConfiguredHomePerson([duplicate1, duplicate2]);
    results.push({
      title: 'Ambiguous duplicate home names are not chosen arbitrarily',
      expected: 'undefined',
      actual: String(ambiguous),
      passed: ambiguous === undefined,
    });
  }

  {
    const result = computeFocusTree(PEOPLE, RELATIONSHIPS, 'f', 0, 0, false);
    results.push({
      title: 'Home-only tree shows only the focused person card',
      expected: 'f / 2 parents / 2 spouses / 1 sibling / 2 children',
      actual: `${result.people.map((item) => item.id).join(',')} / ${result.parentCount} / ${result.spouseCount} / ${result.siblingCount} / ${result.childCount}`,
      passed:
        result.people.length === 1 &&
        result.people[0].id === 'f' &&
        result.parentCount === 2 &&
        result.spouseCount === 2 &&
        result.siblingCount === 1 &&
        result.childCount === 2,
    });
  }

  {
    const homeOnly = isHomeOnlyTreeView({
      homeOnly: true,
      focusPersonId: 'darvesh',
      homePersonId: 'darvesh',
      pathNodeCount: 0,
    });
    const withPath = isHomeOnlyTreeView({
      homeOnly: true,
      focusPersonId: 'darvesh',
      homePersonId: 'darvesh',
      pathNodeCount: 3,
    });
    const otherFocus = isHomeOnlyTreeView({
      homeOnly: true,
      focusPersonId: 'other',
      homePersonId: 'darvesh',
      pathNodeCount: 0,
    });
    results.push({
      title: 'Home-only mode clears for paths and non-home focus',
      expected: 'true / false / false',
      actual: `${homeOnly} / ${withPath} / ${otherFocus}`,
      passed: homeOnly && !withPath && !otherFocus,
    });
  }

  {
    // Skipped generation: the child sits two levels below the focus because
    // its other parent is deeper. The grandchild is outside the window.
    const people = [
      person('g1', 'Grandparent', 'male', 1),
      person('a1', 'Focus', 'male', 2),
      person('a2', 'Spouse', 'female', 3),
      person('k1', 'Child', 'female', 4),
      person('k2', 'Grandchild', 'male', 6),
    ];
    const rels = [
      relationship('r1', 'g1', 'a1'),
      relationship('r2', 'a1', 'k1'),
      relationship('r3', 'a2', 'k1'),
      relationship('r4', 'k1', 'k2'),
      relationship('r5', 'a1', 'a2', 'spouse'),
    ];
    const levels = new Map(people.map((p) => [p.id, p.generation_level ?? 1]));
    const inWindow = (id: string) => {
      const level = levels.get(id) ?? 1;
      return level >= 1 && level <= 5;
    };
    const tree = computeFocusTree(people, rels, 'a1', 2, 3, true, inWindow);
    const actual = `${tree.ancestorDepthsInWindow.join(',')} / ${tree.descendantDepthsInWindow.join(',')} / ${tree.descendantCountByDepthInWindow.get(1)}`;
    results.push({
      title: 'In-window depths skip relatives outside the generation range',
      expected: '1 / 1 / 1',
      actual,
      passed: actual === '1 / 1 / 1',
      notes: 'Grandchild at Gen 6 is outside 1–5, so no descendant step 2 is offered.',
    });
  }

  {
    const steps = [1, 3];
    const actual = `${nextDepthAfter(steps, 0)} ${nextDepthAfter(steps, 1)} ${nextDepthAfter(steps, 3)} | ${previousDepthBefore(steps, 3)} ${previousDepthBefore(steps, 1)} ${previousDepthBefore(steps, 4)}`;
    results.push({
      title: 'Expand/collapse step over empty hop depths',
      expected: '1 3 undefined | 1 0 3',
      actual,
      passed: actual === '1 3 undefined | 1 0 3',
    });
  }

  {
    const tree = computeFocusTree(PEOPLE, RELATIONSHIPS, 'f', 1, 1);
    results.push({
      title: 'Default window keeps every recorded hop depth',
      expected: 'ancestor steps start at 1',
      actual: `ancestor steps ${tree.ancestorDepthsInWindow.join(',') || 'none'}`,
      passed: tree.ancestorDepthsInWindow[0] === 1,
    });
  }

  const passed = results.filter((result) => result.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
