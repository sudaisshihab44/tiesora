# Interactive Family Tree — Focus-Centered View

Status: updated 2026-12-10.

## One primary experience

The Interactive Tree is a single person-centered view.

Removed from the UI:

- The separate **Focus / Tree / List** mode tabs.
- The generation selector and `GenerationBar`.
- The full-tree generation overview.

The remaining controls are:

- Search any recorded member across every generation.
- **Gen [From] – [To]** range selector with presets **1–5**, **3–7**, **6–10**.
- Zoom in / out.
- Fit view.
- Center the focused person.
- Home person.
- **+ children** on the initial Darvesh-only view.
- Focused-card `↑ +/−` and `↓ +/−` controls to expand or collapse one
  ancestor or descendant generation inside the selected range.

## Darvesh-only entry and reset

The tree always opens in a deliberate Darvesh-only state.

- One card is visible: **Darvesh Mohammed**.
- The card is centered, selected/highlighted, and marked **HOME**.
- No parents, siblings, spouse, or children are rendered initially.
- The FocusBar reports the recorded family counts and shows a
  **+ children (N)** control.
- **+ children** reveals only Darvesh’s immediate children.
- A single click on Darvesh focuses him and fills the default Gen 1–5 range with
  up to three descendant generations.
- Further `↓ +` arrows add one descendant generation at a time, up to the range.
- The **Home** button returns to Darvesh and resets the range to Gen 1–5.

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

The selected card is centered in the usable canvas, and the visible branch is
fitted around it. The **center** control re-centers the selected person, and
**Fit** can show the whole visible branch.

The dashboard “Tree generations 5” stat now matches the five-generation maximum
range.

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
- Panning, cursor-anchored wheel zoom, pinch zoom, and programmatic centering use
  a smooth transform transition.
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
- The default entry is the single Darvesh Mohammed card.
- **+ children** reveals the next generation only; focused-card arrows continue
  one generation at a time inside the selected range.
- A non-home focused person opens with up to two ancestor levels and three
  descendant levels, never outside the selected range.
- Explicit **Fit** can shrink the visible branch to show all currently visible
  cards.
- The tree re-centers when the toolbar, viewport, or mobile orientation changes.
- Search and Heritage Inquiries can reach every stored generation.

## Verification

- Focus tree tests: **20/20 passing**.
- Tree viewport tests: **11/11 passing**.
- Relationship engine tests: **39/39 passing**.
- Heritage Inquiries tests: **29/29 passing**.
- Data mapper tests: **30/30 passing**.
- Combined suite: **129/129 passing**.
- `npm run lint`: clean.
- `npm run build`: passes with the existing bundle-size/dynamic-import warnings.

### Real family browser checks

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
