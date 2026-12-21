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
