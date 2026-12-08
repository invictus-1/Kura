# GameCard

One game on the shelf: its cover, its name, and one line about it. The default way games are shown.

## You provide

- A focusable `<div class="kr-card">` holding a `kr-cover` and a text block (`kr-card__title`, `kr-card__meta`).
- In the cover: two `<img>`s of the game's cover (`kr-cover__blur`, then `kr-cover__img`), or, when it has none, `<span class="kr-cover__glyph">` with the first character of the title.
- `kr-card__play`, a small Play button, inside the cover. It shows on hover, focus and selection.
- Optionally `kr-card__fav` (the kin star) and up to two Badges in the meta line.
- `aria-selected="true"` on the selected card.

## Rules

- Covers are 3:4 portrait. Show the whole picture (`kr-cover__img`, `object-fit: contain`) over a blurred copy of itself (`kr-cover__blur`), so a landscape cover is never cropped. Never tint or overlay text on it.
- The title is the folder's name, exactly, clamped to two lines. The full name goes in a tooltip.
- The meta line holds one fact chosen by the current sort: play count, last played, or date added.
- Double-click or Enter plays. A single click selects and opens the detail panel. Right-click offers Play, View images, Open game folder, Set cover, Favorite, Remove from shelf.
- A card is at least `card` (172px) wide and stretches to fill its row.
