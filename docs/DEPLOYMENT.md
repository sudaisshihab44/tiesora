# Deployment Guide

Status: current as of 2026-12-02.

## Current production deployment

| Item | Value |
|---|---|
| Public URL | `https://tiesora-alpha.vercel.app` |
| Vercel scope/project | `ahad-4e44/tiesora` |
| Production app commit | `2b314ea` |
| Deployment protection | Disabled for this project |
| Supabase Site URL | `https://tiesora-alpha.vercel.app/` |

The older `tiesora-sudais-projects-70d52462.vercel.app` project belongs to a
different Vercel account and is protected by that account. It is not the
canonical production URL.

Manual production deploy (until GitHub is connected):

```bash
npx vercel deploy --prod --yes --project tiesora
```

To enable push-to-deploy, Vercel must be connected to
`https://github.com/sudaisshihab44/tiesora`. The CLI account `ahad-4e44` does
not currently have access to that repository through the Vercel GitHub app.
Connect it in Vercel → project `tiesora` → Settings → Git, or sign in to Vercel
with the GitHub account that owns the repository.

## Architecture

- **Frontend**: Vite/React build on Vercel.
- **Database/Auth/Storage**: Supabase, protected by RLS.
- **Heritage Inquiries AI**: Vercel serverless function
  `api/family-inquiries.js`, built from `server/family-inquiries.ts` by
  `scripts/build-api.mjs`. It uses the caller's Supabase JWT and RLS-scoped
  reads, then optionally calls Groq for a grounding-checked summary.
- **PDF import AI extraction**: Supabase Edge Function `extract-family-pdf`
  (never called directly from the browser with provider keys).
- **Supabase keep-alive**: Vercel Cron calls `/api/keepalive` daily at 06:00 UTC.
  It performs one small anon-key/RLS PostgREST query; see `docs/KEEPALIVE.md`.
- **Source of truth**: Supabase. `localStorage` is only used for UI preferences
  and local demo sessions. Heritage chat history is session-scoped in
  `sessionStorage`.

## Vercel

1. Push the repository to GitHub.
2. Import the project in Vercel. Framework preset: Vite.
3. Build command `npm run build` (runs `scripts/build-api.mjs` before Vite),
   output directory `dist`.
4. Add environment variables:

```text
# Browser-safe
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon-or-publishable-key>
VITE_APP_URL=https://<your-domain>

# Server-only — never prefix these with VITE_
GROQ_API_KEY=<groq-key>
GROQ_MODEL=openai/gpt-oss-120b
CRON_SECRET=<random-secret-used-by-vercel-cron>
```

The serverless route accepts `SUPABASE_URL` / `SUPABASE_ANON_KEY` too, but the
existing `VITE_*` values are used as server-side fallbacks. Do **not** add
`SUPABASE_SERVICE_ROLE_KEY` to Vercel. The service-role key is never used by the
app or the chat function.

5. Deploy. The generated `api/family-inquiries.js` must be present in the
   uploaded deployment. Run `npm run build` locally before a manual
   `npx vercel deploy` if the generated file has not been committed.

6. Verify the function:

```bash
curl -i -X POST https://<your-domain>/api/family-inquiries \
  -H "Authorization: Bearer <supabase-access-token>" \
  -H "Content-Type: application/json" \
  --data '{"question":"Who are Darvesh Mohammed'\''s children?","familyId":"<family-uuid>","context":{}}'
```

A valid request returns `200` with `status`, `text`, `citedIds`, and
`aiAvailable`. Missing auth returns `401`; a family the caller cannot access
returns `403`.

## Supabase

- Apply all migrations listed in `docs/SETUP.md`.
- Authentication → URL Configuration:
  - Site URL: your production origin.
  - Redirect URLs: `https://<your-domain>/**` (and localhost for development).
- Confirm the private buckets `family-import-pdfs` and `family-photos` exist.
- Deploy the Edge Function and set secrets:

```bash
supabase link --project-ref <project-ref>
supabase functions deploy extract-family-pdf
supabase secrets set AI_PROVIDER=gemini \
  GEMINI_API_KEY=... \
  GEMINI_MODEL=gemini-3.5-flash-lite \
  GEMINI_MODEL_FALLBACKS=gemini-3.6-flash,gemini-3.8-flash \
  GROQ_API_KEY=... \
  GROQ_MODEL=openai/gpt-oss-120b
```

See `docs/EDGE_FUNCTION.md` for details.

## Post-deploy checklist

1. Sign in as admin; dashboard shows the real family and member counts.
2. Sign in as viewer; write controls are absent.
3. Create an invitation, open the link in a private window, sign in, and join.
4. Create and delete a test event; confirm the audit trail records it.
5. Open two sessions and confirm a change appears in the other after ~1–2 s
   (Realtime).
6. Open the public demo and confirm the read-only banner and sample data.
7. As admin, add a member with a photo, replace it, then remove it; confirm
   one storage object at a time and no orphaned file afterwards.
8. As viewer, confirm the photo is visible but no add/edit/remove controls exist.
9. Open **Ask Assistant** as admin: ask "How is Darvesh Mohammed related to
   Abdul Hayath?", confirm `Grandfather → Grandson`, the full path, and the
   AI-assisted summary badge. As viewer, confirm the same answer is read-only.
10. Ask "How is Aftab Khan related to Ziaulla Khan?" and confirm the answer
    explains missing records without claiming they are unrelated.
11. At 390px width, confirm suggestion chips wrap and the page has no horizontal
    overflow.
12. Confirm `npm run lint`, `npm run test`, and `npm run build` pass.
13. Confirm `/api/family-inquiries` returns 200 for an authorized member, 401
    without a bearer token, and 403 for a family the caller cannot access.
14. Confirm the Supabase keep-alive cron is registered:
    `npx vercel crons list --project tiesora --scope ahad-4e44`.
15. Trigger it with
    `npx vercel crons run /api/keepalive --project tiesora --scope ahad-4e44`
    and confirm the log contains `[keepalive] Supabase query succeeded 200`.
16. Call `/api/keepalive` without the cron secret and confirm it returns `401`.

## Notes

- The PWA service worker may cache an old build; hard-refresh after deploying.
- Dev-only workbox advisories remain in the build toolchain; they are not
  shipped to users.
- The demo is a fixed in-bundle sample and never touches production data.
