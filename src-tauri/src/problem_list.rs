// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

//! What can go wrong in Kura: a number that never changes, where it was, what happened, what to try.
//! These words are all the problem log ever says (see `problems.rs`).
//!
//! Which games someone has, and what kind, is their own business. Whatever only some games can cause is
//! `Game`, whether it was starting one or looking at its pictures: in the same words, from the same line
//! (`trouble::no_game`) and without a number.

pub const APP: &str = "Kura";

/// The app's own source files, the only names an entry may give as its place. A test compares them
/// with the folders in `SOURCES`. None is named after a kind of game.
pub const FILES: &[&str] = &[
    "images.rs", "library.rs", "main.rs", "packs.rs", "placement.rs", "problem_list.rs", "problems.rs", "problems_test.rs", "setup.rs", "trouble.rs", "turn.rs", "webview2.rs", "words.rs", "words_list.rs",
];
#[cfg(test)]
pub const SOURCES: &[&str] = &["src"];

crate::problems! {
    Crash = 1, "Inside Kura", "Something failed that shouldn't have.", "If it keeps happening, copy the report below and send it to whoever helps you with Kura.";
    ClosedUnexpectedly = 2, "The last time Kura was open", "It ended without closing. It crashed, or it was ended from outside, in Task Manager for example.", "If it keeps happening, look for other entries around the same time.";
    Page = 3, "Kura's window", "Part of the window stopped working.", "Close Kura and open it again.";

    Save = 10, "Saving", "Changes to your shelf couldn't be saved.", "Check that the disk isn't full, and close other programs that may be using Kura's files, such as a backup.";
    ShelfBack = 11, "Starting", "The file with your shelf was damaged, empty or missing, so Kura went back to the last good copy.", "Check your libraries, favorites and play counts. A damaged file is kept in %APPDATA%\\Kura.";
    ShelfEmpty = 12, "Starting", "The file with your shelf was damaged or missing, and no good copy could be read. The shelf started empty.", "Your games aren't touched. Add your libraries again. What was left of the old files is kept in %APPDATA%\\Kura.";
    ShelfLocked = 13, "Starting", "The file with your shelf or its spare copy couldn't be read, so nothing was saved until Kura was closed.", "Close what may be using them, such as a backup, then start Kura again. If that doesn't help, look at kura.json and kura.json.bak in %APPDATA%\\Kura.";
    ShelfCopy = 14, "Starting", "The spare copy of your shelf couldn't be written. The shelf itself is fine.", "Check that the disk isn't full. If it stays, restart your PC.";

    Copy = 20, "Saving a picture", "A cover or another picture couldn't be copied.", "Check that the disk isn't full and that you may write to the folder.";

    Game = 30, "One of your games", "It couldn't be started, or Kura couldn't read something in its folder.", "Try it without Kura. If that fails too, its files may be damaged.";
    Folder = 31, "Opening a folder", "Windows couldn't open it.", "Open it yourself in File Explorer.";
}
