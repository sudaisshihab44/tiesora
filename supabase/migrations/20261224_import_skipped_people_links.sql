-- PDF import: people the admin skipped as "already in the tree" keep their links.
--
-- Before, only people inserted by the import could be linked, so every link
-- to a skipped person was dropped. Now a skipped person stands for the existing
-- person they were matched with. Also:
--   - a link that is already in the tree is not stored twice
--   - a link that contradicts the tree (the parent is already below the child,
--     or one pair as both couple and parent/child) is left out with a note
--   - only an 'approved' job can run, which is the state set after the check for
--     people already in the tree, and it cannot run twice at the same time
--   - staging rows must belong to the same family as the job
-- Replaces the function only. Changes no family data. Safe to run again.
begin;

create or replace function public.import_approved_family_data(
  p_job_id uuid,
  p_family_id uuid
)
returns json
language plpgsql
security definer
set search_path = public, extensions, pg_catalog
as $$
declare
  v_job_status text;
  v_imported_people integer := 0;
  v_imported_relationships integer := 0;
  v_errors text[] := array[]::text[];
  v_person_mapping jsonb := '{}'::jsonb;
  v_extracted_member record;
  v_extracted_rel record;
  v_new_person_id uuid;
  v_new_relationship_id uuid;
  v_person1_id uuid;
  v_person2_id uuid;
  v_swap uuid;
  v_type text;
  v_result json;
begin
  -- Admin check
  if not exists (
    select 1
    from public.family_memberships
    where family_id = p_family_id
      and user_id = auth.uid()
      and role = 'admin'
      and status = 'active'
  ) then
    raise exception 'Access denied: Admin permission required';
  end if;

  -- Job check
  select status
  into v_job_status
  from public.family_import_jobs
  where id = p_job_id
    and family_id = p_family_id
  for update;

  if not found then
    raise exception 'Import job not found';
  end if;

  if v_job_status <> 'approved' then
    raise exception 'Import job is not approved (status: %)', v_job_status;
  end if;

  update public.family_import_jobs
  set status = 'importing',
      updated_at = now()
  where id = p_job_id;

  begin
    -- Skipped as already in the tree: links go to the existing person.
    select coalesce(jsonb_object_agg(m.id::text, p.id::text), '{}'::jsonb)
    into v_person_mapping
    from public.extracted_family_members m
    join public.family_people p
      on p.id = m.potential_duplicate_of
     and p.family_id = p_family_id
    where m.import_job_id = p_job_id
      and m.family_id = p_family_id
      and m.verification_status = 'duplicate';

    -- Import members that are verified or need review
    for v_extracted_member in
      select *
      from public.extracted_family_members
      where import_job_id = p_job_id
        and family_id = p_family_id
        and verification_status in ('verified', 'needs_review')
        and imported = false
      order by generation_level asc nulls last, full_name asc
    loop
      begin
        insert into public.family_people (
          family_id,
          full_name,
          display_name,
          gender,
          birth_date,
          birth_place,
          death_date,
          death_place,
          date_precision,
          living_status,
          biography,
          avatar_path,
          generation_level,
          branch,
          created_by,
          created_at,
          updated_at
        )
        values (
          p_family_id,
          v_extracted_member.full_name,
          coalesce(nullif(v_extracted_member.display_name, ''), v_extracted_member.full_name),
          coalesce(v_extracted_member.gender, 'unspecified'),
          v_extracted_member.birth_date,
          v_extracted_member.birth_place,
          v_extracted_member.death_date,
          v_extracted_member.death_place,
          case
            when v_extracted_member.birth_year is not null
                 and v_extracted_member.birth_date is null then 'about'
            else 'unknown'
          end,
          coalesce(v_extracted_member.living_status, 'unknown'),
          v_extracted_member.biography,
          null,
          coalesce(v_extracted_member.generation_level, 1),
          v_extracted_member.branch,
          auth.uid(),
          now(),
          now()
        )
        returning id into v_new_person_id;

        v_person_mapping := v_person_mapping ||
          jsonb_build_object(v_extracted_member.id::text, v_new_person_id::text);

        update public.extracted_family_members
        set imported = true,
            imported_person_id = v_new_person_id,
            imported_at = now(),
            updated_at = now()
        where id = v_extracted_member.id;

        v_imported_people := v_imported_people + 1;

      exception when others then
        v_errors := array_append(
          v_errors,
          'Failed to import ' || v_extracted_member.full_name || ': ' || sqlerrm
        );
      end;
    end loop;

    -- Import relationships
    for v_extracted_rel in
      select *
      from public.extracted_relationships
      where import_job_id = p_job_id
        and family_id = p_family_id
        and verification_status in ('verified', 'needs_review')
        and imported = false
      order by created_at asc
    loop
      begin
        v_person1_id := (v_person_mapping->>v_extracted_rel.source_extracted_id::text)::uuid;
        v_person2_id := (v_person_mapping->>v_extracted_rel.target_extracted_id::text)::uuid;

        if v_person1_id is null or v_person2_id is null then
          v_errors := array_append(
            v_errors,
            'Skipped relationship: one or both people not imported (' ||
              v_extracted_rel.relationship_type || ')'
          );
          continue;
        end if;

        if v_person1_id = v_person2_id then
          v_errors := array_append(v_errors, 'Skipped self-relationship');
          continue;
        end if;

        -- Canonical edges only. The main relationships table rejects
        -- 'child', 'adopted_child', 'sibling', and 'confirmed'.
        v_type := v_extracted_rel.relationship_type;
        if v_type in ('child', 'adopted_child') then
          v_swap := v_person1_id;
          v_person1_id := v_person2_id;
          v_person2_id := v_swap;
          v_type := case v_type when 'child' then 'parent' else 'adoptive_parent' end;
        end if;

        if v_type not in (
          'parent', 'adoptive_parent', 'step_parent', 'spouse', 'partner', 'guardian'
        ) then
          v_errors := array_append(
            v_errors,
            'Skipped unsupported relationship type: ' || v_type
          );
          continue;
        end if;

        -- Already in the tree (a couple counts in either direction).
        v_new_relationship_id := null;
        select r.id
        into v_new_relationship_id
        from public.relationships r
        where r.family_id = p_family_id
          and case
            when v_type in ('spouse', 'partner') then
              r.relationship_type in ('spouse', 'partner')
              and (
                (r.source_person_id = v_person1_id and r.target_person_id = v_person2_id)
                or (r.source_person_id = v_person2_id and r.target_person_id = v_person1_id)
              )
            when v_type = 'guardian' then
              r.relationship_type = 'guardian'
              and r.source_person_id = v_person1_id
              and r.target_person_id = v_person2_id
            else
              r.relationship_type in ('parent', 'adoptive_parent', 'step_parent')
              and r.source_person_id = v_person1_id
              and r.target_person_id = v_person2_id
          end
        limit 1;

        if v_new_relationship_id is not null then
          update public.extracted_relationships
          set imported = true,
              imported_relationship_id = v_new_relationship_id,
              imported_at = now(),
              updated_at = now()
          where id = v_extracted_rel.id;
          continue;
        end if;

        -- Contradicts the tree.
        if (
          v_type in ('spouse', 'partner')
          and exists (
            select 1
            from public.relationships r
            where r.family_id = p_family_id
              and r.relationship_type in ('parent', 'adoptive_parent', 'step_parent')
              and (
                (r.source_person_id = v_person1_id and r.target_person_id = v_person2_id)
                or (r.source_person_id = v_person2_id and r.target_person_id = v_person1_id)
              )
          )
        ) or (
          v_type in ('parent', 'adoptive_parent', 'step_parent')
          and (
            exists (
              select 1
              from public.relationships r
              where r.family_id = p_family_id
                and r.relationship_type in ('spouse', 'partner')
                and (
                  (r.source_person_id = v_person1_id and r.target_person_id = v_person2_id)
                  or (r.source_person_id = v_person2_id and r.target_person_id = v_person1_id)
                )
            )
            or exists (
              with recursive ancestors(id) as (
                select v_person1_id
                union
                select r.source_person_id
                from public.relationships r
                join ancestors a on a.id = r.target_person_id
                where r.family_id = p_family_id
                  and r.relationship_type in ('parent', 'adoptive_parent', 'step_parent')
              )
              select 1 from ancestors where id = v_person2_id
            )
          )
        ) then
          v_errors := array_append(
            v_errors,
            'Skipped relationship: it contradicts a link already in the tree (' || v_type || ')'
          );
          continue;
        end if;

        insert into public.relationships (
          family_id, source_person_id, target_person_id,
          relationship_type, relationship_status, created_by, created_at
        ) values (
          p_family_id, v_person1_id, v_person2_id,
          v_type, 'verified', auth.uid(), now()
        )
        returning id into v_new_relationship_id;

        update public.extracted_relationships
        set imported = true,
            imported_relationship_id = v_new_relationship_id,
            imported_at = now(),
            updated_at = now()
        where id = v_extracted_rel.id;

        v_imported_relationships := v_imported_relationships + 1;

      exception when others then
        v_errors := array_append(
          v_errors,
          'Failed to create relationship: ' || sqlerrm
        );
      end;
    end loop;

    update public.family_import_jobs
    set status = 'completed',
        imported_at = now(),
        imported_person_count = v_imported_people,
        imported_relationship_count = v_imported_relationships,
        processing_error = nullif(array_to_string(v_errors, '; '), ''),
        updated_at = now()
    where id = p_job_id;

    insert into public.import_review_history (
      import_job_id,
      reviewed_by,
      action,
      target_type,
      target_id,
      changes,
      notes
    ) values (
      p_job_id,
      auth.uid(),
      'job_approved',
      'job',
      p_job_id,
      jsonb_build_object(
        'importedPeople', v_imported_people,
        'importedRelationships', v_imported_relationships,
        'errorCount', coalesce(array_length(v_errors, 1), 0)
      ),
      'Import completed: ' || v_imported_people || ' people, ' ||
        v_imported_relationships || ' relationships'
    );

    v_result := json_build_object(
      'success', coalesce(array_length(v_errors, 1), 0) = 0,
      'importedPeople', v_imported_people,
      'importedRelationships', v_imported_relationships,
      'errors', v_errors,
      'personIdMapping', v_person_mapping
    );

    return v_result;

  exception when others then
    update public.family_import_jobs
    set status = 'failed',
        processing_error = sqlerrm,
        updated_at = now()
    where id = p_job_id;

    raise exception 'Import failed: %', sqlerrm;
  end;
end;
$$;

revoke all on function public.import_approved_family_data(uuid, uuid) from public;
grant execute on function public.import_approved_family_data(uuid, uuid) to authenticated;

commit;
