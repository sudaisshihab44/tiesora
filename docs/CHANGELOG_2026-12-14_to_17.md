# Tiesora — all fixes, 14–17 December 2026

Every change made to https://tiesora-alpha.vercel.app in this period, grouped by
type and ordered from most to least serious within each group. All items are
live unless marked otherwise.

Detail documents: `docs/SECURITY_2026-12-17.md` (security),
`docs/FIXES_2026-12-16.md` (tree bugs), `docs/INTERACTIVE_TREE.md` (tree
behaviour).

## Summary

| Type | Count | Where it lives |
|---|---|---|
| Security fixes | 13 | Code, Supabase database, Supabase Auth, edge function, Vercel |
| Bug fixes | 7 | Code |
| Features and UI changes | 4 | Code |
| Data changes | 1 | Supabase database (family records) |
| Housekeeping | 3 | Repo and Vercel |
| Pending (handed over) | 1 | Supabase Auth email (SMTP) |

---

## 1. Security fixes

Found by a self-attack test of the live site and database on 17 Dec. Each issue
was confirmed before it was fixed.

| # | Severity | Problem | Fix | Where |
|---|---|---|---|---|
| S1 | Critical | Any signed-up user could make themselves admin of any family through `bootstrap_family_admin` (no caller check on the live database). | Caller must be that user and the family owner; anonymous calls refused. | DB migration `20261217_security_hardening.sql` |
| S2 | Critical | `create_family_with_admin` with an existing family's id made the caller its admin. | Refuses unless the caller owns the family. | same |
| S3 | Critical | An invited person could rewrite their invitation (other family, admin role) before accepting. | Only admins can change invitations; a trigger locks family, role, email and token. | same |
| S4 | High | Accepting an invitation trusted the user id sent by the browser and did not check the invite email. | Uses the signed-in user; requires a confirmed email matching the invite; never downgrades an admin. | same |
| S5 | High | Accounts were active without confirming the email, which made S1–S4 open to anyone. | Email confirmation on; Auth site URL corrected from an old address to tiesora-alpha. | Supabase Auth settings |
| S6 | High | The PDF-import function put the Gemini key in the request URL and returned raw provider errors. | Key sent in a header, generic errors, size limits, only the site may call it (CORS). | Edge function `extract-family-pdf` v14 |
| S7 | Medium | Only one security header (HSTS). | Added Content-Security-Policy, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy. | `vercel.json` |
| S8 | Medium | AI rate limit was per server copy, so parallel requests could get past it. | One shared per-user limit in the database: assistant 30/min, PDF import 20/hour. | DB migration `20261218_ai_rate_limit.sql`, `server/family-inquiries.ts`, edge function v15 |
| S9 | Medium | Known advisories in production packages (vite, ws, terser). | Updated; production audit 0. | `package-lock.json` |
| S10 | Low | Members could edit others' profile fields (no WITH CHECK), set their own `email_verified`, write audit entries and notifications for others. | Own-row checks, `email_verified` locked, writes limited to the caller in their own family, text length caps. | DB migration `20261217` |
| S11 | Low | Browser code read a Gemini key variable (not set in production). | Removed; AI keys stay on the server. | `src/services/pdfProcessor.ts`, `aiExtractor.ts` |
| S12 | Low | 33 old Vercel deployments still served old builds without the new headers. | Deleted; kept the live build and the 5 previous production builds for emergencies. | Vercel |
| S13 | Low | Advisories in development-only packages (glob via workbox-build). | Package override; `npm audit` 0. | `package.json` |

Also: `.vercelignore` added so `.env`, `.orch/` and family data are never
uploaded with a deploy; `APPLY_TO_SUPABASE_IDEMPOTENT.sql` marked outdated
(re-running it would undo S1–S4 and S10).

**Verified safe:** anonymous visitors cannot read or write any table; storage
buckets are private; AI endpoints reject missing or forged tokens; no API keys
in any public bundle; private files are not served; AI answers block raw HTML
and unsafe links.

**Rollback:** backup of the database rules and auth settings from before the
change: `family-fill/security/backup-before-20261217.json` (outside git).

---

## 2. Bug fixes

| # | Severity | Problem | Fix | Commit |
|---|---|---|---|---|
| B1 | Major | Married-in spouses with no recorded parents stayed at Gen 1, so 31 couples sat 2–8 generations apart and views stretched to 8 rows with the partner off screen. | They take their partner's generation (the lower one if several). Now 10 couples remain apart, all real data conflicts. | `cfa9995` |
| B2 | Major | Searching for the person already in focus did not re-centre the view. | Search re-centres even when the person is already focused. | `cfa9995` |
| B3 | Major | On phones, pinch then drag with one finger made the tree jump. | Drag restarts from the remaining finger. | `cfa9995` |
| B4 | Major | Clearing birth/death date, place or biography when editing a person was not saved. | Empty fields are now saved as empty. | `cfa9995` |
| B5 | Major | The tree could not be moved down to its last rows; the mouse wheel zoomed instead of scrolling; on phones the bottom tab bar hid the last row. | Pan limits allow reaching the bottom row; wheel scrolls (Ctrl + wheel zooms); canvas stops above the tab bar. | `989e41a` |
| B6 | Medium | Siblings were missing in the profile view. | Siblings shown from shared parents. | `8f485d0` |
| B7 | Medium | Focused view problems from the old generation window (people cut off at the window edge). | Window removed; see F1. | `58bc0b9`, `7837f01` |

Checked after the fixes: focus view on all 736 people (2 up / 3 down, relatives
visible, no overlaps), 70 live searches, 6,000 relationship checks; 154 tests
pass.

---

## 3. Features and UI changes

| # | Change | Commit |
|---|---|---|
| F1 | Range View and the Gen From–To selector removed. The tree is one person-centred view: 2 generations up and 3 down by default, +/− per generation up to 6 in total. | `58bc0b9`, `7837f01` |
| F2 | **Trace back** button: shows a person's whole ancestor line to the top of the tree. | `a4067ca` |
| F3 | **Wheel: scroll / Wheel: zoom** button next to the zoom controls; choice saved in the browser. | `989e41a` |
| F4 | Profile drawer and Add Relative form fit on one screen. | `8f485d0` |

---

## 4. Data changes (live family records)

| # | Change |
|---|---|
| D1 | Family relationships filled from the family guide PDF, 16 Dec: 61 people and 435 links added (185 verified guide links, 111 unverified guide links, 21 inferred mothers, 118 links to placeholder fathers). 194 of 196 cut-off groups now connect to Darvesh Mohammed; Gen 10 is reachable from the top. Placeholders are marked in their biography. Full list: `family-fill/LINKS_REPORT.md` (outside git). |

Not changed, needs a person: 6 likely duplicate records, 2 people not placed
(Shamsia, Syed Mangolli), 10 couples with conflicting generations.

---

## 5. Housekeeping

| # | Change |
|---|---|
| H1 | `family-fill/` (family data, fill scripts, security backups) kept in the project but ignored by git and Vercel. |
| H2 | Docs updated: `INTERACTIVE_TREE.md`, `README.md`, `FIXES_2026-12-16.md`, `SECURITY_2026-12-17.md`, this file. |
| H3 | Old deployments cleaned up (see S12). |

---

## 6. Pending — handed over

**Custom email (SMTP) for sign-up confirmations.** Supabase's built-in email
sends only 2 emails per hour, so new sign-ups may wait for their confirmation
email. Steps:

1. Create an account with an email sending service (for example Resend,
   resend.com, free for 3,000 emails a month).
2. Add a domain you own there and add the DNS records it shows at the domain
   registrar.
3. Create an SMTP password (in Resend: an API key).
4. Supabase → Authentication → Emails → SMTP Settings → Enable custom SMTP:
   host `smtp.resend.com`, port `465`, username `resend`, password = the key,
   sender `no-reply@<your domain>`, sender name `Tiesora`.
5. Supabase → Authentication → Rate Limits: raise the hourly email limit
   (for example to 30).
6. Test: sign up with a spare address, click the link, it should open
   https://tiesora-alpha.vercel.app.

---

## Commits in this period

| Commit | Date | What |
|---|---|---|
| `7f5dd8b` | 17 Dec | Shared AI rate limit, dev dependency fixes, old deployments removed |
| `14c1ab8` | 17 Dec | Security audit write-up |
| `e0c759b` | 17 Dec | Security headers, dependency fixes, server-only AI keys, DB hardening migration |
| `cfa9995` | 16 Dec | Four major tree bugs |
| `6408fb2` | 16 Dec | Docs for Trace back and wheel scrolling; keep fill data out of git and deploys |
| `989e41a` | 15 Dec | Scroll to the bottom row, wheel scrolls by default |
| `a4067ca` | 15 Dec | Trace back |
| `8f485d0` | 15 Dec | Drawer and form fit on one screen; siblings fix |
| `7837f01` | 14 Dec | Generation window removed, depth limit added |
| `58bc0b9` | 14 Dec | Range View removed, focused view fixes |
