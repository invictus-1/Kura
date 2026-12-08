Kura (蔵, the storehouse) is a Windows app that keeps every game you own outside Steam on one shelf, and opens the pictures inside RPG Maker and WOLF RPG games. It belongs to the 生活 Suite with Tasogare, Katsudo and Dōga, and shares their bones: a dark default, layers told apart by tone, a few named accents with one job each, and nothing that makes a person wait.

Two promises decide every rule below: **the window is usable the moment it appears**, and **the covers and pictures are the brightest things on screen**.

## Principles

- **Open instantly.** Draw the last known library from the local cache first, then rescan folders in the background and patch what changed. No splash screen, no spinner over the grid, no skeleton shimmer for anything that loads in under 300ms. Controls never animate longer than 180ms.
- **A shelf in a place.** Every theme is somewhere: a storehouse at night, a festival street, a castle on a hill. Its scene runs across the top of each page and fades behind the text. Games stand on real shelves below it.
- **The picture is the content.** Outside the scene, chrome stays in `kura` and `surface`; color belongs to covers and images. Never tint or crop a cover, round it off more than `radius-md`, or lay text over it except on a `scrim` band.
- **One accent per job.** `beni` is play and interaction, `ruri` is images (view, decrypt, export), `kin` is what you treasure (favorites, finished). If something is colored, a person should be able to say which of the three it belongs to.
- **Tone, not boxes.** Step `kura` → `surface` → `surface-raised` → `surface-overlay`. Use `line` for a card edge and `line-strong` only where a control needs a boundary.
- **Nothing is lost.** Kura never changes a game's own files. Exports are copies written to a folder beside the game. Removing a game removes it from the shelf, not from disk, and can be undone.

## Voice

Plain, short, on the user's side. Sentence case everywhere, buttons and menus included. No exclamation marks, no emoji, no "Oops".

- Buttons are verbs: "Play", "Add library", "Export CG set", "Open game folder", "Use this folder".
- Say what happened and what to do in one breath: "This folder has moved. Locate it or remove the game from the shelf."
- Use the user's words: "game", "library", "shelf", "cover", "image", "CG set". Not "title entry", "asset", "resource", "decryption job".
- Empty states say what is true, then offer one action: "No game open" · "No images match “castle”".
- Numbers are compact and exact: "202 games", "1,204 images", "412 KB", "Played 14 times".
- Show a game's name exactly as its folder gives it, Japanese included. Never translate, trim brackets or change case.

## Color

Fifteen themes carry the same tokens, ten dark and five light. **Storehouse** is the default. `ui/themes.css` adds what each is made of: its shelf (`plank-*`), the light over it (`lamp`), its `sky` and its title font. `ui/themes.js` draws its scene and what drifts by. Every text token names the grounds it reads on, and each pair meets 4.5:1 in every theme; control borders and focus meet 3:1.

- **Never hard-code a color** in component CSS. The only literal is `#ffffff` for caption text on `scrim`.
- **Grounds:** `kura` for the frame (title bar, rail, status bar) and the matte behind an open image; `surface` for grids; `surface-raised` for cards, inputs and empty covers; `surface-overlay` with `shadow-lg` for anything floating. Hover is a `surface-hover` wash.
- **Text:** `ink` for titles and content, `ink-muted` for metadata and labels, `ink-faint` for placeholders, dates and sizes. Never lighten text further with opacity.
- **Beni** is the only interactive color in the launcher: the Play button, links, focus, the selected library (`beni-soft`), a selected card's ring. Text on a beni fill is `on-beni`.
- **Ruri** marks image work: the Export button, export progress, the selected thumbnail's ring, engine badges (`ruri-soft`). Text on a ruri fill is `on-ruri`.
- **Kin** marks what is treasured: the favorite star, the Finished badge (`kin-soft`). Never use it for warnings.
- **Status** (`success`, `danger`) always travels with a word or an icon, never a bare dot. Kura has no warning color: a thing is fine, treasured, or broken.
- Controls are flat. Gradients belong to the scene, the shelves and the light on them.
- Scenes are our own drawings. Nothing in them comes from a real game.

## Type

- Set the interface in `sans` (Zen Kaku Gothic New), in weights 400, 500 and 700 only. It draws Japanese and Latin at one height, which is why it was chosen: most titles on the shelf are Japanese.
- Use `display` (Shippori Mincho) for the wordmark, page titles and the `glyph` on an empty cover. Festival and Candy Shop set titles in Dela Gothic One; Arcade, Quest and Pocket in DotGothic16.
- Use `data` (IBM Plex Mono) for values compared down a column: dimensions, file sizes, counts, shortcuts.
- A game title is `heading` on a card or row and `title` when the game is open. Clamp to two lines on a card, one on a row; show the full name in a tooltip.
- `overline` is the only uppercase: group headers in the rail ("LIBRARIES") and the viewer's folder list ("FOLDERS").
- Sizes: `title` 18, `heading` 14 bold, `body` 14, `label` 13, `caption` 12, `overline` 11, `data` 12.

## Layout

- The shell is three parts: a title bar of our own with the search in it, a `rail`-wide library rail on `kura`, and the canvas on `surface`. The rail lists libraries first, then the open game's image folders when the viewer is showing.
- Library and viewer are two views of one window, not two apps. Opening a game's images keeps the rail and swaps the canvas; Esc or Back returns to the shelf at the same scroll position.
- Home opens on the last played game, then strips on shelves ("Keep playing", "New on the shelf", "Favorites", "Not played yet") and a tile for each library.
- A library shows as boxes, spines or a list. Boxes keep the shape of their cover and stand on the shelf; nothing is cropped. A spine takes its colors from the left edge of its cover, and pointing at one shows the cover.
- The image grid uses square `thumb` tiles (180px by default, slider 96 to 320) at a `space-2` gap, each on the `checker-a` / `checker-b` checkerboard at an 8px pitch.
- Radii tighten with size: `radius-md` on cards and covers, `radius-sm` on controls and rows, `radius-xs` on thumbnails and badges, `radius-lg` on dialogs.
- Virtualize every grid and list. Only the tiles on screen exist.

## States and motion

- Hover: `surface-hover` wash on rows and ghost buttons; a card lifts with `shadow-sm` and shows its Play button. 120ms ease-out.
- Selected: `beni-soft` ground on rows; a 2px `beni` ring on a game card; a 2px `ruri` ring on a thumbnail.
- Focus: `focus-ring` on every control with `:focus-visible`. Arrow keys move through grids; Enter plays a game or opens an image.
- Pressed: no scale, no bounce. The fill darkens by the `surface-hover` wash.
- Disabled: `ink-faint` label on `surface-raised`, no border change.
- Long work (scanning, exporting) reports in the status bar with a Progress bar and a count, and can always be cancelled. It never blocks the window.
- A new theme spreads from where it was clicked. Petals, sparks and flames stop when the window isn't in front.
- Respect `prefers-reduced-motion` and the Movement switch: both stop the scene and everything that slides.

## Iconography

Line icons at 16px on a 24px grid, 1.5px stroke, round caps and joins, drawn in `currentColor`. Kura has no icon set of its own: use Lucide, as Tasogare does. Icons label actions only, never decoration, never emoji. The core set: play, folder, folder-open, image, images, download (export), star, check, x, search, grid, list, rows (shelf), refresh (rescan), settings, arrow-left, external-link, lock-open (decrypted), alert-circle. The component previews draw a few of these inline in the same style.

## Logo

The mark is a storehouse: an `ink` roof over a `beni` wall with a `ruri` door and a `kin` latch, on a `surface` tile (`assets/Logos/kura-mark.svg`). Use `kura-glyph.svg`, the same shape in one ink, at 16 to 24px. The wordmark is "Kura" in `display`, optionally followed by 蔵 in `ink-muted`; use it large only on the welcome and the installer. See `assets/Logos/README.md` for clear space and grounds.

## Using the components

Components are plain CSS classes (prefix `kr-`) in `components/bundle.css`, framework-agnostic, reading only tokens. Load the compiled tokens CSS first, then `bundle.css`. Each component's guidelines list the markup and what you provide. The set: Button, Input, Badge, Rail, GameCard, GameRow, Thumb, Progress.
