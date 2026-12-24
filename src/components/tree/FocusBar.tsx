import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Crosshair,
  History,
  Home,
  Maximize2,
  Minus,
  Users,
} from 'lucide-react';
import type { FamilyPerson } from '../../types';
import { MemberAvatar } from '../common/MemberAvatar';

interface FocusBarProps {
  focusPerson: FamilyPerson;
  ancestorDepth: number;
  descendantDepth: number;
  minAncestorDepth: number;
  minDescendantDepth: number;
  maxAncestorDepth: number;
  maxDescendantDepth: number;
  ancestorWindowLimited: boolean;
  descendantWindowLimited: boolean;
  windowStart: number;
  windowEnd: number;
  nextAncestorCount: number;
  nextDescendantCount: number;
  /** Hop depth the next "Show …" click reveals; undefined when nothing more. */
  nextAncestorDepth?: number;
  nextDescendantDepth?: number;
  parentCount: number;
  childCount: number;
  spouseCount: number;
  siblingCount: number;
  visibleCount: number;
  onExpandAncestors: () => void;
  onCollapseAncestors: () => void;
  onExpandDescendants: () => void;
  onCollapseDescendants: () => void;
  onCenterFocus: () => void;
  onFitFocus: () => void;
  isHomePerson: boolean;
  hasHomePerson: boolean;
  homePersonName?: string;
  onGoHome: () => void;
  homeOnly?: boolean;
  onShowChildren?: () => void;
  /** Trace back: the focused person's whole ancestor line. */
  canTraceBack?: boolean;
  tracing?: boolean;
  traceAncestorCount?: number;
  onToggleTraceBack?: () => void;
}

function ancestorGenerationLabel(depth: number): string {
  if (depth <= 1) return 'parents';
  if (depth === 2) return 'grandparents';
  if (depth === 3) return 'great-grandparents';
  return `${depth - 2}x great-grandparents`;
}

function descendantGenerationLabel(depth: number): string {
  if (depth <= 1) return 'children';
  if (depth === 2) return 'grandchildren';
  if (depth === 3) return 'great-grandchildren';
  return `${depth - 2}x great-grandchildren`;
}

export const FocusBar: React.FC<FocusBarProps> = ({
  focusPerson,
  ancestorDepth,
  descendantDepth,
  minAncestorDepth,
  minDescendantDepth,
  maxAncestorDepth,
  maxDescendantDepth,
  ancestorWindowLimited,
  descendantWindowLimited,
  windowStart,
  windowEnd,
  nextAncestorCount,
  nextDescendantCount,
  nextAncestorDepth,
  nextDescendantDepth,
  parentCount,
  childCount,
  spouseCount,
  siblingCount,
  visibleCount,
  onExpandAncestors,
  onCollapseAncestors,
  onExpandDescendants,
  onCollapseDescendants,
  onCenterFocus,
  onFitFocus,
  isHomePerson,
  hasHomePerson,
  homePersonName,
  onGoHome,
  homeOnly = false,
  onShowChildren,
  canTraceBack = false,
  tracing = false,
  traceAncestorCount = 0,
  onToggleTraceBack,
}) => {
  const canExpandAncestors = nextAncestorDepth !== undefined;
  const canCollapseAncestors = ancestorDepth > minAncestorDepth;
  const canExpandDescendants = nextDescendantDepth !== undefined;
  const canCollapseDescendants = descendantDepth > minDescendantDepth;
  const nextAncestorLabel = ancestorGenerationLabel(
    nextAncestorDepth ?? ancestorDepth + 1,
  );
  const nextDescendantLabel = descendantGenerationLabel(
    nextDescendantDepth ?? descendantDepth + 1,
  );

  return (
    <div className="border-b border-stone-200 bg-[#FAF9F6]/95 backdrop-blur-sm px-3 sm:px-4 py-2.5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <MemberAvatar person={focusPerson} className="w-9 h-9 text-xs shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1">
                {tracing ? <History className="w-3 h-3" /> : <Crosshair className="w-3 h-3" />}
                {tracing ? 'Trace back' : 'Focused view'}
              </span>
              <span className="text-stone-300">·</span>
              <span className="text-[10px] font-medium text-stone-400 flex items-center gap-1">
                <Users className="w-3 h-3" />
                {visibleCount} shown
              </span>
              <span className="text-stone-300">·</span>
              <span
                className="text-[10px] font-semibold text-emerald-800"
                title="Generations on screen"
              >
                {windowStart === windowEnd
                  ? `Generation ${windowStart}`
                  : `Generations ${windowStart}–${windowEnd}`}
              </span>
              {isHomePerson && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[9px] font-bold uppercase tracking-wider text-amber-800">
                  <Home className="w-2.5 h-2.5" />
                  Home
                </span>
              )}
            </div>
            <p className="text-xs font-bold text-stone-900 truncate">
              {focusPerson.display_name}
            </p>
            <p className="text-[10px] text-stone-500 truncate">
              Gen {focusPerson.generation_level}
              {focusPerson.branch ? ` · ${focusPerson.branch}` : ''}
              {' · '}
              Parents {parentCount}
              {' · '}
              Spouses {spouseCount}
              {' · '}
              Siblings {siblingCount}
              {' · '}
              Children {childCount}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasHomePerson && (!isHomePerson || !homeOnly) && (
            <button
              type="button"
              onClick={onGoHome}
              title={`Return to ${homePersonName}, the home person`}
              className="px-2.5 py-1.5 bg-white border border-amber-600/30 text-amber-900 rounded-lg text-[11px] font-semibold hover:bg-amber-50 transition-colors flex items-center gap-1"
            >
              <Home className="w-3.5 h-3.5" />
              Home
            </button>
          )}

          {(canTraceBack || tracing) && onToggleTraceBack && (
            <button
              type="button"
              onClick={onToggleTraceBack}
              aria-pressed={tracing}
              title={
                tracing
                  ? 'Return to the focused view'
                  : `Trace ${focusPerson.display_name}'s ancestors back to the oldest recorded generation`
              }
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors flex items-center gap-1 border ${
                tracing
                  ? 'bg-emerald-800 border-emerald-800 text-white hover:bg-emerald-900'
                  : 'bg-white border-emerald-700/30 text-emerald-900 hover:bg-emerald-50'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              {tracing ? 'Exit trace' : 'Trace back'}
            </button>
          )}

          {tracing ? (
            <span className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 text-stone-600 rounded-lg text-[11px] font-medium">
              {traceAncestorCount} ancestor{traceAncestorCount === 1 ? '' : 's'} · back to Gen {windowStart}
            </span>
          ) : homeOnly ? (
            childCount > 0 && onShowChildren ? (
              <button
                type="button"
                onClick={onShowChildren}
                title={`Show ${focusPerson.display_name}'s children`}
                className="px-2.5 py-1.5 bg-white border border-emerald-700/30 text-emerald-900 rounded-lg text-[11px] font-semibold hover:bg-emerald-50 transition-colors flex items-center gap-1"
              >
                <Users className="w-3.5 h-3.5" />
                + children ({childCount})
              </button>
            ) : (
              <span className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 text-stone-500 rounded-lg text-[11px] font-medium">
                No recorded children
              </span>
            )
          ) : (
            <>
          {canExpandAncestors ? (
            <button
              type="button"
              onClick={onExpandAncestors}
              title={`Show ${nextAncestorLabel}`}
              className="px-2.5 py-1.5 bg-white border border-emerald-700/30 text-emerald-900 rounded-lg text-[11px] font-semibold hover:bg-emerald-50 transition-colors flex items-center gap-1"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              Show {nextAncestorLabel}
              {nextAncestorCount > 0 && (
                <span className="text-[10px] text-stone-400">
                  ({nextAncestorCount})
                </span>
              )}
            </button>
          ) : ancestorWindowLimited ? (
            <span className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 text-stone-500 rounded-lg text-[11px] font-medium">
              View limit · focus a relative to go further
            </span>
          ) : maxAncestorDepth === 0 ? (
            <span className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 text-stone-500 rounded-lg text-[11px] font-medium">
              No recorded ancestors
            </span>
          ) : (
            <span className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 text-stone-500 rounded-lg text-[11px] font-medium flex items-center gap-1">
              <Check className="w-3.5 h-3.5 text-emerald-700" />
              Ancestors shown
            </span>
          )}
          {canCollapseAncestors && (
            <button
              type="button"
              onClick={onCollapseAncestors}
              title="Hide one ancestor generation"
              className="p-2 bg-white border border-stone-300 text-stone-600 rounded-lg hover:bg-stone-50 hover:text-emerald-800 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          )}

          {canExpandDescendants ? (
            <button
              type="button"
              onClick={onExpandDescendants}
              title={`Show ${nextDescendantLabel}`}
              className="px-2.5 py-1.5 bg-white border border-amber-600/30 text-amber-900 rounded-lg text-[11px] font-semibold hover:bg-amber-50 transition-colors flex items-center gap-1"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              Show {nextDescendantLabel}
              {nextDescendantCount > 0 && (
                <span className="text-[10px] text-stone-400">
                  ({nextDescendantCount})
                </span>
              )}
            </button>
          ) : descendantWindowLimited ? (
            <span className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 text-stone-500 rounded-lg text-[11px] font-medium">
              View limit · focus a relative to go further
            </span>
          ) : maxDescendantDepth === 0 ? (
            <span className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 text-stone-500 rounded-lg text-[11px] font-medium">
              No recorded descendants
            </span>
          ) : (
            <span className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 text-stone-500 rounded-lg text-[11px] font-medium flex items-center gap-1">
              <Check className="w-3.5 h-3.5 text-emerald-700" />
              Descendants shown
            </span>
          )}
          {canCollapseDescendants && (
            <button
              type="button"
              onClick={onCollapseDescendants}
              title="Hide one descendant generation"
              className="p-2 bg-white border border-stone-300 text-stone-600 rounded-lg hover:bg-stone-50 hover:text-emerald-800 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          )}
            </>
          )}

          <button
            type="button"
            onClick={onCenterFocus}
            title="Center the focused person"
            className="p-2 bg-white border border-stone-300 text-stone-600 rounded-lg hover:bg-stone-50 hover:text-emerald-800 transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onFitFocus}
            title="Fit the visible focus branch"
            className="px-2.5 py-1.5 bg-white border border-stone-300 text-stone-700 rounded-lg text-[11px] font-semibold hover:bg-stone-50 hover:text-emerald-800 transition-colors flex items-center gap-1"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Fit
          </button>
        </div>
      </div>
    </div>
  );
};
