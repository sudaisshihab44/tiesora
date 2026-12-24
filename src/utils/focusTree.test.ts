import {
  MAX_FOCUS_DEPTH_SPAN,
  computeAncestorLine,
  computeFocusDepthControls,
  computeFocusTree,
  findConfiguredHomePerson,
  isHomeOnlyTreeView,
  nextDepthAfter,
  previousDepthBefore,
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
    const founder = person('founder', 'Arlo Fernhill', 'male', 1);
    const wife = person('wife', 'Mira Fernhill', 'female', 1);
    const son = person('son', 'Bram Fernhill', 'male', 2);
    const grandson = person('grandson', 'Cole Fernhill', 'male', 3);
    const inLaw = person('inlaw', 'Dena Marsh', 'female', 2);
    const loner = person('loner', 'Edo Vale', 'male', 1);
    const link = (id: string, source: string, target: string, type: Relationship['relationship_type']) =>
      ({ ...RELATIONSHIPS[0], id, source_person_id: source, target_person_id: target, relationship_type: type });
    const links = [
      link('h1', 'founder', 'wife', 'spouse'),
      link('h2', 'founder', 'son', 'parent'),
      link('h3', 'wife', 'son', 'parent'),
      link('h4', 'son', 'grandson', 'parent'),
      link('h5', 'inlaw', 'grandson', 'parent'),
    ];
    const found = findConfiguredHomePerson([loner, inLaw, grandson, son, wife, founder], links);
    results.push({
      title: 'Home person is the root ancestor with the most descendants',
      expected: 'founder',
      actual: found?.id ?? 'missing',
      passed: found?.id === 'founder',
    });

    const none = findConfiguredHomePerson([loner], []);
    results.push({
      title: 'A tree with no parent links has no home person',
      expected: 'undefined',
      actual: String(none),
      passed: none === undefined && findConfiguredHomePerson([], []) === undefined,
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
      focusPersonId: 'founder',
      homePersonId: 'founder',
      pathNodeCount: 0,
    });
    const withPath = isHomeOnlyTreeView({
      homeOnly: true,
      focusPersonId: 'founder',
      homePersonId: 'founder',
      pathNodeCount: 3,
    });
    const otherFocus = isHomeOnlyTreeView({
      homeOnly: true,
      focusPersonId: 'other',
      homePersonId: 'founder',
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
      title: 'Focused tree records every recorded hop depth',
      expected: 'ancestor steps start at 1',
      actual: `ancestor steps ${tree.ancestorDepths.join(',') || 'none'}`,
      passed: tree.ancestorDepths[0] === 1,
    });
  }

  {
    const controls = computeFocusDepthControls([1, 3, 5], [2, 4], 2, 3);
    const actual = `depth ${controls.ancestorDepth}/${controls.descendantDepth} next ${controls.nextAncestorDepth}/${controls.nextDescendantDepth} collapse ${controls.canCollapseAncestors}/${controls.canCollapseDescendants}`;
    results.push({
      title: 'Depth controls step over hop depths with nobody',
      expected: 'depth 1/2 next 3/4 collapse false/false',
      actual,
      passed: actual === 'depth 1/2 next 3/4 collapse false/false',
      notes: 'Hops 2 and 4 are recorded nowhere, so requests snap to the nearest listed depth.',
    });
  }

  {
    const controls = computeFocusDepthControls([1, 2, 4, 6], [1, 2], 4, 1);
    const actual = `next ${controls.nextAncestorDepth ?? 'none'}/${controls.nextDescendantDepth ?? 'none'} limited ${controls.ancestorLimited}/${controls.descendantLimited}`;
    results.push({
      title: 'Depth controls stop at the readability limit',
      expected: 'next none/2 limited true/false',
      actual,
      passed: actual === 'next none/2 limited true/false',
      notes: `${MAX_FOCUS_DEPTH_SPAN} + 1 ancestor steps would exceed the ${MAX_FOCUS_DEPTH_SPAN}-step span, so only ancestors are flagged limited.`,
    });
  }

  {
    const atFloor = computeFocusDepthControls([1, 3], [1, 2], 2, 1);
    const raised = computeFocusDepthControls([1, 3], [1, 2], 3, 1);
    const actual = `floor ${atFloor.ancestorDepth}/${atFloor.canCollapseAncestors} raised ${raised.ancestorDepth}/${raised.canCollapseAncestors}`;
    results.push({
      title: 'Depth controls keep the first recorded step as the collapse floor',
      expected: 'floor 1/false raised 3/true',
      actual,
      passed: actual === 'floor 1/false raised 3/true',
      notes: 'A request below the first recorded ancestor step snaps back to it instead of hiding parents.',
    });
  }

  {
    const line = computeAncestorLine(PEOPLE, RELATIONSHIPS, 'f');
    const ids = new Set(line.people.map((p) => p.id));
    const actual = `${line.people[0]?.id} ancestors=${line.ancestorCount} depth=${line.depth} ggp=${ids.has('ggp')} spouse=${ids.has('s1')} child=${ids.has('c1')} aunt=${ids.has('aunt')}`;
    const expected = `f ancestors=${line.ancestorCount} depth=${line.depth} ggp=true spouse=false child=false aunt=false`;
    results.push({
      title: 'Trace back returns every recorded ancestor and nothing else',
      expected,
      actual,
      passed: actual === expected && line.depth >= 3 && line.ancestorCount >= 4,
      notes: 'The ancestor line climbs to the great-grandfather and excludes spouses, children and collateral relatives.',
    });
  }

  {
    const cyclic = [
      ...RELATIONSHIPS,
      relationship('cycle', 'f', 'ggp'),
    ];
    const line = computeAncestorLine(PEOPLE, cyclic, 'f');
    const unique = new Set(line.people.map((p) => p.id)).size === line.people.length;
    const missing = computeAncestorLine(PEOPLE, RELATIONSHIPS, 'nobody');
    const actual = `unique=${unique} missing=${missing.people.length}`;
    results.push({
      title: 'Trace back is cycle-safe and empty for unknown people',
      expected: 'unique=true missing=0',
      actual,
      passed: actual === 'unique=true missing=0',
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
