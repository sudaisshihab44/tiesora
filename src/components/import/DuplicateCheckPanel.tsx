import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { decisionKey, type SkippedLink, type MemberReview } from '../../services/importDuplicates';

interface DuplicateCheckPanelProps {
  reviews: MemberReview[];
  skippedLinks: SkippedLink[];
  addAsNew: ReadonlySet<string>;
  disabled: boolean;
  onSkip: (memberId: string, personId: string) => void;
  /** "Add as a different person", also used to undo a skip. */
  onAddAsNew: (review: MemberReview) => void;
}

export const DuplicateCheckPanel: React.FC<DuplicateCheckPanelProps> = ({
  reviews,
  skippedLinks,
  addAsNew,
  disabled,
  onSkip,
  onAddAsNew,
}) => {
  if (reviews.length === 0 && skippedLinks.length === 0) return null;
  const open = reviews.filter(r => r.needsDecision).length;

  return (
    <section className="mb-6 border-2 border-orange-200 bg-orange-50 rounded-lg p-4">
      <h3 className="flex items-center gap-2 font-semibold text-gray-900">
        <AlertTriangle className="w-4 h-4 text-orange-600" />
        Already in the tree? ({open} to decide)
      </h3>

      <ul className="mt-3 space-y-2 max-h-72 overflow-auto">
        {reviews.map(review => {
          const answered =
            !review.needsDecision &&
            !review.skippedAs &&
            review.matches.every(m => addAsNew.has(decisionKey(review.memberId, m.personId)));
          return (
            <li key={review.memberId} className="bg-white border border-orange-200 rounded-lg p-3">
              <p className="font-medium text-gray-900">{review.memberName}</p>

              {review.skippedAs ? (
                <p className="text-sm text-gray-700">
                  Skipped: already in the tree as <strong>{review.skippedAs.full_name}</strong>.
                </p>
              ) : (
                <>
                  {review.brokenSkip && (
                    <p className="text-sm text-red-700">
                      Marked as a duplicate, but that person is no longer in the tree.
                    </p>
                  )}
                  {review.matches.map(match => (
                    <div key={match.personId} className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="text-sm text-gray-700">
                        {match.strength === 'strong' ? 'Likely' : 'Possibly'} the same as{' '}
                        <strong>{match.personName}</strong> ({match.relatives}). {match.reason}.
                      </span>
                      <button
                        onClick={() => onSkip(review.memberId, match.personId)}
                        disabled={disabled}
                        className="px-3 py-1 rounded-lg bg-gray-700 text-white text-sm disabled:opacity-50"
                      >
                        Skip, same person
                      </button>
                    </div>
                  ))}
                </>
              )}

              {answered ? (
                <p className="mt-2 text-sm text-green-700">Will be added as a different person.</p>
              ) : (
                <button
                  onClick={() => onAddAsNew(review)}
                  disabled={disabled}
                  className="mt-2 px-3 py-1 rounded-lg border border-gray-300 text-gray-700 text-sm disabled:opacity-50"
                >
                  Add as a different person
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {skippedLinks.length > 0 && (
        <div className="mt-3 text-sm text-gray-800">
          <p className="font-semibold">
            These new links will be added to people already in the tree. Check that they are right:
          </p>
          <ul className="list-disc list-inside max-h-48 overflow-auto">
            {skippedLinks.map(link => (
              <li key={link.id}>
                {link.from}: {link.type} of {link.to}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
