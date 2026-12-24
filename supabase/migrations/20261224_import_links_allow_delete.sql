-- Imported people and links could not be deleted: the PDF import staging rows
-- point at them with foreign keys that have no ON DELETE rule, so Postgres
-- refused with "violates foreign key constraint". Clear the pointer instead.
-- Safe to run more than once. Changes no family data.
begin;

alter table public.extracted_family_members
  drop constraint if exists extracted_family_members_imported_person_id_fkey,
  add constraint extracted_family_members_imported_person_id_fkey
    foreign key (imported_person_id) references public.family_people(id) on delete set null,
  drop constraint if exists extracted_family_members_potential_duplicate_of_fkey,
  add constraint extracted_family_members_potential_duplicate_of_fkey
    foreign key (potential_duplicate_of) references public.family_people(id) on delete set null;

alter table public.extracted_relationships
  drop constraint if exists extracted_relationships_imported_relationship_id_fkey,
  add constraint extracted_relationships_imported_relationship_id_fkey
    foreign key (imported_relationship_id) references public.relationships(id) on delete set null;

commit;
