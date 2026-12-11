# Documentation Index

Canonical docs (start here):

| Document | Purpose |
|---|---|
| `README.md` (repo root) | Product overview, quick start, feature list |
| `docs/SETUP.md` | Local environment, migrations, Edge secrets, test accounts |
| `docs/AUTH.md` | Roles, authentication, invitations, security troubleshooting |
| `docs/RELATIONSHIP_ENGINE.md` | Genealogy graph audit, relationship calculation, statuses and tests |
| `docs/HERITAGE_INQUIRIES.md` | Grounded AI family historian, shared retrieval, secure Groq endpoint, context and tests |
| `docs/relationship-examples/index.html` | Visual gallery of 39 production relationship examples with screenshots |
| `docs/PROFILE_PHOTOS.md` | Member photo upload, compression, storage and RLS |
| `docs/GOOGLE_OAUTH.md` | Google Cloud + Supabase Google provider setup |
| `docs/EMAIL_SMTP.md` | Email verification and password-reset delivery |
| `docs/PDF_IMPORT.md` | Import pipeline, provider chain, limits, diagnostics |
| `docs/DEPLOYMENT.md` | Vercel + Supabase production deployment |
| `docs/KEEPALIVE.md` | Daily secured Vercel cron that keeps Supabase active |
| `docs/EDGE_FUNCTION.md` | Edge Function deployment and secrets |
| `docs/DATA_LAYER.md` | Typed Supabase data layer conventions |

Implementation history:

| Document | Status |
|---|---|
| `docs/BASELINE.md` | Phase 0 baseline and security findings |
| `docs/PHASE_1_RUNBOOK.md` | Schema migration and validation |
| `docs/PHASE_3.md` | UI cutover to Supabase |
| `docs/PHASE_4.md` | Invitations, pending list, deep-link acceptance |
| `docs/PHASE_5.md` | Audit logging and realtime collaboration |
| `docs/PHASE_7.md` | Read-only public demo sandbox |
| `docs/PHASE_8.md` | Docs consolidation, large-tree list default, dependency audit |
| `docs/PHASE_9.md` | Legacy localStorage decision, RLS audit, production readiness |
| `docs/DATA_REPAIR_2026-11-13.md` | PDF layout-based generation and parent-link repair |
| `docs/DATA_REPAIR_2026-12-11.md` | Verified PDF page 10, 19 and 36 parent-link repair |
| `docs/INTERACTIVE_TREE.md` | Five-generation focus tree, Darvesh default, expansion and tree interactions |
| `docs/PROFILE_PHOTOS.md` | Upload, compression, storage paths, RLS, cleanup |

Remaining optional work:

- Dev-only PWA dependency advisories (requires a deliberate `vite-plugin-pwa`
  version change).
- Delete the three empty families owned by other emails if their owners
  confirm.
- Imported-tree spot checks and missing relationship links.