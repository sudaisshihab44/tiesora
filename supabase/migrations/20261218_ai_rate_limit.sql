-- Shared per-user AI rate limiting (replaces per-instance in-memory limits).
create table if not exists public.ai_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  bucket text not null,
  window_start timestamptz not null default now(),
  count int not null default 0,
  primary key (user_id, bucket)
);

-- RLS on with no policies: no direct access for anon/authenticated.
alter table public.ai_rate_limits enable row level security;

create or replace function public.consume_ai_quota(
  p_bucket text,
  p_limit int,
  p_window_seconds int
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_count int;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_bucket is null or p_bucket not in ('inquiries', 'pdf-extract') then
    raise exception 'Invalid bucket' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 10000
     or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid limit or window' using errcode = '22023';
  end if;

  insert into public.ai_rate_limits as r (user_id, bucket, window_start, count)
  values (v_uid, p_bucket, now(), 1)
  on conflict (user_id, bucket) do update
    set window_start = case
          when r.window_start + make_interval(secs => p_window_seconds) <= now()
            then now() else r.window_start end,
        count = case
          when r.window_start + make_interval(secs => p_window_seconds) <= now()
            then 1 else r.count + 1 end
  returning r.count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_ai_quota(text, int, int) from public;
revoke all on function public.consume_ai_quota(text, int, int) from anon;
grant execute on function public.consume_ai_quota(text, int, int) to authenticated;
