# GameRow

One game as a line in List view: for scanning names, sorting by a column, and long libraries.

## You provide

- A focusable `<div class="kr-row">` with a small `kr-cover`, a `kr-row__title`, then fixed-width `kr-row__cell`s.
- `kr-row__cell--data` for numbers (plays, image count): mono, right-aligned.
- `aria-selected="true"` on the selected row.

## Rules

- Columns, in order: cover, title, engine, last played, plays, images. Hide columns from the right as the window narrows; the title never hides.
- The title is one line with an ellipsis. Rows are `row` (56px) high and never wrap.
- Clicking a column header sorts by it; the same interactions as GameCard apply (Enter plays, right-click for the menu).
- An empty cell is empty. No dashes, no "N/A".
