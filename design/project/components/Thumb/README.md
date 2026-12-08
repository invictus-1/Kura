# Thumb

One image in the viewer's grid, decrypted in memory and drawn on the transparency checkerboard.

## You provide

- A focusable `<div class="kr-thumb">` holding an `<img>` (fitted with `object-fit: contain`).
- `kr-thumb__cap`: the file name and the pixel size, shown on hover and selection over a `scrim` band.
- `aria-selected="true"` plus a `kr-thumb__check` on each selected thumbnail.

## Rules

- Selection is ruri, never beni: this is image work.
- The whole image is always visible. Never crop a thumbnail to fill the square.
- The checkerboard (`checker-a`, `checker-b`, 8px squares) shows only through transparent pixels. Do not draw it behind opaque images at a different tone.
- Show the file's real name and extension (`.rpgmvp`, `.png_`). Exports get `.png`.
- Click selects, Ctrl and Shift extend, Enter or double-click opens the image on a `kura` matte. Ctrl+E exports the selection.
- Decode thumbnails off the main thread and only for tiles on screen. A tile that is not ready shows the bare checkerboard, never a spinner.
