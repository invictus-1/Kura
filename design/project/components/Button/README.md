# Button

A verb the user can press. One filled button per view at most: `kr-btn--play` (beni) in the launcher, `kr-btn--export` (ruri) in the viewer.

## You provide

- A `<button class="kr-btn">` with a sentence-case verb label, optionally led by a 16px `kr-icon`.
- One modifier at most: `kr-btn--play`, `kr-btn--export`, `kr-btn--ghost`, `kr-btn--danger`.
- `kr-btn--sm` for toolbars (28px), `kr-btn--icon` for an icon alone, always with an `aria-label`.

## Rules

- Play is the only beni fill. Export is the only ruri fill. Never put both in one toolbar: the view decides which job is primary.
- Secondary actions are the plain bordered button; tertiary ones are `kr-btn--ghost`.
- `kr-btn--danger` is text-colored, never filled. It arms on the first press ("Remove from shelf" becomes "Press again to remove") instead of opening a dialog.
- Labels name the result: "Export CG set", "Use this folder". Never "OK" or "Submit".
