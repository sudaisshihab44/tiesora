import assert from 'node:assert/strict';
import type { FamilyPerson } from '../../types';
import { upcomingBirthdays } from './birthdays';

export function runBirthdayTests(): void {
  const person = (id: string, birth_date: string, living_status = 'living', date_precision = 'exact') =>
    ({ id, birth_date, living_status, date_precision }) as FamilyPerson;
  const list = upcomingBirthdays(
    [person('june', '1980-06-01'), person('jan', '1990-01-02'), person('today', '2000-12-24'),
      person('dead', '1900-12-25', 'deceased'), person('yesterday', '1970-12-23'),
      person('yearOnly', '1986-01-01', 'living', 'about')],
    3,
    new Date(2026, 11, 24, 18),
  );
  assert.deepEqual(
    list.map((b) => [b.person.id, b.date]),
    [['today', '2026-12-24'], ['jan', '2027-01-02'], ['june', '2027-06-01']],
  );
}
