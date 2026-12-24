import type { FamilyEvent } from '../../types';
import { DbError, db, defined, deleteReturning, isGone, queryAll, queryOne } from './core';
import { recordAudit } from './auditLogs';
import { mapEvent, toDbDate } from './mappers';
import type { EventRow } from './rows';

export type NewEvent = Omit<
  FamilyEvent,
  'id' | 'created_at' | 'created_by'
>;

export type EventUpdates = Partial<Omit<NewEvent, 'family_id'>>;

export async function listEvents(familyId: string): Promise<FamilyEvent[]> {
  const rows = await queryAll<EventRow>(
    (from, to) =>
      db()
        .from('events')
        .select('*', { count: 'exact' })
        .eq('family_id', familyId)
        .order('event_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    'load events',
  );
  return rows.map(mapEvent);
}

export async function createEvent(
  input: NewEvent,
  actorId: string,
): Promise<FamilyEvent> {
  const eventDate = toDbDate(input.event_date);
  if (!eventDate) {
    throw new DbError('create event: a valid event date is required');
  }

  const row = {
    family_id: input.family_id,
    title: input.title.trim(),
    event_type: input.event_type,
    event_date: eventDate,
    location: input.location?.trim() || null,
    description: input.description?.trim() || null,
    associated_person_ids: input.associated_person_ids ?? [],
    created_by: actorId,
  };

  const created = await queryOne<EventRow>(
    db().from('events').insert(row).select('*').single(),
    'create event',
  );
  const event = mapEvent(created);

  await recordAudit({
    family_id: event.family_id,
    action: 'created event',
    target_type: 'event',
    target_id: event.id,
    target_name: event.title,
    details: `Scheduled "${event.title}" on ${event.event_date}.`,
  });

  return event;
}

export async function updateEvent(
  eventId: string,
  updates: EventUpdates,
): Promise<FamilyEvent> {
  let eventDate: string | null | undefined;
  if (updates.event_date !== undefined) {
    eventDate = toDbDate(updates.event_date);
    if (!eventDate) {
      throw new DbError('update event: a valid event date is required');
    }
  }

  const row = defined({
    title: updates.title?.trim(),
    event_type: updates.event_type,
    event_date: eventDate ?? undefined,
    location:
      updates.location === undefined
        ? undefined
        : updates.location.trim() || null,
    description:
      updates.description === undefined
        ? undefined
        : updates.description.trim() || null,
    associated_person_ids: updates.associated_person_ids,
  });

  if (Object.keys(row).length === 0) {
    const current = await queryOne<EventRow>(
      db().from('events').select('*').eq('id', eventId).single(),
      'load event',
    );
    return mapEvent(current);
  }

  const updated = await queryOne<EventRow>(
    db()
      .from('events')
      .update(row)
      .eq('id', eventId)
      .select('*')
      .single(),
    'update event',
  );
  const event = mapEvent(updated);

  await recordAudit({
    family_id: event.family_id,
    action: 'updated event',
    target_type: 'event',
    target_id: event.id,
    target_name: event.title,
    details: `Changed ${Object.keys(row).join(', ')}.`,
  });

  return event;
}

export async function deleteEvent(eventId: string): Promise<void> {
  const { data: current, error } = await db()
    .from('events')
    .select('*')
    .eq('id', eventId)
    .maybeSingle<EventRow>();
  if (error) throw new DbError('load event', error);
  // Already gone (double click, or removed by another admin): nothing to do.
  if (!current) return;

  // Row-level security blocks a delete silently, without raising an error.
  const removed = await deleteReturning(
    db().from('events').delete().eq('id', eventId).select('id'),
    'delete event',
  );
  if (!removed) {
    if (await isGone('events', eventId)) return;
    throw new DbError(
      'The event was not deleted. Only admins of this family can delete it',
    );
  }

  await recordAudit({
    family_id: current.family_id,
    action: 'deleted event',
    target_type: 'event',
    target_id: eventId,
    target_name: current.title,
    details: `Removed the event "${current.title}".`,
  });
}
