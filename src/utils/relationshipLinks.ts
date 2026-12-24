import type { Relationship } from '../types';

const isSpouseType = (type: Relationship['relationship_type']) =>
  type === 'spouse' || type === 'partner';

/**
 * IDs of every stored record that expresses the same link as `relationshipId`.
 * Some couples are stored twice (A→B and B→A) but shown once, so removing the
 * link has to remove all of its records. Parent links are directional and are
 * matched on the exact same type.
 */
export function equivalentRelationshipIds(
  relationships: Relationship[],
  relationshipId: string,
): string[] {
  const link = relationships.find((r) => r.id === relationshipId);
  if (!link) return [relationshipId];
  return relationships
    .filter((r) => {
      const sameDirection =
        r.source_person_id === link.source_person_id &&
        r.target_person_id === link.target_person_id;
      if (isSpouseType(link.relationship_type)) {
        const reversed =
          r.source_person_id === link.target_person_id &&
          r.target_person_id === link.source_person_id;
        return isSpouseType(r.relationship_type) && (sameDirection || reversed);
      }
      return sameDirection && r.relationship_type === link.relationship_type;
    })
    .map((r) => r.id);
}

/** True when this link is already recorded (spouses: in either direction). */
export function isAlreadyLinked(
  relationships: Relationship[],
  sourceId: string,
  targetId: string,
  type: Relationship['relationship_type'],
): boolean {
  return relationships.some((r) => {
    const sameDirection =
      r.source_person_id === sourceId && r.target_person_id === targetId;
    if (isSpouseType(type)) {
      const reversed =
        r.source_person_id === targetId && r.target_person_id === sourceId;
      return isSpouseType(r.relationship_type) && (sameDirection || reversed);
    }
    return sameDirection && r.relationship_type === type;
  });
}

const PARENT_TYPES: Relationship['relationship_type'][] = [
  'parent',
  'adoptive_parent',
  'step_parent',
];

/** Everyone above `personId` in the tree. Safe on data that has a loop. */
function ancestorsOf(relationships: Relationship[], personId: string): Set<string> {
  const parents = new Map<string, string[]>();
  for (const r of relationships) {
    if (!PARENT_TYPES.includes(r.relationship_type)) continue;
    const list = parents.get(r.target_person_id);
    if (list) list.push(r.source_person_id);
    else parents.set(r.target_person_id, [r.source_person_id]);
  }
  const found = new Set<string>();
  const queue = [...(parents.get(personId) ?? [])];
  while (queue.length) {
    const id = queue.pop()!;
    if (found.has(id)) continue;
    found.add(id);
    queue.push(...(parents.get(id) ?? []));
  }
  return found;
}

/**
 * Why two people cannot be connected as siblings, or null when they can. A
 * sibling link is stored as shared parents, so linkProblem never sees the pair.
 */
export function siblingProblem(
  relationships: Relationship[],
  aId: string,
  bId: string,
  nameOf: (id: string) => string,
): string | null {
  const names = `${nameOf(aId)} and ${nameOf(bId)}`;
  if (isAlreadyLinked(relationships, aId, bId, 'spouse')) {
    return `${names} are linked as spouses, so they cannot be siblings.`;
  }
  if (
    ancestorsOf(relationships, aId).has(bId) ||
    ancestorsOf(relationships, bId).has(aId)
  ) {
    return `${names} are already parent and child (or further up the same line), so they cannot be siblings.`;
  }
  return null;
}

/**
 * Why a new link would be wrong, or null when it is fine. Parent links run
 * parent (source) → child (target). Catches links made the wrong way round,
 * which would otherwise put a loop in the tree.
 */
export function linkProblem(
  relationships: Relationship[],
  sourceId: string,
  targetId: string,
  type: Relationship['relationship_type'],
  nameOf: (id: string) => string,
): string | null {
  if (sourceId === targetId) return 'A person cannot be linked to themselves.';
  if (isAlreadyLinked(relationships, sourceId, targetId, type)) {
    return 'These two people are already linked this way.';
  }
  const source = nameOf(sourceId);
  const target = nameOf(targetId);

  if (isSpouseType(type)) {
    if (
      ancestorsOf(relationships, sourceId).has(targetId) ||
      ancestorsOf(relationships, targetId).has(sourceId)
    ) {
      return `${source} and ${target} are already parent and child (or further up the same line), so they cannot be spouses.`;
    }
    return null;
  }
  if (!PARENT_TYPES.includes(type)) return null;

  if (isAlreadyLinked(relationships, sourceId, targetId, 'spouse')) {
    return `${source} and ${target} are linked as spouses, so one cannot be the other's parent.`;
  }
  const existing = relationships.find(
    (r) =>
      r.source_person_id === sourceId &&
      r.target_person_id === targetId &&
      PARENT_TYPES.includes(r.relationship_type),
  );
  if (existing) {
    return `${source} is already recorded as ${target}'s ${existing.relationship_type.replace('_', ' ')}. Unlink that first to change it.`;
  }
  const above = ancestorsOf(relationships, sourceId);
  if (above.has(targetId)) {
    return `This is the wrong way round: ${target} is already above ${source} in the tree. Choose "Parent" instead of "Child", or the other way round.`;
  }
  const partner = [...above].find((id) =>
    isAlreadyLinked(relationships, id, targetId, 'spouse'),
  );
  if (partner) {
    return `This is the wrong way round: ${target} is married to ${nameOf(partner)}, who is above ${source} in the tree. To make ${target} a parent of ${source}, choose "Parent" on ${source}'s card or "Child" on ${target}'s card.`;
  }
  return null;
}
