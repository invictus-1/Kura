# Rail

The left column on `kura`. In the launcher it lists smart shelves and libraries; when a game's images are open it lists that game's image folders.

## You provide

- A `<nav class="kr-rail">` of `<button class="kr-rail__row">`, each with a `kr-icon`, a `kr-rail__name` and a `kr-rail__count`.
- `aria-current="true"` on the one selected row.
- `<div class="kr-rail__head">` for a group header ("Libraries", "Folders").
- Add `kr-rail--viewer` while the viewer is showing: the selection turns from beni to ruri.

## Rules

- Counts are always shown, in `data` type, right-aligned.
- Library names are the user's own. Never rename or re-case them.
- The rail is `rail` (232px) wide and collapses with Ctrl+B. It never scrolls sideways: names truncate with an ellipsis.
- A library whose folder is missing stays in the rail with a `danger` alert icon in place of its count.
