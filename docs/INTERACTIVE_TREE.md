# Interactive Family Tree — Five-Generation Focus

Status: updated 2026-12-06.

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
- **Show family** on the initial Darvesh-only view.
- Expand / collapse one ancestor or descendant generation.

## Darvesh-only entry and reset

The tree always opens in a deliberate Darvesh-only state.

- One card is visible: **Darvesh Mohammed**.
- The card is centered, selected/highlighted, and marked **HOME**.
- No parents, siblings, spouse, or children are rendered initially.
- The FocusBar still reports the recorded family counts and shows a
  **Show family** control.
- Clicking Darvesh's card or **Show family** reveals his recorded Generations
  1–5 branch.
- The **Home** button returns to the Darvesh-only state.

Clicking **Interactive Tree** always starts a fresh tree session:

- Clears `selectedPerson`.
- Clears `treePathHighlightIds`.
- Closes the profile drawer.
- Resets expanded generations, search text, zoom, and pan.
- Resets the tree even when the user is already on the Interactive Tree tab.

Switching to another page and returning through the Interactive Tree button
also starts from the Darvesh-only state.

## Path exception

`View on Family Tree` from Relationship Explorer or Heritage Inquiries does
**not** use the normal reset path. It opens the requested person and highlights
the requested path. The Darvesh-only filter is disabled whenever a path is
present.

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

## Toolbar-safe fit

`TreeControls` is absolutely positioned over the canvas, including a two-row
layout on mobile. The tree measures the real toolbar with a ref and reserves the
space under it.

- `usableTop = measuredToolbarBottom + 24px`.
- Horizontal padding: 32px per side.
- Bottom padding: 24px.
- When the whole branch fits at the minimum zoom, the branch is centered inside
  that usable area.
- When it cannot fit at the minimum zoom, the whole branch is **not** centered.
  The focused card is placed horizontally centered with its top 24px below the
  toolbar, and its children remain below it.
- A single visible card is centered inside the usable area.
- `centerOnPerson` uses the same measured top offset for the Center button,
  Reset Zoom, mobile focus, and Home.
- A `ResizeObserver` on the toolbar plus window/container observers re-fit when
  the toolbar wraps to two rows or the viewport changes.

## Default Home Person

`findConfiguredHomePerson` resolves the configured home by stable name:

- Exact `Darvesh Mohammed` name.
- Prefers the recorded Generation 1 match.
- If the name is missing or ambiguous, the tree does **not** silently choose a
  different person. It shows:

> “Darvesh Mohammed” was not found in this family. Use the search above to
> choose a family member.

The Home button returns to the configured home and resets it to the Darvesh-only
view. Selecting another person changes only the current focus; it does not
rewrite the configured home.

The home person is resolved fresh from the current family records on each load.
No family member or relationship is modified, and no browser preference is used
to override Darvesh.

## Person-centered interaction

- Clicking Darvesh's card in the initial Darvesh-only state reveals his family
  without opening the drawer.
- Clicking any other person makes them the focus and opens their profile drawer.
- Search changes the focus, clears any path highlight, and fits the Generations
  1–5 branch without opening the drawer.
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
- The default entry is the single Darvesh Mohammed card.
- **Show family** reveals Darvesh’s full Generation 1–5 branch at a readable
  **55%** minimum zoom, fitted/centered in the canvas.
- A non-home focused person opens with the complete recorded branch inside the
  range, so parents and grandparents are not dropped when children are shown.
- Collapse reduces the visible branch one generation at a time.
- Explicit **Fit** can shrink the visible branch further to show all currently
  visible cards.
- The tree re-fits and centers when the viewport or mobile orientation changes.
- All members beyond Generation 5 remain preserved for profiles, search outside
  the tree, relationship calculations, and Heritage Inquiries.

## Verification

- Focus tree tests: **19/19 passing**.
- Tree viewport tests: **7/7 passing**.
- Relationship engine tests: **39/39 passing**.
- Heritage Inquiries tests: **29/29 passing**.
- Data mapper tests: **30/30 passing**.
- Combined suite: **124/124 passing**.
- Default tree opens with **one Darvesh Mohammed card**, centered, selected and
  marked HOME; no relatives are rendered.
- **Show family** reveals **27 cards / 27 unique member IDs**, all within
  Generations 1–5.
- Clicking Darvesh’s card reveals the same 27-card family.
- Dashboard stat card reports **Tree generations 5 · Gen I–V**, not the stored
  maximum of 10.
- No visible Tree / Focus / List mode tabs.
- No generation selector.
- Maximum visible card generation is **5**.
- Searching a Generation 6+ member such as Safdar Hussain shows **No matching
  member in Generations 1–5** and does not shift the tree window.
- Focusing another person after revealing the family works as before; Abdul
  Latheef displays 16 connected cards within Generations 1–5.
- Home returns to the single Darvesh card and clears path highlighting.
- Clicking Interactive Tree while already on the tree resets to one card.
- Switching to another page and returning through Interactive Tree resets to one
  card, with search, zoom, pan, expanded branches, and the profile drawer reset.
- Relationship Explorer → View on Family Tree opens the path with **27 cards**
  and highlights the requested path.
- Heritage Inquiries → View on Family Tree also opens the requested path.
- Mobile 390px: no page-width overflow and no horizontal scroller in the tree.
  The focused card is centered horizontally at 65% zoom and sits slightly above
  the vertical center so the next generation remains visible.
- Cursor-anchored wheel zoom keeps the point under the pointer stable.
- Drag panning, wheel zoom, and focus transitions run without console errors.
- Toolbar-safe fit verified at **1920×910**, **1366×768**, and **390px** mobile.
- At every size, the focused card remained fully visible below the measured
  toolbar on first open, after Show family, after Fit, after Center, after Reset
  Zoom, after Home, after selecting another person, and after switching pages
  and returning.
- On mobile the toolbar measured **88px** tall (two rows); the focused card sat
  24px below it.
- Resizing from 1920×910 to 1366×768 and then 390px re-measured the toolbar and
  re-fit the branch without covering the focused card.
- Viewer can use the tree; no Add Member or User Management controls.
- Browser console: zero errors.
