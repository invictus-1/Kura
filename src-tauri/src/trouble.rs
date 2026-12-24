// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

//! The problem log's place in Kura: where it is, what may be noted, and what the page shows of it.

use crate::problem_list::Problem;
use crate::problems::{self, Detail};
use crate::words::{fill, tr};
use serde::Serialize;
use std::cell::Cell;
use std::panic::Location;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::{Mutex, PoisonError};

/// The last run ended without closing, and nobody was told yet.
static CRASHED: AtomicBool = AtomicBool::new(false);
static KEPT: AtomicBool = AtomicBool::new(false);

/// Before Tauri gives the first window its setup callback, never write
/// alongside an active copy or from setup, removal or a raised process.
pub fn before_window() {
    let before = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if !KEPT.load(SeqCst) && CAUGHT.get() == 0 {
            if let (Some(at), Some(dir), Some(_guard)) = (info.location(), folder(), crate::writer_gate(crate::SHELF_WRITER)) {
                problems::before_start(&dir, at.file(), at.line());
            }
        }
        before(info);
    }));
}

/// Call in the window's setup, in the one copy that keeps running. Never in a setup or uninstaller: only one
/// program may write to the list.
pub fn start() {
    let Some(dir) = folder() else { return };
    CRASHED.store(problems::start(&dir), SeqCst);
    let crash = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if CAUGHT.get() == 0 {
            crash(info);
        }
    }));
    KEPT.store(true, SeqCst);
}

/// The folder the list's own folder is in. Not the shelf's: in a company Windows may copy that one to a server, and
/// the list stays on this PC.
pub fn home() -> PathBuf {
    crate::test_data().or_else(|| Some(crate::setup::test_dir()?.join("data"))).unwrap_or_else(|| PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("Kura"))
}

/// Where the list is. Nowhere if Kura runs as administrator: someone else could lead it to a folder only
/// administrators may write to.
fn folder() -> Option<PathBuf> {
    (!raised()).then(|| home().join("Problems"))
}

/// For how many days the same problem isn't noted again. Kura reads and saves the shelf each time it opens,
/// and a line for every time that fails would tell when this PC was used. A day more than it says, for the time zones.
fn quiet_days(problem: Problem) -> i64 {
    use Problem::*;
    match problem {
        // Only when someone does something.
        Copy | Folder => 2,
        _ => 7,
    }
}

/// Notes a problem, unless the list has the same one from the last days. The list itself remembers, also after a
/// restart, and an emptied one notes it again.
#[track_caller]
pub fn note(problem: Problem, detail: impl Into<Detail>) {
    // Pictures are read side by side, and they mustn't all find the list without it.
    static ONE: Mutex<()> = Mutex::new(());
    let _one = ONE.lock().unwrap_or_else(PoisonError::into_inner);
    let (detail, at) = (detail.into(), Location::caller());
    let spot = format!("{} {}", at.file().rsplit(['/', '\\']).next().unwrap_or_default(), at.line());
    let number = match detail {
        Detail::None => String::new(),
        Detail::System(n) => format!("Windows error {n}"),
        Detail::Http(n) => format!("web answer {n}"),
        Detail::Files(n) => format!("files: {n}"),
        Detail::Page(l, c) => format!("page {l}:{c}"),
    };
    let today = (crate::now_ms() / 86_400_000.0) as i64;
    let recent = |when: &str| day(when).is_some_and(|d| (today - d).abs() < quiet_days(problem));
    if !problems::list().iter().any(|p| p.code == problem as u16 && p.detail == number && p.spot == spot && p.version == env!("CARGO_PKG_VERSION") && recent(&p.when)) {
        problems::note(problem, detail);
    }
}

/// "2026-12-13 …" as days since 1970.
fn day(when: &str) -> Option<i64> {
    let mut parts = when.get(..10)?.split('-').map(|n| n.parse::<i64>().ok());
    let (y, m, d) = (parts.next()??, parts.next()??, parts.next()??);
    // Years that start in March, so that the leap day comes last.
    let (y, m) = if m > 2 { (y, m - 3) } else { (y - 1, m + 9) };
    Some(365 * y + y / 4 - y / 100 + y / 400 + (153 * m + 2) / 5 + d - 1 - 719468)
}

/// A game couldn't be started, or something in its folder couldn't be read. From here for all of it and without
/// Windows' number, or the entry would tell what was done with the game, or what kind of game it is.
pub fn no_game() {
    note(Problem::Game, Detail::None);
}

/// A picture couldn't be written. From here for a cover, a saved picture and a whole set of them.
pub fn no_copy(e: &std::io::Error) {
    note(Problem::Copy, e);
}

thread_local! {
    /// How many times over this thread is inside `caught`.
    static CAUGHT: Cell<u32> = const { Cell::new(0) };
}

/// Runs something whose crash is caught further up: a damaged file in a game can crash whatever reads it. Such a
/// crash isn't noted as one of Kura's. Call it on the thread that does the work.
pub fn caught<T>(f: impl FnOnce() -> T) -> T {
    struct Out;
    impl Drop for Out {
        fn drop(&mut self) {
            CAUGHT.set(CAUGHT.get() - 1);
        }
    }
    CAUGHT.set(CAUGHT.get() + 1);
    let _out = Out;
    f()
}

// ---- for the page --------------------------------------------------------------------

#[derive(Serialize)]
pub struct ProblemDto {
    when: String,
    version: String,
    place: &'static str,
    what: &'static str,
    fix: &'static str,
    code: u16,
    detail: String,
    spot: String,
    times: u32,
}

#[derive(Serialize)]
pub struct ProblemsDto {
    on: bool,
    /// False: Kura runs as administrator and keeps no list.
    kept: bool,
    list: Vec<ProblemDto>,
    /// Exactly what "Copy report" copies. Always English, so whoever helps can read it.
    report: String,
}

/// The one thing an entry can say besides its problem, for the page.
fn detail(said: String) -> String {
    match (said.strip_prefix("Windows error "), said.strip_prefix("page ").and_then(|p| p.split_once(':'))) {
        (Some(n), _) => fill("Windows error {n}", &[("n", &n)]),
        (_, Some((line, column))) => fill("page {line}:{column}||a line and a column in Kura's own page", &[("line", &line), ("column", &column)]),
        _ => said,
    }
}

#[tauri::command(async)]
pub fn problem_log() -> ProblemsDto {
    // The list first: it reads the file again if that failed before, and so decides what is on.
    let list = problems::list()
        .into_iter()
        .map(|p| ProblemDto { when: p.when, version: p.version, place: tr(p.place), what: tr(p.what), fix: tr(p.fix), code: p.code, detail: detail(p.detail), spot: p.spot, times: p.times })
        .collect();
    ProblemsDto { on: problems::is_on(), kept: KEPT.load(SeqCst), list, report: problems::report() }
}

#[tauri::command(async)]
pub fn clear_problems() -> bool {
    problems::clear()
}

#[tauri::command(async)]
pub fn record_problems(on: bool) -> bool {
    problems::set_on(on)
}

/// Whether the last run ended without closing. Says yes once.
#[tauri::command]
pub fn ended_badly() -> bool {
    CRASHED.swap(false, SeqCst)
}

/// Something failed in the page itself. It can only say where: a line and a column.
#[tauri::command(async)]
pub fn page_problem(line: u32, column: u32) {
    note(Problem::Page, Detail::Page(line, column));
}

// ---- Windows -------------------------------------------------------------------------

#[link(name = "kernel32")]
extern "system" {
    fn GetErrorMode() -> u32;
    fn SetErrorMode(mode: u32) -> u32;
    fn SetThreadErrorMode(mode: u32, before: *mut u32) -> i32;
}
/// Critical errors, and a file that can't be opened: no box, the call just fails.
const NO_BOXES: u32 = 0x0001 | 0x8000;

/// For a program Kura starts: Windows may show its boxes there as always, whatever `no_boxes` did here.
pub const ITS_OWN_BOXES: u32 = 0x0400_0000; // CREATE_DEFAULT_ERROR_MODE

/// Like `quietly`, for all of Kura. Windows starts what a shortcut leads to on a thread of its own, which
/// `quietly` doesn't reach. What Windows starts that way has its boxes as always.
pub fn no_boxes() {
    unsafe { SetErrorMode(GetErrorMode() | NO_BOXES) };
}

/// Runs `start`, which starts a program. If that program's file is damaged, Windows would show a box of its own and
/// hold Kura up until someone closes it. This way the start just fails.
pub fn quietly<T>(start: impl FnOnce() -> T) -> T {
    let mut before = 0;
    let set = unsafe { SetThreadErrorMode(NO_BOXES, &mut before) } != 0;
    let result = start();
    if set {
        unsafe { SetThreadErrorMode(before, std::ptr::null_mut()) };
    }
    result
}

/// Keeps Alt from opening the window's hidden menu, in Kura and in its setup. Call on the main thread.
pub fn opens_no_menu(hwnd: *mut std::ffi::c_void) {
    use std::ffi::c_void;
    type SubclassProc = unsafe extern "system" fn(*mut c_void, u32, usize, isize, usize, usize) -> isize;
    #[link(name = "comctl32")]
    extern "system" {
        fn SetWindowSubclass(hwnd: *mut c_void, proc: SubclassProc, id: usize, data: usize) -> i32;
        fn DefSubclassProc(hwnd: *mut c_void, msg: u32, w: usize, l: isize) -> isize;
    }
    unsafe extern "system" fn heard(hwnd: *mut c_void, msg: u32, w: usize, l: isize, _: usize, _: usize) -> isize {
        const WM_SYSCOMMAND: u32 = 0x112;
        const SC_KEYMENU: usize = 0xF100;
        // Alt or F10 alone would open a menu nobody sees: the page then waits for it, and the next key is lost.
        // Alt+Space, which has the space with it, still opens the one to move the window with.
        if msg == WM_SYSCOMMAND && w & 0xFFF0 == SC_KEYMENU && l == 0 {
            return 0;
        }
        DefSubclassProc(hwnd, msg, w, l)
    }
    unsafe { SetWindowSubclass(hwnd, heard, 2, 0) };
}

/// Windows signs out or shuts down, and ends Kura without its usual way out. Also notes when the window was asked to close. Call on the main thread.
pub fn at_sign_out(hwnd: *mut std::ffi::c_void) {
    use std::ffi::c_void;
    type SubclassProc = unsafe extern "system" fn(*mut c_void, u32, usize, isize, usize, usize) -> isize;
    #[link(name = "comctl32")]
    extern "system" {
        fn SetWindowSubclass(hwnd: *mut c_void, proc: SubclassProc, id: usize, data: usize) -> i32;
        fn DefSubclassProc(hwnd: *mut c_void, msg: u32, w: usize, l: isize) -> isize;
    }
    unsafe extern "system" fn heard(hwnd: *mut c_void, msg: u32, w: usize, l: isize, _: usize, _: usize) -> isize {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageTime, WM_CLOSE};
        const WM_ENDSESSION: u32 = 0x16;
        if msg == WM_CLOSE {
            crate::ASKED_TO_CLOSE.store(GetMessageTime() as u32, std::sync::atomic::Ordering::SeqCst);
        }
        if msg == WM_ENDSESSION && w != 0 {
            problems::finish();
        }
        DefSubclassProc(hwnd, msg, w, l)
    }
    unsafe { SetWindowSubclass(hwnd, heard, 1, 0) };
}

/// Whether someone chose "Run as administrator". Not where Windows gives every program those rights.
pub fn raised() -> bool {
    use std::ffi::c_void;
    #[link(name = "advapi32")]
    extern "system" {
        fn OpenProcessToken(process: *mut c_void, access: u32, token: *mut *mut c_void) -> i32;
        fn GetTokenInformation(token: *mut c_void, what: i32, into: *mut c_void, room: u32, size: *mut u32) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn CloseHandle(h: *mut c_void) -> i32;
    }
    const TOKEN_QUERY: u32 = 8;
    const TOKEN_ELEVATION_TYPE: i32 = 18;
    const FULL: i32 = 2;
    let (mut token, mut kind, mut size) = (std::ptr::null_mut(), 0i32, 0);
    unsafe {
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return true;
        }
        let asked = GetTokenInformation(token, TOKEN_ELEVATION_TYPE, (&raw mut kind).cast(), 4, &mut size);
        CloseHandle(token);
        asked == 0 || kind == FULL
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_are_counted_right() {
        assert_eq!(day("1970-01-01 00:00"), Some(0));
        assert_eq!(day("2024-02-29 12:00"), Some(19782));
        assert_eq!(day("2026-12-13 06:14"), Some(20800));
        assert_eq!(day("nothing"), None);
    }

    #[test]
    fn a_crash_that_is_caught_is_known_as_one() {
        assert!(std::panic::catch_unwind(|| caught(|| caught(|| assert_eq!(CAUGHT.get(), 2)))).is_ok());
        assert!(std::panic::catch_unwind(|| caught(|| panic!("made up"))).is_err());
        assert_eq!(CAUGHT.get(), 0);
    }

    /// The log and the crash hook belong to a whole process, so this runs `caught_crashes_in_a_process` in its own.
    #[test]
    fn a_caught_crash_is_a_game_not_a_crash() {
        if raised() {
            return; // no list then
        }
        let dir = std::env::temp_dir().join(format!("kura-caught-{}", std::process::id()));
        let run = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--ignored", "--exact", "trouble::tests::caught_crashes_in_a_process"])
            .env("KURA_DATA", &dir)
            .output()
            .unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(run.status.success(), "{}", String::from_utf8_lossy(&run.stdout));
    }

    #[test]
    #[ignore = "run by the one above"]
    fn caught_crashes_in_a_process() {
        use rayon::prelude::*;
        if crate::test_data().is_none() {
            return;
        }
        start();
        let codes = || problems::list().iter().map(|p| (p.code, p.times)).collect::<Vec<_>>();
        // Something reading a game crashes: here, on other threads, and in code that isn't Kura's.
        for i in 0..3 {
            assert!(crate::guarded::<()>(|| panic!("Paper Golem {i}")).is_err());
        }
        let many: Vec<i32> = (0..50).collect();
        assert!(crate::guarded(|| Ok(many.par_iter().map(|i| caught(|| if *i == 40 { panic!("Paper Golem") } else { *i })).sum::<i32>())).is_err());
        assert!(crate::guarded(|| Ok(u32::from_str_radix("1", 99).is_ok())).is_err());
        assert_eq!(codes(), [(Problem::Game as u16, 1)]);
        // One nobody catches on purpose is a crash.
        assert!(std::thread::spawn(|| panic!("Paper Golem")).join().is_err());
        assert_eq!(codes(), [(Problem::Crash as u16, 1), (Problem::Game as u16, 1)]);
        assert!(!problems::report().contains("Golem"));
        problems::finish();
    }

    #[test]
    fn a_damaged_program_only_fails_to_start() {
        let dir = std::env::temp_dir().join(format!("kura-damaged-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (file, shortcut) = (dir.join("a.exe"), dir.join("a.lnk"));
        std::fs::write(&file, b"MZ, and then nothing that could run").unwrap();
        mslnk::ShellLink::new(&file).unwrap().create_lnk(&shortcut).unwrap();
        // As if started from the desktop. What starts the tests may have switched the boxes off itself.
        unsafe { SetErrorMode(0) };
        no_boxes();
        for what in [file, shortcut] {
            let (tell, told) = std::sync::mpsc::channel();
            std::thread::spawn(move || tell.send(crate::library::launch(&what)));
            // Longer than this: a box waits for someone.
            let said = told.recv_timeout(std::time::Duration::from_secs(10)).expect("Windows' box").unwrap_err();
            assert!(said.contains("can't run on this PC"), "{said}");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
