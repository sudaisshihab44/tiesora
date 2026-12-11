import React from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCcw,
  Search,
  Plus,
  X,
  FileUp,
} from 'lucide-react';
import { FamilyPerson } from '../../types';
import { MemberAvatar } from '../common/MemberAvatar';

interface TreeControlsProps {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFitToScreen: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  people: FamilyPerson[];
  onSelectPerson: (person: FamilyPerson) => void;
  onAddNewMember?: () => void;
  onImportFamilyTree?: () => void;
  toolbarRef?: React.RefObject<HTMLDivElement | null>;
  generationFrom: number;
  generationTo: number;
  generationLevels: number[];
  rangeNote?: string | null;
  onGenerationRangeChange: (
    from: number,
    to: number,
    changed: 'from' | 'to' | 'preset',
  ) => void;
  viewMode: 'focus' | 'range';
  onViewModeChange: (mode: 'focus' | 'range') => void;
}

export const TreeControls: React.FC<TreeControlsProps> = ({
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitToScreen,
  searchQuery,
  onSearchChange,
  people,
  onSelectPerson,
  onAddNewMember,
  onImportFamilyTree,
  toolbarRef,
  generationFrom,
  generationTo,
  generationLevels,
  rangeNote,
  onGenerationRangeChange,
  viewMode,
  onViewModeChange,
}) => {
  const [isSearchOpen, setIsSearchOpen] = React.useState(false);

  const rangeOptions = generationLevels.length > 0
    ? generationLevels
    : [generationFrom, generationTo];
  const presets = [
    { label: '1–5', from: 1, to: 5 },
    { label: '3–7', from: 3, to: 7 },
    { label: '6–10', from: 6, to: 10 },
  ];

  const filteredPeople = searchQuery.trim()
    ? people
        .filter(p =>
          p.display_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.full_name.toLowerCase().includes(searchQuery.toLowerCase())
        )
        .slice(0, 20)
    : [];

  return (
    /* Two rows on mobile, single row on desktop */
    <div
      ref={toolbarRef}
      data-tree-toolbar
      className="absolute top-2 left-2 right-2 z-20 flex flex-col sm:flex-row sm:items-start gap-2 pointer-events-none"
    >
      {/* Search + navigation controls */}
      <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto bg-white/95 backdrop-blur-md px-2 py-1.5 rounded-xl border border-stone-200/80 shadow-sm flex-1 min-w-0">
        {/* Search */}
        <div className="relative min-w-0 flex-1">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs w-full focus-within:border-emerald-700 transition-all">
            <Search className="w-3.5 h-3.5 text-stone-400 shrink-0" />
            <input
              type="text"
              placeholder="Find member…"
              value={searchQuery}
              onChange={(e) => { onSearchChange(e.target.value); setIsSearchOpen(true); }}
              onFocus={() => setIsSearchOpen(true)}
              className="bg-transparent border-none outline-none w-full min-w-0 text-stone-800 placeholder-stone-400 text-xs"
            />
            {searchQuery && (
              <button onClick={() => { onSearchChange(''); setIsSearchOpen(false); }} className="text-stone-400 hover:text-stone-600 shrink-0">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          {isSearchOpen && filteredPeople.length > 0 && (
            <div className="absolute top-full left-0 mt-1 w-56 bg-white border border-stone-200 rounded-xl shadow-lg p-1 max-h-52 overflow-y-auto z-50">
              {filteredPeople.map(person => (
                <button
                  key={person.id}
                  onClick={() => { onSelectPerson(person); setIsSearchOpen(false); onSearchChange(''); }}
                  className="w-full text-left px-3 py-2 hover:bg-emerald-50 rounded-lg flex items-center justify-between transition-colors group"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <MemberAvatar person={person} className="w-6 h-6 text-[10px]" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-stone-800 group-hover:text-emerald-950 truncate">{person.display_name}</p>
                      <p className="text-[10px] text-stone-400">Gen {person.generation_level} · {person.living_status}</p>
                    </div>
                  </div>
                  <span className="text-[10px] text-emerald-800 opacity-0 group-hover:opacity-100 font-medium">Locate</span>
                </button>
              ))}
            </div>
          )}
          {isSearchOpen && searchQuery.trim() && filteredPeople.length === 0 && (
            <div className="absolute top-full left-0 mt-1 w-56 bg-white border border-stone-200 rounded-xl shadow-lg px-3 py-2.5 z-50">
              <p className="text-[11px] text-stone-600">
                No matching member.
              </p>
              <p className="text-[10px] text-stone-400 mt-1">
                Try another name or spelling.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ── Row 2 (right side on desktop): Range + Zoom + Add ── */}
      <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto shrink-0">
        {/* Focused / Range view switch */}
        <div className="flex items-center rounded-xl border border-stone-200/80 bg-white/95 p-0.5 shadow-sm">
          <button
            type="button"
            data-tree-mode="focus"
            aria-pressed={viewMode === 'focus'}
            onClick={() => onViewModeChange('focus')}
            title="Focused View: show the selected person's family branch"
            className={`rounded-lg px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition-colors ${
              viewMode === 'focus'
                ? 'bg-emerald-800 text-white'
                : 'text-stone-500 hover:bg-stone-100'
            }`}
          >
            Focus
          </button>
          <button
            type="button"
            data-tree-mode="range"
            aria-pressed={viewMode === 'range'}
            onClick={() => onViewModeChange('range')}
            title="Range View: show every person and relationship in the selected generations"
            className={`rounded-lg px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition-colors ${
              viewMode === 'range'
                ? 'bg-emerald-800 text-white'
                : 'text-stone-500 hover:bg-stone-100'
            }`}
          >
            Range
          </button>
        </div>

        {/* Generation range. Two compact selects, presets, and a short repair note. */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-stone-200/80 bg-white/95 px-2 py-1.5 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
            Gen
          </span>
          <select
            aria-label="Generation from"
            data-generation-from
            value={generationFrom}
            onChange={(event) =>
              onGenerationRangeChange(
                Number(event.target.value),
                generationTo,
                'from',
              )
            }
            className="h-6 rounded-md border border-stone-200 bg-white px-1 text-[11px] font-semibold text-stone-700 outline-none focus:border-emerald-700"
          >
            {rangeOptions.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
          <span className="text-[11px] font-bold text-stone-400">–</span>
          <select
            aria-label="Generation to"
            data-generation-to
            value={generationTo}
            onChange={(event) =>
              onGenerationRangeChange(
                generationFrom,
                Number(event.target.value),
                'to',
              )
            }
            className="h-6 rounded-md border border-stone-200 bg-white px-1 text-[11px] font-semibold text-stone-700 outline-none focus:border-emerald-700"
          >
            {rangeOptions.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
          <div className="ml-0.5 flex flex-wrap items-center gap-1">
            {presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                data-range-preset={`${preset.from}-${preset.to}`}
                onClick={() =>
                  onGenerationRangeChange(preset.from, preset.to, 'preset')
                }
                className="rounded-md border border-stone-200 bg-stone-50 px-1.5 py-1 text-[10px] font-semibold text-stone-600 transition-colors hover:border-emerald-700/50 hover:bg-emerald-50 hover:text-emerald-900"
              >
                {preset.label}
              </button>
            ))}
          </div>
          {rangeNote && (
            <span
              role="status"
              data-range-note
              className="basis-full text-[10px] font-medium leading-tight text-amber-700"
            >
              {rangeNote}
            </span>
          )}
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center bg-white/95 backdrop-blur-md p-1 rounded-xl border border-stone-200/80 shadow-sm text-stone-700">
          <button onClick={onZoomOut} title="Zoom Out" className="p-1.5 hover:bg-stone-100 rounded-lg transition-colors">
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-mono font-medium px-1.5 tabular-nums text-stone-600 hidden sm:inline">
            {Math.round(zoom * 100)}%
          </span>
          <button onClick={onZoomIn} title="Zoom In" className="p-1.5 hover:bg-stone-100 rounded-lg transition-colors">
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-stone-200 mx-0.5" />
          <button onClick={onFitToScreen} title="Fit to Screen" className="p-1.5 hover:bg-stone-100 rounded-lg transition-colors">
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button onClick={onResetZoom} title="Reset Zoom" className="p-1.5 hover:bg-stone-100 rounded-lg transition-colors">
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Add Member — admin only */}
        {onAddNewMember && (
        <button
          onClick={onAddNewMember}
          className="px-3 py-1.5 bg-emerald-800 text-white hover:bg-emerald-900 rounded-xl font-medium text-xs shadow-sm hover:shadow transition-all flex items-center gap-1 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Add Member</span>
          <span className="sm:hidden">Add</span>
        </button>
        )}

        {/* Import Family Tree — admin only */}
        {onImportFamilyTree && (
        <button
          onClick={onImportFamilyTree}
          className="px-3 py-1.5 bg-[#285C43] text-white hover:bg-[#193D2D] rounded-xl font-medium text-xs shadow-sm hover:shadow transition-all flex items-center gap-1 whitespace-nowrap"
          title="Import genealogy PDF"
        >
          <FileUp className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Import PDF</span>
          <span className="md:hidden">Import</span>
        </button>
        )}
      </div>
    </div>
  );
};
