# Supabase Keep-Alive

Tiesora runs a secured Vercel Cron job once a day to keep the Supabase project
active.

## Schedule

```text
Path:     /api/keepalive
Schedule: 0 6 * * *
```

This runs daily at **06:00 UTC**. Supabase pauses inactive free projects after
several days of inactivity; a daily query is well inside that window.

## What it does

`api/keepalive.js` performs one lightweight PostgREST request:

```text
GET /rest/v1/families?select=id&limit=1
```

- Uses the anon/publishable key only.
- RLS remains enabled; the request returns no private rows to the caller.
- Never uses the service-role key.
- Returns `{ ok: true, service: "supabase", checkedAt, durationMs }` on success.
- Returns `502` if Supabase cannot be reached or responds with an error.
- Does not expose the Supabase URL, anon key, or cron secret.

## Security

`CRON_SECRET` is stored in Vercel Production environment variables.

Vercel automatically sends:

```text
Authorization: Bearer <CRON_SECRET>
```

when invoking the cron job. `api/keepalive.js` rejects requests without that
header once the secret exists. Manual requests without the secret return `401`.

## Verify

List the registered cron:

```bash
npx vercel crons list --project tiesora --scope ahad-4e44
```

Trigger it manually:

```bash
npx vercel crons run /api/keepalive --project tiesora --scope ahad-4e44
```

Check logs:

```bash
npx vercel logs https://tiesora-alpha.vercel.app --scope ahad-4e44
```

A successful run logs:

```text
[keepalive] Supabase query succeeded 200 <duration>ms
```

An unauthenticated manual request to the endpoint should return `401`.

## Notes

- This prevents a healthy free project from going idle; it cannot wake a project
  that has already been paused. Paused projects must be restored in the Supabase
  dashboard first.
- If the Vercel plan delays a daily cron, the run still occurs well before the
  Supabase inactivity threshold.
- No family data is read into the response and no database schema is changed.
