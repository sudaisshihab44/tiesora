# Heritage Inquiries

Heritage Inquiries is Tiesora's grounded AI family historian. It uses the same
Supabase `family_people` and `relationships` records, and the same
`calculateRelationship` engine, as the Interactive Family Tree and Relationship
Explorer.

It is **one family database, one relationship engine, three connected
experiences**:

1. Interactive Family Tree
2. Relationship Explorer
3. Heritage Inquiries

## What changed

The previous assistant was a small synchronous rule matcher. It could only
answer a few relationship, profile, and Generation 1/4 questions, rendered
literal Markdown asterisks, had no conversation context, and had no secure AI
call.

Heritage Inquiries now has:

- A shared deterministic family-knowledge layer.
- Full relationship, ancestor, descendant, sibling, spouse, cousin, in-law,
  profile, generation, memory, event, and family-overview retrieval.
- Duplicate-name clarification with clickable member options.
- Follow-up context for pronouns and list questions.
- Structured Markdown rendered as React elements, never raw `**` syntax.
- A secure Groq summary endpoint. Groq never owns family facts.
- Automatic fallback to the verified record answer when Groq is unavailable.

## Architecture

```text
Browser (authorized family records already loaded)
  │
  ├─ src/utils/familyKnowledge.ts
  │     shared parent/child/spouse indexes, siblings, ancestors,
  │     descendants, common ancestors, cousins, search, profile data
  │
  ├─ src/utils/assistantEngine.ts
  │     natural-language intent parsing, name resolution, clarification,
  │     conversation context, cited-person validation, Markdown answer
  │
  ├─ Immediate grounded answer in the chat
  │
  └─ POST /api/family-inquiries
        │
        ├─ Supabase Auth verifies the caller
        ├─ Supabase RLS loads only that family's records
        ├─ the same deterministic engine runs again on the server
        ├─ Groq writes a short summary of the verified answer only
        └─ validates every name and rejects unsupported text
```

The browser answer is shown immediately. The secure endpoint enhances it with a
short AI summary when Groq is configured and reachable.

## Shared data layer

`src/utils/familyKnowledge.ts` is framework-free. It is used by:

- the browser chat
- the serverless endpoint
- the test suite
- real-data audit scripts

It reads:

- people and profile fields
- parent, adoptive-parent, and step-parent links
- spouse and partner links
- memories
- events
- family privacy settings

It does not create a second relationship database and it does not cache stale
records. A replaced `people` or `relationships` array produces a fresh graph, so
answers update after family records change.

## Relationship engine

Heritage Inquiries calls the existing `calculateRelationship` service. It
preserves:

- exact direction
- reciprocal labels such as `Grandfather → Grandson`
- full connecting path
- common ancestor(s)
- generation distance
- verified / incomplete / not-found status
- missing-record explanations

The deterministic data layer owns every family fact. The AI layer may only
introduce or rephrase the supplied facts.

## Supported questions

### Relationships

- "How is Aftab Khan related to Ziaulla Khan?"
- "How are Darvesh Mohammed and Abdul Hayath related?"
- "Is Aftab Khan related to Darvesh Mohammed?"
- "Find the connection between two people."
- "What is Person A to Person B?"

### Parents and children

- "Who are Darvesh Mohammed's children?"
- "Who is the father of Maher?"
- "How many children does Safdar Hussain have?"
- "Who are Subject One's parents?"

### Siblings and extended family

- "Who are Safdar Hussain's siblings?"
- "Who is the wife of Safdar Hussain?"
- "Who are Darvesh Mohammed's grandchildren?"
- "Who are the aunts and uncles of Subject One?"
- "Who are the first cousins of this person?"
- "Find people who share the same parents."
- "Show descendants of Darvesh Mohammed."

### Common ancestors

- "Find common ancestors of Darvesh Mohammed and Abdul Hayath."
- "What is the closest shared ancestor of these two people?"

### Profiles and history

- "Tell me about Darvesh Mohammed."
- "Summarize Aftab Khan's family history."
- "Which family branch does this person belong to?"
- "Show memories for this person."
- "Show events for this person."
- "Summarize the family history."
- "Who are the oldest recorded members?"
- "How many generations are recorded?"
- "Show Generation 3."

### Follow-ups

- "Who are Darvesh Mohammed's children?" → "Who is the eldest?"
- "Who is his wife?"
- "How many children does he have?"
- "How is he related to Abdul Hayath?"
- "What about her children?"

Context is scoped to the current family and signed-in account. It is stored in
`sessionStorage`, not shared across accounts or families.

## Grounding and status rules

Every answer carries one of these statuses:

| Status | Meaning |
|---|---|
| **Verified from family records** | The links used by the answer exist in Supabase. |
| **Calculated from family records** | A derived relationship or grouping based on recorded links. |
| **Incomplete family records** | A relationship or list cannot be fully confirmed because links are missing. |
| **No verified connection** | No recorded path connects the two members. |
| **Invalid selection** | The request mixes incompatible families or invalid members. |
| **Needs clarification** | More than one member matches, or the intended person is unclear. |
| **Family records overview** | Counts, generations, and data-coverage information. |

The assistant must never:

- invent a parent, child, spouse, ancestor, or relationship label
- infer a relationship from a shared surname
- infer a relationship from generation numbers alone
- treat missing records as proof that two people are unrelated
- mix members from different families
- show a member as a supporting record unless that member was used in the answer
- reuse conversation context across families or accounts

The Aftab Khan / Ziaulla Khan case is the canonical incomplete-data example:

> No verified connection found.

> Aftab Khan has no verified parents, spouses, children, or other family links.

> Ziaulla Khan has no verified parents, spouses, children, or other family links.

> Missing records are not proof that two people are unrelated.

## Secure Groq endpoint

The endpoint is `server/family-inquiries.ts`, bundled to
`api/family-inquiries.js` by `scripts/build-api.mjs`.

It is **not** a browser call to Groq. The Groq key exists only in Vercel server
environment variables.

Required Vercel production variables:

```text
GROQ_API_KEY
GROQ_MODEL=openai/gpt-oss-120b
```

`SUPABASE_URL` and `SUPABASE_ANON_KEY` are used when present; otherwise the
existing `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` variables are used on
the server. The service-role key is never used.

The endpoint:

1. Requires a Supabase bearer token.
2. Verifies the user with `supabase.auth.getUser()`.
3. Verifies an active membership in the requested family.
4. Loads people, relationships, memories, events, and the caller's profile
   through RLS.
5. Runs the shared deterministic engine.
6. If the deterministic parser cannot identify the question, asks Groq for a
   structured query plan and validates every member name.
7. Asks Groq for a one-or-two-sentence summary of the verified answer.
8. Rejects summaries that add non-cited names, forbidden uncertainty words, or
   malformed content.
9. Returns the deterministic answer if Groq is missing, slow, failing, or
   rejected.
10. Applies a best-effort per-user rate limit.

The browser never receives the Groq key, the service-role key, SQL, or raw
database IDs as displayed content.

### Why the API is bundled

Vercel transpiles an `api/*.ts` entry but does not bundle local imports outside
`/api`. The first deployment failed at runtime with
`ERR_MODULE_NOT_FOUND` for `src/utils/assistantEngine`. The source now lives in
`server/family-inquiries.ts` and `npm run build` runs:

```bash
node scripts/build-api.mjs
```

This emits a self-contained ESM function at `api/family-inquiries.js` with
`@supabase/supabase-js` left external. Vercel resolves that package from
`node_modules`.

## API contract

`POST /api/family-inquiries`

Headers:

```text
Authorization: Bearer <Supabase access token>
Content-Type: application/json
```

Body:

```json
{
  "question": "How is Darvesh Mohammed related to Abdul Hayath?",
  "familyId": "family-uuid",
  "context": {
    "lastPersonId": "optional-person-uuid",
    "lastPersonIds": ["optional-person-uuid"],
    "lastPair": { "aId": "...", "bId": "..." },
    "pendingQuestion": "optional clarification question",
    "pendingSelections": [{ "personId": "...", "role": "subject" }]
  },
  "selections": [{ "personId": "...", "role": "subject" }]
}
```

Response:

```json
{
  "text": "Markdown answer",
  "status": "verified",
  "statusLabel": "Verified from family records",
  "citedIds": ["person-uuid"],
  "relationship": {},
  "actions": [],
  "suggestions": [],
  "options": [],
  "context": {},
  "aiAvailable": true
}
```

The client maps `citedIds` back to its authorized records and drops unknown IDs.

## UI behavior

- Existing Tiesora emerald/stone design retained.
- Markdown headings, bold, lists, links, and paths render properly.
- Referenced member chips open the profile.
- Relationship cards show direction, status, connecting path, common ancestor,
  and generation distance.
- Actions include **Explore relationship**, **View on Family Tree**, and profile
  actions.
- Suggestion chips execute real questions and wrap instead of causing
  horizontal page overflow.
- Auto-scroll, loading states, error fallback, retry, and a **New chat** control.
- Conversation history persists for the current browser session, family, and
  signed-in user.
- Mobile uses a full-width bottom sheet; desktop uses a centered panel.
- Suggestion and option buttons use `whitespace-normal` and `break-words`.

## Testing

Heritage Inquiries has **29 automated tests** covering:

- parents, children, siblings, spouses
- full and half siblings
- grandparents, grandchildren
- aunts/uncles, nieces/nephews
- first cousins and cousins once removed
- common ancestors
- profiles with biography, memories, and events
- duplicate names and clickable options
- search clarification including exact-ID selection
- incomplete records
- empty results
- different-family isolation
- follow-up list and pronoun context
- generation lists
- oldest member by birth date
- shared-parent groups
- count questions
- first-person viewer resolution
- family overview
- cited-person validation
- answers refreshing after relationship changes
- suggestions using real member names
- one-parent records
- empty-family state

Combined suite: **115/115 passing**.

Real production checks:

- Darvesh Mohammed → Abdul Hayath: **Grandfather → Grandson**, with
  `Darvesh Mohammed → Abdul Latheef → Abdul Hayath`.
- Aftab Khan / Ziaulla Khan: **No verified connection found** with both
  missing-record explanations.
- Safdar Hussain: 2 parents, 5 siblings, 1 spouse, 4 children.
- "Who are Darvesh Mohammed's children?": Abdul Hameed and Abdul Latheef.
- Follow-up "Who is his wife?": no wife recorded for Darvesh Mohammed.
- Duplicate-name search: options resolve to the exact member ID.
- Mobile: 390px viewport, no horizontal overflow, suggestions wrap.
- Production API: viewer access **200**, random family **403**, no token
  **401**.
- Groq summary validation accepts verified answers and rejects unsupported
  additions.

## Known data limitations

These are data issues, not assistant bugs:

- No birth dates are currently recorded in the main family, so "oldest" and
  "eldest" answers correctly say the date is missing.
- 113 members have no recorded family links.
- 589 members are outside the largest connected graph component.
- Some spouse links span multiple generations and are marked incomplete.
- A missing relationship is an incomplete record, not proof of no relationship.

The assistant must not fill those gaps with guesses.

## Production verification

- Production URL: `https://tiesora-alpha.vercel.app`
- App commit: `5bc619c`
- API function: `POST /api/family-inquiries`
- Groq summary: enabled and validated
- Viewer access: **200**
- Random family: **403**
- No bearer token: **401**
- Desktop and 390px mobile: no horizontal overflow, no literal Markdown

## Operations

Rebuild the API bundle:

```bash
node scripts/build-api.mjs
```
Run the full suite:

```bash
npm run test -- --run
```

Type-check and build:

```bash
npm run lint
npm run build
```

Production:

```text
https://tiesora-alpha.vercel.app
```
