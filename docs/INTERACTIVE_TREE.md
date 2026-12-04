# Interactive Family Tree — Five-Generation Focus

Status: updated 2026-12-04.

## One primary experience

The Interactive Tree is now a single Focus-centered experience.

Removed from the UI:

- The separate **Focus / Tree / List** mode tabs.
- The generation selector and `GenerationBar`.
- The full-tree generation overview.

The remaining controls are:

- Search any member recorded in **Generations 1–5**.
- Zoom in / out.
- Fit view.
- Center the focused person.
- Home person.
- Expand / collapse one ancestor or descendant generation.

## Fixed Generations 1–5 tree

The Interactive Tree is now fixed to **Generations 1–5**. It no longer shifts
to later windows such as Generations 5–9 or 6–10.

- Default home person: **Darvesh Mohammed**.
- Visible range: **Generations 1–5**.
- A focus inside Generations 1–5 shows ancestors above and descendants below,
  capped at Generation 5.
- Focusing a Generation 5 member shows their ancestors but no later descendants.
- Search is limited to Generations 1–5 so the tree cannot jump outside its fixed
  range.
- Generations 6–10 are **not rendered in this tree**.
- Those later generations remain stored in Supabase and are still available to
  profiles, the Relationship Explorer, and Heritage Inquiries.
- The window is a **display rule only**. No member or relationship is deleted.

The visible branch is fitted and centered in the canvas. The **center** control
can re-center the selected person, and **Fit** can show the whole visible branch.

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
- Search changes the focus and fits the Generations 1–5 branch without opening
  the drawer.
- Parents are placed above, siblings alongside, spouse(s) beside, and children
  below.
- The selected person is highlighted.
- A new focus fills the available Generations 1–5 branch: ancestors above,
  siblings alongside, spouse(s) beside, and children/descendants below, capped
  at Generation 5.
- Collapse hides one additional generation at a time; expand restores it.
- Expansion stops at Generation 5.
- Panning, cursor-anchored wheel zoom, pinch zoom, and programmatic centering
  use a smooth transform transition.
- Cards and connector layers are memoized so pan/zoom does not rebuild the whole
  tree on every frame.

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
- Only Generations 1–5 are eligible for the tree.
- A focused person opens with the complete recorded branch inside that range, so
  parents and grandparents are not dropped when children are shown.
- Darvesh’s full Generation 1–5 branch opens at a readable **55%** minimum zoom
  and is fitted/centered in the canvas.
- Collapse reduces the visible branch one generation at a time.
- Explicit **Fit** can shrink the visible branch further to show all currently
  visible cards.
- The tree re-fits and centers when the viewport or mobile orientation changes.
- All members beyond Generation 5 remain preserved for profiles, search outside
  the tree, relationship calculations, and Heritage Inquiries.

## Verification

- Focus tree tests: **17/17 passing**.
- Relationship engine tests: **39/39 passing**.
- Heritage Inquiries tests: **29/29 passing**.
- Data mapper tests: **30/30 passing**.
- Combined suite: **115/115 passing**.
- Default tree opens Darvesh Mohammed with the HOME badge and Generations 1–5.
- Dashboard stat card reports **Tree generations 5 · Gen I–V**, not the stored
  maximum of 10.
- No visible Tree / Focus / List mode tabs.
- No generation selector.
- Maximum visible card generation is **5**.
- Production check: Darvesh's fixed branch renders **27 cards / 27 unique member
  IDs**, all within Generations 1–5.
- Searching a Generation 6+ member such as Safdar Hussain shows **No matching
  member in Generations 1–5** and does not shift the tree window.
- Focusing Abdul Hayath shows six connected cards within Generations 1–3,
  fitted and centered.
- Home returns to Darvesh; reloading the app starts at Darvesh again.
- Relationship Explorer → View on Family Tree focuses the path source and
  highlights only path nodes within Generations 1–5.
- Mobile 390px: no page-width overflow and no horizontal scroller in the tree.
  The focused card is centered horizontally at 65% zoom and sits slightly above
  the vertical center so the next generation remains visible.
- Cursor-anchored wheel zoom keeps the point under the pointer stable.
- Drag panning, wheel zoom, and focus transitions run without console errors.
- Viewer can use the tree; no Add Member or User Management controls.
- Browser console: zero errors.
