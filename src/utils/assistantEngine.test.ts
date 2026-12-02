import type {
  Family,
  FamilyEvent,
  FamilyPerson,
  Memory,
  Relationship,
} from '../types';
import {
  answerFamilyQuestionFromRecords,
  type AssistantAnswer,
  type AssistantConversationContext,
} from './assistantEngine';

interface AssistantTestResult {
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
  notes?: string;
}

const FAMILY_ID = 'fam_chat_test';
const OTHER_FAMILY_ID = 'fam_other_test';

function person(
  id: string,
  name: string,
  gender: FamilyPerson['gender'],
  generation: number,
  options: Partial<FamilyPerson> = {},
): FamilyPerson {
  return {
    id,
    family_id: FAMILY_ID,
    full_name: name,
    display_name: name,
    gender,
    date_precision: 'unknown',
    living_status: 'living',
    generation_level: generation,
    created_by: 'test',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...options,
  };
}

function relationship(
  id: string,
  source: string,
  target: string,
  type: Relationship['relationship_type'] = 'parent',
  status: Relationship['relationship_status'] = 'verified',
): Relationship {
  return {
    id,
    family_id: FAMILY_ID,
    source_person_id: source,
    target_person_id: target,
    relationship_type: type,
    relationship_status: status,
    created_by: 'test',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

const PEOPLE: FamilyPerson[] = [
  person('gf', 'Grandfather One', 'male', 1, { birth_date: '1900-01-01' }),
  person('gm', 'Grandmother One', 'female', 1, { birth_date: '1905-01-01' }),
  person('father', 'Father One', 'male', 2, { birth_date: '1930-01-01' }),
  person('mother', 'Mother One', 'female', 2, { birth_date: '1935-01-01' }),
  person('aunt', 'Aunt One', 'female', 2, { birth_date: '1933-01-01' }),
  person('uncle_spouse', 'Uncle Spouse', 'male', 2, { birth_date: '1932-01-01' }),
  person('other_partner', 'Other Partner', 'female', 2, { birth_date: '1940-01-01' }),
  person('subject', 'Subject One', 'male', 3, {
    birth_date: '1980-01-01',
    biography: 'Recorded biography for the subject.',
    branch: 'Paternal',
  }),
  person('sister', 'Sister One', 'female', 3, { birth_date: '1985-01-01' }),
  person('brother', 'Brother One', 'male', 3, { birth_date: '1990-01-01' }),
  person('half_sibling', 'Half Sibling', 'male', 3, { birth_date: '1992-01-01' }),
  person('subject_spouse', 'Spouse One', 'female', 3, { birth_date: '1982-01-01' }),
  person('child1', 'Child One', 'male', 4, { birth_date: '2005-01-01' }),
  person('child1_spouse', 'Child One Spouse', 'female', 4, { birth_date: '2006-01-01' }),
  person('child2', 'Child Two', 'female', 4, { birth_date: '2010-01-01' }),
  person('cousin', 'Cousin One', 'female', 3, { birth_date: '1983-01-01' }),
  person('cousin_spouse', 'Cousin Spouse', 'male', 3, { birth_date: '1981-01-01' }),
  person('cousin_child', 'Cousin Child', 'male', 4, { birth_date: '2011-01-01' }),
  person('isolated', 'Isolated Person', 'male', 5),
  person('one_parent_child', 'One Parent Child', 'female', 4),
  person('duplicate_a', 'Aftab Khan', 'male', 1),
  person('duplicate_b', 'Aftab Khan', 'male', 3),
  person('other_family', 'Other Family Person', 'male', 1, {
    family_id: OTHER_FAMILY_ID,
  }),
];

const RELATIONSHIPS: Relationship[] = [
  relationship('r_gf_father', 'gf', 'father'),
  relationship('r_gm_father', 'gm', 'father'),
  relationship('r_gf_aunt', 'gf', 'aunt'),
  relationship('r_gm_aunt', 'gm', 'aunt'),
  relationship('r_father_mother', 'father', 'mother', 'spouse'),
  relationship('r_father_other', 'father', 'other_partner', 'spouse'),
  relationship('r_aunt_spouse', 'aunt', 'uncle_spouse', 'spouse'),
  relationship('r_father_subject', 'father', 'subject'),
  relationship('r_mother_subject', 'mother', 'subject'),
  relationship('r_father_sister', 'father', 'sister'),
  relationship('r_mother_sister', 'mother', 'sister'),
  relationship('r_father_brother', 'father', 'brother'),
  relationship('r_mother_brother', 'mother', 'brother'),
  relationship('r_father_half', 'father', 'half_sibling'),
  relationship('r_other_half', 'other_partner', 'half_sibling'),
  relationship('r_subject_spouse', 'subject', 'subject_spouse', 'spouse'),
  relationship('r_subject_child1', 'subject', 'child1'),
  relationship('r_spouse_child1', 'subject_spouse', 'child1'),
  relationship('r_subject_child2', 'subject', 'child2'),
  relationship('r_spouse_child2', 'subject_spouse', 'child2'),
  relationship('r_child1_spouse', 'child1', 'child1_spouse', 'spouse'),
  relationship('r_aunt_cousin', 'aunt', 'cousin'),
  relationship('r_uncle_cousin', 'uncle_spouse', 'cousin'),
  relationship('r_cousin_spouse', 'cousin', 'cousin_spouse', 'spouse'),
  relationship('r_cousin_child', 'cousin', 'cousin_child'),
  relationship('r_cousin_spouse_child', 'cousin_spouse', 'cousin_child'),
  relationship('r_one_parent', 'father', 'one_parent_child'),
];

const FAMILY: Family = {
  id: FAMILY_ID,
  name: 'Synthetic Heritage Family',
  description: 'Test family used to verify Heritage Inquiries.',
  owner_id: 'test',
  privacy_settings: {
    hideLivingDates: false,
    hideLivingBiographies: false,
    hidePrivateMemories: false,
    requireAdminApprovalForEdits: true,
    isPubliclySearchable: false,
  },
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const MEMORIES: Memory[] = [
  {
    id: 'mem_1',
    family_id: FAMILY_ID,
    title: 'Family Wedding',
    description: 'A recorded family wedding memory.',
    memory_date: '2005-06-01',
    location: 'Kunigal',
    image_url: 'https://example.com/memory.jpg',
    tagged_person_ids: ['subject', 'subject_spouse'],
    is_private: false,
    created_by: 'test',
    created_by_name: 'Test',
    created_at: '2026-01-01T00:00:00Z',
  },
];

const EVENTS: FamilyEvent[] = [
  {
    id: 'evt_1',
    family_id: FAMILY_ID,
    title: 'Family Reunion',
    event_type: 'reunion',
    event_date: '2024-12-01',
    location: 'Kunigal',
    description: 'A recorded family reunion.',
    associated_person_ids: ['subject', 'sister'],
    created_by: 'test',
    created_at: '2026-01-01T00:00:00Z',
  },
];

function ask(
  question: string,
  context: AssistantConversationContext = {},
): AssistantAnswer {
  return answerFamilyQuestionFromRecords(
    question,
    {
      family: FAMILY,
      people: PEOPLE,
      relationships: RELATIONSHIPS,
      memories: MEMORIES,
      events: EVENTS,
      viewerName: 'Subject One',
    },
    context,
  );
}

function includes(answer: AssistantAnswer, ...names: string[]): boolean {
  const text = answer.text;
  return names.every((name) => text.includes(name));
}

function citedIds(answer: AssistantAnswer): string[] {
  return answer.citedPeople.map((person) => person.id).sort();
}

export function runAssistantEngineTestSuite(): {
  total: number;
  passed: number;
  failed: number;
  results: AssistantTestResult[];
} {
  const results: AssistantTestResult[] = [];
  const check = (
    title: string,
    expected: string,
    actual: string,
    passed: boolean,
    notes?: string,
  ) => {
    results.push({ title, expected, actual, passed, notes });
  };

  {
    const answer = ask('Who are Subject One\'s parents?');
    check(
      'Parents are retrieved from shared relationship records',
      'Father One, Mother One',
      answer.citedPeople.map((person) => person.display_name).join(', '),
      answer.status === 'verified' &&
        includes(answer, 'Father One', 'Mother One'),
    );
  }

  {
    const answer = ask('Who are the children of Subject One?');
    check(
      'Children are retrieved from shared relationship records',
      'Child One, Child Two',
      answer.citedPeople.map((person) => person.display_name).join(', '),
      answer.status === 'verified' && includes(answer, 'Child One', 'Child Two'),
    );
  }

  {
    const answer = ask('Who are Subject One\'s siblings?');
    check(
      'Full and half siblings are distinguished',
      'Sister One, Brother One, Half Sibling',
      answer.text,
      includes(answer, 'Sister One', 'Brother One', 'Half Sibling', 'Half-Brother'),
      'Half Sibling shares one recorded parent with Subject One.',
    );
  }

  {
    const answer = ask('Who is Subject One\'s spouse?');
    check(
      'Spouse is retrieved',
      'Spouse One',
      answer.text,
      answer.status === 'verified' && includes(answer, 'Spouse One', 'Wife'),
    );
  }

  {
    const answer = ask('How is Grandfather One related to Subject One?');
    check(
      'Grandfather/grandson direction pair is calculated',
      'Grandfather → Grandson',
      answer.relationship?.directionPair ?? '',
      answer.status === 'verified' &&
        answer.relationship?.directionPair === 'Grandfather → Grandson' &&
        includes(answer, 'Grandfather One', 'Subject One', 'Family connection'),
    );
  }

  {
    const answer = ask('How is Aunt One related to Subject One?');
    check(
      'Aunt/nephew direction is calculated',
      'Paternal Aunt → Nephew',
      answer.relationship?.directionPair ?? '',
      answer.status === 'verified' &&
        answer.relationship?.directionPair === 'Paternal Aunt → Nephew',
    );
  }

  {
    const answer = ask('How is Aunt One related to Sister One?');
    check(
      'Aunt/niece direction is calculated',
      'Paternal Aunt → Niece',
      answer.relationship?.directionPair ?? '',
      answer.status === 'verified' &&
        answer.relationship?.directionPair === 'Paternal Aunt → Niece',
    );
  }

  {
    const answer = ask('How is Subject One related to Cousin One?');
    check(
      'First cousins are calculated',
      'First Cousin',
      answer.relationship?.directionPair ?? '',
      answer.status === 'verified' &&
        answer.relationship?.directionPair === 'First Cousin' &&
        includes(answer, 'Cousin One'),
    );
  }

  {
    const answer = ask('How is Subject One related to Cousin Child?');
    check(
      'Cousin once removed is calculated',
      'First Cousin Once Removed',
      answer.relationship?.directionPair ?? '',
      answer.status === 'verified' &&
        (answer.relationship?.directionPair ?? '').includes('First Cousin Once Removed'),
    );
  }

  {
    const answer = ask('Find common ancestors of Subject One and Cousin One.');
    check(
      'Common ancestors are calculated through both branches',
      'Grandfather One, Grandmother One',
      answer.text,
      answer.status === 'verified' &&
        includes(answer, 'Grandfather One', 'Grandmother One', 'Closest common ancestor'),
    );
  }

  {
    const answer = ask('Tell me about Subject One.');
    check(
      'Profile includes biography, family, memories and events',
      'biography / Spouse One / Family Wedding / Family Reunion',
      answer.text,
      answer.status === 'verified' &&
        includes(
          answer,
          'Recorded biography for the subject.',
          'Spouse One',
          'Family Wedding',
          'Family Reunion',
        ),
    );
  }

  {
    const answer = ask('Who is Aftab Khan?');
    check(
      'Duplicate names ask for clarification instead of guessing',
      'clarification with two options',
      `${answer.status} / ${answer.options?.length ?? 0} options`,
      answer.status === 'clarification' &&
        (answer.options?.length ?? 0) === 2 &&
        includes(answer, 'Aftab Khan'),
    );
  }

  {
    const answer = ask('How is Isolated Person related to Subject One?');
    check(
      'Isolated records explain missing links and do not claim no relation',
      'incomplete / no verified connection / not proof',
      `${answer.status} / ${answer.text}`,
      (answer.status === 'incomplete' || answer.status === 'not_found') &&
        answer.text.includes('No verified connection') &&
        answer.text.includes('not proof') &&
        includes(answer, 'Isolated Person', 'Subject One'),
    );
  }

  {
    const answer = ask('Who are the children of Isolated Person?');
    check(
      'Empty child result is explicit and does not invent people',
      'incomplete / no children recorded',
      `${answer.status} / ${answer.text}`,
      answer.status === 'incomplete' &&
        answer.text.includes('No child is recorded') &&
        answer.citedPeople.length === 1 &&
        answer.citedPeople[0].id === 'isolated',
    );
  }

  {
    const answer = ask('Tell me about Other Family Person.');
    check(
      'Members from another family are not mixed into the answer',
      'not found / clarification',
      `${answer.status} / ${answer.text}`,
      answer.status === 'clarification' &&
        !answer.text.includes('Other Family Person'),
    );
  }

  {
    const children = ask('Who are the children of Subject One?');
    const eldest = answerFamilyQuestionFromRecords(
      'Who is the eldest?',
      {
        family: FAMILY,
        people: PEOPLE,
        relationships: RELATIONSHIPS,
        memories: MEMORIES,
        events: EVENTS,
        viewerName: 'Subject One',
      },
      children.context,
    );
    const wife = answerFamilyQuestionFromRecords(
      'Who is his wife?',
      {
        family: FAMILY,
        people: PEOPLE,
        relationships: RELATIONSHIPS,
        memories: MEMORIES,
        events: EVENTS,
        viewerName: 'Subject One',
      },
      eldest.context,
    );
    check(
      'Follow-up questions resolve the previous list and pronoun context',
      'Child One / Child One Spouse',
      `${eldest.text.slice(0, 60)} / ${wife.text}`,
      eldest.status === 'verified' &&
        eldest.text.includes('Child One') &&
        wife.status === 'verified' &&
        wife.text.includes('Child One Spouse'),
      'The eldest child becomes the subject of the next pronoun question.',
    );
  }

  {
    const relationshipAnswer = ask('How is Grandfather One related to Subject One?');
    const wife = answerFamilyQuestionFromRecords(
      'Who is his wife?',
      {
        family: FAMILY,
        people: PEOPLE,
        relationships: RELATIONSHIPS,
        memories: MEMORIES,
        events: EVENTS,
        viewerName: 'Subject One',
      },
      relationshipAnswer.context,
    );
    check(
      'Relationship follow-up uses the last mentioned person',
      'Spouse One',
      wife.text,
      wife.status === 'verified' && wife.text.includes('Spouse One'),
    );
  }

  {
    const answer = ask('Show Generation 3.');
    check(
      'Generation query lists the recorded generation',
      'Subject One, Sister One, Brother One, Cousin One',
      answer.text,
      answer.status === 'verified' &&
        includes(answer, 'Subject One', 'Sister One', 'Brother One', 'Cousin One'),
    );
  }

  {
    const answer = ask('Who are the oldest recorded members?');
    check(
      'Oldest member is based on recorded birth dates',
      'Grandfather One',
      answer.text,
      answer.status === 'verified' && answer.text.includes('Grandfather One'),
    );
  }

  {
    const answer = ask('Find people who share the same parents.');
    check(
      'Shared-parent groups are listed with their parents',
      'sibling groups / Subject One / Sister One / Brother One',
      answer.text,
      answer.status === 'verified' &&
        includes(answer, 'sibling group', 'Subject One', 'Sister One', 'Brother One'),
    );
  }

  {
    const answer = ask('How many children does Subject One have?');
    check(
      'Count questions include the count and the verified names',
      '2 recorded children / Child One / Child Two',
      answer.text,
      answer.status === 'verified' &&
        answer.text.includes('2 recorded children') &&
        includes(answer, 'Child One', 'Child Two'),
    );
  }

  {
    const answer = ask('Who is my uncle?');
    check(
      'First-person questions resolve the viewer record by name',
      'Uncle Spouse',
      answer.text,
      answer.status === 'verified' && answer.text.includes('Uncle Spouse'),
      'The synthetic viewer is named Subject One.',
    );
  }

  {
    const answer = ask('Summarize the family history.');
    check(
      'Family overview reports counts and data coverage',
      '675-style counts / generation range / no invention',
      answer.text,
      answer.status === 'info' &&
        answer.text.includes('Recorded members') &&
        answer.text.includes('Relationship links') &&
        answer.text.includes('Birth-date coverage'),
    );
  }

  {
    const answer = ask('How is Subject One related to Cousin Child?');
    const allCitedExist = citedIds(answer).every((id) =>
      PEOPLE.some((person) => person.id === id),
    );
    check(
      'Every cited member exists in the family records',
      'true',
      String(allCitedExist),
      allCitedExist && answer.citedPeople.length > 0,
    );
  }

  {
    const withoutChildTwo: Relationship[] = RELATIONSHIPS.filter(
      (relationship) => relationship.id !== 'r_subject_child2',
    );
    const before = ask('Who are the children of Subject One?');
    const after = answerFamilyQuestionFromRecords(
      'Who are the children of Subject One?',
      {
        family: FAMILY,
        people: PEOPLE,
        relationships: withoutChildTwo,
        memories: MEMORIES,
        events: EVENTS,
        viewerName: 'Subject One',
      },
      {},
    );
    check(
      'Answers refresh when relationship records change',
      'before includes Child Two / after excludes Child Two',
      `before=${before.text.includes('Child Two')} after=${after.text.includes('Child Two')}`,
      before.text.includes('Child Two') && !after.text.includes('Child Two'),
    );
  }

  {
    const answer = ask('How is Subject One related to Cousin Child?');
    check(
      'Suggestions use real member names and are executable questions',
      '3+ suggestions with real names',
      answer.suggestions.join(' | '),
      answer.suggestions.length >= 3 &&
        answer.suggestions.some((suggestion) => suggestion.includes('Subject One')) &&
        answer.suggestions.every((suggestion) => suggestion.trim().endsWith('.' ) || suggestion.trim().endsWith('?')),
    );
  }

  {
    const search = ask('Find Aftab');
    const selected = answerFamilyQuestionFromRecords(
      'Find Aftab',
      {
        family: FAMILY,
        people: PEOPLE,
        relationships: RELATIONSHIPS,
        memories: MEMORIES,
        events: EVENTS,
        viewerName: 'Subject One',
      },
      search.context,
      [{ personId: 'duplicate_b', role: 'subject' }],
    );
    check(
      'Selecting a search clarification resolves that exact member ID',
      'duplicate_b profile / verified',
      `${selected.status} / ${selected.citedPeople.map((person) => person.id).join(',')}`,
      search.status === 'clarification' &&
        (search.options?.length ?? 0) === 2 &&
        selected.status === 'verified' &&
        selected.citedPeople[0]?.id === 'duplicate_b' &&
        selected.text.includes('Recorded family'),
    );
  }

  {
    const answer = ask('Who is the father of One Parent Child?');
    check(
      'One recorded parent is labelled and other parent is not invented',
      'Father One / one recorded father',
      answer.text,
      answer.status === 'verified' &&
        answer.text.includes('Father One') &&
        !answer.text.includes('Mother One'),
    );
  }

  {
    const answer = answerFamilyQuestionFromRecords(
      'Who is Darvesh Mohammed?',
      {
        family: FAMILY,
        people: [],
        relationships: [],
        memories: [],
        events: [],
        viewerName: 'Nobody',
      },
      {},
    );
    check(
      'Empty family records return a clear empty-state answer',
      'info / no family members',
      `${answer.status} / ${answer.text}`,
      answer.status === 'info' &&
        answer.text.includes('No family members are loaded') &&
        answer.citedPeople.length === 0,
    );
  }

  return {
    total: results.length,
    passed: results.filter((result) => result.passed).length,
    failed: results.filter((result) => !result.passed).length,
    results,
  };
}
