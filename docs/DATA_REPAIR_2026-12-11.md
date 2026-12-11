# Tree Data Repair — 2026-12-11

Source: `Darvesh_Mohammed_Tiesora_Family_Connection_Guide.pdf` (61 pages),
stored in the private `family-import-pdfs` bucket.

## Why

The Interactive Tree showed several PDF branches as separate components because
intermediate parents had never been linked. The previous repair only added links
where the child had no existing relationships, so branch heads with spouses or
children were skipped.

## Verified from the PDF and applied

All links were checked against the rendered chart page, the parent name and
generation, and the current records. Only links with no existing parent link,
no duplicate, no cycle and a one-generation parent-child difference were added.

| PDF page | Parent | Children added |
|---|---|---|
| 9 / 35 | Abdul Latheef → C.3 Ghulam Hussain Alias Hussain Mian | C.3 bridge record |
| 35 | C.3 Ghulam Hussain Alias Hussain Mian | Abdul Hameed alias Peer Sab, Mohammed Khan |
| 54 | D.4 Mohammed Khan | Wahed Ahmed, Abdul Basith, Mohammed Khaleel, Fathima |
| 10 | D.1 Abdul Qhader Shariff | Abdul Aziz Shariff, Abdul Lateef Shariff, Abdul Vali Shariff, Ruqhiya Bi |
| 19 | E.3 Abdul Vali Shariff | Anwarulla Shariff (Urfi), Asiya Khatoon, Faizulla Shariff, Asadulla Shariff, Shameema |
| 36 | E.2 Ghulam Hussain | Abeda Khatoon, Zakera Khatoon, Abdul Bari, Abdul Salaam, Abdul Subhan, Zaheda Khatoon, Abdul Hafiz, Sajida Khatoon |
| 54 | Wahed Ahmed | Mohd. Noorulla, Obedulla Khan, Mohd. Safiullah, Mohd. Azmatulla, Mohammed Aleemulla |
| 55 | Abdul Basith | Taherunnisa, Atika Khatoon, Rahmathunnisa (Saran Bi), Amera Khanum, Basith Basheer |
| 56 | Mohammed Khaleel | Mohammed Abid, Mazhar Khaleel, Haleema Khatoon, Saleha Khatoon, Asima Khatoon, Zubeda Khatoon, Naseema Khatoon |

Total: **41 parent links**.

Each repair wrote an audit entry with action `repaired tree` and the PDF page in
the details.

## Result

| Metric | Before | After |
|---|---|---|
| Relationships | 510 | 551 |
| Connected components | 227 | 197 |
| Largest component | 86 | 300 |
| People outside largest component | 589 | 375 |
| People with no relationships | 113 | 112 |

No people were deleted or merged. No spouse or parent link was removed.

## Generation audit after repair

| Gen | People | In largest component | Isolated | No parent | One parent |
|---:|---:|---:|---:|---:|---:|
| 1 | 43 | 1 | 42 | 43 | 0 |
| 2 | 2 | 2 | 0 | 0 | 2 |
| 3 | 11 | 11 | 0 | 1 | 10 |
| 4 | 23 | 23 | 0 | 6 | 17 |
| 5 | 44 | 34 | 4 | 31 | 13 |
| 6 | 121 | 81 | 5 | 75 | 45 |
| 7 | 173 | 69 | 9 | 119 | 42 |
| 8 | 211 | 64 | 42 | 109 | 86 |
| 9 | 46 | 14 | 10 | 10 | 16 |
| 10 | 1 | 1 | 0 | 0 | 1 |

The 42 extra Generation-1 records are the main remaining issue. Most are
duplicate names or former branch roots that were pushed to Generation 1 when
their parent was absent; they cannot be safely connected by generation alone.

## Deliberately not changed

The remaining disconnected components include:

- repeated names across branches that the original import merged into one record;
- shared connector buses on later chart pages that do not identify a unique
  parent;
- spouse pairs that appear under both spouses' parent charts;
- records already carrying a different parent link.

Examples left untouched:

- The page-36 and page-54 charts show the same couples under different parent
  branches (one chart follows the husband's line, the other the wife's line).
  Linking both as parent/child blindly would create duplicate or impossible
  ancestry.
- `Ghulam Hussain` and `Ghulam Hussain Alias Hussain Mian` are separate records
  with overlapping branches. The second record was linked to Abdul Latheef as
  the PDF C.3 bridge, but the two records are not merged.
- The page-10 F.1–F.11 row shares one connector bus across five E parents; the
  chart cannot identify every F parent uniquely from text/layout alone.
- Mujeeba Khatoon is generation 7 in the current records but F.6 generation 6
  on page 56; that link was skipped rather than forcing a generation change.

These need family confirmation or a branch-aware duplicate split before any
further links are added.
