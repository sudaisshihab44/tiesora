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
| 10 | D.1 Abdul Qhader Shariff | Abdul Aziz Shariff, Abdul Lateef Shariff, Abdul Vali Shariff, Ruqhiya Bi |
| 19 | E.3 Abdul Vali Shariff | Anwarulla Shariff (Urfi), Asiya Khatoon, Faizulla Shariff, Asadulla Shariff, Shameema |
| 36 | E.2 Ghulam Hussain | Abeda Khatoon, Zakera Khatoon, Abdul Bari, Abdul Salaam, Abdul Subhan, Zaheda Khatoon, Abdul Hafiz, Sajida Khatoon |

Total: **17 parent links**.

Each repair wrote an audit entry with action `repaired tree` and the PDF page in
the details.

## Result

| Metric | Before | After |
|---|---|---|
| Relationships | 510 | 527 |
| Connected components | 227 | 211 |
| Largest component | 86 | 242 |
| People outside largest component | 589 | 433 |
| People with no relationships | 113 | 112 |

No people were deleted or merged. No spouse or parent link was removed.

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
  with overlapping branches.
- The page-10 F.1–F.11 row shares one connector bus across five E parents; the
  chart cannot identify every F parent uniquely from text/layout alone.

These need family confirmation or a branch-aware duplicate split before any
further links are added.
