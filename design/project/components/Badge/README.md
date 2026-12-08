# Badge

A short fact about a game or an image. Not interactive.

## You provide

- A `<span class="kr-badge">` with one or two words, optionally led by a 12px `kr-icon`.
- A modifier for the job: `kr-badge--ruri` (the engine is one Kura can open images for), `kr-badge--kin` (Favorite, Finished), `kr-badge--beni` (New: added since the last visit), `kr-badge--danger`, `kr-badge--success`. No modifier for neutral facts.

## Rules

- A ruri engine badge is a promise: View images works for this game. Engines Kura cannot open stay neutral.
- Status badges (`danger`, `success`) always carry an icon and a word.
- Two badges per card at most. More belong in the detail panel.
