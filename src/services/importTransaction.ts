import { supabase } from './supabase';
import type {
  ExtractedFamilyMember,
  ExtractedRelationship,
  FamilyImportJob,
} from '../types';

/**
 * Import Transaction Service
 * Handles the secure, atomic import of approved family data from staging tables
 * into the main family database with full RLS enforcement and transaction safety.
 */

interface ImportResult {
  success: boolean;
  /** The import ran and was saved, even if some rows were left out. */
  committed: boolean;
  importedPeople: number;
  importedRelationships: number;
  errors: string[];
  personIdMapping: Record<string, string>; // extracted_id -> family_people.id
}

/**
 * Execute the complete import transaction for an approved job.
 * This function calls the PostgreSQL function to perform atomic import.
 * 
 * Flow:
 * 1. Verify the job is 'approved'. Only approveImport() sets that, after the
 *    check against people already in the tree (the database function itself
 *    also accepts 'processed', which has not been checked).
 * 2. Call PostgreSQL function import_approved_family_data
 * 3. Handle results and return detailed import information
 */
export async function executeImportTransaction(
  jobId: string,
  familyId: string
): Promise<ImportResult> {
  const result: ImportResult = {
    success: false,
    committed: false,
    importedPeople: 0,
    importedRelationships: 0,
    errors: [],
    personIdMapping: {},
  };

  try {
    if (!supabase) {
      throw new Error('Supabase client not initialized');
    }

    // Verify job is ready to import
    const { data: job, error: jobError } = await supabase
      .from('family_import_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('family_id', familyId)
      .single();

    if (jobError) throw new Error(`Failed to load import job: ${jobError.message}`);
    if (!job) throw new Error('Import job not found');
    if (job.status !== 'approved') {
      throw new Error(`Import job is not approved (status: ${job.status})`);
    }

    // Call PostgreSQL function to perform atomic import
    const { data, error } = await supabase.rpc('import_approved_family_data', {
      p_job_id: jobId,
      p_family_id: familyId,
    });

    if (error) {
      throw new Error(`Import transaction failed: ${error.message}`);
    }

    // Parse result from PostgreSQL function
    if (data) {
      result.committed = true;
      result.success = data.success || false;
      result.importedPeople = data.importedPeople || 0;
      result.importedRelationships = data.importedRelationships || 0;
      result.errors = data.errors || [];
      result.personIdMapping = data.personIdMapping || {};
    }

    return result;
  } catch (err) {
    // Fatal error
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    result.errors.push(errorMsg);

    // The reply can be lost after the database already saved the import, so ask
    // the job instead of overwriting its status.
    if (supabase) {
      const { data: job } = await supabase
        .from('family_import_jobs')
        .select('status, imported_person_count, imported_relationship_count, processing_error')
        .eq('id', jobId)
        .maybeSingle();
      if (job?.status === 'completed') {
        result.committed = true;
        result.importedPeople = job.imported_person_count || 0;
        result.importedRelationships = job.imported_relationship_count || 0;
        // The function saved its own list of rows it left out.
        result.errors = job.processing_error ? job.processing_error.split('; ') : [];
      }
    }

    return result;
  }
}

/** Groups the database function's per-row notes, which name nobody, into counts. */
export function summariseImportNotes(notes: string[]): string[] {
  const counts = new Map<string, number>();
  for (const note of notes) {
    const text = /^Skipped .*\bsibling\b/.test(note)
      ? 'Sibling links are not stored: the tree shows siblings through shared parents'
      : note;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts].map(([text, count]) => (count > 1 ? `${text} (${count})` : text));
}

/**
 * Get import job history for a family
 */
export async function getImportHistory(familyId: string): Promise<FamilyImportJob[]> {
  if (!supabase) {
    throw new Error('Supabase client not initialized');
  }

  const { data, error } = await supabase
    .from('family_import_jobs')
    .select('*')
    .eq('family_id', familyId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

/**
 * Get detailed import statistics
 */
export async function getImportStatistics(jobId: string) {
  if (!supabase) {
    throw new Error('Supabase client not initialized');
  }

  const { data: job, error: jobError } = await supabase
    .from('family_import_jobs')
    .select('*')
    .eq('id', jobId)
    .single();

  if (jobError) throw jobError;

  const { count: totalMembers } = await supabase
    .from('extracted_family_members')
    .select('*', { count: 'exact', head: true })
    .eq('import_job_id', jobId);

  const { count: verifiedMembers } = await supabase
    .from('extracted_family_members')
    .select('*', { count: 'exact', head: true })
    .eq('import_job_id', jobId)
    .eq('verification_status', 'verified');

  const { count: totalRelationships } = await supabase
    .from('extracted_relationships')
    .select('*', { count: 'exact', head: true })
    .eq('import_job_id', jobId);

  const { count: unresolvedConflicts } = await supabase
    .from('import_conflicts')
    .select('*', { count: 'exact', head: true })
    .eq('import_job_id', jobId)
    .eq('resolution_status', 'pending');

  return {
    job,
    totalMembers: totalMembers || 0,
    verifiedMembers: verifiedMembers || 0,
    totalRelationships: totalRelationships || 0,
    unresolvedConflicts: unresolvedConflicts || 0,
  };
}

/**
 * Cancel an import job and clean up staging data
 */
export async function cancelImportJob(jobId: string): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase client not initialized');
  }

  // Delete all related data
  await supabase.from('import_review_history').delete().eq('import_job_id', jobId);
  await supabase.from('import_conflicts').delete().eq('import_job_id', jobId);
  await supabase.from('extracted_relationships').delete().eq('import_job_id', jobId);
  await supabase.from('extracted_family_members').delete().eq('import_job_id', jobId);
  await supabase.from('family_import_pages').delete().eq('import_job_id', jobId);

  // Update job status
  await supabase
    .from('family_import_jobs')
    .update({ status: 'cancelled' })
    .eq('id', jobId);
}
