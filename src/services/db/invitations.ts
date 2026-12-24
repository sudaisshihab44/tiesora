import type { Invitation, Role } from '../../types';
import { normalizeRole } from '../../types';
import { DbError, db, deleteReturning, queryAll, queryMany, queryOne } from './core';
import { recordAudit } from './auditLogs';
import { mapInvitation } from './mappers';
import type { InvitationRow } from './rows';

export interface ValidatedInvitation {
  familyId: string;
  familyName: string;
  role: Role;
}

export async function listInvitations(
  familyId: string,
): Promise<Invitation[]> {
  const rows = await queryAll<InvitationRow>(
    (from, to) =>
      db()
        .from('invitations')
        .select('*', { count: 'exact' })
        .eq('family_id', familyId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to),
    'load invitations',
  );
  return rows.map(mapInvitation);
}

/** Creates an invitation via the SECURITY DEFINER RPC and returns its token. */
export async function createInvitationToken(
  familyId: string,
  email: string,
  role: Role,
  expiresInDays = 7,
): Promise<string> {
  const { data, error } = await db().rpc('create_invitation', {
    p_family_id: familyId,
    p_email: email.trim().toLowerCase(),
    p_role: role,
    p_expires_in_days: expiresInDays,
  });

  if (error) throw new DbError('create invitation', error);

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.token) {
    throw new DbError('create invitation: the RPC did not return a token');
  }

  await recordAudit({
    family_id: familyId,
    action: 'created invitation',
    target_type: 'invitation',
    target_name: email.trim().toLowerCase(),
    details: `${role} invitation valid for ${expiresInDays} day${expiresInDays === 1 ? '' : 's'}.`,
  });

  return row.token as string;
}

/** Read-only validation used by the join screen. */
export async function validateInvitationToken(
  token: string,
): Promise<ValidatedInvitation> {
  const { data, error } = await db().rpc('validate_invitation', {
    p_token: token,
  });

  if (error) throw new DbError('validate invitation', error);

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    throw new DbError('Invalid, expired, or already-used invitation.');
  }

  return {
    familyId: row.family_id as string,
    familyName: row.family_name as string,
    role: normalizeRole(row.role as string),
  };
}

/** Accepts an invitation and creates the membership row server-side. */
export async function acceptInvitationToken(
  token: string,
  userId: string,
  email: string,
  userName: string,
): Promise<string> {
  const { data, error } = await db().rpc('accept_invitation', {
    p_token: token,
    p_user_id: userId,
    p_email: email,
    p_user_name: userName,
  });

  if (error) throw new DbError('accept invitation', error);

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.family_id) {
    throw new DbError('accept invitation: the RPC did not return a family id');
  }
  const familyId = row.family_id as string;

  await recordAudit({
    family_id: familyId,
    action: 'accepted invitation',
    target_type: 'invitation',
    target_name: userName || email,
    details: 'Accepted an invitation and joined the family.',
  });

  return familyId;
}

export async function revokeInvitation(
  invitationId: string,
): Promise<Invitation> {
  const updated = await queryOne<InvitationRow>(
    db()
      .from('invitations')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', invitationId)
      .select('*')
      .single(),
    'revoke invitation',
  );
  const invitation = mapInvitation(updated);

  await recordAudit({
    family_id: invitation.family_id,
    action: 'revoked invitation',
    target_type: 'invitation',
    target_id: invitation.id,
    target_name: invitation.email,
    details: `Revoked the pending ${invitation.role} invitation.`,
  });

  return invitation;
}

/** Cancels the unused invitations for an address in one family. */
export async function revokePendingInvitations(
  familyId: string,
  email: string,
): Promise<void> {
  const pending = await queryMany<{ id: string }>(
    db()
      .from('invitations')
      .select('id')
      .eq('family_id', familyId)
      .eq('email', email.trim().toLowerCase())
      .is('accepted_at', null)
      .is('revoked_at', null),
    'load invitations',
  );
  if (pending.length === 0) return;

  // Row-level security blocks an update silently, without raising an error.
  const revoked = await queryMany<{ id: string }>(
    db()
      .from('invitations')
      .update({ revoked_at: new Date().toISOString() })
      .in('id', pending.map((row) => row.id))
      .select('id'),
    'cancel invitations',
  );
  if (revoked.length < pending.length) {
    throw new DbError('Access was not removed: an unused invitation for this person could not be cancelled');
  }
}

export async function deleteInvitation(invitationId: string): Promise<void> {
  // Row-level security blocks a delete silently, without raising an error.
  const removed = await deleteReturning(
    db().from('invitations').delete().eq('id', invitationId).select('id'),
    'delete invitation',
  );
  if (!removed) throw new DbError('The invitation was not deleted');
}
