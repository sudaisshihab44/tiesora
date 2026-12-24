/**
 * Database side of the duplicate check and of approving an import.
 * Every failure throws, so an unchecked import is never approved.
 */

import { DbError, db, queryAll, queryMany } from './db/core';
import {
  decisionKey,
  linksToSkippedPeople,
  reviewDuplicates,
  type SkippedLink,
  type MemberReview,
  type StagedLink,
  type StagedPerson,
  type TreeData,
  type TreeLink,
  type TreePerson,
} from './importDuplicates';

/** Everyone in the family tree, with their links (read in pages). */
export async function loadTree(familyId: string): Promise<TreeData> {
  const [people, links] = await Promise.all([
    queryAll<TreePerson>(
      (from, to) =>
        db()
          .from('family_people')
          .select('id, full_name, gender', { count: 'exact' })
          .eq('family_id', familyId)
          .order('id', { ascending: true })
          .range(from, to),
      'Could not load the current tree',
    ),
    queryAll<TreeLink>(
      (from, to) =>
        db()
          .from('relationships')
          .select('id, source_person_id, target_person_id, relationship_type', { count: 'exact' })
          .eq('family_id', familyId)
          .order('id', { ascending: true })
          .range(from, to),
      'Could not load the current tree links',
    ),
  ]);
  return { people, links };
}

export async function loadStaged(jobId: string) {
  const [members, links] = await Promise.all([
    queryAll<StagedPerson>(
      (from, to) =>
        db()
          .from('extracted_family_members')
          .select('*', { count: 'exact' })
          .eq('import_job_id', jobId)
          .order('id', { ascending: true })
          .range(from, to),
      'Could not load extracted members',
    ),
    queryAll<StagedLink>(
      (from, to) =>
        db()
          .from('extracted_relationships')
          .select('*', { count: 'exact' })
          .eq('import_job_id', jobId)
          .order('id', { ascending: true })
          .range(from, to),
      'Could not load extracted relationships',
    ),
  ]);
  return { members, links };
}

/** "Already in the tree": the import function leaves 'duplicate' rows out. */
export async function skipAsExisting(memberId: string, personId: string): Promise<void> {
  const rows = await queryMany<{ id: string }>(
    db()
      .from('extracted_family_members')
      .update({
        verification_status: 'duplicate',
        potential_duplicate_of: personId,
        admin_edited: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', memberId)
      .select('id'),
    'Could not save that decision',
  );
  if (rows.length !== 1) throw new DbError('Could not save that decision: nothing was changed');
}

/** Undoes a skip so the person is imported as someone new. */
export async function undoSkip(memberId: string): Promise<void> {
  const rows = await queryMany<{ id: string }>(
    db()
      .from('extracted_family_members')
      .update({
        verification_status: 'needs_review',
        potential_duplicate_of: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', memberId)
      .select('id'),
    'Could not save that decision',
  );
  if (rows.length !== 1) throw new DbError('Could not save that decision: nothing was changed');
}

export interface ApprovalSummary {
  /** Name-only matches that will be added as new people unless the admin goes back. */
  possible: MemberReview[];
  /** New links to people who are already in the tree. */
  skippedLinks: SkippedLink[];
  /** The tree refuses these, so they would be left out of the import. */
  impossibleDates: string[];
}

/**
 * Reads the staging rows and the tree again, repeats the duplicate check and
 * only then marks the job approved. Returns null if `confirm` declined.
 */
export async function approveImport(
  jobId: string,
  familyId: string,
  addAsNew: ReadonlySet<string>,
  confirm: (summary: ApprovalSummary) => boolean,
): Promise<ApprovalSummary | null> {
  const [{ members, links }, tree] = await Promise.all([loadStaged(jobId), loadTree(familyId)]);
  const reviews = reviewDuplicates(members, links, tree, addAsNew);

  const undecided = reviews.filter(r => r.needsDecision);
  if (undecided.length > 0) {
    throw new DbError(
      `Not approved. Decide first for: ${undecided.map(r => r.memberName).join(', ')}`,
    );
  }

  const summary: ApprovalSummary = {
    possible: reviews.filter(
      r =>
        !r.skippedAs &&
        r.matches.some(
          m => m.strength === 'possible' && !addAsNew.has(decisionKey(r.memberId, m.personId)),
        ),
    ),
    skippedLinks: linksToSkippedPeople(members, links, tree),
    impossibleDates: members
      .filter(
        m =>
          !m.imported &&
          ['verified', 'needs_review'].includes(m.verification_status) &&
          m.birth_date &&
          m.death_date &&
          m.death_date < m.birth_date,
      )
      .map(m => m.full_name),
  };
  if (!confirm(summary)) return null;

  const updated = await queryMany<{ id: string }>(
    db()
      .from('family_import_jobs')
      .update({ status: 'approved', reviewed_at: new Date().toISOString() })
      .eq('id', jobId)
      .in('status', ['processed', 'reviewing', 'approved'])
      .select('id'),
    'Could not approve the import',
  );
  if (updated.length !== 1) {
    throw new DbError('This import can no longer be approved. It may already have been imported.');
  }
  return summary;
}
