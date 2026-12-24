import React from 'react';
import { FamilyPerson, Relationship, Memory } from '../../types';
import { FamilyImage } from '../common/FamilyImage';
import { 
  X, 
  Edit3, 
  UserPlus, 
  Compass, 
  MapPin, 
  Calendar, 
  Heart, 
  Image as ImageIcon, 
  Trash2, 
  Crosshair, 
  Clock, 
  ChevronRight,
  Unlink
} from 'lucide-react';

interface PersonProfileDrawerProps {
  person: FamilyPerson | null;
  isOpen: boolean;
  onClose: () => void;
  people: FamilyPerson[];
  relationships: Relationship[];
  memories: Memory[];
  onSelectPerson: (person: FamilyPerson) => void;
  onEditPerson?: (person: FamilyPerson) => void;
  onAddRelative?: (person: FamilyPerson) => void;
  onExploreRelationship: (person: FamilyPerson) => void;
  onDeletePerson?: (personId: string) => void;
  onDeleteRelationship?: (relId: string) => void;
}

export const PersonProfileDrawer: React.FC<PersonProfileDrawerProps> = ({
  person,
  isOpen,
  onClose,
  people,
  relationships,
  memories,
  onSelectPerson,
  onEditPerson,
  onAddRelative,
  onExploreRelationship,
  onDeletePerson,
  onDeleteRelationship,
}) => {
  const [showFullBio, setShowFullBio] = React.useState(false);
  React.useEffect(() => setShowFullBio(false), [person?.id]);

  if (!isOpen || !person) return null;

  const peopleMap = new Map<string, FamilyPerson>(people.map(p => [p.id, p]));

  // Find Parents
  const parents: { person: FamilyPerson; type: Relationship['relationship_type']; relId: string }[] = [];
  relationships.forEach(r => {
    if (r.target_person_id === person.id && ['parent', 'adoptive_parent', 'step_parent'].includes(r.relationship_type)) {
      const p = peopleMap.get(r.source_person_id);
      // The same link can be stored more than once; show each person once.
      if (p && !parents.some(x => x.person.id === p.id)) parents.push({ person: p, type: r.relationship_type, relId: r.id });
    }
  });

  // Find Spouses. The database stores some pairs in both directions, so
  // de-duplicate by member ID while preserving the first recorded link.
  const spouses: { person: FamilyPerson; rel: Relationship }[] = [];
  const spouseIds = new Set<string>();
  relationships.forEach(r => {
    if (['spouse', 'partner'].includes(r.relationship_type)) {
      const sp = r.source_person_id === person.id
        ? peopleMap.get(r.target_person_id)
        : r.target_person_id === person.id
          ? peopleMap.get(r.source_person_id)
          : undefined;
      if (sp && !spouseIds.has(sp.id)) {
        spouseIds.add(sp.id);
        spouses.push({ person: sp, rel: r });
      }
    }
  });

  // Find Children
  const children: { person: FamilyPerson; type: Relationship['relationship_type']; relId: string }[] = [];
  relationships.forEach(r => {
    if (r.source_person_id === person.id && ['parent', 'adoptive_parent', 'step_parent'].includes(r.relationship_type)) {
      const c = peopleMap.get(r.target_person_id);
      if (c && !children.some(x => x.person.id === c.id)) children.push({ person: c, type: r.relationship_type, relId: r.id });
    }
  });

  // Find Siblings (people who share at least one parent)
  const parentIds = parents.map(p => p.person.id);
  const siblingIds = new Set<string>();
  relationships.forEach(r => {
    // Only parent→child links count: a parent's spouse link would otherwise
    // list the other parent as a sibling.
    if (
      parentIds.includes(r.source_person_id) &&
      r.target_person_id !== person.id &&
      ['parent', 'adoptive_parent', 'step_parent'].includes(r.relationship_type)
    ) {
      siblingIds.add(r.target_person_id);
    }
  });
  const siblings = Array.from(siblingIds)
    .map(id => peopleMap.get(id))
    .filter((p): p is FamilyPerson => Boolean(p));

  // Tagged Memories
  const taggedMemories = memories.filter(m => m.tagged_person_ids.includes(person.id));

  const birthYear = person.birth_date ? person.birth_date.substring(0, 4) : '';
  const deathYear = person.death_date ? person.death_date.substring(0, 4) : '';
  const isDeceased = person.living_status === 'deceased';

  const handleDelete = () => {
    if (!onDeletePerson) return;
    if (window.confirm(`Are you sure you want to remove ${person.display_name} from the family tree? This will remove all their direct relationship links.`)) {
      onDeletePerson(person.id);
      onClose();
    }
  };

  return (
    <>
      {/* Backdrop for mobile — tap to close */}
      <div
        className="fixed inset-0 z-40 bg-stone-900/30 sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="fixed inset-y-0 right-0 z-50 w-full sm:max-w-sm md:max-w-md bg-white border-l border-stone-200 shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
      {/* Drawer Header */}
      <div className="px-5 py-2.5 border-b border-stone-200 flex items-center justify-between bg-stone-50/70 shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-900/60">
          Member Profile · Gen {person.generation_level}
        </span>
        <button
          onClick={onClose}
          aria-label="Close profile"
          className="p-1 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-lg transition-colors"
        >
          <X className="w-4.5 h-4.5" />
        </button>
      </div>

      {/* Drawer Content — laid out to fit one screen; scrolls only for large families */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {/* Profile Card Summary */}
        <div className="flex items-center gap-3">
          <div className="relative shrink-0">
            {person.avatar_path ? (
              <FamilyImage
                src={person.avatar_path}
                alt={person.display_name}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-2xl object-cover border border-stone-200 shadow-xs"
              />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 font-bold text-lg flex items-center justify-center">
                {person.display_name.substring(0, 2).toUpperCase()}
              </div>
            )}
            {isDeceased && (
              <span className="absolute -bottom-1 -right-1 px-1 py-px bg-stone-600 text-white text-[8px] font-bold rounded">
                Deceased
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-stone-900 leading-tight truncate">
              {person.display_name}
            </h2>
            {person.full_name && person.full_name !== person.display_name && (
              <p className="text-xs text-stone-500 truncate">{person.full_name}</p>
            )}
            <div className="flex items-center gap-1.5 text-[11px] text-stone-500 mt-0.5 tabular-nums">
              <span>{birthYear || 'Birth unknown'}</span>
              <span aria-hidden="true">–</span>
              <span>{deathYear ? deathYear : isDeceased ? 'Deceased' : 'Living'}</span>
              {person.branch && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-stone-400 truncate">{person.branch}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Primary Action Buttons */}
        <div className="grid grid-cols-3 gap-2">
          <button
            onClick={() => onExploreRelationship(person)}
            className="py-1.5 px-2 bg-emerald-800 text-white rounded-lg text-xs font-medium hover:bg-emerald-900 transition-colors flex items-center justify-center gap-1.5 shadow-xs"
          >
            <Compass className="w-3.5 h-3.5" />
            Find Path
          </button>
          {onAddRelative && (
          <button
            onClick={() => onAddRelative(person)}
            className="py-1.5 px-2 bg-stone-100 text-stone-800 rounded-lg text-xs font-medium hover:bg-stone-200 transition-colors flex items-center justify-center gap-1.5"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Relative
          </button>
          )}
          {onEditPerson && (
          <button
            onClick={() => onEditPerson(person)}
            className="py-1.5 px-2 bg-stone-100 text-stone-800 rounded-lg text-xs font-medium hover:bg-stone-200 transition-colors flex items-center justify-center gap-1.5"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Edit
          </button>
          )}
        </div>

        {/* Vital records as a compact 2-column grid */}
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          <Fact label="Born" icon value={person.birth_date || 'Unrecorded'} sub={person.birth_place} />
          {isDeceased ? (
            <Fact label="Died" icon value={person.death_date || 'Unrecorded'} sub={person.death_place} />
          ) : (
            <Fact label="Status" value={person.living_status === 'living' ? 'Living' : 'Unknown'} />
          )}
          <Fact label="Gender" value={person.gender && person.gender !== 'unspecified' ? person.gender : 'Unspecified'} capitalize />
          <Fact label="Generation" value={`Generation ${person.generation_level}`} />
        </div>

        {/* Biography — clamped, expandable */}
        {person.biography && (
          <div className="px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg">
            <h4 className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 mb-0.5 flex items-center gap-1">
              <Clock className="w-3 h-3" />
              Life Summary
            </h4>
            <p className={`text-xs text-stone-600 leading-relaxed whitespace-pre-line ${showFullBio ? '' : 'line-clamp-3'}`}>
              {person.biography}
            </p>
            {person.biography.length > 160 && (
              <button
                type="button"
                onClick={() => setShowFullBio((v) => !v)}
                className="text-[11px] font-medium text-emerald-800 hover:underline mt-0.5"
              >
                {showFullBio ? 'Show less' : 'Read more'}
              </button>
            )}
          </div>
        )}

        {/* Immediate family in a 2×2 grid */}
        <div className="text-xs">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 mb-1.5">
            Family
          </h4>
          <div className="grid grid-cols-2 gap-x-3 gap-y-3">
            <RelativeGroup
              title="Parents"
              items={parents.map(({ person: p, type, relId }) => ({
                person: p,
                role: type === 'parent' ? (p.gender === 'female' ? 'Mother' : p.gender === 'male' ? 'Father' : 'Parent') : type.replace('_', ' '),
                relId,
                kind: 'parent',
              }))}
              onSelect={onSelectPerson}
              onUnlink={onDeleteRelationship}
              ownerName={person.display_name}
            />
            <RelativeGroup
              title="Spouse"
              tone="amber"
              items={spouses.map(({ person: p, rel }) => ({
                person: p,
                role: rel.valid_from ? `Married ${rel.valid_from.substring(0, 4)}` : 'Spouse',
                relId: rel.id,
                kind: 'spouse',
              }))}
              onSelect={onSelectPerson}
              onUnlink={onDeleteRelationship}
              ownerName={person.display_name}
            />
            <RelativeGroup
              title="Children"
              items={children.map(({ person: p, type, relId }) => ({
                person: p,
                role: type === 'parent' ? (p.gender === 'female' ? 'Daughter' : p.gender === 'male' ? 'Son' : 'Child') : type === 'adoptive_parent' ? 'Adopted child' : 'Step child',
                relId,
                kind: 'child',
              }))}
              onSelect={onSelectPerson}
              onUnlink={onDeleteRelationship}
              ownerName={person.display_name}
            />
            <RelativeGroup
              title="Siblings"
              items={siblings.map((p) => ({
                person: p,
                role: p.gender === 'female' ? 'Sister' : p.gender === 'male' ? 'Brother' : 'Sibling',
              }))}
              onSelect={onSelectPerson}
              ownerName={person.display_name}
            />
          </div>
        </div>

        {/* Tagged Memories */}
        <div className="text-xs">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 mb-1.5">
            Tagged Memories · {taggedMemories.length}
          </h4>
          {taggedMemories.length === 0 ? (
            <p className="text-stone-400 italic">No photographs or stories attached yet.</p>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {taggedMemories.map(mem => (
                <div
                  key={mem.id}
                  title={`${mem.title}${mem.memory_date ? ` · ${mem.memory_date}` : ''}`}
                  className="rounded-lg border border-stone-200 overflow-hidden bg-stone-50 group"
                >
                  <FamilyImage
                    src={mem.image_url}
                    alt={mem.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-16 object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <p className="px-1.5 py-1 text-[10px] font-medium text-stone-800 truncate">{mem.title}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Destructive Delete Action — admin only */}
        {onDeletePerson && (
        <div className="pt-3 border-t border-stone-200">
          <button
            onClick={handleDelete}
            className="w-full py-1.5 px-3 text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove {person.display_name} from Tree
          </button>
        </div>
        )}
      </div>
    </div>
    </>
  );
};

interface FactProps {
  label: string;
  value: string;
  sub?: string | null;
  icon?: boolean;
  capitalize?: boolean;
}

const Fact: React.FC<FactProps> = ({ label, value, sub, icon, capitalize }) => (
  <div className="px-2.5 py-1.5 rounded-lg bg-stone-50 border border-stone-100 min-w-0">
    <span className="text-[10px] uppercase tracking-wider text-stone-400 flex items-center gap-1">
      {icon && <Calendar className="w-3 h-3" />}
      {label}
    </span>
    <span className={`block font-medium text-stone-800 tabular-nums truncate ${capitalize ? 'capitalize' : ''}`}>
      {value}
    </span>
    {sub && <span className="block text-[10px] text-stone-400 truncate">{sub}</span>}
  </div>
);

interface RelativeItem {
  person: FamilyPerson;
  role: string;
  relId?: string;
  kind?: 'parent' | 'spouse' | 'child';
}

interface RelativeGroupProps {
  title: string;
  items: RelativeItem[];
  ownerName: string;
  tone?: 'stone' | 'amber';
  onSelect: (person: FamilyPerson) => void;
  onUnlink?: (relId: string) => void;
}

/** One family group (parents, spouse, children, siblings) as compact rows. */
const RelativeGroup: React.FC<RelativeGroupProps> = ({
  title,
  items,
  ownerName,
  tone = 'stone',
  onSelect,
  onUnlink,
}) => {
  const rowClass =
    tone === 'amber'
      ? 'border-amber-200/70 bg-amber-50/30 hover:border-amber-400'
      : 'border-stone-200 hover:border-emerald-700/60 hover:bg-emerald-50/30';
  return (
    <div className="min-w-0">
      <span className="text-[10px] font-medium text-stone-400 uppercase tracking-wider block mb-1">
        {title} · {items.length}
      </span>
      {items.length === 0 ? (
        <p className="text-stone-400 italic text-[11px]">None recorded</p>
      ) : (
        <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
          {items.map(({ person: p, role, relId, kind }) => (
            <div
              key={p.id}
              className={`px-2 py-1 rounded-md border flex items-center gap-1 group transition-all ${rowClass}`}
            >
              <button
                type="button"
                onClick={() => onSelect(p)}
                className="text-left flex-1 min-w-0"
                title={`Open ${p.display_name}`}
              >
                <p className="font-semibold text-stone-800 truncate leading-tight">{p.display_name}</p>
                <p className="text-[10px] text-stone-400 capitalize leading-tight">{role}</p>
              </button>
              {onUnlink && relId && kind && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (window.confirm(`Unlink ${kind} relationship between ${ownerName} and ${p.display_name}? (Both person records will be kept).`)) {
                      onUnlink(relId);
                    }
                  }}
                  title="Unlink relationship"
                  className="p-0.5 text-stone-300 hover:text-rose-600 rounded transition-colors"
                >
                  <Unlink className="w-3 h-3" />
                </button>
              )}
              <ChevronRight className="w-3.5 h-3.5 text-stone-300 shrink-0" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
