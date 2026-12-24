import type { FamilyPerson } from '../../types';

/**
 * Living people whose birthday comes next, soonest first. An approximate date
 * is skipped: a year typed on its own is stored as 1 January.
 */
export function upcomingBirthdays(
  people: FamilyPerson[],
  limit: number,
  today = new Date(),
): { person: FamilyPerson; date: string }[] {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const pad = (n: number) => String(n).padStart(2, '0');

  return people
    .flatMap((person) => {
      if (person.living_status !== 'living' || !person.birth_date) return [];
      if (person.date_precision === 'about' || person.date_precision === 'estimated') return [];
      const [, month, day] = person.birth_date.split('-').map(Number);
      if (!month || !day) return [];
      let next = new Date(start.getFullYear(), month - 1, day);
      if (next < start) next = new Date(start.getFullYear() + 1, month - 1, day);
      const date = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
      return [{ person, date }];
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, limit);
}
