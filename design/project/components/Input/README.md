# Input

The search field and the segmented view switch that sit in the toolbar.

## You provide

- Search: a `<label class="kr-input">` wrapping a search `kr-icon`, an `<input>` and optionally a `kr-kbd` shortcut hint. Give it a width; it does not size itself.
- View switch: a `<div class="kr-seg" role="group">` of `<button aria-pressed>`; exactly one is pressed.

## Rules

- The placeholder says what will be searched and how much: "Search 202 games", "Filter 1,204 images".
- Filter as the user types. There is no search button and no Enter step.
- The view switch offers Grid, List and Shelves in the launcher. The viewer has no switch: a size slider instead.
- Remember the last view and the last query per library.
