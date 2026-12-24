import type { FamilyPerson } from '../../types';
import { DbError, db, deleteReturning, isGone, queryAll, queryOne } from './core';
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
  const rows = await queryAll<PersonRow>(
    (from, to) =>
      db()
        .from('family_people')
        .select('*', { count: 'exact' })
        .eq('family_id', familyId)
        .order('generation_level', { ascending: true })
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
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
  const { data, error } = await db()
    .from('family_people')
    .select('*')
    .eq('id', personId)
    .maybeSingle<PersonRow>();
  if (error) throw new DbError('load person', error);
  // Already gone (double click, or removed by another admin): nothing to do.
  if (!data) return;
  const person = mapPerson(data);

  let removed: boolean;
  try {
    removed = await deleteReturning(
      db().from('family_people').delete().eq('id', personId).select('id'),
      'delete person',
    );
  } catch (cause) {
    if (cause instanceof DbError && cause.code === '23503') {
      throw new DbError(
        `${person.display_name} could not be deleted because a saved PDF import still refers to them`,
      );
    }
    throw cause;
  }
  // Row-level security blocks a delete silently, without raising an error.
  if (!removed) {
    if (await isGone('family_people', personId)) return;
    throw new DbError(
      `${person.display_name} was not deleted. Only admins of this family can delete members`,
    );
  }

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
