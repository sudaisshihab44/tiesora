import type { FamilyPerson } from '../../types';
import { db, execute, queryMany, queryOne } from './core';
import { recordAudit } from './auditLogs';
import { deleteFamilyPhoto } from './storage';
import { mapPerson, toDbDate, toPersonUpdateRow } from './mappers';
import type { PersonRow } from './rows';

export type NewPerson = Omit<
  FamilyPerson,
  'id' | 'created_at' | 'updated_at' | 'created_by'
> & { id?: string };

export type PersonUpdates = Partial<
  Omit<NewPerson, 'family_id' | 'avatar_path'>
> & {
  avatar_path?: string | null;
};

export async function listPeople(familyId: string): Promise<FamilyPerson[]> {
  const rows = await queryMany<PersonRow>(
    db()
      .from('family_people')
      .select('*')
      .eq('family_id', familyId)
      .order('generation_level', { ascending: true })
      .order('created_at', { ascending: true }),
    'load people',
  );
  return rows.map(mapPerson);
}

export async function getPerson(personId: string): Promise<FamilyPerson> {
  const row = await queryOne<PersonRow>(
    db().from('family_people').select('*').eq('id', personId).single(),
    'load person',
  );
  return mapPerson(row);
}

export async function createPerson(
  input: NewPerson,
  actorId: string,
): Promise<FamilyPerson> {
  const row = {
    id: input.id || crypto.randomUUID(),
    family_id: input.family_id,
    full_name: input.full_name.trim(),
    display_name: input.display_name.trim() || input.full_name.trim(),
    gender: input.gender ?? 'unspecified',
    birth_date: toDbDate(input.birth_date),
    birth_place: input.birth_place?.trim() || null,
    death_date: toDbDate(input.death_date),
    death_place: input.death_place?.trim() || null,
    date_precision: input.date_precision ?? 'unknown',
    living_status: input.living_status ?? 'living',
    biography: input.biography?.trim() || null,
    avatar_path: input.avatar_path || null,
    generation_level: input.generation_level ?? 1,
    branch: input.branch?.trim() || null,
    created_by: actorId,
  };

  const created = await queryOne<PersonRow>(
    db().from('family_people').insert(row).select('*').single(),
    'create person',
  );
  const person = mapPerson(created);

  await recordAudit({
    family_id: person.family_id,
    action: 'created person',
    target_type: 'person',
    target_id: person.id,
    target_name: person.display_name,
    details: `Added ${person.display_name} to generation ${person.generation_level}.`,
  });

  return person;
}

export async function updatePerson(
  personId: string,
  updates: PersonUpdates,
): Promise<FamilyPerson> {
  const row = toPersonUpdateRow(updates);

  if (Object.keys(row).length === 0) {
    return getPerson(personId);
  }

  const updated = await queryOne<PersonRow>(
    db()
      .from('family_people')
      .update(row)
      .eq('id', personId)
      .select('*')
      .single(),
    'update person',
  );
  const person = mapPerson(updated);

  await recordAudit({
    family_id: person.family_id,
    action: 'updated person',
    target_type: 'person',
    target_id: person.id,
    target_name: person.display_name,
    details: `Changed ${Object.keys(row).join(', ')}.`,
  });

  return person;
}

export async function deletePerson(personId: string): Promise<void> {
  const person = await getPerson(personId);

  await execute(
    db().from('family_people').delete().eq('id', personId),
    'delete person',
  );

  if (person.avatar_path) {
    try {
      await deleteFamilyPhoto(person.avatar_path);
    } catch (error) {
      console.warn('[db] person deleted, profile photo cleanup failed:', error);
    }
  }

  await recordAudit({
    family_id: person.family_id,
    action: 'deleted person',
    target_type: 'person',
    target_id: person.id,
    target_name: person.display_name,
    details: `Removed ${person.display_name} from the tree.`,
  });
}
