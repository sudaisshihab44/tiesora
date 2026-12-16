# Interactive Family Tree — Focused View

Status: updated 2026-12-16 (Trace back, wheel scrolling). 2026-12-14: **Range View and the Gen From–To selector were
removed.** The tree is a single person-centred view with no generation window.
Sections further down that mention Range View, generation ranges or presets are
kept only as history.

## How Focused View works

1. **Generation numbers.** `computeEffectiveGenerations` (`src/utils/generations.ts`)
   starts from each person's stored `generation_level` and pushes every child to
   at least one level below each recorded parent. A person with no recorded
   parents keeps their stored level (default 1).
2. **Who is shown.** `computeFocusTree` (`src/utils/focusTree.ts`) walks parent
   links up and child links down from the focused person by *hop depth*
   (1 = parents / children) and adds the person's spouses and siblings. Nothing
   is filtered by generation: spouses, parents and children of the focused
   person are always on screen.
3. **Default depth.** A new focus shows **2 generations up and 3 down**
   (`FOCUS_ANCESTOR_GENERATIONS`, `FOCUS_DESCENDANT_GENERATIONS`).
4. **+/− controls.** `computeFocusDepthControls` turns the requested depths
   into what the buttons may do. "Show …" jumps to the next recorded generation;
   "−" never hides parents or children.
5. **Readability limit.** Ancestor depth + descendant depth may not exceed
   `MAX_FOCUS_DEPTH_SPAN` (6), so at most about 7 generation rows are drawn. At
   the limit the FocusBar shows **"View limit · focus a relative to go
   further"**; click a card higher or lower in the tree to keep exploring.
6. **Paths.** "View on Family Tree" adds every person on the Relationship
   Explorer path, however many generations it spans, and fits the whole path.
7. **Layout.** `computeTreeLayout` (`src/utils/treeLayout.ts`) builds couple
   units (a person plus a same-generation spouse), hangs each unit under a parent
   unit, and places one row per generation. Spouses recorded in different
   generations stay on their own rows, joined by a dashed spouse line.
8. **Header.** The FocusBar shows the generations actually on screen, e.g.
   **Generations 3–8**, computed from the visible cards.
9. **Camera.** Focus, depth, toolbar and canvas-size changes re-frame the
   branch (`centerFocusInViewport`); a path is always fitted whole.

The toolbar has search (every generation), zoom in/out, fit, reset zoom, Add
Member and Import PDF. The FocusBar has Home, + children (Darvesh-only view),
Show/Hide ancestors and descendants, Center and Fit.

### Problems the window caused, and what replaced it

| Problem with the Gen window | Solution |
|---|---|
| Spouses/parents filtered out at the window edge | No window; immediate family is always drawn |
| +/− showing but revealing nothing | Steps jump to the next recorded generation |
| Focus jumping to a "nearest person" on range change | No range changes exist |
| Default view (2 up + 3 down = 6 rows) clipped by a 5-row window | Limit counts hop depth (6 steps) |
| Paths trimmed to 5 generations | Whole path shown and fitted |
| Very large branches unreadable without a window | `MAX_FOCUS_DEPTH_SPAN` + "View limit" note |

### Known data gaps (not layout bugs)

- 42 people have no relationships at all and stored generation 1; they appear
  alone when searched. They need linking to their families.
- 23 of 220 couples are recorded in different generations (e.g. Abdul Hameed G2 ⇄
  Noorunnisa G5); they are drawn on their own rows with a dashed line.
- Search clicks the first partial name match (e.g. "Abdul Bari" can match
  "Syed Abdul Bari").

## Darvesh-only entry and reset

The tree always opens in Focused View in a deliberate Darvesh-only state.

- One card is visible: **Darvesh Mohammed**.
- The card is centered, selected/highlighted, and marked **HOME**.
- No parents, siblings, spouse, or children are rendered initially.
- The FocusBar reports the recorded family counts and shows a
  **+ children (N)** control.
- **+ children** reveals only Darvesh’s immediate children.
- A single click on Darvesh focuses him and fills the default Gen 1–5 range with
  up to three descendant generations.
- Further `↓ +` arrows add one descendant generation at a time, up to the range.
- The **Home** button returns to Darvesh alone.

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

## Generation range and focus window

The tree has an explicit **Gen From–To** display range.

- Default range: **Gen 1–5**.
- Maximum span: **5 generations**, so the tree shows at most five generation
  bands at once.
- Options come from the real calculated generation levels in the family
  (currently **1–10**).
- Quick presets: **1–5**, **3–7**, **6–10**.
- Selecting a span wider than five automatically adjusts the other box and shows
  a short note.
- **From** can never be greater than **To**; the other box is adjusted with a
  note.
- Changing the range keeps the focused person when they are inside it.
- If the focused person is outside the new range, the nearest person by
  generation distance is selected deterministically. Ties prefer the same
  branch, then name/ID order.
- Search covers **every generation**. Choosing someone outside the range moves
  the range to a centered five-generation window that includes them.
- **View on Family Tree** shifts the range to include the path. If a path spans
  more than five generations, the closest five-generation window is used and a
  note explains the limitation.
- The FocusBar header shows the active range, for example
  **Generations 4–8**.
- A selected person reveals up to **2 ancestor generations** and **3 descendant
  generations**, but never outside the selected range.
- The range is a **display rule only**. No member or relationship is deleted.

## Range View (removed 2026-12-14, history only)

Range View was the all-relations mode for the chosen generations.

- It renders every recorded person whose calculated generation is inside the
  selected **From–To** range.
- Every parent, adoptive, step, and valid spouse/partner edge between two
  visible people is rendered, so siblings, cousins, and disconnected branches
  all appear.
- Each generation band wraps into multiple rows instead of one very wide row.
  The layout stays compact enough to show the whole range, while every card and
  edge is still present.
- Generation labels stay at the left edge of each band, and every card keeps its
  own **GEN N** label.
- It does not depend on the focused person: Aamera Bi can be the selected card
  while Ataulla Shariff’s children and grandchildren remain visible in the same
  range.
- Range changes still keep the focused person when they are inside the new
  range. If they are outside, the deterministic nearest person is selected.
- Switching to Range View clears the path highlight and transient expansion
  state, then fits the whole selected range in the safe viewport.
- Range View can zoom below the normal 35% readability floor (down to **4%**)
  so the complete range fits. **Fit** and **Reset Zoom** return to that
  full-range overview.
- Range View renders no focused-card expansion arrows. The range selector is the
  only visibility control.
- Single click still selects a card and centers it in the usable canvas at the
  current zoom; double-click still opens the profile drawer.
- Home resets to Darvesh and Gen 1–5, showing all Gen 1–5 cards in Range View.

Measured with the real family:

- **Gen 1–5:** 123 cards in generations 1–5, fitted at about **27%** on
  desktop and **9.2%** at 390px.
- **Gen 6–10:** 552 cards in generations 6–10, fitted at about **14%** on
  desktop and **4.8%** at 390px.
- Switching to Range View takes about **1.1s**; switching to Gen 6–10 takes
  about **1.6–2.6s**.
- **0** overlapping cards, **0** cards above or below the safe area, **0**
  cards outside it horizontally at fit, **0** console errors, and no page
  overflow on desktop or 390px.
- Clicking a card keeps the current zoom and centers that card; it no longer
  resets the range overview.

## Focused View

Focused View is the person-centered mode.

- The selected person is centered and their parents, siblings, spouse(s), and
  children are laid out around them.
- Two ancestor and three descendant generations are shown by default.
- The `↑ +/−` and `↓ +/−` controls on the selected card add or remove one
  generation at a time, up to six generations in total ("View limit · focus a
  relative to go further").
- Automatic framing prefers a readable whole-branch fit; if the branch is too
  wide, the selected card stays centered at a 35% view.

The selected card is centered in the usable canvas, and the visible branch is
fitted around it. The **center** control re-centers the selected person, and
**Fit** shows the whole visible branch.

The dashboard "Tree generations" stat is the highest stored generation number
(Gen I through X for the Darvesh family).

### Trace back

**Trace back** in the focus bar shows the focused person's whole ancestor line
(parents, adoptive and step-parents, all the way up, cycle-safe) with no
generation limit, and fits it to the screen. The bar reads "N ancestors · back
to Gen X". **Exit trace** returns to the normal focused view. It is hidden in the
Darvesh-only home view, while a relationship path is shown, and for people with
no recorded parents.

## Moving around the tree

- **Drag** (mouse or one finger) moves the tree in any direction. A tree taller
  than the screen can be moved until its last row is in view; the top row can't
  be pushed off the bottom of the screen.
- **Mouse wheel** scrolls the tree by default (Shift + wheel scrolls sideways).
- **Ctrl/⌘ + wheel** and **trackpad pinch** always zoom at the cursor.
- The **Wheel: scroll / Wheel: zoom** button next to the zoom controls makes a
  plain wheel zoom instead. The choice is saved in the browser
  (`localStorage` key `tiesora.tree.wheelZooms`).
- On screens narrower than 768 px the canvas stops above the bottom tab bar, so
  no row is hidden behind it.

## Toolbar-safe centering

`TreeControls` is absolutely positioned over the canvas, including a two-row
layout on mobile. The tree measures the real toolbar with a ref and reserves the
space under it.

- The tree is rendered inside a **clipped safe viewport** whose top is
  `measuredToolbarBottom + 16px`; `overflow-hidden` prevents any card from being
  painted behind the toolbar.
- Inside the safe viewport, fit and center use an 8px top/bottom inset.
- Pan clamping keeps the top edge of the topmost card at least 8px below the
  safe-area top. Downward and sideways movement remain free.
- Automatic focus first keeps the selected card centered when the branch fits at
  a readable zoom.
- If the branch fits as a whole at 50% or more, the whole branch is fitted so
  siblings and children are not left offscreen.
- If the branch is still too wide, the selected card remains centered at a wider
  35% view and the rest of the branch can be panned or zoomed.
- The two ancestor levels stay below the toolbar on the tested desktop and
  mobile layouts; the pan clamp is the hard guarantee.
- Explicit **Fit** fits the whole visible branch, even if that means a smaller
  zoom.
- `centerOnPerson` uses the same safe-area center for Center, Reset Zoom, and
  Home.
- A `ResizeObserver` on the toolbar plus window/container observers re-measure
  and re-center when the toolbar wraps to two rows or the viewport changes.
- Generation labels live in a **220px reserved left margin**. Cards start after
  that margin, so labels do not cross cards or connector lines.
- Cards never overlap in the verified runs; relationship paths remain attached
  to the visible cards.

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

## Person-centered interaction

- **Single click** focuses and navigates the tree. It does not open the profile
  drawer.
- **Double-click** opens that member’s complete profile drawer.
- A 220ms click discriminator prevents the first click of a double-click from
  recentering the card before the profile opens.
- Search focuses the chosen person, clears any path highlight, and moves the
  range only when the person is outside it.
- Parents are placed above, siblings alongside, spouse(s) beside, and children
  below.
- The selected person is highlighted.
- **GEN 1**, **GEN 2**, etc. appear in bold inside every member card.
- Card size stays consistent at 240×110 world units; zoom scales all cards
  together.
- Focused-card `↑ +` / `↑ −` controls expand or collapse one ancestor generation
  inside the chosen range.
- Focused-card `↓ +` / `↓ −` controls expand or collapse one descendant
  generation inside the chosen range.
- Arrows appear only when another recorded generation can be shown inside the
  chosen range. One click shows or hides exactly one generation; no no-op
  arrows.
- Panning (drag or wheel), cursor-anchored zoom (Ctrl + wheel, pinch, or the
  wheel when set to zoom), and programmatic centering use a smooth transform
  transition. See "Moving around the tree".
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
Supabase records used by the Relationship Explorer. Duplicate spouse rows stored
in both directions are displayed once in the profile drawer.

## Large-tree behavior

- The 675-member family never renders all members by default.
- The default entry is the single Darvesh Mohammed card in Focused View.
- **+ children** reveals the next generation only; focused-card arrows continue
  one generation at a time inside the selected range.
- A non-home focused person opens with up to two ancestor levels and three
  descendant levels, never outside the selected range.
- Range View renders only the chosen range: **123 cards** for Gen 1–5 and
  **552 cards** for Gen 6–10.
- Range View wraps each generation into rows, so the complete range fits as a
  compact overview instead of a single very wide row.
- Explicit **Fit** can shrink the visible branch to show all currently visible
  cards; in Range View it fits the whole selected range.
- The tree re-centers when the toolbar, viewport, or mobile orientation changes.
- Search and Heritage Inquiries can reach every stored generation.

## Verification

- Focus tree tests: **20/20 passing**.
- Tree viewport tests: **11/11 passing**.
- Tree layout tests: **9/9 passing**.
- Relationship engine tests: **39/39 passing**.
- Heritage Inquiries tests: **29/29 passing**.
- Data mapper tests: **30/30 passing**.
- Combined suite: **138/138 passing**.
- `npm run lint`: clean.
- `npm run build`: passes with the existing bundle-size/dynamic-import warnings.

### Range View browser checks

Verified at **1366×900** and **390×844**:

- Focused View on open: **1 Darvesh card**, range **1–5**, **FOCUSED VIEW**
  header, expansion arrows available.
- Range View Gen 1–5: **123 cards**, generations **1, 2, 3, 4, 5**, fitted at
  **27%** desktop / **9.2%** mobile, **RANGE VIEW** header, **no** expansion
  arrows, **5 generation bands**.
- Range View Gen 6–10: **552 cards**, generations **6, 7, 8, 9, 10**, fitted at
  **14%** desktop / **4.8%** mobile, loaded in about **1.6s** after warm-up.
- Each generation wraps into rows; all 552 cards were inside the safe viewport
  at fit on both desktop and 390px.
- Range View shows Ataulla Shariff’s Gen 7 children and Gen 8 grandchildren even
  while Aamera Bi is the selected Gen 6 card.
- Search from Range View keeps or shifts the range as needed and focuses the
  chosen person.
- Home in Range View returns to Darvesh and **1–5** with **123 cards**.
- Switching back to Focused View restores the focused branch and its expansion
  arrows.
- **0** overlapping cards in every state.
- The safe viewport top stayed exactly **16px** below the measured toolbar;
  **0 cards** were above it and `overflow-y` stayed hidden.
- No page overflow and **0 application console errors**.
- Mobile toolbar measured **168px** in Range View; desktop **44px**.

### Range selector browser checks

Verified at **1920×910**, **1366×768**, and **390×844**:

- Default tree: **1 Darvesh card**, centered, selected, marked HOME; range
  **1–5**; options **1–10**.
- Standard range presets: **1–5**, **3–7**, **6–10** all applied.
- Preset **3–7** with Darvesh outside the range selected the nearest person,
  Generation 3; preset **6–10** from Generation 3 selected Generation 6;
  preset **1–5** from Generation 6 selected Generation 5.
- A focused Generation 5 person stayed selected when the range changed from
  **1–5** to **3–7** (same member ID).
- Invalid input **From 8 / To 5** repaired to **8–8** with
  **“From cannot be greater than To.”**
- The reverse invalid input repaired to **3–3** with the same note.
- A **1–10** request was capped to **6–10** with
  **“Range is capped at 5 generations.”**
- Search **Safdar Hussain** (Generation 7) from range **1–5** moved the range to
  **5–9**, selected Generation 7, and showed **13 cards** in Generations 6–8.
- Collapsing a descendant branch inside **1–5** went from **16 to 15 cards**;
  expanding restored **16**. The header remained **Generations 1–5**.
- **Home** returned to Darvesh and **1–5**.
- Returning to the tree from the dashboard reset to Darvesh and **1–5**.
- A **View on Family Tree** jump from range **6–10** opened the path and shifted
  the range to **1–2**, with the path node highlighted.
- Every visible card generation was inside the selected range.
- The safe viewport top stayed exactly **16px** below the measured toolbar at
  every tested viewport and after resizing.
- **0 cards** were above the safe-area top; `overflow-y` remained hidden.
- No overlapping cards, no toolbar/page overflow, and **0 application console
  errors**.
- At **390px**, the two range boxes stayed on one row; the toolbar wrapped
  cleanly to **133px** (150px when a repair note was visible).
- Generation labels stayed in the left margin; **GEN N** remained bold.
- The selected card stayed in frame for initial open, Center, Home, range
  changes, selection, expansion, and zoom states.
- After the wider automatic-view fix, the range **6–10** sibling row showed all
  five cards at **52%**, and the Darvesh root view showed both sons at 35%
  instead of leaving both children offscreen.

### Scale check

The earlier synthetic 100/300/600/1,100-member browser run covered the previous
five-band window. It has **not** been re-run with the new range selector.

Remaining unverified:

- A full 1,000+ member browser run with the range selector.
- Multi-touch pinch was not separately simulated; pinch uses the same
  `updateView` clamp as drag, wheel, Center, Fit and Reset Zoom.
- A path spanning more than five generations is best-effort: the closest
  five-generation window is shown with a note. No such real path was tested.
- Heritage Inquiries’ own **View on Family Tree** button was not re-run; its
  tree-side handler is shared with Relationship Explorer.
- Viewer can use the tree; no Add Member or User Management controls.
