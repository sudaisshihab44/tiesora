import type {
  CalculatedRelationship,
  Family,
  FamilyEvent,
  FamilyPerson,
  Memory,
  Relationship,
  RelationshipConnectionStatus,
} from '../types';
import { findConfiguredHomePerson } from './focusTree';
import {
  auntsUnclesOf,
  buildFamilyKnowledge,
  calculateRelationshipSummary,
  childrenOf,
  commonAncestorsOf,
  cousinsOf,
  descendantsOf,
  eventsFor,
  generationPeople,
  ancestorsOf,
  memoriesFor,
  nameTokens,
  NAME_STOPWORDS,
  niecesNephewsOf,
  normalizeName,
  parentsOf,
  peopleWithNoLinks,
  relationshipStatusLabel,
  searchPeople,
  siblingsOf,
  spousesOf,
  type AncestorInfo,
  type CommonAncestorInfo,
  type FamilyKnowledge,
  type RelationshipSummary,
  type SiblingInfo,
} from './familyKnowledge';

export type AssistantStatus =
  | 'verified'
  | 'calculated'
  | 'incomplete'
  | 'not_found'
  | 'invalid'
  | 'clarification'
  | 'info'
  | 'error';

export type AssistantIntent =
  | 'relationship'
  | 'common_ancestors'
  | 'parents'
  | 'children'
  | 'siblings'
  | 'spouses'
  | 'grandparents'
  | 'grandchildren'
  | 'ancestors'
  | 'descendants'
  | 'aunts_uncles'
  | 'nieces_nephews'
  | 'cousins'
  | 'profile'
  | 'branch'
  | 'generation'
  | 'oldest'
  | 'memories'
  | 'events'
  | 'search'
  | 'family_overview'
  | 'help';

export type AssistantSelectionRole = 'a' | 'b' | 'subject';

export interface AssistantSelection {
  personId: string;
  role: AssistantSelectionRole;
}

export interface AssistantConversationContext {
  lastPersonId?: string;
  lastPersonIds?: string[];
  lastListLabel?: string;
  lastPair?: { aId: string; bId: string };
  lastIntent?: AssistantIntent;
  lastQuestion?: string;
  pendingQuestion?: string;
  pendingRole?: AssistantSelectionRole;
  pendingSelections?: AssistantSelection[];
}

export interface AssistantAction {
  type: 'view_person' | 'explore_relationship' | 'open_tree' | 'view_memories' | 'view_events';
  label: string;
  personId?: string;
  personBId?: string;
  personIds?: string[];
}

export interface AssistantOption {
  label: string;
  description?: string;
  personId: string;
  role: AssistantSelectionRole;
}

export interface AssistantRelationshipCard {
  aId: string;
  bId: string;
  aName: string;
  bName: string;
  directionPair: string;
  status: RelationshipConnectionStatus;
  statusLabel: string;
  pathIds: string[];
  pathNames: string[];
  pathEdgeDescriptions: string[];
  commonAncestorIds: string[];
  commonAncestorNames: string[];
  generationDistance: string;
  summary: string;
}

export interface AssistantAnswer {
  text: string;
  status: AssistantStatus;
  statusLabel: string;
  citedPeople: FamilyPerson[];
  relationship?: AssistantRelationshipCard;
  actions: AssistantAction[];
  suggestions: string[];
  options?: AssistantOption[];
  context: AssistantConversationContext;
  aiAvailable?: boolean;
  aiNote?: string;
}

export interface FamilyAssistantRecords {
  family: Family;
  people: FamilyPerson[];
  relationships: Relationship[];
  memories: Memory[];
  events: FamilyEvent[];
  viewerName?: string;
}

interface IntentInfo {
  intent: AssistantIntent;
  gender?: 'male' | 'female';
  generation?: number;
  wantsCount?: boolean;
  oldestKind?: 'oldest' | 'youngest';
  listKind?: AssistantIntent;
}

interface Mention {
  text: string;
  people: FamilyPerson[];
  start: number;
  end: number;
  resolved?: FamilyPerson;
}

interface MentionScan {
  mentions: Mention[];
  normalizedQuestion: string;
}

interface RelationshipPair {
  a: FamilyPerson;
  b: FamilyPerson;
}

interface ListItem {
  person: FamilyPerson;
  label: string;
  detail?: string;
  incomplete?: boolean;
}

const GENERATION_WORDS: Record<string, number> = {
  one: 1,
  first: 1,
  two: 2,
  second: 2,
  three: 3,
  third: 3,
  four: 4,
  fourth: 4,
  five: 5,
  fifth: 5,
  six: 6,
  sixth: 6,
  seven: 7,
  seventh: 7,
  eight: 8,
  eighth: 8,
  nine: 9,
  ninth: 9,
  ten: 10,
  tenth: 10,
};

const STATUS_LABELS: Record<AssistantStatus, string> = {
  verified: 'Verified from family records',
  calculated: 'Calculated from family records',
  incomplete: 'Incomplete family records',
  not_found: 'No verified connection',
  invalid: 'Invalid selection',
  clarification: 'Needs clarification',
  info: 'Family records overview',
  error: 'Unable to answer',
};

function normalizeQuestion(value: string): string {
  return value
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function uniquePeople(people: FamilyPerson[]): FamilyPerson[] {
  const seen = new Set<string>();
  const result: FamilyPerson[] = [];
  for (const person of people) {
    if (!person || seen.has(person.id)) continue;
    seen.add(person.id);
    result.push(person);
  }
  return result;
}

function genderWord(person: FamilyPerson, male: string, female: string, neutral: string): string {
  if (person.gender === 'male') return male;
  if (person.gender === 'female') return female;
  return neutral;
}

function generationLabel(person: FamilyPerson): string {
  return `Generation ${person.generation_level}`;
}

function formatPerson(person: FamilyPerson, includeGeneration = true): string {
  return includeGeneration
    ? `**${person.display_name}** · ${generationLabel(person)}`
    : `**${person.display_name}**`;
}

function birthYear(value?: string): string | undefined {
  if (!value) return undefined;
  const match = value.match(/^(\d{4})/);
  return match?.[1];
}

function formatYearRange(person: FamilyPerson): string | undefined {
  const born = birthYear(person.birth_date);
  const died = birthYear(person.death_date);
  if (!born && !died) return undefined;
  if (born && died) return `${born}–${died}`;
  if (born) return `born ${born}`;
  return `died ${died}`;
}

function formatDate(value?: string): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function joinNames(people: FamilyPerson[], limit = 20): string {
  const names = people.slice(0, limit).map((person) => person.display_name);
  if (people.length > limit) {
    names.push(`and ${people.length - limit} more`);
  }
  if (names.length <= 1) return names.join('');
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

function formatGenerationRange(generations: number[]): string {
  if (generations.length === 0) return 'unknown';
  if (generations.length <= 2) return generations.join(' and ');
  const ranges: string[] = [];
  let start = generations[0];
  let previous = generations[0];
  for (const generation of generations.slice(1)) {
    if (generation === previous + 1) {
      previous = generation;
      continue;
    }
    ranges.push(start === previous ? `${start}` : `${start}–${previous}`);
    start = generation;
    previous = generation;
  }
  ranges.push(start === previous ? `${start}` : `${start}–${previous}`);
  return ranges.join(', ');
}

function singularKinshipLabel(
  intent: AssistantIntent,
  gender?: 'male' | 'female',
): string {
  if (intent === 'parents') {
    if (gender === 'male') return 'father';
    if (gender === 'female') return 'mother';
    return 'parent';
  }
  if (intent === 'children') {
    if (gender === 'male') return 'son';
    if (gender === 'female') return 'daughter';
    return 'child';
  }
  if (intent === 'siblings') {
    if (gender === 'male') return 'brother';
    if (gender === 'female') return 'sister';
    return 'sibling';
  }
  if (intent === 'spouses') {
    if (gender === 'male') return 'husband';
    if (gender === 'female') return 'wife';
    return 'spouse or partner';
  }
  if (intent === 'grandparents') {
    if (gender === 'male') return 'grandfather';
    if (gender === 'female') return 'grandmother';
    return 'grandparent';
  }
  if (intent === 'grandchildren') {
    if (gender === 'male') return 'grandson';
    if (gender === 'female') return 'granddaughter';
    return 'grandchild';
  }
  if (intent === 'aunts_uncles') {
    if (gender === 'male') return 'uncle';
    if (gender === 'female') return 'aunt';
    return 'aunt or uncle';
  }
  if (intent === 'nieces_nephews') {
    if (gender === 'male') return 'nephew';
    if (gender === 'female') return 'niece';
    return 'niece or nephew';
  }
  if (intent === 'cousins') return 'cousin';
  if (intent === 'ancestors') return 'ancestor';
  if (intent === 'descendants') return 'descendant';
  return 'relative';
}

function recordedCountLabel(
  count: number,
  intent: AssistantIntent,
  gender?: 'male' | 'female',
): string {
  if (count === 1) return singularKinshipLabel(intent, gender);
  if (intent === 'children') {
    if (gender === 'male') return 'sons';
    if (gender === 'female') return 'daughters';
    return 'children';
  }
  if (intent === 'spouses') return 'spouses';
  if (intent === 'parents') return 'parents';
  if (intent === 'siblings') {
    if (gender === 'male') return 'brothers';
    if (gender === 'female') return 'sisters';
    return 'siblings';
  }
  if (intent === 'grandparents') return 'grandparents';
  if (intent === 'grandchildren') {
    if (gender === 'male') return 'grandsons';
    if (gender === 'female') return 'granddaughters';
    return 'grandchildren';
  }
  if (intent === 'aunts_uncles') {
    if (gender === 'male') return 'uncles';
    if (gender === 'female') return 'aunts';
    return 'aunts and uncles';
  }
  if (intent === 'nieces_nephews') {
    if (gender === 'male') return 'nephews';
    if (gender === 'female') return 'nieces';
    return 'nieces and nephews';
  }
  return `${singularKinshipLabel(intent, gender)}s`;
}

function relationshipStatusForResult(result: CalculatedRelationship): AssistantStatus {
  if (result.connectionStatus === 'verified') return 'verified';
  if (result.connectionStatus === 'incomplete') return 'incomplete';
  if (result.connectionStatus === 'not_found') return 'not_found';
  return 'invalid';
}

function formatGenerationDistance(result: CalculatedRelationship): string {
  const distance = result.generationDistance;
  if (!distance) {
    if (result.relationshipCategory === 'parent') return 'One generation above';
    if (result.relationshipCategory === 'child') return 'One generation below';
    if (result.relationshipCategory === 'spouse') return 'Same generation by marriage';
    if (result.relationshipCategory === 'in_law') return 'By marriage';
    if (result.relationshipCategory === 'step') return 'Step relationship';
    return 'Not available from the recorded links';
  }
  if (distance.sourceToCommonAncestor === 0) {
    return `${distance.targetToCommonAncestor} generation${
      distance.targetToCommonAncestor === 1 ? '' : 's'
    } below`;
  }
  if (distance.targetToCommonAncestor === 0) {
    return `${distance.sourceToCommonAncestor} generation${
      distance.sourceToCommonAncestor === 1 ? '' : 's'
    } above`;
  }
  if (distance.generationOffset === 0) {
    return `Same generation · ${distance.sourceToCommonAncestor} generation${
      distance.sourceToCommonAncestor === 1 ? '' : 's'
    } from the common ancestor`;
  }
  return `${distance.generationOffset} generation${
    distance.generationOffset === 1 ? '' : 's'
  } apart · ${distance.sourceToCommonAncestor} up / ${distance.targetToCommonAncestor} down`;
}

function buildRelationshipCard(
  summary: RelationshipSummary,
): AssistantRelationshipCard {
  const result = summary.forward;
  return {
    aId: result.sourcePerson.id,
    bId: result.targetPerson.id,
    aName: result.sourcePerson.display_name,
    bName: result.targetPerson.display_name,
    directionPair: summary.directionPair,
    status: result.connectionStatus,
    statusLabel: relationshipStatusLabel(result.connectionStatus),
    pathIds: result.pathNodes.map((person) => person.id),
    pathNames: result.pathNodes.map((person) => person.display_name),
    pathEdgeDescriptions: result.pathEdgeDescriptions,
    commonAncestorIds: result.sharedAncestors.map((person) => person.id),
    commonAncestorNames: result.sharedAncestors.map((person) => person.display_name),
    generationDistance: formatGenerationDistance(result),
    summary: result.pathDescription,
  };
}

function detectGenderFilter(text: string): 'male' | 'female' | undefined {
  if (
    /\b(father|dad|papa|grandfather|grandpa|grandad|son|brother|husband|uncle|nephew|boy|male)\b/.test(
      text,
    )
  ) {
    return 'male';
  }
  if (
    /\b(mother|mom|mum|mama|grandmother|grandma|granny|daughter|sister|wife|aunt|niece|girl|female)\b/.test(
      text,
    )
  ) {
    return 'female';
  }
  return undefined;
}

function parseGeneration(text: string): number | undefined {
  const match = text.match(
    /\b(?:generation|gen)\s*(?:number\s*)?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/,
  );
  if (!match) return undefined;
  const raw = match[1];
  if (/^\d+$/.test(raw)) return Number(raw);
  return GENERATION_WORDS[raw];
}

export function detectIntent(query: string): IntentInfo {
  const text = normalizeQuestion(query);

  if (
    /\b(common ancestors?|shared ancestors?|share[sd]? (?:an? )?ancestor|closest common)\b/.test(
      text,
    )
  ) {
    return { intent: 'common_ancestors' };
  }

  if (
    /\b(related|relation|relationship|connection|connect|kinship|lineage connection)\b/.test(
      text,
    ) ||
    (/\bbetween\b/.test(text) && /\band\b/.test(text)) ||
    (/\bwhat is\b/.test(text) && /\bto\b/.test(text) && /\?$/.test(text))
  ) {
    return { intent: 'relationship' };
  }

  const oldestKind = /\b(youngest|latest born)\b/.test(text)
    ? 'youngest'
    : /\b(oldest|eldest|earliest born|first born)\b/.test(text)
      ? 'oldest'
      : undefined;

  if (oldestKind) {
    const listKind = /\b(child|children|kid|kids|son|daughter)\b/.test(text)
      ? 'children'
      : /\b(sibling|brother|sister)\b/.test(text)
        ? 'siblings'
        : undefined;
    return {
      intent: 'oldest',
      oldestKind,
      listKind,
      gender: detectGenderFilter(text),
    };
  }

  if (
    /\b(?:share|shares|shared|same)\b.*\bparents?\b/.test(text) ||
    /\bshared parents?\b/.test(text)
  ) {
    return { intent: 'siblings', wantsCount: /\bhow many\b/.test(text) };
  }

  const generation = parseGeneration(text);
  if (generation !== undefined && /\b(show|list|who|which|members?|people|recorded|in)\b/.test(text)) {
    return { intent: 'generation', generation };
  }

  if (/\b(common ancestors?|shared ancestors?)\b/.test(text)) {
    return { intent: 'common_ancestors' };
  }

  if (/\b(grandparents?|grandfather|grandmother|grandpa|grandma|grandad|granny)\b/.test(text)) {
    return {
      intent: 'grandparents',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(grandchildren?|grandchild|grandson|granddaughter|grandkids?)\b/.test(text)) {
    return {
      intent: 'grandchildren',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(parents?|father|mother|mom|mum|dad|papa|mama)\b/.test(text)) {
    return {
      intent: 'parents',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(children|child|kids?|son|daughter|offspring)\b/.test(text)) {
    return {
      intent: 'children',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(siblings?|brothers?|sisters?)\b/.test(text)) {
    return {
      intent: 'siblings',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(spouses?|wife|wives|husband|partner|married|marriage)\b/.test(text)) {
    return {
      intent: 'spouses',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(aunts?|uncles?)\b/.test(text)) {
    return {
      intent: 'aunts_uncles',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(nieces?|nephews?)\b/.test(text)) {
    return {
      intent: 'nieces_nephews',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(cousins?)\b/.test(text)) {
    return {
      intent: 'cousins',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(ancestors?|forebears?|forefathers?|foremothers?|ancestry|lineage|bloodline|progenitors?)\b/.test(text)) {
    return {
      intent: 'ancestors',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(descendants?|progeny)\b/.test(text)) {
    return {
      intent: 'descendants',
      gender: detectGenderFilter(text),
      wantsCount: /\bhow many\b/.test(text),
    };
  }

  if (/\b(branch|paternal|maternal)\b/.test(text)) {
    return { intent: 'branch' };
  }

  if (/\b(memories|memory|photos?|photographs?|archives?)\b/.test(text)) {
    return { intent: 'memories' };
  }

  if (/\b(events?|anniversar(?:y|ies)|birthdays?|memorials?|reunions?)\b/.test(text)) {
    return { intent: 'events' };
  }

  if (
    /\b(family history|family tree|family overview|overview|how many people|how many members|how many generations|total members|branches|surname|family name|summarize the family|summarise the family)\b/.test(
      text,
    )
  ) {
    return { intent: 'family_overview' };
  }

  if (/\b(which generation|what generation|which gen|what gen)\b/.test(text)) {
    return { intent: 'profile' };
  }

  if (/\b(tell me about|summari[sz]e|profile|biography|bio|history of|about)\b/.test(text)) {
    return { intent: 'profile' };
  }

  if (/\b(who is|who was|describe|details?)\b/.test(text)) {
    return { intent: 'profile' };
  }

  if (/\b(find|search|look up|locate|do we have|is there a record)\b/.test(text)) {
    return { intent: 'search' };
  }

  return { intent: 'help' };
}

function isCapitalizedToken(original: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\s)${escaped[0]?.toUpperCase()}${escaped.slice(1)}\\b`).test(
    original,
  );
}

function isFirstPersonReference(text: string): boolean {
  if (/\b(my|mine)\b/.test(text)) return true;
  if (/\b(i|am i)\b/.test(text)) return true;
  if (/\bme\b/.test(text) && !/\b(tell|show|give|help|let|ask|find)\s+me\b/.test(text)) {
    return true;
  }
  return false;
}

function hasUnresolvedNameLikePhrase(question: string): boolean {
  const words = question.split(/\s+/).filter(Boolean);
  const capitalized = words.slice(1).filter((word) =>
    /^[A-Z][A-Za-z'’-]+$/.test(word.replace(/[.,!?;:]$/, '')),
  );
  if (capitalized.length === 0) return false;
  const ignored = new Set([
    'Generation',
    'Generations',
    'Gen',
    'Family',
    'Tree',
    'Interactive',
    'Member',
    'Members',
    'Person',
    'People',
    'Relative',
    'Relatives',
  ]);
  if (capitalized.length >= 2) return true;
  return !ignored.has(capitalized[0]);
}

function findExactMentions(
  question: string,
  knowledge: FamilyKnowledge,
): Mention[] {
  const normalized = ` ${normalizeName(question)} `;
  const occupied: Array<{ start: number; end: number }> = [];
  const mentions: Mention[] = [];

  for (const row of knowledge.nameRows) {
    const name = row.name;
    if (!name || name.length < 2) continue;
    let from = 0;
    let index = normalized.indexOf(` ${name} `, from);
    while (index >= 0) {
      const start = index;
      const end = start + name.length;
      const overlaps = occupied.some(
        (range) => start < range.end && end > range.start,
      );
      if (!overlaps) {
        occupied.push({ start, end });
        mentions.push({
          text: row.people[0]?.display_name ?? name,
          people: row.people,
          start,
          end,
        });
        break;
      }
      from = index + name.length;
      index = normalized.indexOf(` ${name} `, from);
    }
  }

  return mentions.sort((a, b) => a.start - b.start);
}

function findTokenMentions(
  question: string,
  knowledge: FamilyKnowledge,
): Mention[] {
  const normalized = normalizeName(question);
  const words = normalized.split(' ').filter(Boolean);
  const originalWords = question.split(/\s+/);
  const mentions: Mention[] = [];
  const claimed = new Set<string>();

  for (let index = 0; index < words.length; index += 1) {
    const token = words[index];
    if (token.length < 4 || token.length > 24) continue;
    const people = knowledge.nameTokens.get(token);
    if (!people || people.length === 0 || people.length > 5) continue;
    const capitalized = isCapitalizedToken(question, originalWords[index] ?? token);
    if (people.length > 1 && !capitalized) continue;
    const filtered = people.filter((person) => !claimed.has(person.id));
    if (filtered.length === 0) continue;
    filtered.forEach((person) => claimed.add(person.id));
    const start = normalized.indexOf(token);
    mentions.push({
      text: filtered[0]?.display_name ?? token,
      people: filtered,
      start: start >= 0 ? start : 0,
      end: start >= 0 ? start + token.length : 0,
    });
  }

  return mentions;
}

function findFuzzyMentions(
  question: string,
  knowledge: FamilyKnowledge,
): Mention[] {
  const words = nameTokens(question).filter(
    (word) =>
      word.length >= 5 &&
      word.length <= 24 &&
      !NAME_STOPWORDS.has(word),
  );
  if (words.length === 0) return [];

  const result = new Map<string, { people: FamilyPerson[]; word: string; score: number }>();

  for (const word of words) {
    let bestDistance = 99;
    let bestPeople: FamilyPerson[] = [];
    let bestName = '';
    for (const [name, people] of knowledge.exactNames.entries()) {
      if (name.length < 5 || Math.abs(name.length - word.length) > 3) continue;
      if (name[0] !== word[0]) continue;
      const distance = Math.min(
        ...name.split(' ').map((part) => {
          if (part.length < 4) return 99;
          let value = 0;
          const a = word;
          const b = part;
          const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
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
            previous.splice(0, previous.length, ...current);
          }
          value = previous[b.length];
          return value;
        }),
      );
      const allowed = word.length >= 8 ? 2 : 1;
      if (distance <= allowed && distance < bestDistance) {
        bestDistance = distance;
        bestPeople = people;
        bestName = name;
      }
    }
    if (bestPeople.length > 0 && bestDistance <= (word.length >= 8 ? 2 : 1)) {
      result.set(bestName, { people: bestPeople, word, score: bestDistance });
    }
  }

  return [...result.entries()].map(([name, entry]) => {
    const normalizedQuestion = normalizeName(question);
    const start = normalizedQuestion.indexOf(entry.word);
    return {
      text: entry.people[0]?.display_name ?? entry.word,
      people: entry.people,
      start: start >= 0 ? start : 0,
      end: start >= 0 ? start + entry.word.length : 0,
    };
  });
}

function scoreMentionDistinguishers(
  mention: Mention,
  question: string,
  knowledge: FamilyKnowledge,
): FamilyPerson[] {
  if (mention.people.length <= 1) return mention.people;
  const normalized = ` ${normalizeName(question)} `;
  const scored = mention.people.map((person) => {
    let score = 0;
    const related = [
      ...parentsOf(knowledge, person.id, true),
      ...spousesOf(knowledge, person.id),
      ...childrenOf(knowledge, person.id, true),
    ].map((link) => link.person);
    for (const relative of related) {
      if (normalized.includes(` ${normalizeName(relative.display_name)} `)) score += 3;
    }
    if (person.branch && normalized.includes(normalizeName(person.branch))) score += 2;
    const year = birthYear(person.birth_date);
    if (year && normalized.includes(year)) score += 3;
    return { person, score };
  });
  const best = Math.max(...scored.map((entry) => entry.score));
  if (best <= 0) return mention.people;
  return scored.filter((entry) => entry.score === best).map((entry) => entry.person);
}

function findMentions(
  question: string,
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
): MentionScan {
  let mentions = findExactMentions(question, knowledge);
  if (mentions.length === 0) {
    mentions = findTokenMentions(question, knowledge);
  }
  if (mentions.length === 0) {
    mentions = findFuzzyMentions(question, knowledge);
  }

  const byId = new Map<string, Mention>();
  for (const mention of mentions) {
    const filtered = scoreMentionDistinguishers(mention, question, knowledge);
    const next = { ...mention, people: filtered };
    for (const person of filtered) {
      if (!byId.has(person.id)) byId.set(person.id, next);
    }
  }

  const merged = new Map<string, Mention>();
  for (const mention of byId.values()) {
    const key = mention.people.map((person) => person.id).sort().join('|');
    if (!merged.has(key)) merged.set(key, mention);
  }

  return {
    mentions: [...merged.values()].sort((a, b) => a.start - b.start),
    normalizedQuestion: normalizeName(question),
  };
}

function findViewerPerson(
  knowledge: FamilyKnowledge,
  viewerName?: string,
): FamilyPerson | undefined {
  if (!viewerName) return undefined;
  const normalized = normalizeName(viewerName);
  if (!normalized) return undefined;
  const exact = knowledge.exactNames.get(normalized);
  if (exact?.length === 1) return exact[0];

  const viewerTokens = new Set(
    normalized.split(' ').filter((token) => token.length >= 3),
  );
  const scored = knowledge.people
    .map((person) => {
      const tokens = new Set(nameTokens(`${person.display_name} ${person.full_name}`));
      let score = 0;
      for (const token of viewerTokens) {
        if (tokens.has(token)) score += 1;
      }
      return { person, score };
    })
    .filter((entry) => entry.score >= 2)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return undefined;
  if (scored.length === 1) return scored[0].person;
  if (scored[0].score > scored[1].score) return scored[0].person;
  return undefined;
}

function personOptionLabel(
  knowledge: FamilyKnowledge,
  person: FamilyPerson,
): string {
  const pieces = [person.display_name, `Generation ${person.generation_level}`];
  const years = formatYearRange(person);
  if (years) pieces.push(years);
  if (person.branch) pieces.push(person.branch);
  const parents = parentsOf(knowledge, person.id, false);
  if (parents.length > 0) {
    pieces.push(`child of ${parents.map((link) => link.person.display_name).join(' & ')}`);
  } else {
    pieces.push('no parents recorded');
  }
  return pieces.join(' · ');
}

function personOption(
  knowledge: FamilyKnowledge,
  person: FamilyPerson,
  role: AssistantSelectionRole,
): AssistantOption {
  return {
    label: personOptionLabel(knowledge, person),
    description: `Generation ${person.generation_level}${
      person.branch ? ` · ${person.branch}` : ''
    }${person.birth_date ? ` · born ${birthYear(person.birth_date) ?? person.birth_date}` : ''}`,
    personId: person.id,
    role,
  };
}

function buildContext(
  previous: AssistantConversationContext,
  updates: AssistantConversationContext,
  clearPending = true,
): AssistantConversationContext {
  const next: AssistantConversationContext = {
    ...previous,
    ...updates,
  };
  if (clearPending) {
    delete next.pendingQuestion;
    delete next.pendingRole;
    delete next.pendingSelections;
  }
  return next;
}

/** Two recorded names to use in an example question, home person first. */
function exampleNames(knowledge: FamilyKnowledge): [string, string] {
  const first =
    findConfiguredHomePerson(knowledge.people, knowledge.relationships) ??
    knowledge.people[0];
  const second = knowledge.people.find((person) => person.id !== first?.id);
  return [first?.display_name ?? 'this person', second?.display_name ?? 'that person'];
}

function suggestionsFor(
  knowledge: FamilyKnowledge,
  primaryId?: string,
  pair?: { aId: string; bId: string },
): string[] {
  const suggestions: string[] = [];
  const primary =
    (primaryId ? knowledge.peopleById.get(primaryId) : undefined) ??
    findConfiguredHomePerson(knowledge.people, knowledge.relationships) ??
    knowledge.people.find(
      (person) => (knowledge.adjacency.get(person.id)?.size ?? 0) > 0,
    ) ??
    knowledge.people[0];

  const pairCandidate =
    pair ??
    (() => {
      const parentRelationship = knowledge.relationships.find(
        (relationship) => relationship.relationship_type === 'parent',
      );
      if (!parentRelationship) return undefined;
      return {
        aId: parentRelationship.source_person_id,
        bId: parentRelationship.target_person_id,
      };
    })();

  if (pairCandidate) {
    const a = knowledge.peopleById.get(pairCandidate.aId);
    const b = knowledge.peopleById.get(pairCandidate.bId);
    if (a && b && a.id !== b.id) {
      suggestions.push(`How is ${a.display_name} related to ${b.display_name}?`);
    }
  }

  if (primary) {
    suggestions.push(`Tell me about ${primary.display_name}.`);
  }

  const parentWithChildren = knowledge.people.find(
    (person) => childrenOf(knowledge, person.id, false).length >= 2,
  );
  if (parentWithChildren) {
    suggestions.push(`Who are the children of ${parentWithChildren.display_name}?`);
  }

  const personWithSibling = knowledge.people.find(
    (person) => siblingsOf(knowledge, person.id).length > 0,
  );
  if (personWithSibling) {
    const sibling = siblingsOf(knowledge, personWithSibling.id)[0];
    if (sibling) {
      suggestions.push(
        `Find common ancestors of ${personWithSibling.display_name} and ${sibling.person.display_name}.`,
      );
    }
  }

  const personWithCousin = knowledge.people.find(
    (person) => cousinsOf(knowledge, person.id).length > 0,
  );
  if (personWithCousin && suggestions.length < 4) {
    const cousin = cousinsOf(knowledge, personWithCousin.id)[0];
    if (cousin) {
      suggestions.push(
        `How is ${personWithCousin.display_name} related to ${cousin.person.display_name}?`,
      );
    }
  }

  suggestions.push('Summarize the family history.');
  suggestions.push('Who are the oldest recorded members?');

  return [...new Set(suggestions)].slice(0, 5);
}

function cited(
  knowledge: FamilyKnowledge,
  people: FamilyPerson[],
  limit = 14,
): FamilyPerson[] {
  return uniquePeople(people)
    .filter((person) => knowledge.peopleById.has(person.id))
    .slice(0, limit);
}

function answerBase(partial: Partial<AssistantAnswer> & { text: string }): AssistantAnswer {
  const status = partial.status ?? 'info';
  return {
    text: partial.text,
    status,
    statusLabel: partial.statusLabel ?? STATUS_LABELS[status],
    citedPeople: partial.citedPeople ?? [],
    relationship: partial.relationship,
    actions: partial.actions ?? [],
    suggestions: partial.suggestions ?? [],
    options: partial.options,
    context: partial.context ?? {},
    aiAvailable: partial.aiAvailable,
    aiNote: partial.aiNote,
  };
}

export function suggestFamilyQuestions(
  records: FamilyAssistantRecords,
): string[] {
  const knowledge = buildFamilyKnowledge(records);
  return suggestionsFor(knowledge);
}

export function answerFamilyQuestionFromRecords(
  query: string,
  records: FamilyAssistantRecords,
  context: AssistantConversationContext = {},
  selections: AssistantSelection[] = [],
): AssistantAnswer {
  const question = query.trim();
  const knowledge = buildFamilyKnowledge(records);

  if (knowledge.people.length === 0) {
    return answerBase({
      text: `No family members are loaded for **${records.family.name}** yet. Add people and relationships to the family tree, then ask again.`,
      status: 'info',
      suggestions: ['How do I start building the family tree?'],
      context: buildContext(context, {}),
    });
  }

  if (!question) {
    return helpAnswer(knowledge, context, records.viewerName);
  }

  const pendingSelections = [
    ...(context.pendingSelections ?? []),
    ...selections,
  ].filter((selection) => knowledge.peopleById.has(selection.personId));
  const usingPending = pendingSelections.length > 0;
  const effectiveQuestion = usingPending
    ? context.pendingQuestion ?? question
    : question;

  const forced = new Map<AssistantSelectionRole, FamilyPerson>();
  for (const selection of pendingSelections) {
    const person = knowledge.peopleById.get(selection.personId);
    if (person) forced.set(selection.role, person);
  }

  const intentInfo = detectIntent(effectiveQuestion);
  const mentionScan = findMentions(effectiveQuestion, knowledge, context);
  const viewer = findViewerPerson(knowledge, records.viewerName);
  const contextPerson = context.lastPersonId
    ? knowledge.peopleById.get(context.lastPersonId)
    : undefined;

  if (
    intentInfo.intent === 'relationship' ||
    intentInfo.intent === 'common_ancestors'
  ) {
    return relationshipIntentAnswer(
      effectiveQuestion,
      question,
      knowledge,
      intentInfo,
      mentionScan,
      context,
      forced,
      viewer,
      contextPerson,
      pendingSelections,
    );
  }

  if (intentInfo.intent === 'oldest') {
    return oldestAnswer(
      effectiveQuestion,
      question,
      knowledge,
      intentInfo,
      mentionScan,
      context,
      forced,
      viewer,
      contextPerson,
      pendingSelections,
    );
  }

  if (intentInfo.intent === 'generation') {
    return generationAnswer(knowledge, intentInfo, context, question);
  }

  if (intentInfo.intent === 'family_overview') {
    const familyWide =
      mentionScan.mentions.length === 0 ||
      /\b(the family|whole family|entire family|our family|this family)\b/.test(
        normalizeQuestion(effectiveQuestion),
      );
    if (familyWide) {
      return familyOverviewAnswer(knowledge, context, question);
    }
    const profileSubject = resolveSubject(
      effectiveQuestion,
      knowledge,
      mentionScan,
      context,
      forced,
      viewer,
      contextPerson,
      'subject',
      pendingSelections,
    );
    if (profileSubject.kind === 'clarification') return profileSubject.answer;
    if (profileSubject.kind === 'missing') return profileSubject.answer;
    return profileAnswer(
      effectiveQuestion,
      question,
      knowledge,
      profileSubject.person,
      context,
    );
  }

  if (intentInfo.intent === 'siblings' && mentionScan.mentions.length === 0) {
    const text = normalizeQuestion(effectiveQuestion);
    if (/\b(find|show|list|which|who)\b.*\b(share|shares|shared|same)\b.*\bparents?\b/.test(text)) {
      return siblingGroupsAnswer(knowledge, context, question);
    }
  }

  if (intentInfo.intent === 'help') {
    return helpAnswer(knowledge, context, records.viewerName);
  }

  if (intentInfo.intent === 'search') {
    const forcedSubject = forced.get('subject');
    if (forcedSubject) {
      return profileAnswer(
        effectiveQuestion,
        question,
        knowledge,
        forcedSubject,
        context,
      );
    }
    return searchAnswer(effectiveQuestion, knowledge, context);
  }

  if (intentInfo.intent === 'memories') {
    return memoriesAnswer(effectiveQuestion, knowledge, context, forced, viewer, contextPerson);
  }

  if (intentInfo.intent === 'events') {
    return eventsAnswer(effectiveQuestion, knowledge, context, forced, viewer, contextPerson);
  }

  const subjectResult = resolveSubject(
    effectiveQuestion,
    knowledge,
    mentionScan,
    context,
    forced,
    viewer,
    contextPerson,
    'subject',
    pendingSelections,
  );

  if (subjectResult.kind === 'clarification') return subjectResult.answer;
  if (subjectResult.kind === 'missing') return subjectResult.answer;
  const subject = subjectResult.person;

  if (intentInfo.intent === 'profile') {
    return profileAnswer(effectiveQuestion, question, knowledge, subject, context);
  }

  if (intentInfo.intent === 'branch') {
    return branchAnswer(knowledge, subject, context);
  }

  return kinshipAnswer(
    effectiveQuestion,
    question,
    knowledge,
    subject,
    intentInfo,
    context,
  );
}

type SubjectResult =
  | { kind: 'person'; person: FamilyPerson }
  | { kind: 'clarification'; answer: AssistantAnswer }
  | { kind: 'missing'; answer: AssistantAnswer };

function resolveSubject(
  question: string,
  knowledge: FamilyKnowledge,
  scan: MentionScan,
  context: AssistantConversationContext,
  forced: Map<AssistantSelectionRole, FamilyPerson>,
  viewer: FamilyPerson | undefined,
  contextPerson: FamilyPerson | undefined,
  role: AssistantSelectionRole,
  pendingSelections: AssistantSelection[],
): SubjectResult {
  const forcedPerson = forced.get(role);
  if (forcedPerson) return { kind: 'person', person: forcedPerson };

  const first = scan.mentions[0];
  if (first) {
    if (first.people.length === 1) return { kind: 'person', person: first.people[0] };
    const contextMatch = contextPerson
      ? first.people.find((person) => person.id === contextPerson.id)
      : undefined;
    if (contextMatch) return { kind: 'person', person: contextMatch };
    return {
      kind: 'clarification',
      answer: mentionClarification(
        question,
        first,
        role,
        knowledge,
        context,
        pendingSelections,
      ),
    };
  }

  const text = normalizeQuestion(question);
  const firstPerson = isFirstPersonReference(text);
  const pronoun = /\b(he|him|his|she|her|hers|they|them|their|this person|that person)\b/.test(
    text,
  );

  if (firstPerson && viewer) return { kind: 'person', person: viewer };
  if (firstPerson && !viewer) {
    return { kind: 'missing', answer: noViewerAnswer(knowledge, context) };
  }
  if (pronoun && contextPerson) return { kind: 'person', person: contextPerson };
  if (contextPerson && hasUnresolvedNameLikePhrase(question)) {
    return {
      kind: 'missing',
      answer: missingPersonAnswer(question, knowledge, context, role),
    };
  }
  if (contextPerson) return { kind: 'person', person: contextPerson };

  if (context.lastPersonIds && context.lastPersonIds.length === 1) {
    const person = knowledge.peopleById.get(context.lastPersonIds[0]);
    if (person) return { kind: 'person', person };
  }

  return {
    kind: 'missing',
    answer: missingPersonAnswer(question, knowledge, context, role),
  };
}

function mentionClarification(
  question: string,
  mention: Mention,
  role: AssistantSelectionRole,
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
  pendingSelections: AssistantSelection[],
): AssistantAnswer {
  const options = mention.people.slice(0, 6).map((person) =>
    personOption(knowledge, person, role),
  );
  const more = mention.people.length > options.length
    ? ` I found ${mention.people.length} matches, so please add a generation, parent, or spouse to narrow it down.`
    : '';
  return answerBase({
    text: `I found ${mention.people.length} recorded members matching **${mention.text}**. Which one do you mean?${more}`,
    status: 'clarification',
    options,
    suggestions: suggestionsFor(knowledge),
    context: buildContext(
      context,
      {
        pendingQuestion: question,
        pendingRole: role,
        pendingSelections,
        lastIntent: 'profile',
        lastQuestion: question,
      },
      false,
    ),
  });
}

function noViewerAnswer(
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
): AssistantAnswer {
  return answerBase({
    text: `I can't verify which member of **${knowledge.family.name}** represents you, so I won't guess. Please name the person you mean, for example: "Who are ${exampleNames(knowledge)[0]}'s children?"`,
    status: 'clarification',
    suggestions: suggestionsFor(knowledge),
    context,
  });
}

function missingPersonAnswer(
  question: string,
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
  role: AssistantSelectionRole,
): AssistantAnswer {
  const matches = searchPeople(knowledge, question, 6);
  if (matches.length > 0) {
    return answerBase({
      text: `I couldn't identify a single member from that question. Did you mean one of these recorded members?`,
      status: 'clarification',
      options: matches.map((person) => personOption(knowledge, person, role)),
      suggestions: suggestionsFor(knowledge),
      context: buildContext(
        context,
        {
          pendingQuestion: question,
          pendingRole: role,
          lastIntent: 'profile',
          lastQuestion: question,
        },
        false,
      ),
    });
  }

  return answerBase({
    text: `I couldn't match that to a member of **${knowledge.family.name}**. I only answer from recorded family members, so I won't invent a person. Try the full name as it appears in the Interactive Family Tree, or ask a broader question such as "Summarize the family history."`,
    status: 'clarification',
    suggestions: suggestionsFor(knowledge),
    context,
  });
}

function findRelationshipPair(
  question: string,
  knowledge: FamilyKnowledge,
  scan: MentionScan,
  context: AssistantConversationContext,
  forced: Map<AssistantSelectionRole, FamilyPerson>,
  viewer: FamilyPerson | undefined,
  contextPerson: FamilyPerson | undefined,
  pendingSelections: AssistantSelection[],
): { pair?: RelationshipPair; clarification?: AssistantAnswer; missing?: AssistantAnswer } {
  const forcedA = forced.get('a');
  const forcedB = forced.get('b');
  const unused = [...scan.mentions];
  const consume = (person?: FamilyPerson) => {
    if (!person) return;
    const index = unused.findIndex((mention) =>
      mention.people.some((candidate) => candidate.id === person.id),
    );
    if (index >= 0) unused.splice(index, 1);
  };
  consume(forcedA);
  consume(forcedB);

  let a = forcedA;
  let b = forcedB;

  if (!a && !b && unused.length >= 2) {
    const first = unused[0];
    const second = unused[1];
    if (first.people.length === 1 && second.people.length === 1) {
      return { pair: { a: first.people[0], b: second.people[0] } };
    }
    if (first.people.length > 1) {
      return {
        clarification: mentionClarification(
          question,
          first,
          'a',
          knowledge,
          context,
          pendingSelections,
        ),
      };
    }
    if (second.people.length > 1) {
      return {
        clarification: mentionClarification(
          question,
          second,
          'b',
          knowledge,
          context,
          pendingSelections,
        ),
      };
    }
  }

  if (!a && !b && unused.length === 1) {
    const mention = unused[0];
    if (mention.people.length > 1) {
      return {
        clarification: mentionClarification(
          question,
          mention,
          'a',
          knowledge,
          context,
          pendingSelections,
        ),
      };
    }
    const mentioned = mention.people[0];
    const text = normalizeQuestion(question);
    const firstPerson = isFirstPersonReference(text);
    const pronoun = /\b(he|him|his|she|her|hers|they|them|their|this person|that person)\b/.test(
      text,
    );
    const pronounBefore = (() => {
      const match = text.match(
        /\b(he|him|his|she|her|hers|they|them|their|this person|that person|my|me|i|am i)\b/,
      );
      return match && match.index !== undefined
        ? match.index < mention.start
        : false;
    })();

    const contextRelative = contextPerson;
    if ((pronoun || firstPerson) && (contextRelative || viewer)) {
      const relative = firstPerson ? viewer : contextRelative;
      if (relative) {
        if (pronounBefore) return { pair: { a: relative, b: mentioned } };
        return { pair: { a: mentioned, b: relative } };
      }
    }

    if (!firstPerson && !pronoun && contextPerson && contextPerson.id !== mentioned.id) {
      return { pair: { a: mentioned, b: contextPerson } };
    }
  }

  if (!a && !b && unused.length === 0) {
    const text = normalizeQuestion(question);
    const firstPerson = isFirstPersonReference(text);
    const pluralPronoun = /\b(they|them|their)\b/.test(text);
    if (
      context.lastPair &&
      (pluralPronoun || /\bthose two\b|\bboth\b/.test(text))
    ) {
      const pairA = knowledge.peopleById.get(context.lastPair.aId);
      const pairB = knowledge.peopleById.get(context.lastPair.bId);
      if (pairA && pairB) return { pair: { a: pairA, b: pairB } };
    }
    if (firstPerson && viewer && contextPerson && contextPerson.id !== viewer.id) {
      return { pair: { a: viewer, b: contextPerson } };
    }
  }

  if (a && !b) {
    const next = unused.find((mention) => mention.people.length === 1);
    if (next) b = next.people[0];
    else if (unused.length > 0 && unused[0].people.length > 1) {
      return {
        clarification: mentionClarification(
          question,
          unused[0],
          'b',
          knowledge,
          context,
          pendingSelections,
        ),
      };
    } else if (contextPerson && contextPerson.id !== a.id) {
      b = contextPerson;
    } else if (viewer && viewer.id !== a.id && /\b(me|my)\b/.test(normalizeQuestion(question))) {
      b = viewer;
    }
  }

  if (!a && b) {
    const next = unused.find((mention) => mention.people.length === 1);
    if (next) a = next.people[0];
    else if (unused.length > 0 && unused[0].people.length > 1) {
      return {
        clarification: mentionClarification(
          question,
          unused[0],
          'a',
          knowledge,
          context,
          pendingSelections,
        ),
      };
    } else if (contextPerson && contextPerson.id !== b.id) {
      a = contextPerson;
    } else if (viewer && viewer.id !== b.id && /\b(me|my)\b/.test(normalizeQuestion(question))) {
      a = viewer;
    }
  }

  if (a && b && a.id !== b.id) return { pair: { a, b } };
  if (a && b && a.id === b.id) {
    return {
      pair: { a, b },
    };
  }

  return {
    missing: answerBase({
      text: `To calculate a relationship I need two recorded family members. Name both people, for example: "How is ${exampleNames(knowledge)[0]} related to ${exampleNames(knowledge)[1]}?"`,
      status: 'clarification',
      suggestions: suggestionsFor(knowledge),
      context,
    }),
  };
}

function relationshipIntentAnswer(
  effectiveQuestion: string,
  originalQuestion: string,
  knowledge: FamilyKnowledge,
  intentInfo: IntentInfo,
  scan: MentionScan,
  context: AssistantConversationContext,
  forced: Map<AssistantSelectionRole, FamilyPerson>,
  viewer: FamilyPerson | undefined,
  contextPerson: FamilyPerson | undefined,
  pendingSelections: AssistantSelection[],
): AssistantAnswer {
  const resolved = findRelationshipPair(
    effectiveQuestion,
    knowledge,
    scan,
    context,
    forced,
    viewer,
    contextPerson,
    pendingSelections,
  );
  if (resolved.clarification) return resolved.clarification;
  if (resolved.missing) return resolved.missing;
  const pair = resolved.pair!;

  if (intentInfo.intent === 'common_ancestors') {
    return commonAncestorsAnswer(
      originalQuestion,
      knowledge,
      pair.a,
      pair.b,
      context,
    );
  }

  return relationshipAnswer(originalQuestion, knowledge, pair.a, pair.b, context);
}

function relationshipAnswer(
  question: string,
  knowledge: FamilyKnowledge,
  a: FamilyPerson,
  b: FamilyPerson,
  context: AssistantConversationContext,
): AssistantAnswer {
  if (a.id === b.id) {
    const summary = calculateRelationshipSummary(knowledge, a.id, b.id);
    return answerBase({
      text: `## Same person\n\n**${a.display_name}** is the same recorded member, so there is no relationship to calculate.`,
      status: 'verified',
      citedPeople: [a],
      relationship: summary ? buildRelationshipCard(summary) : undefined,
      actions: [
        { type: 'view_person', label: 'View profile', personId: a.id },
        { type: 'open_tree', label: 'View on Family Tree', personId: a.id, personIds: [a.id] },
      ],
      suggestions: suggestionsFor(knowledge, a.id),
      context: buildContext(context, {
        lastPersonId: a.id,
        lastPersonIds: [a.id],
        lastListLabel: undefined,
        lastIntent: 'relationship',
        lastQuestion: question,
      }),
    });
  }

  const summary = calculateRelationshipSummary(knowledge, a.id, b.id);
  if (!summary) {
    return answerBase({
      text: `One or both of those members are not in the loaded family records.`,
      status: 'invalid',
      context,
    });
  }

  const result = summary.forward;
  const status = relationshipStatusForResult(result);
  const noVerifiedConnection =
    result.primaryLabel === 'No Verified Relationship Found' ||
    result.connectionStatus === 'not_found';
  const card = buildRelationshipCard(summary);
  const citedPeople = cited(
    knowledge,
    [
      a,
      b,
      ...result.sharedAncestors,
      ...result.pathNodes,
    ],
    16,
  );

  if (status === 'invalid') {
    return answerBase({
      text: `## Different family records\n\n**${a.display_name}** and **${b.display_name}** do not belong to the same family. I only compare members inside **${knowledge.family.name}**, so I won't mix records from different families.`,
      status,
      citedPeople: [a, b],
      relationship: card,
      suggestions: suggestionsFor(knowledge),
      context,
    });
  }

  if (noVerifiedConnection) {
    const missing = result.missingRecords ?? [];
    const missingText =
      missing.length > 0
        ? missing.map((note) => `- ${note}`).join('\n')
        : '- No parent, child, spouse, or in-law link connects these two members in the recorded data.';
    return answerBase({
      text: `## No verified connection found\n\nI could not establish a relationship between **${a.display_name}** and **${b.display_name}** from the recorded family links.\n\n**What is missing**\n${missingText}\n\n**What this means**\nMissing records are not proof that two people are unrelated. If a parent, spouse, child, or other connecting relative is recorded later, this connection can be recalculated.`,
      status,
      citedPeople,
      relationship: card,
      actions: [
        { type: 'view_person', label: `View ${a.display_name}`, personId: a.id },
        { type: 'view_person', label: `View ${b.display_name}`, personId: b.id },
      ],
      suggestions: suggestionsFor(knowledge),
      context: buildContext(context, {
        lastPersonId: b.id,
        lastPersonIds: [a.id, b.id],
        lastListLabel: undefined,
        lastPair: { aId: a.id, bId: b.id },
        lastIntent: 'relationship',
        lastQuestion: question,
      }),
    });
  }

  const reverseLabel = summary.reverse?.primaryLabel;
  const forwardLabel = result.primaryLabel;
  const directionPair = summary.directionPair;
  const sentence =
    reverseLabel && reverseLabel !== forwardLabel
      ? `**${a.display_name}** is the **${reverseLabel.toLowerCase()}** of **${b.display_name}**. **${b.display_name}** is the **${forwardLabel.toLowerCase()}** of **${a.display_name}**.`
      : `**${a.display_name}** and **${b.display_name}** are **${forwardLabel.toLowerCase()}**.`;

  const path =
    result.pathNodes.length > 0
      ? result.pathNodes.map((person) => person.display_name).join(' → ')
      : 'No connecting path is recorded.';

  const steps = result.pathNodes.slice(0, -1).map((person, index) => {
    const next = result.pathNodes[index + 1];
    const edge = result.pathEdgeDescriptions[index] ?? 'related to';
    if (!next) return '';
    if (edge === 'Related to') {
      return `- **${person.display_name}** → **${next.display_name}** · recorded family connection`;
    }
    return `- **${person.display_name}** → **${next.display_name}** · ${next.display_name} is the ${edge.toLowerCase()} of ${person.display_name}`;
  }).filter(Boolean).join('\n');

  const commonAncestorText =
    result.sharedAncestors.length > 0
      ? `\n\n**Common ancestor${result.sharedAncestors.length === 1 ? '' : 's'}**\n${result.sharedAncestors
          .map((person) => `- **${person.display_name}** · ${generationLabel(person)}`)
          .join('\n')}`
      : '';

  const missingText =
    result.missingRecords && result.missingRecords.length > 0
      ? `\n\n**Record notes**\n${result.missingRecords.map((note) => `- ${note}`).join('\n')}`
      : '';

  const detailText = result.relationshipDetail
    ? `\n\n**Why**\n${result.relationshipDetail}`
    : '';

  return answerBase({
    text: `## Relationship\n\n**${directionPair}**\n\n${sentence}\n\n**Family connection**\n${path}\n\n${steps}${commonAncestorText}${detailText}\n\n**Generation distance**\n${card.generationDistance}${missingText}`,
    status,
    citedPeople,
    relationship: card,
    actions: [
      {
        type: 'explore_relationship',
        label: 'Explore relationship',
        personId: a.id,
        personBId: b.id,
      },
      {
        type: 'open_tree',
        label: 'View on Family Tree',
        personId: a.id,
        personIds: result.pathNodes.map((person) => person.id),
      },
      { type: 'view_person', label: `View ${a.display_name}`, personId: a.id },
    ],
    suggestions: suggestionsFor(knowledge, b.id, { aId: a.id, bId: b.id }),
    context: buildContext(context, {
      lastPersonId: b.id,
      lastPersonIds: [a.id, b.id],
      lastListLabel: undefined,
      lastPair: { aId: a.id, bId: b.id },
      lastIntent: 'relationship',
      lastQuestion: question,
    }),
  });
}

function commonAncestorsAnswer(
  question: string,
  knowledge: FamilyKnowledge,
  a: FamilyPerson,
  b: FamilyPerson,
  context: AssistantConversationContext,
): AssistantAnswer {
  const summary = calculateRelationshipSummary(knowledge, a.id, b.id);
  const common = commonAncestorsOf(knowledge, a.id, b.id);
  const card = summary ? buildRelationshipCard(summary) : undefined;
  const citedPeople = cited(
    knowledge,
    [a, b, ...common.map((entry) => entry.person)],
    16,
  );

  if (common.length === 0) {
    const result = summary?.forward;
    const missing = result?.missingRecords ?? [];
    const missingText =
      missing.length > 0
        ? `\n\n**What is missing**\n${missing.map((note) => `- ${note}`).join('\n')}`
        : '';
    return answerBase({
      text: `## No common ancestor recorded\n\nI could not find a shared recorded ancestor between **${a.display_name}** and **${b.display_name}** in the available family links.${missingText}\n\nThis does not prove they share no ancestor. It means the connecting ancestor records are not in the family database yet.`,
      status: result?.connectionStatus === 'not_found' ? 'not_found' : 'incomplete',
      citedPeople,
      relationship: card,
      actions: summary
        ? [
            {
              type: 'explore_relationship',
              label: 'Explore relationship',
              personId: a.id,
              personBId: b.id,
            },
          ]
        : [],
      suggestions: suggestionsFor(knowledge, b.id, { aId: a.id, bId: b.id }),
      context: buildContext(context, {
        lastPersonId: b.id,
        lastPersonIds: [a.id, b.id],
        lastPair: { aId: a.id, bId: b.id },
        lastIntent: 'common_ancestors',
        lastQuestion: question,
      }),
    });
  }

  const closest = common[0];
  const otherLines = common.slice(0, 6).map((entry) => {
    return `- **${entry.person.display_name}** · ${generationLabel(entry.person)} · ${entry.sourceDepth} step${entry.sourceDepth === 1 ? '' : 's'} from ${a.display_name} and ${entry.targetDepth} from ${b.display_name}`;
  }).join('\n');

  const sourceLine = closest.sourcePath.map((person) => person.display_name).join(' → ');
  const targetLine = closest.targetPath.map((person) => person.display_name).join(' → ');
  const distance = summary ? formatGenerationDistance(summary.forward) : 'Not available';

  return answerBase({
    text: `## Common ancestor${common.length === 1 ? '' : 's'}\n\n**Closest common ancestor:** **${closest.person.display_name}** · ${generationLabel(closest.person)}\n\n**${a.display_name}'s line**\n${sourceLine}\n\n**${b.display_name}'s line**\n${targetLine}\n\n**Generation distance**\n${distance}\n\n**All recorded common ancestors**\n${otherLines}`,
    status: 'verified',
    citedPeople,
    relationship: card,
    actions: summary
      ? [
          {
            type: 'explore_relationship',
            label: 'Explore relationship',
            personId: a.id,
            personBId: b.id,
          },
          {
            type: 'open_tree',
            label: 'View on Family Tree',
            personId: a.id,
            personIds: uniquePeople([
              a,
              b,
              ...common.flatMap((entry) => [...entry.sourcePath, ...entry.targetPath]),
            ]).map((person) => person.id),
          },
        ]
      : [],
    suggestions: suggestionsFor(knowledge, b.id, { aId: a.id, bId: b.id }),
    context: buildContext(context, {
      lastPersonId: b.id,
      lastPersonIds: [a.id, b.id],
      lastPair: { aId: a.id, bId: b.id },
      lastIntent: 'common_ancestors',
      lastQuestion: question,
    }),
  });
}

function profileAnswer(
  effectiveQuestion: string,
  originalQuestion: string,
  knowledge: FamilyKnowledge,
  person: FamilyPerson,
  context: AssistantConversationContext,
): AssistantAnswer {
  const parents = parentsOf(knowledge, person.id, true);
  const spouses = spousesOf(knowledge, person.id);
  const children = childrenOf(knowledge, person.id, true);
  const siblings = siblingsOf(knowledge, person.id);
  const memories = memoriesFor(knowledge, person.id);
  const events = eventsFor(knowledge, person.id);
  const privacy = knowledge.family.privacy_settings;

  const hideDates = privacy.hideLivingDates && person.living_status === 'living';
  const hideBio = privacy.hideLivingBiographies && person.living_status === 'living';
  const years = hideDates ? undefined : formatYearRange(person);
  const birthPlace = !hideDates ? person.birth_place : undefined;
  const deathPlace = !hideDates ? person.death_place : undefined;

  const familyLines: string[] = [];
  if (parents.length > 0) {
    familyLines.push(
      `- **Parents:** ${parents
        .map((link) => `${link.person.display_name} (${parentLabel(link.person, link.type)})`)
        .join(', ')}`,
    );
  }
  if (spouses.length > 0) {
    familyLines.push(
      `- **Spouse${spouses.length === 1 ? '' : 's'}:** ${spouses
        .map((link) => {
          const marriage = birthYear(link.validFrom);
          return `${link.person.display_name}${marriage ? ` (married ${marriage})` : ''}`;
        })
        .join(', ')}`,
    );
  }
  if (children.length > 0) {
    familyLines.push(
      `- **Children:** ${children
        .map((link) => `${link.person.display_name} (${childLabel(link.person, link.type)})`)
        .join(', ')}`,
    );
  }
  if (siblings.length > 0) {
    familyLines.push(
      `- **Siblings:** ${siblings
        .map((sibling) => `${sibling.person.display_name} (${siblingLabel(sibling)})`)
        .join(', ')}`,
    );
  }
  if (familyLines.length === 0) {
    familyLines.push(
      '- No parents, spouses, children, or siblings are recorded for this member. This does not prove they had none; the connecting records are missing.',
    );
  }

  const memoryLines = memories.slice(0, 6).map((memory) => {
    const date = formatDate(memory.memory_date);
    const place = memory.location ? ` · ${memory.location}` : '';
    const description = memory.description ? ` — ${memory.description}` : '';
    return `- **${memory.title}**${date ? ` · ${date}` : ''}${place}${description}`;
  });
  const eventLines = events.slice(0, 6).map((event) => {
    const date = formatDate(event.event_date);
    const place = event.location ? ` · ${event.location}` : '';
    return `- **${event.title}**${date ? ` · ${date}` : ''}${place}`;
  });

  const profileBits = [
    generationLabel(person),
    genderWord(person, 'Male', 'Female', 'Gender not recorded'),
    person.living_status === 'deceased'
      ? 'Deceased'
      : person.living_status === 'living'
        ? 'Living'
        : 'Living status unknown',
  ];
  if (person.branch) profileBits.push(`${person.branch} branch`);
  if (years) profileBits.push(years);

  const details: string[] = [];
  if (years) details.push(`**Lifespan:** ${years}`);
  if (birthPlace) details.push(`**Birthplace:** ${birthPlace}`);
  if (deathPlace) details.push(`**Death place:** ${deathPlace}`);
  if (person.biography && !hideBio) {
    details.push(`**Biography**\n${person.biography}`);
  } else if (person.living_status === 'living' && privacy.hideLivingBiographies) {
    details.push('**Biography:** hidden by this family’s privacy settings.');
  }

  const memorySection =
    memoryLines.length > 0
      ? `\n\n**Memories (${memories.length})**\n${memoryLines.join('\n')}`
      : '\n\n**Memories**\nNo memories are recorded for this member.';
  const eventSection =
    eventLines.length > 0
      ? `\n\n**Events (${events.length})**\n${eventLines.join('\n')}`
      : '\n\n**Events**\nNo events are recorded for this member.';

  const citedPeople = cited(
    knowledge,
    [
      person,
      ...parents.map((link) => link.person),
      ...spouses.map((link) => link.person),
      ...children.map((link) => link.person),
      ...siblings.map((sibling) => sibling.person),
    ],
    14,
  );

  return answerBase({
    text: `## ${person.display_name}\n\n${profileBits.join(' · ')}\n\n${details.join('\n\n')}${
      details.length > 0 ? '\n\n' : ''
    }**Recorded family**\n${familyLines.join('\n')}${memorySection}${eventSection}`,
    status: 'verified',
    citedPeople,
    actions: [
      { type: 'view_person', label: 'View profile', personId: person.id },
      {
        type: 'open_tree',
        label: 'View on Family Tree',
        personId: person.id,
        personIds: [person.id],
      },
    ],
    suggestions: suggestionsFor(knowledge, person.id),
    context: buildContext(context, {
      lastPersonId: person.id,
      lastPersonIds: [person.id],
      lastListLabel: `profile of ${person.display_name}`,
      lastIntent: 'profile',
      lastQuestion: originalQuestion,
    }),
  });
}

function branchAnswer(
  knowledge: FamilyKnowledge,
  person: FamilyPerson,
  context: AssistantConversationContext,
): AssistantAnswer {
  const text = person.branch
    ? `## Family branch\n\n**${person.display_name}** is recorded in the **${person.branch}** branch · ${generationLabel(person)}.`
    : `## Family branch\n\nNo branch label is recorded for **${person.display_name}** · ${generationLabel(person)}. I won't infer a branch from a surname or generation number.`;
  return answerBase({
    text,
    status: person.branch ? 'verified' : 'incomplete',
    citedPeople: [person],
    actions: [
      { type: 'view_person', label: 'View profile', personId: person.id },
      { type: 'open_tree', label: 'View on Family Tree', personId: person.id, personIds: [person.id] },
    ],
    suggestions: suggestionsFor(knowledge, person.id),
    context: buildContext(context, {
      lastPersonId: person.id,
      lastPersonIds: [person.id],
      lastIntent: 'branch',
    }),
  });
}

function parentLabel(
  person: FamilyPerson,
  type: Relationship['relationship_type'],
): string {
  if (type === 'adoptive_parent') {
    return genderWord(person, 'Adoptive Father', 'Adoptive Mother', 'Adoptive Parent');
  }
  if (type === 'step_parent') {
    return genderWord(person, 'Step-Father', 'Step-Mother', 'Step-Parent');
  }
  return genderWord(person, 'Father', 'Mother', 'Parent');
}

function childLabel(
  person: FamilyPerson,
  type: Relationship['relationship_type'],
): string {
  if (type === 'adoptive_parent') {
    return genderWord(person, 'Adoptive Son', 'Adoptive Daughter', 'Adoptive Child');
  }
  if (type === 'step_parent') {
    return genderWord(person, 'Step-Son', 'Step-Daughter', 'Step-Child');
  }
  return genderWord(person, 'Son', 'Daughter', 'Child');
}

function siblingLabel(sibling: SiblingInfo): string {
  if (sibling.kind === 'half') {
    return genderWord(sibling.person, 'Half-Brother', 'Half-Sister', 'Half-Sibling');
  }
  if (sibling.kind === 'step') {
    return genderWord(sibling.person, 'Step-Brother', 'Step-Sister', 'Step-Sibling');
  }
  return genderWord(sibling.person, 'Brother', 'Sister', 'Sibling');
}

function filterByGender(
  people: FamilyPerson[],
  gender?: 'male' | 'female',
): FamilyPerson[] {
  if (!gender) return people;
  return people.filter((person) => person.gender === gender);
}

function listAnswer(
  intent: AssistantIntent,
  knowledge: FamilyKnowledge,
  subject: FamilyPerson,
  items: ListItem[],
  context: AssistantConversationContext,
  question: string,
  wantsCount: boolean,
  gender?: 'male' | 'female',
): AssistantAnswer {
  const filtered = gender
    ? items.filter((item) => item.person.gender === gender)
    : items;
  const label = kinshipLabel(intent, gender);
  const countLabel = recordedCountLabel(filtered.length, intent, gender);
  const displayItems = filtered.slice(0, 24);
  const incomplete = displayItems.some((item) => item.incomplete);

  if (filtered.length === 0) {
    return answerBase({
      text: `## ${label} of ${subject.display_name}\n\nNo ${singularKinshipLabel(intent, gender)} is recorded for **${subject.display_name}** · ${generationLabel(subject)}.\n\nThis means the connecting records are missing, not that none existed.`,
      status: 'incomplete',
      citedPeople: [subject],
      actions: [
        { type: 'view_person', label: `View ${subject.display_name}`, personId: subject.id },
        { type: 'open_tree', label: 'View on Family Tree', personId: subject.id, personIds: [subject.id] },
      ],
      suggestions: suggestionsFor(knowledge, subject.id),
      context: buildContext(context, {
        lastPersonId: subject.id,
        lastPersonIds: [],
        lastListLabel: `${label.toLowerCase()} of ${subject.display_name}`,
        lastIntent: intent,
        lastQuestion: question,
      }),
    });
  }

  const header = `**${subject.display_name}** has **${filtered.length} recorded ${countLabel}** · ${generationLabel(subject)}.`;

  const lines = displayItems.map((item) => {
    const years = formatYearRange(item.person);
    const pieces = [
      `- **${item.person.display_name}** — ${item.label}`,
      `${generationLabel(item.person)}`,
    ];
    if (years) pieces.push(years);
    if (item.detail) pieces.push(item.detail);
    return pieces.join(' · ');
  });

  const more =
    filtered.length > displayItems.length
      ? `\n\nShowing ${displayItems.length} of ${filtered.length} recorded ${countLabel}.`
      : '';

  return answerBase({
    text: `## ${label} of ${subject.display_name}\n\n${header}\n\n${lines.join('\n')}${more}${
      incomplete
        ? '\n\nSome links are marked incomplete or share only one recorded parent. Treat those labels as calculated from incomplete records.'
        : ''
    }`,
    status: incomplete ? 'incomplete' : 'verified',
    citedPeople: cited(
      knowledge,
      [subject, ...displayItems.map((item) => item.person)],
      18,
    ),
    actions: [
      { type: 'view_person', label: `View ${subject.display_name}`, personId: subject.id },
      {
        type: 'open_tree',
        label: 'View on Family Tree',
        personId: subject.id,
        personIds: [subject.id, ...displayItems.map((item) => item.person.id)],
      },
    ],
    suggestions: suggestionsFor(knowledge, subject.id),
    context: buildContext(context, {
      lastPersonId: subject.id,
      lastPersonIds: displayItems.map((item) => item.person.id),
      lastListLabel: `${label.toLowerCase()} of ${subject.display_name}`,
      lastPair: undefined,
      lastIntent: intent,
      lastQuestion: question,
    }),
  });
}

function kinshipLabel(intent: AssistantIntent, gender?: 'male' | 'female'): string {
  if (intent === 'parents') {
    if (gender === 'male') return 'Father';
    if (gender === 'female') return 'Mother';
    return 'Parents';
  }
  if (intent === 'children') {
    if (gender === 'male') return 'Sons';
    if (gender === 'female') return 'Daughters';
    return 'Children';
  }
  if (intent === 'siblings') {
    if (gender === 'male') return 'Brothers';
    if (gender === 'female') return 'Sisters';
    return 'Siblings';
  }
  if (intent === 'spouses') {
    if (gender === 'male') return 'Husband';
    if (gender === 'female') return 'Wife';
    return 'Spouses';
  }
  if (intent === 'grandparents') {
    if (gender === 'male') return 'Grandfather';
    if (gender === 'female') return 'Grandmother';
    return 'Grandparents';
  }
  if (intent === 'grandchildren') {
    if (gender === 'male') return 'Grandsons';
    if (gender === 'female') return 'Granddaughters';
    return 'Grandchildren';
  }
  if (intent === 'aunts_uncles') {
    if (gender === 'male') return 'Uncles';
    if (gender === 'female') return 'Aunts';
    return 'Aunts and uncles';
  }
  if (intent === 'nieces_nephews') {
    if (gender === 'male') return 'Nephews';
    if (gender === 'female') return 'Nieces';
    return 'Nieces and nephews';
  }
  if (intent === 'cousins') return 'Cousins';
  if (intent === 'ancestors') return 'Ancestors';
  if (intent === 'descendants') return 'Descendants';
  return 'Relatives';
}

function kinshipAnswer(
  effectiveQuestion: string,
  originalQuestion: string,
  knowledge: FamilyKnowledge,
  subject: FamilyPerson,
  intentInfo: IntentInfo,
  context: AssistantConversationContext,
): AssistantAnswer {
  const intent = intentInfo.intent;
  const items: ListItem[] = [];

  if (intent === 'parents') {
    for (const link of parentsOf(knowledge, subject.id, true)) {
      items.push({
        person: link.person,
        label: parentLabel(link.person, link.type),
        incomplete: link.status !== 'verified',
      });
    }
  } else if (intent === 'children') {
    for (const link of childrenOf(knowledge, subject.id, true)) {
      items.push({
        person: link.person,
        label: childLabel(link.person, link.type),
        incomplete: link.status !== 'verified',
      });
    }
  } else if (intent === 'siblings') {
    for (const sibling of siblingsOf(knowledge, subject.id)) {
      items.push({
        person: sibling.person,
        label: siblingLabel(sibling),
        detail:
          sibling.kind === 'half' && sibling.sharedParentNames.length > 0
            ? `shared parent: ${sibling.sharedParentNames.join(' & ')}`
            : sibling.kind === 'sibling'
              ? 'one shared parent recorded; other parent missing'
              : sibling.kind === 'step'
                ? 'step-sibling through a parent’s spouse'
                : undefined,
        incomplete: !sibling.complete,
      });
    }
  } else if (intent === 'spouses') {
    for (const link of spousesOf(knowledge, subject.id)) {
      const marriage = birthYear(link.validFrom);
      items.push({
        person: link.person,
        label: genderWord(link.person, 'Husband', 'Wife', 'Spouse / Partner'),
        detail: marriage ? `married ${marriage}` : undefined,
        incomplete: link.status !== 'verified',
      });
    }
  } else if (intent === 'grandparents') {
    for (const ancestor of ancestorsOf(knowledge, subject.id).filter((entry) => entry.depth === 2)) {
      items.push({
        person: ancestor.person,
        label: genderWord(ancestor.person, 'Grandfather', 'Grandmother', 'Grandparent'),
        detail: `through ${ancestor.path[1]?.display_name ?? 'a parent'}`,
      });
    }
  } else if (intent === 'grandchildren') {
    for (const descendant of descendantsOf(knowledge, subject.id).filter((entry) => entry.depth === 2)) {
      items.push({
        person: descendant.person,
        label: genderWord(descendant.person, 'Grandson', 'Granddaughter', 'Grandchild'),
        detail: `through ${descendant.path[1]?.display_name ?? 'a child'}`,
      });
    }
  } else if (intent === 'ancestors') {
    for (const ancestor of ancestorsOf(knowledge, subject.id)) {
      items.push({
        person: ancestor.person,
        label: ancestorTitle(ancestor.depth, ancestor.person),
        detail: ancestor.path.map((person) => person.display_name).join(' → '),
      });
    }
  } else if (intent === 'descendants') {
    for (const descendant of descendantsOf(knowledge, subject.id)) {
      items.push({
        person: descendant.person,
        label: descendantTitle(descendant.depth, descendant.person),
        detail: descendant.path.map((person) => person.display_name).join(' → '),
      });
    }
  } else if (intent === 'aunts_uncles') {
    for (const entry of auntsUnclesOf(knowledge, subject.id)) {
      items.push({
        person: entry.person,
        label: entry.summary.forward.primaryLabel,
        detail: entry.summary.forward.relationshipDetail,
        incomplete: entry.summary.forward.connectionStatus !== 'verified',
      });
    }
  } else if (intent === 'nieces_nephews') {
    for (const entry of niecesNephewsOf(knowledge, subject.id)) {
      items.push({
        person: entry.person,
        label: entry.summary.forward.primaryLabel,
        detail: entry.summary.forward.relationshipDetail,
        incomplete: entry.summary.forward.connectionStatus !== 'verified',
      });
    }
  } else if (intent === 'cousins') {
    for (const entry of cousinsOf(knowledge, subject.id)) {
      items.push({
        person: entry.person,
        label: entry.summary.forward.primaryLabel,
        detail: entry.summary.forward.relationshipDetail,
        incomplete: entry.summary.forward.connectionStatus !== 'verified',
      });
    }
  }

  return listAnswer(
    intent,
    knowledge,
    subject,
    items,
    context,
    originalQuestion,
    Boolean(intentInfo.wantsCount),
    intentInfo.gender,
  );
}

function ancestorTitle(depth: number, person: FamilyPerson): string {
  if (depth === 1) return parentLabel(person, 'parent');
  if (depth === 2) return genderWord(person, 'Grandfather', 'Grandmother', 'Grandparent');
  if (depth === 3) return genderWord(person, 'Great-Grandfather', 'Great-Grandmother', 'Great-Grandparent');
  return `${depth - 2}× Great-${genderWord(person, 'Grandfather', 'Grandmother', 'Grandparent')}`;
}

function descendantTitle(depth: number, person: FamilyPerson): string {
  if (depth === 1) return childLabel(person, 'parent');
  if (depth === 2) return genderWord(person, 'Grandson', 'Granddaughter', 'Grandchild');
  if (depth === 3) return genderWord(person, 'Great-Grandson', 'Great-Granddaughter', 'Great-Grandchild');
  return `${depth - 2}× Great-${genderWord(person, 'Grandson', 'Granddaughter', 'Grandchild')}`;
}

function oldestAnswer(
  effectiveQuestion: string,
  originalQuestion: string,
  knowledge: FamilyKnowledge,
  intentInfo: IntentInfo,
  scan: MentionScan,
  context: AssistantConversationContext,
  forced: Map<AssistantSelectionRole, FamilyPerson>,
  viewer: FamilyPerson | undefined,
  contextPerson: FamilyPerson | undefined,
  pendingSelections: AssistantSelection[],
): AssistantAnswer {
  const direction = intentInfo.oldestKind ?? 'oldest';
  let pool: FamilyPerson[] = [];
  let label = context.lastListLabel ?? 'the recorded family';

  if (intentInfo.listKind === 'children') {
    const subjectResult = resolveSubject(
      effectiveQuestion,
      knowledge,
      scan,
      context,
      forced,
      viewer,
      contextPerson,
      'subject',
      pendingSelections,
    );
    if (subjectResult.kind === 'clarification') return subjectResult.answer;
    if (subjectResult.kind === 'missing') return subjectResult.answer;
    const subject = subjectResult.person;
    pool = childrenOf(knowledge, subject.id, true).map((link) => link.person);
    label = `the children of ${subject.display_name}`;
  } else if (context.lastPersonIds && context.lastPersonIds.length > 0) {
    pool = context.lastPersonIds
      .map((id) => knowledge.peopleById.get(id))
      .filter((person): person is FamilyPerson => Boolean(person));
  } else if (scan.mentions.length > 0) {
    const subjectResult = resolveSubject(
      effectiveQuestion,
      knowledge,
      scan,
      context,
      forced,
      viewer,
      contextPerson,
      'subject',
      pendingSelections,
    );
    if (subjectResult.kind === 'clarification') return subjectResult.answer;
    if (subjectResult.kind === 'missing') return subjectResult.answer;
    pool = childrenOf(knowledge, subjectResult.person.id, true).map((link) => link.person);
    label = `the children of ${subjectResult.person.display_name}`;
  } else {
    pool = knowledge.people;
    label = 'the recorded family';
  }

  const dated = pool
    .filter((person) => Boolean(person.birth_date))
    .sort((a, b) => {
      const aDate = a.birth_date ?? '';
      const bDate = b.birth_date ?? '';
      return direction === 'oldest'
        ? aDate.localeCompare(bDate)
        : bDate.localeCompare(aDate);
    });

  if (dated.length === 0) {
    return answerBase({
      text: `## ${direction === 'oldest' ? 'Oldest' : 'Youngest'} recorded member\n\nBirth dates are not recorded for ${label}, so I can't determine the ${
        direction === 'oldest' ? 'oldest' : 'youngest'
      } from the available records. I won't guess from generation numbers or list order.`,
      status: 'incomplete',
      citedPeople: [],
      suggestions: suggestionsFor(knowledge, context.lastPersonId),
      context: buildContext(context, {
        lastPersonIds: pool.map((person) => person.id),
        lastListLabel: label,
        lastIntent: 'oldest',
        lastQuestion: originalQuestion,
      }),
    });
  }

  const top = dated[0];
  const sameDate = dated.filter((person) => person.birth_date === top.birth_date);
  const tiedText =
    sameDate.length > 1
      ? ` ${sameDate.length} members share that recorded birth date: ${joinNames(sameDate, 8)}.`
      : '';
  const dateText = formatDate(top.birth_date) ?? birthYear(top.birth_date) ?? top.birth_date;
  const others = dated.slice(1, 6);

  return answerBase({
    text: `## ${direction === 'oldest' ? 'Oldest' : 'Youngest'} in ${label}\n\n**${top.display_name}** · ${generationLabel(top)} · born ${dateText}.${tiedText}${
      others.length > 0
        ? `\n\n**Next recorded by birth date**\n${others
            .map(
              (person) =>
                `- **${person.display_name}** · ${generationLabel(person)} · ${
                  formatDate(person.birth_date) ?? person.birth_date
                }`,
            )
            .join('\n')}`
        : ''
    }`,
    status: 'verified',
    citedPeople: cited(knowledge, dated.slice(0, 6), 6),
    actions: [
      { type: 'view_person', label: `View ${top.display_name}`, personId: top.id },
      {
        type: 'open_tree',
        label: 'View on Family Tree',
        personId: top.id,
        personIds: dated.slice(0, 8).map((person) => person.id),
      },
    ],
    suggestions: suggestionsFor(knowledge, top.id),
    context: buildContext(context, {
      lastPersonId: top.id,
      lastPersonIds: pool.map((person) => person.id),
      lastListLabel: label,
      lastIntent: 'oldest',
      lastQuestion: originalQuestion,
    }),
  });
}

function siblingGroupsAnswer(
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
  question: string,
): AssistantAnswer {
  const groups = new Map<
    string,
    { parents: FamilyPerson[]; children: FamilyPerson[] }
  >();

  for (const person of knowledge.people) {
    const parents = parentsOf(knowledge, person.id, false);
    if (parents.length === 0) continue;
    const parentIds = parents.map((link) => link.person.id).sort();
    const key = parentIds.join('|');
    const group = groups.get(key) ?? {
      parents: parentIds
        .map((id) => knowledge.peopleById.get(id))
        .filter((parent): parent is FamilyPerson => Boolean(parent)),
      children: [],
    };
    if (!group.children.some((child) => child.id === person.id)) {
      group.children.push(person);
    }
    groups.set(key, group);
  }

  const siblingGroups = [...groups.values()]
    .filter((group) => group.children.length >= 2)
    .sort(
      (a, b) =>
        b.children.length - a.children.length ||
        (a.children[0]?.display_name ?? '').localeCompare(
          b.children[0]?.display_name ?? '',
        ),
    );

  if (siblingGroups.length === 0) {
    return answerBase({
      text: `## People who share parents\n\nNo two recorded members share recorded parents in **${knowledge.family.name}**. The connecting parent links may be missing.`,
      status: 'incomplete',
      suggestions: suggestionsFor(knowledge),
      context,
    });
  }

  const display = siblingGroups.slice(0, 12);
  const lines = display.map((group) => {
    const parentText =
      group.parents.length >= 2
        ? `children of ${group.parents.map((parent) => parent.display_name).join(' and ')}`
        : `share one recorded parent, ${group.parents[0]?.display_name ?? 'name missing'}`;
    return `- ${group.children
      .map((child) => `**${child.display_name}**`)
      .join(', ')} — ${parentText}`;
  });

  const incomplete = display.some((group) => group.parents.length < 2);

  return answerBase({
    text: `## People who share parents\n\n**${siblingGroups.length} recorded sibling group${siblingGroups.length === 1 ? '' : 's'}**${siblingGroups.length > display.length ? `, showing ${display.length}` : ''}.\n\n${lines.join('\n')}${
      incomplete
        ? '\n\nSome groups share only one recorded parent. That may be a full sibling group with a missing parent record, or a half-sibling group; the records cannot confirm which.'
        : ''
    }`,
    status: incomplete ? 'incomplete' : 'verified',
    citedPeople: cited(
      knowledge,
      display.flatMap((group) => [...group.parents, ...group.children]),
      20,
    ),
    actions: display[0]?.children[0]
      ? [
          {
            type: 'open_tree',
            label: 'View sibling group on Family Tree',
            personId: display[0].children[0].id,
            personIds: display.flatMap((group) =>
              group.children.map((child) => child.id),
            ),
          },
        ]
      : [],
    suggestions: suggestionsFor(knowledge, display[0]?.children[0]?.id),
    context: buildContext(context, {
      lastPersonId: undefined,
      lastPersonIds: display.flatMap((group) =>
        group.children.map((child) => child.id),
      ),
      lastListLabel: 'people who share parents',
      lastPair: undefined,
      lastIntent: 'siblings',
      lastQuestion: question,
    }),
  });
}

function generationAnswer(
  knowledge: FamilyKnowledge,
  intentInfo: IntentInfo,
  context: AssistantConversationContext,
  question: string,
): AssistantAnswer {
  const generation = intentInfo.generation;
  if (!generation) {
    return answerBase({
      text: 'Which generation would you like to see? For example: "Show the family members in Generation 3."',
      status: 'clarification',
      suggestions: suggestionsFor(knowledge),
      context,
    });
  }

  const people = generationPeople(knowledge, generation);
  if (people.length === 0) {
    return answerBase({
      text: `## Generation ${generation}\n\nNo members are recorded in Generation ${generation}.`,
      status: 'incomplete',
      suggestions: suggestionsFor(knowledge),
      context: buildContext(context, {
        lastPersonId: undefined,
        lastPersonIds: [],
        lastListLabel: `Generation ${generation}`,
        lastPair: undefined,
        lastIntent: 'generation',
        lastQuestion: question,
      }),
    });
  }

  const display = people.slice(0, 30);
  const lines = display.map((person) => {
    const years = formatYearRange(person);
    const branch = person.branch ? ` · ${person.branch}` : '';
    return `- **${person.display_name}**${years ? ` · ${years}` : ''}${branch}`;
  });

  return answerBase({
    text: `## Generation ${generation}\n\n**${people.length} recorded member${people.length === 1 ? '' : 's'}**.${
      people.length > display.length
        ? ` Showing the first ${display.length}; the rest remain searchable.`
        : ''
    }\n\n${lines.join('\n')}`,
    status: 'verified',
    citedPeople: cited(knowledge, display, 14),
    actions: display[0]
      ? [
          {
            type: 'open_tree',
            label: 'View generation on Family Tree',
            personId: display[0].id,
            personIds: display.map((person) => person.id),
          },
        ]
      : [],
    suggestions: suggestionsFor(knowledge, display[0]?.id),
    context: buildContext(context, {
      lastPersonId: undefined,
      lastPersonIds: people.map((person) => person.id),
      lastListLabel: `Generation ${generation}`,
      lastPair: undefined,
      lastIntent: 'generation',
      lastQuestion: question,
    }),
  });
}

function familyOverviewAnswer(
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
  question: string,
): AssistantAnswer {
  const generations = [...new Set(knowledge.people.map((person) => person.generation_level))].sort(
    (a, b) => a - b,
  );
  const links = knowledge.relationships.length;
  const noLinks = peopleWithNoLinks(knowledge);
  const withBirth = knowledge.people.filter((person) => Boolean(person.birth_date));
  const branches = new Map<string, number>();
  for (const person of knowledge.people) {
    if (!person.branch) continue;
    branches.set(person.branch, (branches.get(person.branch) ?? 0) + 1);
  }
  const branchText =
    branches.size > 0
      ? [...branches.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([branch, count]) => `${branch} (${count})`)
          .join(', ')
      : 'No branch labels are recorded.';

  const dated = knowledge.people
    .filter((person) => Boolean(person.birth_date))
    .sort((a, b) => (a.birth_date ?? '').localeCompare(b.birth_date ?? ''));
  const oldestText =
    dated.length > 0
      ? `${dated[0].display_name} (born ${formatDate(dated[0].birth_date) ?? dated[0].birth_date})`
      : 'No birth dates are recorded, so the oldest member cannot be determined.';

  return answerBase({
    text: `## Family history overview\n\n**Family:** ${knowledge.family.name}\n\n**Recorded members:** ${knowledge.people.length} across Generation${generations.length === 1 ? '' : 's'} ${formatGenerationRange(generations)}\n\n**Relationship links:** ${links}\n\n**Memories / events:** ${knowledge.memories.length} memor${knowledge.memories.length === 1 ? 'y' : 'ies'} · ${knowledge.events.length} event${knowledge.events.length === 1 ? '' : 's'}\n\n**Branch labels:** ${branchText}\n\n**Birth-date coverage:** ${withBirth.length} of ${knowledge.people.length} members have a recorded birth date.\n\n**Members with no recorded family links:** ${noLinks.length}\n\n**Oldest recorded member:** ${oldestText}${knowledge.family.description ? `\n\n**Family description**\n${knowledge.family.description}` : ''}`,
    status: 'info',
    citedPeople: dated.slice(0, 1),
    actions: [
      {
        type: 'open_tree',
        label: 'Open Interactive Family Tree',
      },
    ],
    suggestions: suggestionsFor(knowledge),
    context: buildContext(context, {
      lastPersonId: undefined,
      lastPersonIds: [],
      lastListLabel: 'the recorded family',
      lastPair: undefined,
      lastIntent: 'family_overview',
      lastQuestion: question,
    }),
  });
}

function memoriesAnswer(
  question: string,
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
  forced: Map<AssistantSelectionRole, FamilyPerson>,
  viewer: FamilyPerson | undefined,
  contextPerson: FamilyPerson | undefined,
): AssistantAnswer {
  let subject = forced.get('subject');
  const scan = findMentions(question, knowledge, context);
  if (!subject && scan.mentions[0]?.people.length === 1) {
    subject = scan.mentions[0].people[0];
  }
  if (!subject && contextPerson) subject = contextPerson;
  if (!subject && viewer && /\b(my|me|i)\b/.test(normalizeQuestion(question))) {
    subject = viewer;
  }

  let memories = subject
    ? memoriesFor(knowledge, subject.id)
    : knowledge.memories.slice().sort((a, b) => (b.memory_date ?? '').localeCompare(a.memory_date ?? ''));

  if (!subject) {
    const locationMatch = question.match(/\bfrom\s+(.+)$/i);
    if (locationMatch) {
      const location = locationMatch[1].replace(/[.?]$/, '').trim().toLowerCase();
      memories = memories.filter((memory) =>
        (memory.location ?? '').toLowerCase().includes(location),
      );
    }
  }

  if (memories.length === 0) {
    return answerBase({
      text: `## Memories\n\nNo memories are recorded${subject ? ` for **${subject.display_name}**` : ' for that search'} in the available family records.`,
      status: 'incomplete',
      citedPeople: subject ? [subject] : [],
      suggestions: suggestionsFor(knowledge, subject?.id),
      context,
    });
  }

  const display = memories.slice(0, 8);
  const lines = display.map((memory) => {
    const date = formatDate(memory.memory_date);
    const place = memory.location ? ` · ${memory.location}` : '';
    return `- **${memory.title}**${date ? ` · ${date}` : ''}${place}${
      memory.description ? ` — ${memory.description}` : ''
    }`;
  });

  return answerBase({
    text: `## Memories${subject ? ` for ${subject.display_name}` : ''}\n\n**${memories.length} recorded memor${memories.length === 1 ? 'y' : 'ies'}**${
      memories.length > display.length ? `, showing ${display.length}` : ''
    }.\n\n${lines.join('\n')}`,
    status: 'verified',
    citedPeople: cited(
      knowledge,
      [
        ...(subject ? [subject] : []),
        ...display.flatMap((memory) =>
          memory.tagged_person_ids
            .map((id) => knowledge.peopleById.get(id))
            .filter((person): person is FamilyPerson => Boolean(person)),
        ),
      ],
      14,
    ),
    actions: subject
      ? [
          { type: 'view_person', label: `View ${subject.display_name}`, personId: subject.id },
          { type: 'view_memories', label: 'Open memories' },
        ]
      : [{ type: 'view_memories', label: 'Open memories' }],
    suggestions: suggestionsFor(knowledge, subject?.id),
    context: buildContext(context, {
      lastPersonId: subject?.id,
      lastPersonIds: subject ? [subject.id] : [],
      lastIntent: 'memories',
      lastQuestion: question,
    }),
  });
}

function eventsAnswer(
  question: string,
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
  forced: Map<AssistantSelectionRole, FamilyPerson>,
  viewer: FamilyPerson | undefined,
  contextPerson: FamilyPerson | undefined,
): AssistantAnswer {
  let subject = forced.get('subject');
  const scan = findMentions(question, knowledge, context);
  if (!subject && scan.mentions[0]?.people.length === 1) {
    subject = scan.mentions[0].people[0];
  }
  if (!subject && contextPerson) subject = contextPerson;
  if (!subject && viewer && /\b(my|me|i)\b/.test(normalizeQuestion(question))) {
    subject = viewer;
  }

  const events = subject
    ? eventsFor(knowledge, subject.id)
    : knowledge.events.slice().sort((a, b) => b.event_date.localeCompare(a.event_date));

  if (events.length === 0) {
    return answerBase({
      text: `## Events\n\nNo events are recorded${subject ? ` for **${subject.display_name}**` : ' in the available family records'}.`,
      status: 'incomplete',
      citedPeople: subject ? [subject] : [],
      suggestions: suggestionsFor(knowledge, subject?.id),
      context,
    });
  }

  const display = events.slice(0, 8);
  const lines = display.map((event) => {
    const date = formatDate(event.event_date);
    const place = event.location ? ` · ${event.location}` : '';
    return `- **${event.title}** · ${event.event_type}${date ? ` · ${date}` : ''}${place}${
      event.description ? ` — ${event.description}` : ''
    }`;
  });

  return answerBase({
    text: `## Events${subject ? ` for ${subject.display_name}` : ''}\n\n**${events.length} recorded event${events.length === 1 ? '' : 's'}**${
      events.length > display.length ? `, showing ${display.length}` : ''
    }.\n\n${lines.join('\n')}`,
    status: 'verified',
    citedPeople: cited(
      knowledge,
      [
        ...(subject ? [subject] : []),
        ...display.flatMap((event) =>
          event.associated_person_ids
            .map((id) => knowledge.peopleById.get(id))
            .filter((person): person is FamilyPerson => Boolean(person)),
        ),
      ],
      14,
    ),
    actions: subject
      ? [
          { type: 'view_person', label: `View ${subject.display_name}`, personId: subject.id },
          { type: 'view_events', label: 'Open events' },
        ]
      : [{ type: 'view_events', label: 'Open events' }],
    suggestions: suggestionsFor(knowledge, subject?.id),
    context: buildContext(context, {
      lastPersonId: subject?.id,
      lastPersonIds: subject ? [subject.id] : [],
      lastIntent: 'events',
      lastQuestion: question,
    }),
  });
}

function searchAnswer(
  question: string,
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
): AssistantAnswer {
  const cleaned = question
    .replace(
      /\b(find|search|look up|locate|do we have|is there a record(?:ed)? for|record for|a member named|member named|person named)\b/gi,
      ' ',
    )
    .replace(/[?.!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const matches = searchPeople(knowledge, cleaned, 8);

  if (matches.length === 0) {
    return answerBase({
      text: `## No matching member\n\nI couldn't find a recorded member matching **${cleaned}** in **${knowledge.family.name}**. I won't create or guess a person. Check the spelling or search the Interactive Family Tree.`,
      status: 'incomplete',
      suggestions: suggestionsFor(knowledge),
      context,
    });
  }

  if (matches.length === 1) {
    return profileAnswer(question, question, knowledge, matches[0], context);
  }

  return answerBase({
    text: `## Search results\n\nI found **${matches.length} recorded members** matching **${cleaned}**. Select the person you meant:`,
    status: 'clarification',
    options: matches.map((person) => personOption(knowledge, person, 'subject')),
    citedPeople: cited(knowledge, matches, 8),
    suggestions: suggestionsFor(knowledge, matches[0].id),
    context: buildContext(
      context,
      {
        pendingQuestion: question,
        pendingRole: 'subject',
        lastPersonIds: matches.map((person) => person.id),
        lastListLabel: `search results for ${cleaned}`,
        lastIntent: 'search',
        lastQuestion: question,
      },
      false,
    ),
  });
}

function helpAnswer(
  knowledge: FamilyKnowledge,
  context: AssistantConversationContext,
  viewerName?: string,
): AssistantAnswer {
  const viewer = findViewerPerson(knowledge, viewerName);
  return answerBase({
    text: `## Tiesora Heritage Inquiries\n\nI answer from the same verified records as the Interactive Family Tree and Relationship Explorer: **${knowledge.people.length} people** and **${knowledge.relationships.length} relationship links** in **${knowledge.family.name}**.\n\nI can help with:\n\n- Relationships between two members, including the full connecting path and common ancestors.\n- Parents, children, siblings, spouses, grandparents, grandchildren, aunts, uncles, nieces, nephews, and cousins.\n- Profiles, generations, branches, memories, events, and family-history summaries.\n- Follow-up questions such as "Who is the eldest?" or "Who is his wife?"\n\nI will not invent a person or a relationship. If the records are incomplete, I will explain what is missing.${
      viewer ? `\n\nI can also understand "my" questions because **${viewer.display_name}** matches your signed-in name.` : ''
    }`,
    status: 'info',
    citedPeople: viewer ? [viewer] : [],
    suggestions: suggestionsFor(knowledge, viewer?.id),
    context,
  });
}
