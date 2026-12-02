import type {
  CalculatedRelationship,
  Family,
  FamilyEvent,
  FamilyPerson,
  Memory,
  Relationship,
  RelationshipConnectionStatus,
} from '../types';
import { calculateRelationship } from './relationshipEngine';

/**
 * Shared, read-only family-knowledge layer.
 *
 * This module is deliberately framework-free so the same retrieval logic can be
 * used by:
 *   - Heritage Inquiries in the browser
 *   - the secure serverless AI route
 *   - tests and audit scripts
 *
 * It never invents relationships. Every value comes from the already-authorized
 * family records passed in by Supabase (RLS-scoped) or the app's local state.
 */

export const PARENT_TYPES: ReadonlySet<Relationship['relationship_type']> = new Set([
  'parent',
  'adoptive_parent',
  'step_parent',
]);

export const BLOOD_PARENT_TYPES: ReadonlySet<Relationship['relationship_type']> = new Set([
  'parent',
  'adoptive_parent',
]);

export const SPOUSE_TYPES: ReadonlySet<Relationship['relationship_type']> = new Set([
  'spouse',
  'partner',
]);

export interface ParentLink {
  person: FamilyPerson;
  type: Relationship['relationship_type'];
  status: Relationship['relationship_status'];
  relationshipId: string;
}

export interface ChildLink {
  person: FamilyPerson;
  type: Relationship['relationship_type'];
  status: Relationship['relationship_status'];
  relationshipId: string;
}

export interface SpouseLink {
  person: FamilyPerson;
  status: Relationship['relationship_status'];
  relationshipId: string;
  validFrom?: string;
  validTo?: string;
}

export interface SiblingInfo {
  person: FamilyPerson;
  sharedParentIds: string[];
  sharedParentNames: string[];
  kind: 'full' | 'half' | 'sibling' | 'step';
  complete: boolean;
}

export interface AncestorInfo {
  person: FamilyPerson;
  depth: number;
  path: FamilyPerson[];
}

export interface DescendantInfo {
  person: FamilyPerson;
  depth: number;
  path: FamilyPerson[];
}

export interface CommonAncestorInfo {
  person: FamilyPerson;
  sourceDepth: number;
  targetDepth: number;
  sourcePath: FamilyPerson[];
  targetPath: FamilyPerson[];
}

export interface RelationshipSummary {
  forward: CalculatedRelationship;
  reverse?: CalculatedRelationship;
  directionPair: string;
}

export interface FamilyKnowledge {
  family: Family;
  people: FamilyPerson[];
  relationships: Relationship[];
  memories: Memory[];
  events: FamilyEvent[];
  peopleById: Map<string, FamilyPerson>;
  parentLinks: Map<string, ParentLink[]>;
  childLinks: Map<string, ChildLink[]>;
  spouseLinks: Map<string, SpouseLink[]>;
  adjacency: Map<string, Set<string>>;
  exactNames: Map<string, FamilyPerson[]>;
  nameTokens: Map<string, FamilyPerson[]>;
  displayNames: string[];
  nameRows: Array<{ name: string; people: FamilyPerson[] }>;
}

export interface RelationshipRecords {
  family: Family;
  people: FamilyPerson[];
  relationships: Relationship[];
  memories: Memory[];
  events: FamilyEvent[];
}

export const NAME_STOPWORDS = new Set([
  'a',
  'about',
  'all',
  'am',
  'an',
  'and',
  'any',
  'are',
  'as',
  'ask',
  'at',
  'be',
  'between',
  'branch',
  'by',
  'can',
  'child',
  'children',
  'connect',
  'connection',
  'cousin',
  'cousins',
  'daughter',
  'descendant',
  'descendants',
  'do',
  'does',
  'family',
  'father',
  'find',
  'for',
  'from',
  'get',
  'grandchild',
  'grandchildren',
  'granddaughter',
  'grandfather',
  'grandmother',
  'grandparent',
  'grandparents',
  'grandson',
  'has',
  'have',
  'he',
  'her',
  'here',
  'him',
  'his',
  'history',
  'how',
  'i',
  'in',
  'is',
  'it',
  'kid',
  'kids',
  'know',
  'list',
  'me',
  'member',
  'members',
  'memory',
  'memories',
  'mother',
  'my',
  'of',
  'on',
  'or',
  'other',
  'another',
  'same',
  'different',
  'unknown',
  'living',
  'deceased',
  'male',
  'female',
  'partner',
  'our',
  'parent',
  'parents',
  'people',
  'person',
  'please',
  'profile',
  'record',
  'recorded',
  'records',
  'relation',
  'relationship',
  'related',
  'she',
  'show',
  'sibling',
  'siblings',
  'sister',
  'son',
  'spouse',
  'spouses',
  'summarize',
  'summarise',
  'tell',
  'that',
  'the',
  'their',
  'them',
  'they',
  'this',
  'to',
  'tree',
  'uncle',
  'aunt',
  'us',
  'was',
  'we',
  'were',
  'what',
  'when',
  'where',
  'which',
  'who',
  'whom',
  'whose',
  'wife',
  'with',
  'would',
  'you',
]);

export function normalizeName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/\bmohamed\b|\bmuhammad\b|\bmuhammed\b|\bmohd\b|\bmohammad\b/g, 'mohammed')
    .replace(/\bhussein\b|\bhusain\b|\bhusayn\b/g, 'husain')
    .replace(/\bhusain\b/g, 'husain')
    .replace(/\bshariff\b/g, 'sharif')
    .replace(/\bkhanam\b/g, 'khanum')
    .replace(/\bziaullah\b|\bziaulla\b/g, 'ziaulla')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function nameTokens(value: string): string[] {
  return normalizeName(value)
    .split(' ')
    .filter(Boolean);
}

/** Levenshtein distance, bounded for short name comparisons. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 3) return 99;

  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost,
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function addMapList<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key) ?? [];
  if (!list.includes(value)) list.push(value);
  map.set(key, list);
}

function addName(map: Map<string, FamilyPerson[]>, name: string, person: FamilyPerson) {
  const normalized = normalizeName(name);
  if (!normalized) return;
  const list = map.get(normalized) ?? [];
  if (!list.some((item) => item.id === person.id)) list.push(person);
  map.set(normalized, list);
}

function normalizeRelationshipDirection(relationship: Relationship): {
  sourceId: string;
  targetId: string;
  type: Relationship['relationship_type'];
} {
  // The app stores parent -> child. Legacy 'child' rows are flipped so the
  // shared graph is always canonical.
  if (relationship.relationship_type === 'child') {
    return {
      sourceId: relationship.target_person_id,
      targetId: relationship.source_person_id,
      type: 'parent',
    };
  }
  return {
    sourceId: relationship.source_person_id,
    targetId: relationship.target_person_id,
    type: relationship.relationship_type,
  };
}

export function buildFamilyKnowledge(records: RelationshipRecords): FamilyKnowledge {
  const people = records.people.filter(
    (person) => person.family_id === records.family.id,
  );
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const relationships = records.relationships.filter(
    (relationship) => relationship.family_id === records.family.id,
  );

  const parentLinks = new Map<string, ParentLink[]>();
  const childLinks = new Map<string, ChildLink[]>();
  const spouseLinks = new Map<string, SpouseLink[]>();
  const adjacency = new Map<string, Set<string>>();
  people.forEach((person) => adjacency.set(person.id, new Set()));

  const connect = (a: string, b: string) => {
    if (!adjacency.has(a) || !adjacency.has(b) || a === b) return;
    adjacency.get(a)!.add(b);
    adjacency.get(b)!.add(a);
  };

  for (const relationship of relationships) {
    const { sourceId, targetId, type } = normalizeRelationshipDirection(relationship);
    const source = peopleById.get(sourceId);
    const target = peopleById.get(targetId);
    if (!source || !target || source.id === target.id) continue;

    if (PARENT_TYPES.has(type)) {
      const parentLink: ParentLink = {
        person: source,
        type,
        status: relationship.relationship_status,
        relationshipId: relationship.id,
      };
      const childLink: ChildLink = {
        person: target,
        type,
        status: relationship.relationship_status,
        relationshipId: relationship.id,
      };
      const parents = parentLinks.get(target.id) ?? [];
      if (
        !parents.some(
          (link) => link.person.id === source.id && link.type === type,
        )
      ) {
        parents.push(parentLink);
      }
      parentLinks.set(target.id, parents);

      const children = childLinks.get(source.id) ?? [];
      if (
        !children.some(
          (link) => link.person.id === target.id && link.type === type,
        )
      ) {
        children.push(childLink);
      }
      childLinks.set(source.id, children);
      connect(source.id, target.id);
      continue;
    }

    if (SPOUSE_TYPES.has(type)) {
      const forward: SpouseLink = {
        person: target,
        status: relationship.relationship_status,
        relationshipId: relationship.id,
        validFrom: relationship.valid_from,
        validTo: relationship.valid_to,
      };
      const reverse: SpouseLink = {
        person: source,
        status: relationship.relationship_status,
        relationshipId: relationship.id,
        validFrom: relationship.valid_from,
        validTo: relationship.valid_to,
      };
      addMapList(spouseLinks, source.id, forward);
      addMapList(spouseLinks, target.id, reverse);
      connect(source.id, target.id);
      continue;
    }

    // Guardian and any future relationship type still contributes a path edge.
    connect(source.id, target.id);
  }

  const exactNames = new Map<string, FamilyPerson[]>();
  const nameTokensMap = new Map<string, FamilyPerson[]>();
  const displayNames: string[] = [];
  for (const person of people) {
    const names = new Set([person.display_name, person.full_name].filter(Boolean));
    for (const name of names) {
      addName(exactNames, name, person);
      if (!displayNames.includes(name)) displayNames.push(name);
      for (const token of nameTokens(name)) {
        if (token.length < 3 || NAME_STOPWORDS.has(token)) continue;
        const list = nameTokensMap.get(token) ?? [];
        if (!list.some((item) => item.id === person.id)) list.push(person);
        nameTokensMap.set(token, list);
      }
    }
  }

  const nameRows = [...exactNames.entries()]
    .map(([name, list]) => ({ name, people: list }))
    .sort((a, b) => b.name.length - a.name.length || a.name.localeCompare(b.name));

  return {
    family: records.family,
    people,
    relationships,
    memories: records.memories.filter(
      (memory) => memory.family_id === records.family.id,
    ),
    events: records.events.filter(
      (event) => event.family_id === records.family.id,
    ),
    peopleById,
    parentLinks,
    childLinks,
    spouseLinks,
    adjacency,
    exactNames,
    nameTokens: nameTokensMap,
    displayNames,
    nameRows,
  };
}

export function isBloodParent(link: ParentLink): boolean {
  return BLOOD_PARENT_TYPES.has(link.type);
}

export function isBloodChild(link: ChildLink): boolean {
  return BLOOD_PARENT_TYPES.has(link.type);
}

function strongestParentLink(links: ParentLink[]): ParentLink[] {
  const byPerson = new Map<string, ParentLink>();
  const rank = (type: Relationship['relationship_type']) =>
    type === 'parent' ? 3 : type === 'adoptive_parent' ? 2 : 1;
  for (const link of links) {
    const current = byPerson.get(link.person.id);
    if (!current || rank(link.type) > rank(current.type)) {
      byPerson.set(link.person.id, link);
    }
  }
  return [...byPerson.values()];
}

function strongestChildLink(links: ChildLink[]): ChildLink[] {
  const byPerson = new Map<string, ChildLink>();
  const rank = (type: Relationship['relationship_type']) =>
    type === 'parent' ? 3 : type === 'adoptive_parent' ? 2 : 1;
  for (const link of links) {
    const current = byPerson.get(link.person.id);
    if (!current || rank(link.type) > rank(current.type)) {
      byPerson.set(link.person.id, link);
    }
  }
  return [...byPerson.values()];
}

export function parentsOf(
  knowledge: FamilyKnowledge,
  personId: string,
  includeStep = false,
): ParentLink[] {
  const links = knowledge.parentLinks.get(personId) ?? [];
  return strongestParentLink(
    includeStep ? links : links.filter((link) => isBloodParent(link)),
  ).sort((a, b) => {
    const order = a.person.gender === 'male' ? 0 : a.person.gender === 'female' ? 1 : 2;
    const other = b.person.gender === 'male' ? 0 : b.person.gender === 'female' ? 1 : 2;
    return order - other || a.person.display_name.localeCompare(b.person.display_name);
  });
}

export function childrenOf(
  knowledge: FamilyKnowledge,
  personId: string,
  includeStep = false,
): ChildLink[] {
  const links = knowledge.childLinks.get(personId) ?? [];
  return strongestChildLink(
    includeStep ? links : links.filter((link) => isBloodChild(link)),
  ).sort((a, b) => {
    const aDate = a.person.birth_date ?? '';
    const bDate = b.person.birth_date ?? '';
    if (aDate && bDate && aDate !== bDate) return aDate.localeCompare(bDate);
    if (aDate && !bDate) return -1;
    if (!aDate && bDate) return 1;
    return a.person.display_name.localeCompare(b.person.display_name);
  });
}

export function spousesOf(
  knowledge: FamilyKnowledge,
  personId: string,
): SpouseLink[] {
  const links = knowledge.spouseLinks.get(personId) ?? [];
  const byPerson = new Map<string, SpouseLink>();
  for (const link of links) {
    if (!byPerson.has(link.person.id)) byPerson.set(link.person.id, link);
  }
  return [...byPerson.values()].sort((a, b) =>
    a.person.display_name.localeCompare(b.person.display_name),
  );
}

export function siblingsOf(
  knowledge: FamilyKnowledge,
  personId: string,
): SiblingInfo[] {
  const subject = knowledge.peopleById.get(personId);
  if (!subject) return [];
  const subjectParents = parentsOf(knowledge, personId, false);
  const subjectParentIds = new Set(subjectParents.map((link) => link.person.id));
  const found = new Map<string, SiblingInfo>();

  for (const parentLink of subjectParents) {
    for (const childLink of childrenOf(knowledge, parentLink.person.id, false)) {
      const candidate = childLink.person;
      if (candidate.id === personId) continue;

      const candidateParents = parentsOf(knowledge, candidate.id, false);
      const candidateParentIds = new Set(candidateParents.map((link) => link.person.id));
      const sharedParentIds = [...subjectParentIds].filter((id) =>
        candidateParentIds.has(id),
      );
      if (sharedParentIds.length === 0) continue;

      const complete =
        sharedParentIds.length >= 2 ||
        (subjectParents.length <= 1 && candidateParents.length <= 1 && sharedParentIds.length === 1);
      const kind: SiblingInfo['kind'] =
        sharedParentIds.length >= 2
          ? 'full'
          : subjectParents.length >= 2 && candidateParents.length >= 2
            ? 'half'
            : 'sibling';

      const existing = found.get(candidate.id);
      if (existing && existing.sharedParentIds.length >= sharedParentIds.length) continue;

      found.set(candidate.id, {
        person: candidate,
        sharedParentIds,
        sharedParentNames: sharedParentIds
          .map((id) => knowledge.peopleById.get(id)?.display_name)
          .filter((name): name is string => Boolean(name)),
        kind,
        complete,
      });
    }
  }

  // Step-siblings: children of a parent's spouse, with no shared parent.
  for (const parentLink of parentsOf(knowledge, personId, true)) {
    for (const spouseLink of spousesOf(knowledge, parentLink.person.id)) {
      for (const childLink of childrenOf(knowledge, spouseLink.person.id, true)) {
        const candidate = childLink.person;
        if (candidate.id === personId || found.has(candidate.id)) continue;
        const candidateParentIds = new Set(
          parentsOf(knowledge, candidate.id, false).map((link) => link.person.id),
        );
        if ([...subjectParentIds].some((id) => candidateParentIds.has(id))) continue;
        found.set(candidate.id, {
          person: candidate,
          sharedParentIds: [],
          sharedParentNames: [],
          kind: 'step',
          complete: false,
        });
      }
    }
  }

  return [...found.values()].sort((a, b) => {
    const order = { full: 0, sibling: 1, half: 2, step: 3 } as const;
    return order[a.kind] - order[b.kind] ||
      a.person.display_name.localeCompare(b.person.display_name);
  });
}

export function ancestorsOf(
  knowledge: FamilyKnowledge,
  personId: string,
  maxDepth = 24,
): AncestorInfo[] {
  const start = knowledge.peopleById.get(personId);
  if (!start) return [];
  const found = new Map<string, AncestorInfo>();
  const queue: Array<{ id: string; depth: number; path: FamilyPerson[] }> = [
    { id: personId, depth: 0, path: [start] },
  ];
  const visited = new Set([personId]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;
    for (const parentLink of parentsOf(knowledge, current.id, false)) {
      if (visited.has(parentLink.person.id)) continue;
      visited.add(parentLink.person.id);
      const depth = current.depth + 1;
      const path = [...current.path, parentLink.person];
      found.set(parentLink.person.id, {
        person: parentLink.person,
        depth,
        path,
      });
      queue.push({ id: parentLink.person.id, depth, path });
    }
  }

  return [...found.values()].sort(
    (a, b) => a.depth - b.depth ||
      a.person.generation_level - b.person.generation_level ||
      a.person.display_name.localeCompare(b.person.display_name),
  );
}

export function descendantsOf(
  knowledge: FamilyKnowledge,
  personId: string,
  maxDepth = 24,
): DescendantInfo[] {
  const start = knowledge.peopleById.get(personId);
  if (!start) return [];
  const found = new Map<string, DescendantInfo>();
  const queue: Array<{ id: string; depth: number; path: FamilyPerson[] }> = [
    { id: personId, depth: 0, path: [start] },
  ];
  const visited = new Set([personId]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;
    for (const childLink of childrenOf(knowledge, current.id, false)) {
      if (visited.has(childLink.person.id)) continue;
      visited.add(childLink.person.id);
      const depth = current.depth + 1;
      const path = [...current.path, childLink.person];
      found.set(childLink.person.id, {
        person: childLink.person,
        depth,
        path,
      });
      queue.push({ id: childLink.person.id, depth, path });
    }
  }

  return [...found.values()].sort(
    (a, b) => a.depth - b.depth ||
      a.person.display_name.localeCompare(b.person.display_name),
  );
}

export function commonAncestorsOf(
  knowledge: FamilyKnowledge,
  sourceId: string,
  targetId: string,
): CommonAncestorInfo[] {
  const source = knowledge.peopleById.get(sourceId);
  const target = knowledge.peopleById.get(targetId);
  if (!source || !target) return [];

  // A person is their own ancestor at depth 0 for the purpose of finding the
  // closest common ancestor. This makes a direct ancestor/descendant pair work
  // (for example, grandfather and grandson share the grandfather).
  const sourceAncestors: AncestorInfo[] = [
    { person: source, depth: 0, path: [source] },
    ...ancestorsOf(knowledge, sourceId, 24),
  ];
  const targetAncestors: AncestorInfo[] = [
    { person: target, depth: 0, path: [target] },
    ...ancestorsOf(knowledge, targetId, 24),
  ];
  const targetMap = new Map(targetAncestors.map((entry) => [entry.person.id, entry]));

  const matches = sourceAncestors
    .filter((entry) => targetMap.has(entry.person.id))
    .map((entry) => {
      const target = targetMap.get(entry.person.id)!;
      return {
        person: entry.person,
        sourceDepth: entry.depth,
        targetDepth: target.depth,
        sourcePath: entry.path,
        targetPath: target.path,
      };
    })
    .sort(
      (a, b) =>
        a.sourceDepth + a.targetDepth - (b.sourceDepth + b.targetDepth) ||
        b.person.generation_level - a.person.generation_level ||
        a.person.display_name.localeCompare(b.person.display_name),
    );

  return matches.slice(0, 12);
}

export function calculateRelationshipSummary(
  knowledge: FamilyKnowledge,
  sourceId: string,
  targetId: string,
): RelationshipSummary | null {
  const source = knowledge.peopleById.get(sourceId);
  const target = knowledge.peopleById.get(targetId);
  if (!source || !target) return null;
  const forward = calculateRelationship(
    source,
    target,
    knowledge.people,
    knowledge.relationships,
  );
  let reverse: CalculatedRelationship | undefined;
  if (sourceId !== targetId) {
    reverse = calculateRelationship(
      target,
      source,
      knowledge.people,
      knowledge.relationships,
    );
  }

  const reverseLabel = reverse?.primaryLabel;
  const directionPair =
    !reverseLabel ||
    reverseLabel === forward.primaryLabel ||
    forward.connectionStatus === 'invalid' ||
    forward.connectionStatus === 'not_found' ||
    forward.primaryLabel === 'Self'
      ? forward.primaryLabel
      : `${reverseLabel} → ${forward.primaryLabel}`;

  return { forward, reverse, directionPair };
}

export function auntsUnclesOf(
  knowledge: FamilyKnowledge,
  personId: string,
): Array<{ person: FamilyPerson; summary: RelationshipSummary }> {
  const candidates = new Map<string, FamilyPerson>();
  for (const parent of parentsOf(knowledge, personId, true)) {
    for (const sibling of siblingsOf(knowledge, parent.person.id)) {
      if (sibling.person.id === personId) continue;
      candidates.set(sibling.person.id, sibling.person);
      for (const spouse of spousesOf(knowledge, sibling.person.id)) {
        if (spouse.person.id !== personId) {
          candidates.set(spouse.person.id, spouse.person);
        }
      }
    }
  }
  const results: Array<{ person: FamilyPerson; summary: RelationshipSummary }> = [];
  for (const person of candidates.values()) {
    const summary = calculateRelationshipSummary(knowledge, personId, person.id);
    if (!summary) continue;
    const label = summary.forward.primaryLabel;
    if (
      summary.forward.relationshipCategory === 'aunt_uncle' ||
      summary.forward.relationshipCategory === 'in_law' ||
      label.includes('Aunt') ||
      label.includes('Uncle')
    ) {
      results.push({ person, summary });
    }
  }
  return results.sort((a, b) => a.person.display_name.localeCompare(b.person.display_name));
}

export function niecesNephewsOf(
  knowledge: FamilyKnowledge,
  personId: string,
): Array<{ person: FamilyPerson; summary: RelationshipSummary }> {
  const candidates = new Map<string, FamilyPerson>();
  for (const sibling of siblingsOf(knowledge, personId)) {
    for (const child of childrenOf(knowledge, sibling.person.id, true)) {
      if (child.person.id === personId) continue;
      candidates.set(child.person.id, child.person);
    }
  }
  const results: Array<{ person: FamilyPerson; summary: RelationshipSummary }> = [];
  for (const person of candidates.values()) {
    const summary = calculateRelationshipSummary(knowledge, personId, person.id);
    if (
      summary &&
      (summary.forward.relationshipCategory === 'niece_nephew' ||
        summary.forward.primaryLabel.includes('Niece') ||
        summary.forward.primaryLabel.includes('Nephew'))
    ) {
      results.push({ person, summary });
    }
  }
  return results.sort((a, b) => a.person.display_name.localeCompare(b.person.display_name));
}

export function cousinsOf(
  knowledge: FamilyKnowledge,
  personId: string,
): Array<{ person: FamilyPerson; summary: RelationshipSummary }> {
  const candidates = new Map<string, FamilyPerson>();
  for (const ancestor of ancestorsOf(knowledge, personId, 24)) {
    if (ancestor.depth < 2) continue;
    for (const descendant of descendantsOf(knowledge, ancestor.person.id, 24)) {
      if (descendant.person.id === personId) continue;
      if (ancestor.path.some((person) => person.id === descendant.person.id)) continue;
      candidates.set(descendant.person.id, descendant.person);
    }
  }

  const results: Array<{ person: FamilyPerson; summary: RelationshipSummary }> = [];
  for (const person of candidates.values()) {
    const summary = calculateRelationshipSummary(knowledge, personId, person.id);
    if (!summary) continue;
    const category = summary.forward.relationshipCategory;
    const label = summary.forward.primaryLabel;
    if (
      category === 'first_cousin' ||
      category === 'first_cousin_once_removed' ||
      category === 'second_cousin' ||
      category === 'cousin' ||
      label.includes('Cousin')
    ) {
      results.push({ person, summary });
    }
  }
  return results.sort((a, b) => {
    const categoryOrder = (value: string) =>
      value === 'first_cousin' ? 0 : value === 'second_cousin' ? 1 : 2;
    return (
      categoryOrder(a.summary.forward.relationshipCategory) -
        categoryOrder(b.summary.forward.relationshipCategory) ||
      a.person.display_name.localeCompare(b.person.display_name)
    );
  });
}

export function memoriesFor(knowledge: FamilyKnowledge, personId: string): Memory[] {
  return knowledge.memories
    .filter((memory) => memory.tagged_person_ids.includes(personId))
    .sort((a, b) => (b.memory_date ?? '').localeCompare(a.memory_date ?? ''));
}

export function eventsFor(knowledge: FamilyKnowledge, personId: string): FamilyEvent[] {
  return knowledge.events
    .filter((event) => event.associated_person_ids.includes(personId))
    .sort((a, b) => b.event_date.localeCompare(a.event_date));
}

export function generationPeople(
  knowledge: FamilyKnowledge,
  generation: number,
): FamilyPerson[] {
  return knowledge.people
    .filter((person) => person.generation_level === generation)
    .sort((a, b) => {
      const aDate = a.birth_date ?? '';
      const bDate = b.birth_date ?? '';
      if (aDate && bDate && aDate !== bDate) return aDate.localeCompare(bDate);
      if (aDate && !bDate) return -1;
      if (!aDate && bDate) return 1;
      return a.display_name.localeCompare(b.display_name);
    });
}

export function allGenerations(knowledge: FamilyKnowledge): number[] {
  return [...new Set(knowledge.people.map((person) => person.generation_level))].sort(
    (a, b) => a - b,
  );
}

export function searchPeople(
  knowledge: FamilyKnowledge,
  query: string,
  limit = 8,
): FamilyPerson[] {
  const normalized = normalizeName(query);
  if (!normalized) return [];
  const tokens = normalized.split(' ').filter((token) => token.length >= 2);
  const scored = new Map<string, { person: FamilyPerson; score: number }>();

  for (const person of knowledge.people) {
    const names = [person.display_name, person.full_name]
      .map(normalizeName)
      .filter(Boolean);
    let score = 0;
    for (const name of names) {
      if (name === normalized) score = Math.max(score, 100);
      else if (name.startsWith(normalized)) score = Math.max(score, 82);
      else if (name.includes(normalized)) score = Math.max(score, 68);
      else if (tokens.length > 0 && tokens.every((token) => name.includes(token))) {
        score = Math.max(score, 52);
      } else {
        const nameWords = name.split(' ');
        let fuzzy = 0;
        for (const token of tokens) {
          if (token.length < 4) continue;
          for (const word of nameWords) {
            if (word.length < 4) continue;
            const distance = editDistance(token, word);
            if (distance <= (word.length >= 8 ? 2 : 1)) fuzzy += 1;
          }
        }
        if (fuzzy > 0) score = Math.max(score, 20 + fuzzy);
      }
    }
    if (score > 0) scored.set(person.id, { person, score });
  }

  return [...scored.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.person.generation_level - b.person.generation_level ||
        a.person.display_name.localeCompare(b.person.display_name),
    )
    .slice(0, limit)
    .map((entry) => entry.person);
}

export function peopleWithNoLinks(knowledge: FamilyKnowledge): FamilyPerson[] {
  return knowledge.people.filter(
    (person) => (knowledge.adjacency.get(person.id)?.size ?? 0) === 0,
  );
}

export function relationshipStatusLabel(
  status: RelationshipConnectionStatus,
): string {
  if (status === 'verified') return 'Verified from family records';
  if (status === 'incomplete') return 'Incomplete family records';
  if (status === 'not_found') return 'No verified connection';
  return 'Invalid selection';
}
