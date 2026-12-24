import {
  decisionKey,
  linksToSkippedPeople,
  reviewDuplicates,
  sameName,
  type StagedLink,
  type StagedPerson,
  type TreeData,
} from './importDuplicates';

interface TestResult {
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
}

const staged = (id: string, full_name: string, extra: Partial<StagedPerson> = {}): StagedPerson => ({
  id,
  full_name,
  verification_status: 'needs_review',
  ...extra,
});

const stagedLink = (source: string, target: string, type = 'parent'): StagedLink => ({
  id: `${source}-${type}-${target}`,
  source_extracted_id: source,
  target_extracted_id: target,
  relationship_type: type,
  verification_status: 'needs_review',
});

/** people: [id, name, gender?]; links: [source, target, type?] */
const tree = (
  people: Array<[string, string, string?]>,
  links: Array<[string, string, string?]> = [],
): TreeData => ({
  people: people.map(([id, full_name, gender]) => ({ id, full_name, gender })),
  links: links.map(([source_person_id, target_person_id, type = 'parent'], i) => ({
    id: `l${i}`,
    source_person_id,
    target_person_id,
    relationship_type: type,
  })),
});

/** How strongly the staged person "s" matches anyone in the tree. */
const verdict = (members: StagedPerson[], links: StagedLink[], existing: TreeData): string => {
  const review = reviewDuplicates(members, links, existing).find(r => r.memberId === 's');
  if (!review) return 'none';
  return review.matches.some(m => m.strength === 'strong') ? 'strong' : 'possible';
};

export function runImportDuplicatesTestSuite() {
  const results: TestResult[] = [];
  const check = (title: string, expected: string, actual: string) =>
    results.push({ title, expected, actual, passed: expected === actual });

  // Spelling
  for (const [a, b] of [
    ['Mohd Noorulla', 'Mohammed  Noorullah'],
    ['Md. Rafiq', 'Muhammad Rafeeq'],
    ['Fathima Bi', 'Fatima Bi'],
    ['Noor Ulla', 'Noorullah'],
    ['Zulfiqar', 'Zulfikar'],
    ['Mohd Anwar', 'Anwar'],
  ]) {
    check(`"${a}" is the same name as "${b}"`, 'true', String(sameName(a, b)));
  }
  for (const [a, b] of [
    ['Karim', 'Karima'],
    ['Nasir', 'Nasira'],
    ['Rahim', 'Karim'],
    ['Noor', 'Noorullah'],
    ['Hasan', 'Husain'],
  ]) {
    check(`"${a}" is not "${b}"`, 'false', String(sameName(a, b)));
  }

  const ahmedSonOfYusuf = [staged('s', 'Ahmed'), staged('f', 'Mohd Yusuf')];
  const sonLink = [stagedLink('f', 's')];

  check(
    'Same name and same father is strong',
    'strong',
    verdict(
      ahmedSonOfYusuf,
      sonLink,
      tree([['1', 'Ahmed'], ['2', 'Mohammed Yusuf']], [['2', '1']]),
    ),
  );
  check(
    'Same name, different fathers is not strong',
    'possible',
    verdict(ahmedSonOfYusuf, sonLink, tree([['1', 'Ahmed'], ['2', 'Ismail']], [['2', '1']])),
  );
  check(
    'Same name, no relatives on either side is still shown',
    'possible',
    verdict([staged('s', 'Ahmed')], [], tree([['1', 'Ahmed']])),
  );
  check(
    'A father sharing his son’s name is not a strong match for the son',
    'possible',
    // The PDF "s" is the son of an Ahmed; existing id 1 is the father.
    reviewDuplicates(
      [staged('s', 'Ahmed'), staged('f', 'Ahmed')],
      [stagedLink('f', 's')],
      tree([['1', 'Ahmed'], ['2', 'Ahmed']], [['1', '2']]),
    )
      .find(r => r.memberId === 's')!
      .matches.find(m => m.personId === '1')!.strength,
  );
  check(
    'A matching name in a different role is not strong',
    'possible',
    verdict(
      ahmedSonOfYusuf,
      sonLink,
      tree([['1', 'Ahmed'], ['2', 'Yusuf']], [['1', '2']]),
    ),
  );
  check(
    'Brother and sister with near names and the same father are not matched',
    'none',
    verdict(
      [staged('s', 'Karima'), staged('f', 'Yusuf')],
      sonLink,
      tree([['1', 'Karim'], ['2', 'Yusuf']], [['2', '1']]),
    ),
  );
  check(
    'The same name with another gender is still shown, not hidden',
    'possible',
    verdict([staged('s', 'Noor', { gender: 'female' })], [], tree([['1', 'Noor', 'male']])),
  );
  check(
    'A wrongly read gender does not hide a strong match',
    'strong',
    verdict(
      [staged('s', 'Ahmed', { gender: 'female' }), staged('f', 'Yusuf')],
      sonLink,
      tree([['1', 'Ahmed', 'male'], ['2', 'Yusuf']], [['2', '1']]),
    ),
  );
  check(
    'A short name inside a longer one is not matched',
    'none',
    verdict([staged('s', 'Noor')], [], tree([['1', 'Noor Jahan']])),
  );
  check(
    'Siblings with different names and the same parent are not matched',
    'none',
    verdict(ahmedSonOfYusuf, sonLink, tree([['1', 'Bashir'], ['2', 'Yusuf']], [['2', '1']])),
  );
  check(
    'A "child" link reads the same way as a "parent" link',
    'strong',
    verdict(
      ahmedSonOfYusuf,
      [stagedLink('s', 'f', 'child')],
      tree([['1', 'Ahmed'], ['2', 'Yusuf']], [['2', '1']]),
    ),
  );

  // Decisions
  const existing = tree([['1', 'Ahmed'], ['2', 'Yusuf']], [['2', '1']]);
  const open = (members: StagedPerson[], addAsNew = new Set<string>()) =>
    String(
      reviewDuplicates(members, sonLink, existing, addAsNew).find(r => r.memberId === 's')
        ?.needsDecision ?? false,
    );
  check('A strong match waits for a decision', 'true', open(ahmedSonOfYusuf));
  check(
    '"Different person" answers it',
    'false',
    open(ahmedSonOfYusuf, new Set([decisionKey('s', '1')])),
  );
  check(
    'Skipping answers it',
    'false',
    open([
      staged('s', 'Ahmed', { verification_status: 'duplicate', potential_duplicate_of: '1' }),
      ahmedSonOfYusuf[1],
    ]),
  );
  check(
    'A skip pointing at a deleted person must be decided again',
    'true',
    open([
      staged('s', 'Ahmed', { verification_status: 'duplicate', potential_duplicate_of: 'gone' }),
      ahmedSonOfYusuf[1],
    ]),
  );

  // Links that will be attached to people already in the tree
  const skippedFather = [
    staged('f', 'Yusuf', { verification_status: 'duplicate', potential_duplicate_of: '2' }),
    staged('s', 'Salma'),
  ];
  check(
    'A new child of a skipped parent is listed as a new link',
    'Yusuf (already in tree) parent Salma',
    linksToSkippedPeople(skippedFather, sonLink, existing)
      .map(l => `${l.from} ${l.type} ${l.to}`)
      .join(';'),
  );
  check(
    'A link that already exists between two skipped people is not listed',
    '0',
    String(
      linksToSkippedPeople(
        [
          skippedFather[0],
          staged('s', 'Ahmed', { verification_status: 'duplicate', potential_duplicate_of: '1' }),
        ],
        sonLink,
        existing,
      ).length,
    ),
  );

  const passed = results.filter(r => r.passed).length;
  return { total: results.length, passed, failed: results.length - passed, results };
}
