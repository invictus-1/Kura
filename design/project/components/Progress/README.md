# Progress

Long work reported in the status bar: an export or a library scan. It never blocks the window.

## You provide

- A `<div class="kr-progress">` with a label, a `kr-progress__track` holding a `kr-progress__fill` (set its width as a percentage), a `kr-progress__count` ("746 / 1,204") and a Cancel button.
- `kr-progress--scan` for a library scan: the fill turns beni. Exports stay ruri.
- `kr-progress--done` when finished: a check icon, a past-tense sentence in `success`, and one follow-up action.

## Rules

- Always show a real count, never a percentage alone and never an indeterminate bar.
- Every running bar can be cancelled. Cancelling keeps what was already written and says so: "Export cancelled after 746 images".
- The done state stays until the next action, then clears. No toast, no dialog.
- A background rescan at startup shows no bar unless it runs longer than a second.
