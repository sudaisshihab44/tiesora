import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Users,
  GitBranch,
  AlertTriangle,
  Eye,
  CheckCircle,
  X,
  Save,
  Trash2,
  Link,
  Edit2,
  ChevronRight,
  AlertCircle,
  HelpCircle,
  Download,
} from 'lucide-react';
import { db, queryAll } from '../../services/db/core';
import {
  ExtractedFamilyMember,
  ExtractedRelationship,
  ImportConflict,
  VerificationStatus,
  FamilyImportJob,
} from '../../types';
import { ExtractedTreePreview } from './ExtractedTreePreview';
import { DuplicateCheckPanel } from './DuplicateCheckPanel';
import {
  decisionKey,
  linksToSkippedPeople,
  reviewDuplicates,
  type MemberReview,
  type TreeData,
} from '../../services/importDuplicates';
import {
  approveImport,
  loadTree,
  skipAsExisting,
  undoSkip,
} from '../../services/importApproval';
import {
  calculatePersonConfidence,
  calculateRelationshipConfidence,
  updatePersonVerificationStatus,
  mergeExtractedPeople,
  resolveConflict,
  getVerificationStats,
} from '../../services/extractionVerification';

interface ImportReviewDashboardProps {
  jobId: string;
  familyId: string;
  onClose: () => void;
  /** Given the links that skipping people leaves out, to list after the import. */
  onApprove: () => void;
  /** Why the last import attempt did not run. */
  importError?: string | null;
  /** "Different person" answers. Held by the parent so a retry keeps them. */
  addAsNew: ReadonlySet<string>;
  onAddAsNewChange: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
}

type TabType = 'members' | 'relationships' | 'conflicts' | 'preview';

interface EditingMember extends ExtractedFamilyMember {
  isEditing?: boolean;
}

interface EditingRelationship extends ExtractedRelationship {
  isEditing?: boolean;
}

/** For the console: database error "details" can hold whole rows of people. */
const reason = (err: unknown) => (err as { message?: string } | null)?.message ?? 'unknown error';

export const ImportReviewDashboard: React.FC<ImportReviewDashboardProps> = ({
  jobId,
  familyId,
  onClose,
  onApprove,
  importError,
  addAsNew,
  onAddAsNewChange,
}) => {
  const supabase = db();
  const [activeTab, setActiveTab] = useState<TabType>('members');
  const [job, setJob] = useState<FamilyImportJob | null>(null);
  const [members, setMembers] = useState<EditingMember[]>([]);
  const [relationships, setRelationships] = useState<EditingRelationship[]>([]);
  const [conflicts, setConflicts] = useState<ImportConflict[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(importError ?? null);
  // Approval stays blocked while the review data or the current tree is missing.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tree, setTree] = useState<TreeData | null>(null);
  const approving = useRef(false);
  const [selectedMember, setSelectedMember] = useState<string | null>(null);
  const [mergeMode, setMergeMode] = useState(false);
  const [selectedForMerge, setSelectedForMerge] = useState<string[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  useEffect(() => {
    loadReviewData();
  }, [jobId]);

  /** `quiet` refreshes behind the screen, keeping the tab and open forms. */
  const loadReviewData = async (quiet = false) => {
    try {
      if (!quiet) {
        setLoading(true);
        setTree(null);
      }
      setError(importError ?? null);
      setLoadError(null);

      // Get current user
      const { data: { user } } = await supabase.auth.getUser();
      setCurrentUserId(user?.id ?? null);

      // Load job details
      const { data: jobData, error: jobError } = await supabase
        .from('family_import_jobs')
        .select('*')
        .eq('id', jobId)
        .single();

      if (jobError) {
        console.error('❌ [ImportReview] Job query error:', {
          message: jobError.message,
          code: jobError.code,
          details: jobError.details,
          hint: jobError.hint,
        });
        throw new Error(`Failed to load import job: ${jobError.message} (${jobError.code})`);
      }
      
      setJob(jobData as FamilyImportJob);

      // Load extracted members
      const membersData = await queryAll<EditingMember>(
        (from, to) =>
          supabase
            .from('extracted_family_members')
            .select('*', { count: 'exact' })
            .eq('import_job_id', jobId)
            .order('generation_level', { ascending: true, nullsFirst: false })
            .order('full_name', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to),
        'Failed to load extracted members',
      );

      setMembers(membersData);

      // Load extracted relationships
      const relationshipsData = await queryAll<EditingRelationship>(
        (from, to) =>
          supabase
            .from('extracted_relationships')
            .select('*', { count: 'exact' })
            .eq('import_job_id', jobId)
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to),
        'Failed to load extracted relationships',
      );

      setRelationships(relationshipsData);

      // Load conflicts
      const { data: conflictsData, error: conflictsError } = await supabase
        .from('import_conflicts')
        .select('*')
        .eq('import_job_id', jobId)
        .eq('resolution_status', 'pending')
        .order('created_at', { ascending: false });

      if (conflictsError) {
        throw new Error(`Failed to load conflicts: ${conflictsError.message}`);
      }
      setConflicts((conflictsData || []) as ImportConflict[]);

      // The people already in the tree, for the duplicate check
      setTree(await loadTree(familyId));
    } catch (err) {
      console.error('❌ [ImportReview] Error loading review data:', reason(err));
      const errorMessage = err instanceof Error ? err.message : 'Failed to load review data';
      setError(errorMessage);
      setLoadError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const recordReviewHistory = async (
    action: string,
    targetType: 'person' | 'relationship' | 'conflict' | 'job',
    targetId: string | null,
    changes?: unknown,
    notes?: string,
  ) => {
    if (!currentUserId) return;

    const { error } = await supabase.from('import_review_history').insert({
      import_job_id: jobId,
      reviewed_by: currentUserId,
      action,
      target_type: targetType,
      target_id: targetId,
      changes: changes ?? null,
      notes: notes ?? null,
    });

    if (error) {
      console.warn('[ImportReview] Could not write review history:', error.message);
    }
  };

  const handleUpdateMember = async (
    memberId: string,
    updates: Partial<ExtractedFamilyMember>,
  ): Promise<boolean> => {
    try {
      setSaving(true);

      const dbUpdates: Partial<ExtractedFamilyMember> = { ...updates };
      delete (dbUpdates as { isEditing?: boolean }).isEditing;

      // Recalculate confidence if data changed
      const member = members.find(m => m.id === memberId);
      if (member) {
        const updatedMember = { ...member, ...dbUpdates };
        const metrics = calculatePersonConfidence(updatedMember);
        dbUpdates.confidence_score = metrics.overall;

        // Auto-update verification status based on new confidence, but never
        // over a status chosen now, or a person the admin left out.
        const keepStatus =
          (updates.verification_status !== undefined &&
            updates.verification_status !== member.verification_status) ||
          member.verification_status === 'duplicate' ||
          member.verification_status === 'rejected';
        if (keepStatus) {
          // leave it
        } else if (metrics.overall >= 0.9) {
          dbUpdates.verification_status = 'verified';
        } else if (metrics.overall >= 0.6) {
          dbUpdates.verification_status = 'needs_review';
        }
      }

      const { error } = await supabase
        .from('extracted_family_members')
        .update(dbUpdates)
        .eq('id', memberId);

      if (error) throw error;

      // Update local state
      setMembers(prev =>
        prev.map(m => (m.id === memberId ? { ...m, ...dbUpdates, isEditing: false } : m))
      );

      await recordReviewHistory(
        'person_edited',
        'person',
        memberId,
        dbUpdates,
        'Manual edit by admin',
      );
      return true;
    } catch (err) {
      console.error('Error updating member:', reason(err));
      setError(reason(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateRelationship = async (
    relationshipId: string,
    updates: Partial<ExtractedRelationship>
  ): Promise<boolean> => {
    try {
      setSaving(true);

      const dbUpdates: Partial<ExtractedRelationship> = { ...updates };
      delete (dbUpdates as { isEditing?: boolean }).isEditing;

      // Recalculate confidence if data changed
      const relationship = relationships.find(r => r.id === relationshipId);
      if (relationship) {
        const updatedRelationship = { ...relationship, ...dbUpdates };
        const sourceMember = members.find(
          m => m.id === updatedRelationship.source_extracted_id,
        );
        const targetMember = members.find(
          m => m.id === updatedRelationship.target_extracted_id,
        );
        const newConfidence = calculateRelationshipConfidence(
          updatedRelationship,
          sourceMember,
          targetMember,
        );
        dbUpdates.confidence_score = newConfidence;

        if (newConfidence >= 0.85) {
          dbUpdates.verification_status = 'verified';
        } else if (newConfidence >= 0.6) {
          dbUpdates.verification_status = 'needs_review';
        }
      }

      const { error } = await supabase
        .from('extracted_relationships')
        .update(dbUpdates)
        .eq('id', relationshipId);

      if (error) throw error;

      setRelationships(prev =>
        prev.map(r => (r.id === relationshipId ? { ...r, ...dbUpdates, isEditing: false } : r))
      );

      await recordReviewHistory(
        'relationship_edited',
        'relationship',
        relationshipId,
        dbUpdates,
        'Manual edit by admin',
      );
      return true;
    } catch (err) {
      console.error('Error updating relationship:', reason(err));
      setError(reason(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMember = async (memberId: string) => {
    if (!confirm('Are you sure you want to delete this person? This will also remove related relationships.')) {
      return;
    }

    try {
      setSaving(true);

      // Delete relationships involving this person
      const { error: linkError } = await supabase
        .from('extracted_relationships')
        .delete()
        .eq('import_job_id', jobId)
        .or(`source_extracted_id.eq.${memberId},target_extracted_id.eq.${memberId}`);
      if (linkError) throw linkError;

      // Delete the person
      const { error } = await supabase
        .from('extracted_family_members')
        .delete()
        .eq('id', memberId);

      if (error) throw error;

      setMembers(prev => prev.filter(m => m.id !== memberId));
      setRelationships(prev =>
        prev.filter(
          r =>
            r.source_extracted_id !== memberId &&
            r.target_extracted_id !== memberId,
        ),
      );

      await recordReviewHistory(
        'person_rejected',
        'person',
        memberId,
        undefined,
        'Deleted by admin',
      );
    } catch (err) {
      console.error('Error deleting member:', reason(err));
      setError(err instanceof Error ? err.message : 'Failed to delete member');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRelationship = async (relationshipId: string) => {
    if (!confirm('Are you sure you want to delete this relationship?')) {
      return;
    }

    try {
      setSaving(true);

      const { error } = await supabase
        .from('extracted_relationships')
        .delete()
        .eq('id', relationshipId);

      if (error) throw error;

      setRelationships(prev => prev.filter(r => r.id !== relationshipId));

      await recordReviewHistory(
        'relationship_rejected',
        'relationship',
        relationshipId,
        undefined,
        'Deleted by admin',
      );
    } catch (err) {
      console.error('Error deleting relationship:', reason(err));
      setError(err instanceof Error ? err.message : 'Failed to delete relationship');
    } finally {
      setSaving(false);
    }
  };

  const handleMergeMembers = async () => {
    if (selectedForMerge.length < 2) {
      alert('Please select at least 2 people to merge');
      return;
    }

    try {
      setSaving(true);

      // The record kept decides whether the person is imported, so never keep
      // a rejected or uncertain one over a good one.
      const order = ['duplicate', 'verified', 'needs_review', 'uncertain', 'rejected'];
      const rank = (id: string) =>
        order.indexOf(members.find(m => m.id === id)?.verification_status ?? 'rejected');
      const [primaryId, ...duplicateIds] = [...selectedForMerge].sort((a, b) => rank(a) - rank(b));

      for (const duplicateId of duplicateIds) {
        const result = await mergeExtractedPeople(primaryId, duplicateId, {
          keepPrimary: false,
          preserveAllSources: true,
          preferHigherConfidence: true,
        });
        if (!result.ok) {
          throw new Error(result.error ?? 'Failed to merge records');
        }
      }

      await recordReviewHistory(
        'person_merged',
        'person',
        primaryId,
        { mergedIds: duplicateIds },
        'Merged duplicate records',
      );

      setMergeMode(false);
      setSelectedForMerge([]);
      await loadReviewData();
    } catch (err) {
      console.error('Error merging members:', reason(err));
      // A merge can stop half way: show what is really saved.
      await loadReviewData();
      setError(err instanceof Error ? err.message : 'Failed to merge members');
    } finally {
      setSaving(false);
    }
  };

  const handleResolveConflict = async (conflict: ImportConflict, resolution: 'keep_extracted' | 'keep_existing' | 'merge') => {
    try {
      setSaving(true);

      const result = await resolveConflict(
        conflict.id,
        'resolved',
        `Resolution: ${resolution}`,
      );
      if (!result.ok) {
        throw new Error(result.error ?? 'Failed to resolve conflict');
      }

      setConflicts(prev => prev.filter(c => c.id !== conflict.id));

      await recordReviewHistory(
        'conflict_resolved',
        'conflict',
        conflict.id,
        { resolution },
        `Conflict resolved: ${resolution}`,
      );
    } catch (err) {
      console.error('Error resolving conflict:', reason(err));
      setError(err instanceof Error ? err.message : 'Failed to resolve conflict');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyMember = async (memberId: string, status: VerificationStatus) => {
    await handleUpdateMember(memberId, { verification_status: status });
  };

  const reviews = useMemo(
    () => (tree ? reviewDuplicates(members, relationships, tree, addAsNew) : []),
    [members, relationships, tree, addAsNew],
  );
  const skippedLinks = useMemo(
    () => (tree ? linksToSkippedPeople(members, relationships, tree) : []),
    [members, relationships, tree],
  );
  const undecided = reviews.filter(r => r.needsDecision).length;

  const handleSkipDuplicate = async (memberId: string, personId: string) => {
    try {
      setSaving(true);
      await skipAsExisting(memberId, personId);
      setMembers(prev =>
        prev.map(m =>
          m.id === memberId
            ? { ...m, verification_status: 'duplicate', potential_duplicate_of: personId }
            : m,
        ),
      );
      await recordReviewHistory(
        'person_edited',
        'person',
        memberId,
        { duplicateDecision: 'skip', existingPersonId: personId },
        'Skipped: already in the tree',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that decision');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAsNew = async (review: MemberReview) => {
    try {
      setSaving(true);
      if (review.skippedAs || review.brokenSkip) {
        await undoSkip(review.memberId);
        setMembers(prev =>
          prev.map(m =>
            m.id === review.memberId
              ? { ...m, verification_status: 'needs_review', potential_duplicate_of: undefined }
              : m,
          ),
        );
      }
      onAddAsNewChange(prev => {
        const next = new Set(prev);
        review.matches.forEach(m => next.add(decisionKey(review.memberId, m.personId)));
        return next;
      });
      await recordReviewHistory(
        'person_edited',
        'person',
        review.memberId,
        { duplicateDecision: 'add_as_new', notPeople: review.matches.map(m => m.personId) },
        'Added as a different person',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that decision');
    } finally {
      setSaving(false);
    }
  };

  const handleApproveImport = async () => {
    // Set before any await, so a double click cannot run the import twice.
    if (approving.current) return;
    approving.current = true;

    try {
      setSaving(true);
      setError(null);

      const approved = await approveImport(jobId, familyId, addAsNew, ({ possible, skippedLinks: attached, impossibleDates }) => {
        const questions: string[] = [];
        if (impossibleDates.length > 0) {
          questions.push(
            `These have a death date before the birth date and will NOT be imported: ${impossibleDates.join(', ')}.`,
          );
        }
        if (conflicts.length > 0) {
          questions.push(`There are ${conflicts.length} unresolved conflicts.`);
        }
        const uncertain = members.filter(m => m.verification_status === 'uncertain').length;
        if (uncertain > 0) {
          questions.push(`${uncertain} uncertain people will NOT be imported, nor will their links.`);
        }
        if (possible.length > 0) {
          questions.push(
            `These have the same name as someone in the tree and will be added again: ${possible
              .map(p => p.memberName)
              .join(', ')}.`,
          );
        }
        if (attached.length > 0) {
          questions.push(`${attached.length} new links will be added to people already in the tree (listed above).`);
        }
        return questions.length === 0 || window.confirm(`${questions.join('\n\n')}\n\nImport anyway?`);
      });
      if (!approved) return;

      await recordReviewHistory(
        'job_approved',
        'job',
        jobId,
        undefined,
        'Import approved by admin',
      );

      onApprove();
    } catch (err) {
      console.error('Error approving import:', reason(err));
      // Refresh so the screen shows whatever blocked it.
      await loadReviewData(true);
      setError(reason(err));
    } finally {
      approving.current = false;
      setSaving(false);
    }
  };

  const getVerificationIcon = (status: VerificationStatus | 'conflicting') => {
    switch (status) {
      case 'verified':
        return <CheckCircle className="w-4 h-4 text-green-600" />;
      case 'needs_review':
        return <HelpCircle className="w-4 h-4 text-yellow-600" />;
      case 'uncertain':
        return <AlertCircle className="w-4 h-4 text-red-600" />;
      case 'conflicting':
        return <AlertTriangle className="w-4 h-4 text-orange-600" />;
      default:
        return null;
    }
  };

  const getConfidenceColor = (confidence: number) => {
    if (confidence >= 0.85) return 'text-green-600 bg-green-50';
    if (confidence >= 0.60) return 'text-yellow-600 bg-yellow-50';
    return 'text-red-600 bg-red-50';
  };

  const stats = useMemo(() => {
    const verifiedCount = members.filter(m => m.verification_status === 'verified').length;
    const needsReviewCount = members.filter(m => m.verification_status === 'needs_review').length;
    const uncertainCount = members.filter(m => m.verification_status === 'uncertain').length;
    
    // Calculate average confidence
    const allConfidences = [
      ...members.map(m => m.confidence_score || 0),
      ...relationships.map(r => r.confidence_score || 0),
    ].filter(c => c > 0);
    
    const averageConfidence = allConfidences.length > 0
      ? allConfidences.reduce((a, b) => a + b, 0) / allConfidences.length
      : 0;

    return {
      verifiedCount,
      needsReviewCount,
      uncertainCount,
      averageConfidence,
    };
  }, [members, relationships]);

  if (loading) {
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
        <div className="bg-white rounded-lg p-8">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading review data...</p>
        </div>
      </div>
    );
  }

  // Show error state if data failed to load
  if (error && members.length === 0) {
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
        <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl p-8">
          <div className="text-center">
            <AlertCircle className="w-16 h-16 text-red-600 mx-auto mb-4" />
            <h2 className="text-2xl font-bold text-gray-900 mb-2">Failed to Load Review Data</h2>
            <p className="text-gray-600 mb-4">{error}</p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => loadReviewData()}
                className="px-6 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
              >
                Retry
              </button>
              <button
                onClick={onClose}
                className="px-6 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Show empty state if no data extracted
  if (members.length === 0 && relationships.length === 0 && !loading) {
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
        <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl p-8">
          <div className="text-center">
            <AlertTriangle className="w-16 h-16 text-yellow-600 mx-auto mb-4" />
            <h2 className="text-2xl font-bold text-gray-900 mb-2">No Data Extracted</h2>
            <p className="text-gray-600 mb-2">The PDF processing completed but no family members or relationships were found.</p>
            <p className="text-sm text-gray-500 mb-4">
              This could happen if:
              <ul className="list-disc list-inside text-left max-w-md mx-auto mt-2">
                <li>The PDF contains only images without text</li>
                <li>The document format is not recognized</li>
                <li>The AI extraction failed</li>
              </ul>
            </p>
            <button
              onClick={onClose}
              className="px-6 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-7xl h-[90vh] flex flex-col">
        {/* Header */}
        <div className="p-6 border-b border-gray-200">
          <div className="flex justify-between items-start">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">Review Import</h2>
              <p className="text-sm text-gray-600 mt-1">
                {job?.file_name} • {members.length} people • {relationships.length} relationships
              </p>
              {conflicts.length > 0 && (
                <p className="text-sm text-red-600 mt-1 flex items-center gap-1">
                  <AlertTriangle className="w-4 h-4" />
                  {conflicts.length} unresolved conflict{conflicts.length !== 1 ? 's' : ''}
                </p>
              )}
            </div>
            <button
              onClick={onClose}
              className="text-gray-400 hover:text-gray-600 transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-4 gap-4 mt-4">
            <div className="bg-green-50 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-green-800">Verified</span>
                <CheckCircle className="w-4 h-4 text-green-600" />
              </div>
              <p className="text-2xl font-bold text-green-900 mt-1">{stats.verifiedCount}</p>
            </div>
            <div className="bg-yellow-50 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-yellow-800">Needs Review</span>
                <HelpCircle className="w-4 h-4 text-yellow-600" />
              </div>
              <p className="text-2xl font-bold text-yellow-900 mt-1">{stats.needsReviewCount}</p>
            </div>
            <div className="bg-red-50 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-red-800">Uncertain</span>
                <AlertCircle className="w-4 h-4 text-red-600" />
              </div>
              <p className="text-2xl font-bold text-red-900 mt-1">{stats.uncertainCount}</p>
            </div>
            <div className="bg-blue-50 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-blue-800">Avg Confidence</span>
              </div>
              <p className="text-2xl font-bold text-blue-900 mt-1">
                {(stats.averageConfidence * 100).toFixed(0)}%
              </p>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="border-b border-gray-200">
          <div className="flex gap-4 px-6">
            <button
              onClick={() => setActiveTab('members')}
              className={`py-3 px-4 border-b-2 font-medium transition-colors ${
                activeTab === 'members'
                  ? 'border-emerald-600 text-emerald-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4" />
                <span>Members ({members.length})</span>
              </div>
            </button>
            <button
              onClick={() => setActiveTab('relationships')}
              className={`py-3 px-4 border-b-2 font-medium transition-colors ${
                activeTab === 'relationships'
                  ? 'border-emerald-600 text-emerald-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4" />
                <span>Relationships ({relationships.length})</span>
              </div>
            </button>
            <button
              onClick={() => setActiveTab('conflicts')}
              className={`py-3 px-4 border-b-2 font-medium transition-colors ${
                activeTab === 'conflicts'
                  ? 'border-emerald-600 text-emerald-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                <span>Conflicts ({conflicts.length})</span>
              </div>
            </button>
            <button
              onClick={() => setActiveTab('preview')}
              className={`py-3 px-4 border-b-2 font-medium transition-colors ${
                activeTab === 'preview'
                  ? 'border-emerald-600 text-emerald-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4" />
                <span>Preview</span>
              </div>
            </button>
          </div>
        </div>

        {/* Error Display */}
        {error && (
          <div className="mx-6 mt-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm text-red-800">{error}</p>
            </div>
            <button
              onClick={() => setError(null)}
              className="text-red-400 hover:text-red-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loadError && (
          <div className="mx-6 mt-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-center gap-3">
            <p className="flex-1 text-sm text-red-800">
              Import is blocked: it cannot be checked against the current tree. {loadError}
            </p>
            <button onClick={() => loadReviewData()} className="px-3 py-1 rounded-lg bg-red-600 text-white text-sm">
              Retry
            </button>
          </div>
        )}
        {job?.processing_error && (
          <p className="mx-6 mt-4 p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-sm text-yellow-900">
            Check the PDF: {job.processing_error}
          </p>
        )}

        {/* Content */}
        <div className="flex-1 overflow-auto p-6">
          <DuplicateCheckPanel
            reviews={reviews}
            skippedLinks={skippedLinks}
            addAsNew={addAsNew}
            disabled={saving}
            onSkip={handleSkipDuplicate}
            onAddAsNew={handleAddAsNew}
          />
          {activeTab === 'members' && (
            <MembersTab
              members={members}
              onUpdate={handleUpdateMember}
              onDelete={handleDeleteMember}
              onVerify={handleVerifyMember}
              mergeMode={mergeMode}
              selectedForMerge={selectedForMerge}
              onToggleMergeMode={() => {
                setMergeMode(!mergeMode);
                setSelectedForMerge([]);
              }}
              onToggleSelect={(id) => {
                setSelectedForMerge(prev =>
                  prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
                );
              }}
              onMerge={handleMergeMembers}
              getVerificationIcon={getVerificationIcon}
              getConfidenceColor={getConfidenceColor}
            />
          )}

          {activeTab === 'relationships' && (
            <RelationshipsTab
              relationships={relationships}
              members={members}
              onUpdate={handleUpdateRelationship}
              onDelete={handleDeleteRelationship}
              getVerificationIcon={getVerificationIcon}
              getConfidenceColor={getConfidenceColor}
            />
          )}

          {activeTab === 'conflicts' && (
            <ConflictsTab
              conflicts={conflicts}
              members={members}
              onResolve={handleResolveConflict}
            />
          )}

          {activeTab === 'preview' && (
            <ExtractedTreePreview members={members} relationships={relationships} />
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-gray-200 p-6 bg-gray-50">
          <div className="flex justify-between items-center">
            <div className="flex gap-3">
              <button
                onClick={onClose}
                disabled={saving}
                className="px-6 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
            {undecided > 0 && (
              <p className="text-sm text-orange-700">
                Decide on {undecided} {undecided === 1 ? 'person' : 'people'} already in the tree first.
              </p>
            )}
            <button
              onClick={handleApproveImport}
              disabled={saving || !tree || !!loadError || undecided > 0}
              className="px-6 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {saving ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                  <span>Processing...</span>
                </>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" />
                  <span>Approve & Import</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// Members Tab Component
interface MembersTabProps {
  members: EditingMember[];
  onUpdate: (id: string, updates: Partial<ExtractedFamilyMember>) => Promise<boolean>;
  onDelete: (id: string) => void;
  onVerify: (id: string, status: VerificationStatus) => void;
  mergeMode: boolean;
  selectedForMerge: string[];
  onToggleMergeMode: () => void;
  onToggleSelect: (id: string) => void;
  onMerge: () => void;
  getVerificationIcon: (status: VerificationStatus | 'conflicting') => React.ReactNode;
  getConfidenceColor: (confidence: number) => string;
}

const MembersTab: React.FC<MembersTabProps> = ({
  members,
  onUpdate,
  onDelete,
  onVerify,
  mergeMode,
  selectedForMerge,
  onToggleMergeMode,
  onToggleSelect,
  onMerge,
  getVerificationIcon,
  getConfidenceColor,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<ExtractedFamilyMember>>({});

  const handleStartEdit = (member: EditingMember) => {
    setEditingId(member.id);
    setEditForm(member);
  };

  const handleSaveEdit = async () => {
    if (editingId) {
      // Only the fields on this form, so nothing else is written back stale.
      // An emptied box means "no value": the database rejects ''.
      const updates = {
        full_name: editForm.full_name,
        gender: editForm.gender || null,
        birth_date: editForm.birth_date || null,
        death_date: editForm.death_date || null,
        generation_label: editForm.generation_label || null,
        branch: editForm.branch || null,
      } as Partial<ExtractedFamilyMember>;
      // Keep the form open, with what was typed, if it could not be saved.
      if (!(await onUpdate(editingId, updates))) return;
      setEditingId(null);
      setEditForm({});
    }
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditForm({});
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-lg font-semibold text-gray-900">Family Members</h3>
        <div className="flex gap-2">
          {mergeMode && selectedForMerge.length >= 2 && (
            <button
              onClick={onMerge}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-2"
            >
              <Link className="w-4 h-4" />
              Merge {selectedForMerge.length} Selected
            </button>
          )}
          <button
            onClick={onToggleMergeMode}
            className={`px-4 py-2 rounded-lg transition-colors flex items-center gap-2 ${
              mergeMode
                ? 'bg-gray-600 text-white hover:bg-gray-700'
                : 'border border-gray-300 text-gray-700 hover:bg-gray-50'
            }`}
          >
            <Link className="w-4 h-4" />
            {mergeMode ? 'Cancel Merge' : 'Merge Mode'}
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {members.map(member => (
          <div
            key={member.id}
            className={`border rounded-lg p-4 transition-colors ${
              mergeMode && selectedForMerge.includes(member.id)
                ? 'border-blue-500 bg-blue-50'
                : 'border-gray-200 bg-white hover:border-gray-300'
            }`}
          >
            {editingId === member.id ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={editForm.full_name || ''}
                      onChange={e => setEditForm({ ...editForm, full_name: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Gender
                    </label>
                    <select
                      value={editForm.gender || ''}
                      onChange={e => setEditForm({ ...editForm, gender: e.target.value as ExtractedFamilyMember['gender'] })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="">Unknown</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Birth Date
                    </label>
                    <input
                      type="text"
                      value={editForm.birth_date || ''}
                      onChange={e => setEditForm({ ...editForm, birth_date: e.target.value })}
                      placeholder="YYYY-MM-DD"
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Death Date
                    </label>
                    <input
                      type="text"
                      value={editForm.death_date || ''}
                      onChange={e => setEditForm({ ...editForm, death_date: e.target.value })}
                      placeholder="YYYY-MM-DD"
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Generation
                    </label>
                    <input
                      type="text"
                      value={editForm.generation_label || ''}
                      onChange={e => setEditForm({ ...editForm, generation_label: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Branch
                    </label>
                    <input
                      type="text"
                      value={editForm.branch || ''}
                      onChange={e => setEditForm({ ...editForm, branch: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={handleCancelEdit}
                    className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveEdit}
                    className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 flex items-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    Save Changes
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-start justify-between">
                <div className="flex items-start gap-3 flex-1">
                  {mergeMode && (
                    <input
                      type="checkbox"
                      checked={selectedForMerge.includes(member.id)}
                      onChange={() => onToggleSelect(member.id)}
                      className="mt-1 w-4 h-4 text-emerald-600 focus:ring-emerald-500 border-gray-300 rounded"
                    />
                  )}
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <h4 className="font-semibold text-gray-900">{member.full_name}</h4>
                      {getVerificationIcon(member.verification_status)}
                      <span
                        className={`px-2 py-1 rounded text-xs font-medium ${getConfidenceColor(
                          member.confidence_score ?? 0
                        )}`}
                      >
                        {((member.confidence_score ?? 0) * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-gray-600">
                      {member.gender && <div>Gender: {member.gender}</div>}
                      {member.birth_date && <div>Born: {member.birth_date}</div>}
                      {member.death_date && <div>Died: {member.death_date}</div>}
                      {member.generation_label && <div>Generation: {member.generation_label}</div>}
                      {member.branch && <div>Branch: {member.branch}</div>}
                    </div>
                    {member.admin_notes && (
                      <p className="mt-2 text-sm text-gray-500 italic">{member.admin_notes}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {(member.verification_status === 'duplicate' ||
                    member.verification_status === 'rejected') && (
                    <span className="text-xs text-gray-500">Not imported</span>
                  )}
                  {!['verified', 'duplicate'].includes(member.verification_status) && (
                    <button
                      onClick={() => onVerify(member.id, 'verified')}
                      className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                      title="Verify"
                    >
                      <CheckCircle className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={() => handleStartEdit(member)}
                    className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                    title="Edit"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onDelete(member.id)}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// Relationships Tab Component
interface RelationshipsTabProps {
  relationships: EditingRelationship[];
  members: ExtractedFamilyMember[];
  onUpdate: (id: string, updates: Partial<ExtractedRelationship>) => Promise<boolean>;
  onDelete: (id: string) => void;
  getVerificationIcon: (status: VerificationStatus | 'conflicting') => React.ReactNode;
  getConfidenceColor: (confidence: number) => string;
}

const RelationshipsTab: React.FC<RelationshipsTabProps> = ({
  relationships,
  members,
  onUpdate,
  onDelete,
  getVerificationIcon,
  getConfidenceColor,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<ExtractedRelationship>>({});

  const getMemberName = (id?: string | null) => {
    const member = members.find(m => m.id === id);
    return member?.full_name || 'Unknown';
  };

  const handleStartEdit = (relationship: ExtractedRelationship) => {
    setEditingId(relationship.id);
    setEditForm(relationship);
  };

  const handleSaveEdit = async () => {
    if (editingId) {
      // Only the fields on this form, so nothing else is written back stale.
      const updates = {
        relationship_type: editForm.relationship_type,
        relationship_notes: editForm.relationship_notes || null,
      } as Partial<ExtractedRelationship>;
      // Keep the form open, with what was typed, if it could not be saved.
      if (!(await onUpdate(editingId, updates))) return;
      setEditingId(null);
      setEditForm({});
    }
  };

  return (
    <div>
      <h3 className="text-lg font-semibold text-gray-900 mb-4">Relationships</h3>
      <div className="space-y-3">
        {relationships.map(relationship => (
          <div key={relationship.id} className="border border-gray-200 rounded-lg p-4 bg-white">
            {editingId === relationship.id ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Relationship Type
                    </label>
                    <select
                      value={editForm.relationship_type || ''}
                      onChange={e =>
                        setEditForm({
                          ...editForm,
                          relationship_type: e.target
                            .value as ExtractedRelationship['relationship_type'],
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="parent">Parent</option>
                      <option value="child">Child</option>
                      <option value="spouse">Spouse</option>
                      <option value="sibling">Sibling</option>
                      <option value="adoptive_parent">Adoptive Parent</option>
                      <option value="step_parent">Step Parent</option>
                      <option value="partner">Partner</option>
                      <option value="guardian">Guardian</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
                    <input
                      type="text"
                      value={editForm.relationship_notes || ''}
                      onChange={e => setEditForm({ ...editForm, relationship_notes: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => {
                      setEditingId(null);
                      setEditForm({});
                    }}
                    className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveEdit}
                    className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 flex items-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="font-medium text-gray-900">
                      {getMemberName(relationship.source_extracted_id)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-gray-400" />
                    <span className="text-emerald-600 font-medium">
                      {relationship.relationship_type.replace('_', ' ')}
                    </span>
                    <ChevronRight className="w-4 h-4 text-gray-400" />
                    <span className="font-medium text-gray-900">
                      {getMemberName(relationship.target_extracted_id)}
                    </span>
                    {getVerificationIcon(relationship.verification_status)}
                    <span
                      className={`px-2 py-1 rounded text-xs font-medium ${getConfidenceColor(
                        relationship.confidence_score ?? 0
                      )}`}
                    >
                      {((relationship.confidence_score ?? 0) * 100).toFixed(0)}%
                    </span>
                  </div>
                  {relationship.relationship_notes && (
                    <p className="text-sm text-gray-500 italic">{relationship.relationship_notes}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleStartEdit(relationship)}
                    className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                    title="Edit"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onDelete(relationship.id)}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// Conflicts Tab Component
interface ConflictsTabProps {
  conflicts: ImportConflict[];
  members: ExtractedFamilyMember[];
  onResolve: (
    conflict: ImportConflict,
    resolution: 'keep_extracted' | 'keep_existing' | 'merge'
  ) => void;
}

const ConflictsTab: React.FC<ConflictsTabProps> = ({ conflicts, members, onResolve }) => {
  if (conflicts.length === 0) {
    return (
      <div className="text-center py-12">
        <CheckCircle className="w-12 h-12 text-green-600 mx-auto mb-4" />
        <p className="text-lg font-medium text-gray-900">No Conflicts</p>
        <p className="text-gray-600">All extracted data is ready for import</p>
      </div>
    );
  }

  return (
    <div>
      <h3 className="text-lg font-semibold text-gray-900 mb-4">Conflicts to Resolve</h3>
      <div className="space-y-4">
        {conflicts.map(conflict => (
          <div
            key={conflict.id}
            className="border-2 border-orange-200 bg-orange-50 rounded-lg p-4"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-orange-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-2">
                  <span className="font-semibold text-gray-900">
                    {conflict.conflict_type.replace('_', ' ').toUpperCase()}
                  </span>
                </div>
                <p className="text-sm text-gray-700 mb-3">{conflict.description}</p>
                {conflict.evidence_text && (
                  <div className="bg-white rounded border border-orange-200 p-3 mb-3">
                    <pre className="text-xs text-gray-600 whitespace-pre-wrap">
                      {conflict.evidence_text}
                    </pre>
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={() => onResolve(conflict, 'keep_extracted')}
                    className="px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm"
                  >
                    Keep Extracted
                  </button>
                  <button
                    onClick={() => onResolve(conflict, 'keep_existing')}
                    className="px-3 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 text-sm"
                  >
                    Keep Existing
                  </button>
                  <button
                    onClick={() => onResolve(conflict, 'merge')}
                    className="px-3 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm"
                  >
                    Merge Both
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
