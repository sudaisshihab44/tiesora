import type { FamilyPerson } from '../types';

const normalize = (value: string) =>
  value.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Members matching `query` by name or branch, or by "gen 6". Exact names come
 * first, then names starting with the query, then the rest; the input order is
 * kept within each group.
 */
export function searchMembers(
  people: FamilyPerson[],
  query: string,
): FamilyPerson[] {
  const term = normalize(query);
  if (!term) return people;
  const groups: FamilyPerson[][] = [[], [], []];
  for (const person of people) {
    const names = [normalize(person.display_name), normalize(person.full_name)];
    if (names.includes(term)) groups[0].push(person);
    else if (names.some((name) => name.startsWith(term))) groups[1].push(person);
    else if (
      names.some((name) => name.includes(term)) ||
      normalize(person.branch ?? '').includes(term) ||
      `gen ${person.generation_level}` === term
    ) {
      groups[2].push(person);
    }
  }
  return groups.flat();
}
