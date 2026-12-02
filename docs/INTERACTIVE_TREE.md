# Interactive Family Tree — Five-Generation Focus

Status: updated 2026-11-30.

## One primary experience

The Interactive Tree is now a single Focus-centered experience.

Removed from the UI:

- The separate **Focus / Tree / List** mode tabs.
- The generation selector and `GenerationBar`.
- The full-tree generation overview.

The remaining controls are:

- Search any family member.
- Zoom in / out.
- Fit view.
- Center the focused person.
- Home person.
- Expand / collapse one ancestor or descendant generation.

## Five-generation display window

The tree shows a maximum of **five consecutive effective generations** around
the focused person.

- Default home person: **Darvesh Mohammed**.
- Default window for Darvesh: **Generations 1–5**.
- If another person is focused, the window shifts around that person. For
  example, focusing a Generation 8 person shows Generations 6–10.
- Generations are calculated from actual parent-child records, not hardcoded
  member levels.
- The window is a **display rule only**. No member or relationship is deleted.
- Everyone outside the window remains stored in Supabase, searchable, and
  available to the Relationship Explorer.

The visible branch is centered on the focused person, not every unrelated
member in those five generations.

## Default Home Person

`findConfiguredHomePerson` resolves the configured home by stable name:

- Exact `Darvesh Mohammed` name.
- Prefers the recorded Generation 1 match.
- If the name is missing or ambiguous, the tree does **not** silently choose a
  different person. It shows:

> “Darvesh Mohammed” was not found in this family. Use the search above to
> choose a family member.

The Home button returns to the configured home. Selecting another person
changes only the current focus; it does not rewrite the configured home.

The home person is resolved fresh from the current family records on each load.
No family member or relationship is modified, and no browser preference is used
to override Darvesh.

## Person-centered interaction

- Clicking a person makes them the focus and opens their profile drawer.
- Search changes the focus and centers the person without opening the drawer.
- Parents are placed above, siblings alongside, spouse(s) beside, and children
  below.
- The selected person is highlighted and centered.
- A new focus fills the entire available five-generation window: ancestors
  above, siblings alongside, spouse(s) beside, and children/descendants below.
- Collapse hides one additional generation at a time; expand restores it.
- Expansion stops at the five-generation window and shows a
  **Five-generation limit** indicator when deeper records exist.

## Layout and data accuracy

The tree still uses the family-unit layout:

- Spouses side by side.
- Children beneath their parent unit.
- Multiple roots handled dynamically.
- No fixed member coordinates.
- No invented relationships.

All parent, adoptive, step, spouse, and partner edges come from the same
Supabase records used by the Relationship Explorer.

## Large-tree behavior

- The 675-member family never renders all members by default.
- A focused person opens with the complete recorded five-generation branch, so
  parents and grandparents are not dropped when children are shown.
- Darvesh’s full Generation 1–5 branch opens at 55%; descendants are capped at
  Generation 5.
- Collapse reduces the visible branch one generation at a time.
- Explicit **Fit** can shrink the visible branch to show all currently visible
  cards.
- The tree re-centers the focused card when the viewport/orientation changes.
- All members beyond the visible window remain preserved for search and
  relationship calculations.

## Verification

- Focus tree tests: **16/16 passing**.
- Relationship engine tests: **39/39 passing**.
- Heritage Inquiries tests: **29/29 passing**.
- Data mapper tests: **30/30 passing**.
- Combined suite: **114/114 passing**.
- Default tree opens Darvesh Mohammed with the HOME badge and Generations 1–5.
- No visible Tree / Focus / List mode tabs.
- No generation selector.
- Expanding Darvesh’s descendants reaches Generation 5; maximum visible card generation is 5.
- Searching Badar recalculates the window to Generations 6–10; both parents/grandparents and children/descendants are shown within the window.
- Clicking **Safdar Hussain** (Generation 7) shows all 13 relevant cards: both parents, five siblings, spouse, and four children. The selected card and parent/child connectors remain visible.
- Production check: Darvesh's full branch renders **27 cards / 27 unique member IDs**; Safdar renders **13 cards / 13 unique member IDs**. No duplicate nodes.
- Home returns to Darvesh; reloading the app starts at Darvesh again.
- Relationship Explorer → View on Family Tree focuses the path source and highlights the path nodes within the five-generation window.
- Mobile 390px: focused card remains fully visible at 65%; no page-width overflow.
- Viewer can use the tree; no Add Member or User Management controls.
- Browser console: zero errors.
