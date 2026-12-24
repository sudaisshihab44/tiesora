/**
 * Matches people read from a PDF against people already in the tree.
 * Pure functions only: nothing here reads or writes the database.
 *
 * Relatives often share names, so a name alone is weak. The same name (allowing
 * for spelling) plus the same parent, spouse or child name is strong.
 */

export interface StagedPerson {
  id: string;
  full_name: string;
  gender?: string | null;
  birth_date?: string | null;
  death_date?: string | null;
  verification_status: string;
  imported?: boolean | null;
  potential_duplicate_of?: string | null;
}

export interface StagedLink {
  id: string;
  source_extracted_id?: string | null;
  target_extracted_id?: string | null;
  relationship_type: string;
  verification_status: string;
}

export interface TreePerson {
  id: string;
  full_name: string;
  gender?: string | null;
}

export interface TreeLink {
  id: string;
  source_person_id: string;
  target_person_id: string;
  relationship_type: string;
}

export interface TreeData {
  people: TreePerson[];
  links: TreeLink[];
}

export interface DuplicateMatch {
  personId: string;
  personName: string;
  /** The existing person's relatives, to tell namesakes apart. */
  relatives: string;
  strength: 'strong' | 'possible';
  reason: string;
}

export interface MemberReview {
  memberId: string;
  memberName: string;
  /** Set when the admin already chose to skip this person. */
  skippedAs: TreePerson | null;
  /** Marked as a duplicate, but of nobody who is still in the tree. */
  brokenSkip: boolean;
  matches: DuplicateMatch[];
  /** True until the admin has decided. Approval is refused while any is true. */
  needsDecision: boolean;
}

export interface SkippedLink {
  id: string;
  from: string;
  to: string;
  type: string;
}

// ─── Names ───────────────────────────────────────────────────────────────────

/** Common ways of writing one name. Each is tried on a whole word. */
const SPELLINGS: Array<[RegExp, string]> = [
  [/^(mohd|md|mohamm?[ae]d|muhamm?[ae]d|mahamm?[ae]d)$/, 'mohamed'],
  [/^(syed|sayed|sayyed|sayyid|saiyed|saiyad|sayad)$/, 'sayed'],
  [/^(syeda|sayeda|sayyeda|saiyeda)$/, 'sayeda'],
  [/^(shaikh?|sheikh?|shekh?|shaick)$/, 'shaik'],
  [/^yo?u?s+[uaeo]f$/, 'yusuf'],
  [/^h(ou|u|o)s+(ai|ay|ei|ie|e)n$/, 'husain'],
  [/^(aisha|ayesha|aysha|ayisha|aeysha|aesha)$/, 'aisha'],
  [/^[ie]brah(i|ee)m$/, 'ibrahim'],
  [/^(ismail|ismael|ismaeel|ismayil|esmail)$/, 'ismail'],
  [/^(umar|umer|omar|omer)$/, 'umar'],
  [/^(usman|osman|uthman|othman|utman)$/, 'usman'],
  [/^beg[au]m$/, 'begum'],
];

/** Written beside a name, but not part of it. */
const NOT_A_NAME = /^(late|marhoom|marhum|marhooma|marhuma)$/;

function foldWord(word: string): string {
  const plain = word.replace(/ah$/, 'a');
  const known = SPELLINGS.find(([pattern]) => pattern.test(plain));
  if (known) return known[1];
  return (
    plain
      // "Abdur Rahman" and "Abdurrahman" are "Abdul Rahman".
      .replace(/^abdur(?=r|$)/, 'abdul')
      .replace(/^abdura/, 'abdulra')
      .replace(/ee/g, 'i')
      .replace(/oo/g, 'u')
      .replace(/q/g, 'k')
      .replace(/th/g, 't')
      .replace(/(.)\1+/g, '$1')
      .replace(/r[ae]ha?man$/, 'rahman')
  );
}

/** Spelling-insensitive form of a name. Equal keys mean "the same name". */
export function nameKey(name?: string | null): string {
  const words = (name ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  const meant = words.filter(w => !NOT_A_NAME.test(w));
  return (meant.length > 0 ? meant : words).map(foldWord).join('');
}

/** The key without a leading "Mohd", which records often leave out. */
const baseKey = (key: string) =>
  key.startsWith('mohamed') && key.length > 9 ? key.slice(7) : key;

const sameKey = (x: string, y: string) =>
  Boolean(x && y) && (x === y || baseKey(x) === y || x === baseKey(y));

/** Same key, or the same after one side drops a leading "Mohd". */
export const sameName = (a?: string | null, b?: string | null): boolean =>
  sameKey(nameKey(a), nameKey(b));

// ─── Relatives ───────────────────────────────────────────────────────────────

interface Relative {
  name: string;
  key: string;
}

interface Relatives {
  parent: Relative[];
  spouse: Relative[];
  child: Relative[];
}

const PARENT_TYPES = ['parent', 'adoptive_parent', 'step_parent'];
const COUPLE_TYPES = ['spouse', 'partner'];

/** Each name is folded once here, not once for every pair compared. */
const relativeNames = (people: Array<{ id: string; full_name: string }>) =>
  new Map(people.map(p => [p.id, { name: p.full_name, key: nameKey(p.full_name) }]));

function relativesByPerson(
  links: Array<{ source?: string | null; target?: string | null; type: string }>,
  names: Map<string, Relative>,
): Map<string, Relatives> {
  const out = new Map<string, Relatives>();
  const add = (id: string, role: keyof Relatives, otherId: string) => {
    const other = names.get(otherId);
    if (!other || !names.has(id)) return;
    if (!out.has(id)) out.set(id, { parent: [], spouse: [], child: [] });
    out.get(id)![role].push(other);
  };

  for (const { source, target, type } of links) {
    if (!source || !target || source === target) continue;
    if (COUPLE_TYPES.includes(type)) {
      add(source, 'spouse', target);
      add(target, 'spouse', source);
    } else if (PARENT_TYPES.includes(type)) {
      add(target, 'parent', source);
      add(source, 'child', target);
    } else if (type === 'child' || type === 'adopted_child') {
      add(source, 'parent', target);
      add(target, 'child', source);
    }
  }
  return out;
}

function describeRelatives(relatives?: Relatives): string {
  const part = (label: string, list: Relative[] = []) => {
    const names = [...new Set(list.map(r => r.name))];
    const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
    return names.length > 0 ? `${label} ${names.slice(0, 3).join(', ')}${more}` : '';
  };
  return (
    [
      part('child of', relatives?.parent),
      part('married to', relatives?.spouse),
      part('parent of', relatives?.child),
    ]
      .filter(Boolean)
      .join('; ') || 'no relatives recorded'
  );
}

// ─── Review ──────────────────────────────────────────────────────────────────

/** Said on screen, never used to hide a match: the PDF reading can get it wrong. */
const gendersClash = (a?: string | null, b?: string | null) =>
  (a === 'male' && b === 'female') || (a === 'female' && b === 'male');

/** Members the import will insert, plus those the admin chose to skip. */
const isUnderReview = (m: StagedPerson) =>
  !m.imported && ['verified', 'needs_review', 'duplicate'].includes(m.verification_status);

export const decisionKey = (memberId: string, personId: string) => `${memberId}:${personId}`;

export function reviewDuplicates(
  members: StagedPerson[],
  links: StagedLink[],
  tree: TreeData,
  /** decisionKey() of every "add as a different person" answer. */
  addAsNew: ReadonlySet<string> = new Set(),
): MemberReview[] {
  const stagedRelatives = relativesByPerson(
    links
      .filter(l => l.verification_status !== 'rejected')
      .map(l => ({
        source: l.source_extracted_id,
        target: l.target_extracted_id,
        type: l.relationship_type,
      })),
    relativeNames(members.filter(m => m.verification_status !== 'rejected')),
  );
  const treeNames = relativeNames(tree.people);
  const treeRelatives = relativesByPerson(
    tree.links.map(l => ({
      source: l.source_person_id,
      target: l.target_person_id,
      type: l.relationship_type,
    })),
    treeNames,
  );
  const byId = new Map(tree.people.map(p => [p.id, p]));

  // Looked up by name, so 1,000 extracted against 1,000 existing stays quick.
  const byKey = new Map<string, TreePerson[]>();
  const byBase = new Map<string, TreePerson[]>();
  const file = (index: Map<string, TreePerson[]>, key: string, person: TreePerson) => {
    const list = index.get(key);
    if (list) list.push(person);
    else index.set(key, [person]);
  };
  for (const person of tree.people) {
    const { key } = treeNames.get(person.id)!;
    if (!key) continue;
    file(byKey, key, person);
    if (baseKey(key) !== key) file(byBase, baseKey(key), person);
  }
  /** Everyone in the tree for whom sameKey() is true. */
  const namesakes = (key: string) =>
    new Set([
      ...(byKey.get(key) ?? []),
      ...(byBase.get(key) ?? []),
      ...(baseKey(key) !== key ? (byKey.get(baseKey(key)) ?? []) : []),
    ]);

  const reviews: MemberReview[] = [];

  for (const member of members.filter(isUnderReview)) {
    const mine = stagedRelatives.get(member.id);
    const matches: DuplicateMatch[] = [];

    for (const person of namesakes(nameKey(member.full_name))) {
      const theirs = treeRelatives.get(person.id);
      const shared: string[] = [];
      if (mine && theirs) {
        for (const role of ['parent', 'spouse', 'child'] as const) {
          const hit = theirs[role].find(t => mine[role].some(m => sameKey(m.key, t.key)));
          if (hit) shared.push(`${role} ${hit.name}`);
        }
      }

      const warning = gendersClash(member.gender, person.gender) ? '. Recorded gender differs' : '';

      matches.push({
        personId: person.id,
        personName: person.full_name,
        relatives: describeRelatives(theirs),
        strength: shared.length > 0 ? 'strong' : 'possible',
        reason:
          shared.length > 0
            ? `Same name and same ${shared.join(', ')}${warning}`
            : `Same name only; no matching parent, spouse or child${warning}`,
      });
    }
    matches.sort((a, b) => (a.strength === b.strength ? 0 : a.strength === 'strong' ? -1 : 1));

    const marked = member.verification_status === 'duplicate';
    const skippedAs = (marked && byId.get(member.potential_duplicate_of ?? '')) || null;
    const brokenSkip = marked && !skippedAs;
    const needsDecision =
      !skippedAs &&
      (brokenSkip ||
        matches.some(
          m => m.strength === 'strong' && !addAsNew.has(decisionKey(member.id, m.personId)),
        ));

    if (skippedAs || brokenSkip || matches.length > 0) {
      reviews.push({
        memberId: member.id,
        memberName: member.full_name,
        skippedAs,
        brokenSkip,
        matches,
        needsDecision,
      });
    }
  }

  // Likely matches first. Answering one does not move it.
  const weight = (r: MemberReview) =>
    r.brokenSkip || r.matches.some(m => m.strength === 'strong') ? 0 : 1;
  return reviews.sort((a, b) => weight(a) - weight(b));
}

/** Two rows with the same id are one link in the tree. */
const linkId = (type: string, a: string, b: string) => {
  if (COUPLE_TYPES.includes(type)) return `couple|${[a, b].sort().join('|')}`;
  return `${PARENT_TYPES.includes(type) ? 'parent' : type}|${a}|${b}`;
};

/**
 * New links to people skipped as already in the tree. The database function
 * attaches them to the existing person, so the admin sees them beforehand.
 */
export function linksToSkippedPeople(
  members: StagedPerson[],
  links: StagedLink[],
  tree: TreeData,
): SkippedLink[] {
  const byId = new Map(tree.people.map(p => [p.id, p]));
  const staged = new Map(members.map(m => [m.id, m]));
  const existing = new Set(
    tree.links.map(l => linkId(l.relationship_type, l.source_person_id, l.target_person_id)),
  );

  const end = (id?: string | null) => {
    const member = staged.get(id ?? '');
    if (!member) return null;
    if (member.verification_status === 'duplicate') {
      const person = byId.get(member.potential_duplicate_of ?? '');
      return person
        ? { id: person.id, name: `${person.full_name} (already in tree)`, skipped: true }
        : null;
    }
    const coming = member.imported || ['verified', 'needs_review'].includes(member.verification_status);
    return coming ? { id: member.id, name: member.full_name, skipped: false } : null;
  };

  const found: SkippedLink[] = [];
  const listed = new Set<string>();
  for (const link of links) {
    if (link.relationship_type === 'sibling') continue; // never stored
    if (!['verified', 'needs_review'].includes(link.verification_status)) continue;

    let source = end(link.source_extracted_id);
    let target = end(link.target_extracted_id);
    let type = link.relationship_type;
    if (!source || !target || source.id === target.id) continue;
    if (!source.skipped && !target.skipped) continue;
    if (type === 'child' || type === 'adopted_child') {
      [source, target] = [target, source];
      type = type === 'child' ? 'parent' : 'adoptive_parent';
    }

    const id = linkId(type, source.id, target.id);
    // Already in the tree, or already on this list.
    if ((source.skipped && target.skipped && existing.has(id)) || listed.has(id)) continue;
    listed.add(id);
    found.push({ id: link.id, from: source.name, to: target.name, type: type.replace(/_/g, ' ') });
  }
  return found;
}
