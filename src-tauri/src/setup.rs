// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

//! Kura's own setup. It is Kura itself: an exe named "Kura-Setup..." opens the setup window, and
//! installing copies that same file. Per user, no administrator. `--silent` shows no window
//! (Seikatsu updates Kura that way).

use crate::trouble::{quietly, raised};
use crate::words::{fill, sentences, tr};
use mslnk::ShellLink;
use serde::Serialize;
use std::os::windows::ffi::OsStringExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use windows_sys::Win32::Foundation::{CloseHandle, BOOL, HWND, INVALID_HANDLE_VALUE, LPARAM};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows_sys::Win32::System::LibraryLoader::{SetDefaultDllDirectories, LOAD_LIBRARY_SEARCH_SYSTEM32};
use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindow, GetWindowLongW, GetWindowThreadProcessId, IsWindowVisible, PostMessageW, GWL_EXSTYLE, GW_OWNER, WM_CLOSE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Kura";
const EXE: &str = "Kura.exe";

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    App,
    Install,
    Silent,
    Uninstall,
}

pub fn mode(args: &[String], exe: &Path) -> Mode {
    let has = |a: &str| args.iter().any(|x| x == a);
    let named = exe.file_stem().is_some_and(|s| s.to_string_lossy().to_lowercase().starts_with("kura-setup"));
    match () {
        _ if args.first().is_some_and(|a| a == "--uninstall") => Mode::Uninstall,
        _ if named && has("--silent") => Mode::Silent,
        _ if named => Mode::Install,
        _ => Mode::App,
    }
}

fn env(name: &str) -> PathBuf {
    std::env::var_os(name).map(PathBuf::from).unwrap_or_default()
}

/// KURA_TEST_DIR keeps everything (files, shortcuts) in one folder and leaves the registry alone.
pub fn test_dir() -> Option<PathBuf> {
    std::env::var_os("KURA_TEST_DIR").map(PathBuf::from)
}

pub fn dir() -> PathBuf {
    test_dir().unwrap_or_else(|| env("LOCALAPPDATA").join("Programs")).join("Kura")
}

fn start_link() -> PathBuf {
    test_dir().unwrap_or_else(|| env("APPDATA").join(r"Microsoft\Windows\Start Menu\Programs")).join("Kura.lnk")
}

fn desktop_link() -> PathBuf {
    if let Some(d) = test_dir() {
        return d.join("Desktop Kura.lnk");
    }
    // OneDrive may have moved the desktop; Windows keeps where it is here.
    let moved = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders")
        .and_then(|k| k.get_value::<String, _>("Desktop"))
        .map(|d| PathBuf::from(d.replace("%USERPROFILE%", &env("USERPROFILE").to_string_lossy())));
    moved.ok().filter(|d| d.is_dir()).unwrap_or_else(|| env("USERPROFILE").join("Desktop")).join("Kura.lnk")
}

pub fn existing() -> bool {
    dir().join(EXE).is_file()
}

pub fn has_desktop_link() -> bool {
    desktop_link().exists()
}

pub fn install(desktop: bool) -> Result<(), String> {
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = dir();
    let (exe, fresh) = (dir.join(EXE), dir.join(format!("Kura-{}-{}.new", std::process::id(), crate::now_ms() as u64)));
    if !direct(&dir) {
        return Err(tr("The install folder is linked or unavailable. Check the folder and try again.").into());
    }
    std::fs::create_dir_all(&dir).map_err(|e| fill("Couldn't make {folder}. {why}", &[("folder", &dir.display()), ("why", &e)]))?;
    if !direct(&exe) || !direct(&fresh) {
        return Err(tr("Kura's install files are linked or unavailable.").into());
    }
    // Never truncate an existing file, including a hard link at a staging name.
    let copy = || -> std::io::Result<()> {
        let mut input = std::fs::File::open(&me)?;
        let mut output = std::fs::File::options().write(true).create_new(true).open(&fresh)?;
        std::io::copy(&mut input, &mut output)?;
        output.sync_all()
    };
    if let Err(e) = copy() {
        let _ = std::fs::remove_file(&fresh);
        return Err(fill("Couldn't copy Kura. {why}", &[("why", &e)]));
    }
    if let Err(e) = close_open(&exe) {
        let _ = std::fs::remove_file(&fresh);
        return Err(e);
    }
    // The old copy may still be closing.
    let mut moved = std::fs::rename(&fresh, &exe);
    for _ in 0..40 {
        if moved.is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
        moved = std::fs::rename(&fresh, &exe);
    }
    if moved.is_err() {
        let _ = std::fs::remove_file(&fresh);
        return Err(tr("Kura is open. Close it and try again.").into());
    }
    let link = |to: PathBuf| -> Result<(), String> {
        if !shortcut_path(&to) {
            return Err(tr("The shortcut folder is linked or unavailable.").into());
        }
        let mut l = ShellLink::new(&exe).map_err(|e| fill("Couldn't make the shortcut. {why}", &[("why", &e)]))?;
        l.set_working_dir(Some(dir.display().to_string()));
        l.create_lnk(to).map_err(|e| fill("Couldn't make the shortcut. {why}", &[("why", &e)]))
    };
    // First, so Windows can remove Kura whatever happens next.
    if test_dir().is_none() {
        register(&dir, &exe).map_err(|e| fill("Couldn't add Kura to Windows' app list. {why}", &[("why", &e)]))?;
    }
    if desktop {
        let _ = link(desktop_link()); // a locked or moved desktop is no reason to fail
    } else {
        let path = desktop_link();
        if shortcut_path(&path) {
            let _ = std::fs::remove_file(path);
        }
    }
    link(start_link())
}

fn register(dir: &Path, exe: &Path) -> std::io::Result<()> {
    let (k, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(KEY)?;
    let size = exe.metadata().map_or(0, |m| m.len() / 1024) as u32;
    k.set_value("DisplayName", &"Kura")?;
    k.set_value("DisplayVersion", &env!("CARGO_PKG_VERSION"))?;
    k.set_value("Publisher", &"Seikatsu")?;
    k.set_value("DisplayIcon", &exe.display().to_string())?;
    k.set_value("InstallLocation", &dir.display().to_string())?;
    k.set_value("UninstallString", &format!("\"{}\" --uninstall", exe.display()))?;
    k.set_value("EstimatedSize", &size)?;
    k.set_value("NoModify", &1u32)?;
    k.set_value("NoRepair", &1u32)
}

/// A missing suffix can be created. A link or unreadable ancestor cannot be trusted,
/// even with an ordinary user's rights. Check the last component too.
fn direct(file: &Path) -> bool {
    direct_but(file, |_| false)
}

/// For shortcuts only: a Desktop or Start menu kept in OneDrive is a cloud placeholder, a reparse point
/// that leads nowhere else. Junctions and symbolic links stay refused.
fn shortcut_path(file: &Path) -> bool {
    direct_but(file, |p| reparse_tag(p).is_some_and(cloud_tag))
}

fn direct_but(file: &Path, allowed: impl Fn(&Path) -> bool) -> bool {
    use std::os::windows::fs::MetadataExt;
    file.is_absolute() && !file.components().any(|c| c == std::path::Component::ParentDir)
        && file.ancestors().all(|p| match std::fs::symlink_metadata(p) {
            Ok(m) => (m.file_attributes() & 0x400 == 0 || p.parent().is_some() && allowed(p)) && (p == file || m.is_dir()),
            Err(e) => e.kind() == std::io::ErrorKind::NotFound,
        })
}

/// IO_REPARSE_TAG_CLOUD and its sixteen variants (0x9000_x01A).
fn cloud_tag(tag: u32) -> bool {
    tag & 0xFFFF_0FFF == 0x9000_001A
}

fn reparse_tag(p: &Path) -> Option<u32> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{FindClose, FindFirstFileW, WIN32_FIND_DATAW};
    let wide: Vec<u16> = p.as_os_str().encode_wide().chain([0]).collect();
    let mut found: WIN32_FIND_DATAW = unsafe { std::mem::zeroed() };
    let h = unsafe { FindFirstFileW(wide.as_ptr(), &mut found) };
    if h == INVALID_HANDLE_VALUE {
        return None;
    }
    unsafe { FindClose(h) };
    (found.dwFileAttributes & 0x400 != 0).then_some(found.dwReserved0)
}

#[test]
fn only_cloud_placeholders_pass_for_shortcuts() {
    assert!(cloud_tag(0x9000_001A) && cloud_tag(0x9000_F01A) && cloud_tag(0x9000_301A));
    // A junction, a symbolic link, AppExecLink, WCI (containers) and the old OneDrive placeholder.
    for tag in [0xA000_0003, 0xA000_000C, 0x8000_001B, 0x8000_0018, 0x8000_0015, 0x9000_001B] {
        assert!(!cloud_tag(tag));
    }
    let dir = std::env::temp_dir().join(format!("kura-shortcut-{}-{}", std::process::id(), crate::now_ms() as u64));
    let real = dir.join("real");
    std::fs::create_dir_all(&real).unwrap();
    assert!(shortcut_path(&real.join("Kura.lnk")));
    let link = dir.join("link");
    assert!(Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&link).arg(&real).output().unwrap().status.success());
    assert_eq!(reparse_tag(&link), Some(0xA000_0003));
    assert!(!shortcut_path(&link.join("Kura.lnk")));
    let _ = std::fs::remove_dir(&link);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_linked_problems_folder_loses_only_its_link() {
    let dir = std::env::temp_dir().join(format!("kura-problems-{}-{}", std::process::id(), crate::now_ms() as u64));
    let (home, real) = (dir.join("home"), dir.join("real"));
    std::fs::create_dir_all(&home).unwrap();
    std::fs::create_dir_all(&real).unwrap();
    std::fs::write(real.join("problems.txt"), "made up").unwrap();
    let link = home.join("Problems");
    assert!(Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&link).arg(&real).output().unwrap().status.success());
    assert!(forget_problems(&home, false));
    assert!(std::fs::symlink_metadata(&link).is_err(), "the link is gone");
    assert!(real.join("problems.txt").exists(), "what it leads to stays");
    let _ = std::fs::remove_dir_all(&dir);
}

/// The shelf's own temporary files: kura-<pid>-<ms>.tmp, kura-<pid>-<ms>.bak.tmp and kura-choice-<ms>.tmp.
fn temp_name(name: &str) -> bool {
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    let Some(n) = name.strip_prefix("kura-") else { return false };
    if let Some(n) = n.strip_prefix("choice-").and_then(|n| n.strip_suffix(".tmp")) {
        return digits(n);
    }
    let n = n.strip_suffix(".bak.tmp").or_else(|| n.strip_suffix(".tmp"));
    n.and_then(|n| n.split_once('-')).is_some_and(|(a, b)| digits(a) && digits(b))
}

fn damaged_name(name: &str) -> bool {
    name.strip_prefix("kura-damaged-").and_then(|s| s.strip_suffix(".json")).is_some_and(|n| {
        let digits = n.strip_prefix("copy-").unwrap_or(n);
        !digits.is_empty() && digits.bytes().all(|c| c.is_ascii_digit())
    })
}

/// Removes the list of problems: its own three files and the folder, never whatever else is there. Run as
/// administrator it doesn't go through a link, which anyone could have put there to lead it to a folder that isn't
/// theirs. Says whether the list is gone.
fn forget_problems(home: &Path, _admin: bool) -> bool {
    const FILES: [&str; 3] = ["problems.txt", "problems.tmp", "open.txt"];
    let dir = home.join("Problems");
    let gone = || FILES.iter().all(|f| std::fs::symlink_metadata(dir.join(f)).is_err());
    if !direct(&dir) {
        // Problems itself is a link in Kura's own folder: only the link goes, never what it leads to.
        use std::os::windows::fs::MetadataExt;
        let link = std::fs::symlink_metadata(&dir).is_ok_and(|m| m.file_attributes() & 0x400 != 0);
        return link && direct(home) && std::fs::remove_dir(&dir).or_else(|_| std::fs::remove_file(&dir)).is_ok();
    }
    // Another program may be reading one of them, so this is tried for a moment.
    for wait in [0, 250, 250, 500] {
        std::thread::sleep(Duration::from_millis(wait));
        for f in FILES {
            let _ = std::fs::remove_file(dir.join(f));
        }
        if std::fs::remove_dir(&dir).is_ok() || !dir.exists() {
            return true;
        }
    }
    gone()
}

/// Empties Kura's data folder of the covers it made smaller, and of the shelf too if `shelf` is set. Only what Kura
/// itself keeps, by name. As administrator nothing behind a link is touched. Says what had to stay.
fn empty(data: &Path, shelf: bool, _admin: bool) -> String {
    if !direct(data) {
        return fill("{folder} may lead through a link or be unavailable. Nothing in it was deleted.", &[("folder", &data.display())]);
    }
    let _ = std::fs::remove_dir_all(data.join("cache"));
    if !shelf {
        return String::new();
    }
    let ours = |name: &str| {
        ["cache", "covers", "kura.json", "kura.json.bak", "kura.json.tmp", "kura.json.bak.tmp"].contains(&name) || damaged_name(name) || temp_name(name)
    };
    // None: the folder can't be looked into.
    let mine = || -> Option<Vec<PathBuf>> {
        match std::fs::read_dir(data) {
            Ok(all) => Some(all.collect::<std::io::Result<Vec<_>>>().ok()?.into_iter().filter(|e| ours(&e.file_name().to_string_lossy())).map(|e| e.path()).collect()),
            Err(e) => (e.kind() == std::io::ErrorKind::NotFound).then(Vec::new),
        }
    };
    for path in mine().unwrap_or_default() {
        let _ = std::fs::remove_dir_all(&path).or_else(|_| std::fs::remove_file(&path));
    }
    // Before the folder goes: if it's a link, what is behind it can't be found afterwards.
    let gone = mine().is_some_and(|m| m.is_empty());
    remove_empty(data);
    if gone {
        return String::new();
    }
    fill("Some of your shelf couldn't be deleted. What is left of it is in {folder}.", &[("folder", &data.display())])
}

/// Removes a folder with nothing in it. Windows would also remove a link to a full one.
fn remove_empty(dir: &Path) {
    if std::fs::read_dir(dir).is_ok_and(|mut all| all.next().is_none()) {
        let _ = std::fs::remove_dir(dir);
    }
}

/// Removes Kura. The games are never touched, and the library stays unless `forget` is set. The answer is what had to
/// stay, to say at the end, or nothing.
pub fn uninstall(forget: bool) -> Result<String, String> {
    let data = crate::data_dir();
    let web = forget && test_dir().is_none() && crate::test_data().is_none();
    // The roots and every folder above them. A link inside (Problems, cache, covers) is
    // handled below: only the link goes, never what it leads to.
    if !removal_root(&dir()) || !removal_root(&crate::trouble::home()) || !removal_root(&data)
        || web && ["APPDATA", "LOCALAPPDATA"].iter().any(|b| !removal_root(&env(b).join("dev.seikatsu.kura"))) {
        return Err(tr("The program or data folder is linked or unreadable. Nothing was removed.").into());
    }
    let admin = raised();
    // Before anything is gone: what stays behind a link would have no uninstaller any more.
    if !direct(&dir().join(EXE)) {
        return Err(fill("{folder} may lead through a link or be unavailable. Check the install folder before removing Kura.", &[("folder", &dir().display())]));
    }
    close_open(&dir().join(EXE))?;
    let mut left = Vec::new();
    let home = crate::trouble::home();
    if !forget_problems(&home, admin) {
        left.push(fill("The list of problems couldn't be deleted. It names no games, only what went wrong and when, and is in {folder}.", &[("folder", &home.join("Problems").display())]));
    }
    if direct(&home) {
        remove_empty(&home);
    }
    left.push(empty(&crate::data_dir(), forget, admin));
    // The window's place and the browser part's own files.
    if forget && test_dir().is_none() && crate::test_data().is_none() {
        for base in ["APPDATA", "LOCALAPPDATA"] {
            let own = env(base).join("dev.seikatsu.kura");
            if direct(&own) {
                // A browser process may hold its files a moment longer.
                for _ in 0..10 {
                    if std::fs::remove_dir_all(&own).is_ok() || !own.exists() {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(200));
                }
            }
            if own.exists() {
                left.push(fill("Some of the window's own files couldn't be deleted. You can delete the folder {folder} yourself.", &[("folder", &own.display())]));
            }
        }
    }
    for shortcut in [start_link(), desktop_link()] {
        if shortcut_path(&shortcut) {
            let _ = std::fs::remove_file(&shortcut);
        } else {
            left.push(tr("A shortcut could not safely be removed.").into());
        }
    }
    if test_dir().is_none() {
        let _ = RegKey::predef(HKEY_CURRENT_USER).delete_subkey_all(KEY);
    }
    REMOVED.store(true, Ordering::SeqCst);
    Ok(sentences(&left))
}

static REMOVED: AtomicBool = AtomicBool::new(false);

/// Called as the uninstaller closes: its own exe can only go after that.
pub fn sweep() {
    if !REMOVED.load(Ordering::SeqCst) {
        return;
    }
    // A running exe can't be deleted, but it can be moved: into Windows' folder for temporary files,
    // where Seikatsu or Windows' own cleaning takes it.
    let exe = dir().join(EXE);
    if !direct(&exe) { return; }
    if std::fs::remove_file(&exe).is_err() {
        move_away(&exe, &[std::env::temp_dir(), env("LOCALAPPDATA").join("Temp")]);
    }
    let _ = std::fs::remove_dir(dir());
}

/// Into the first of these folders that takes it. Someone's Temp can be on another drive, and a running program can't go there.
fn move_away(exe: &Path, to: &[PathBuf]) {
    let name = format!("kura-uninstalled-{}.tmp", std::process::id());
    let _ = to.iter().any(|dir| std::fs::rename(exe, dir.join(&name)).is_ok());
}

#[test]
fn a_program_that_cannot_go_to_temp_goes_beside_it() {
    let dir = std::env::temp_dir().join(format!("kura-away-{}-{}", std::process::id(), crate::now_ms() as u64));
    std::fs::create_dir_all(dir.join("near")).unwrap();
    let exe = dir.join(EXE);
    std::fs::write(&exe, "x").unwrap();
    // Not there stands for "on another drive": moving fails the same way.
    move_away(&exe, &[dir.join("far"), dir.join("near")]);
    assert!(!exe.exists() && std::fs::read_dir(dir.join("near")).unwrap().count() == 1);
}

/// The setup runs from the Downloads folder, where anything could lie beside it: DLLs only come from Windows.
pub fn only_windows_dlls() {
    unsafe { SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32) };
}

/// A new browser profile for this run only. Never adopt the old shared
/// directory. Keep the root from being renamed while WebView is using it.
pub struct SetupProfile {
    pub path: PathBuf,
    pin: std::sync::Mutex<Option<std::fs::File>>,
}

fn profile_child(name: &std::ffi::OsStr, kind: std::fs::FileType, attributes: u32) -> bool {
    name == "EBWebView" && kind.is_dir() && attributes & 0x400 == 0
}

impl SetupProfile {
    pub fn create() -> std::io::Result<Self> {
        use std::os::windows::fs::OpenOptionsExt;
        let base = std::env::temp_dir();
        if !direct(&base) {
            return Err(std::io::Error::other("The temporary folder is unavailable or linked."));
        }
        let path = base.join(format!("kura-setup-webview-{}-{}", std::process::id(), crate::now_ms() as u64));
        std::fs::create_dir(&path)?;
        let file = std::fs::File::options().access_mode(0).share_mode(3).custom_flags(0x02000000 | 0x00200000).open(&path)?;
        if !direct(&path) || std::fs::read_dir(&path)?.next().is_some() {
            return Err(std::io::Error::other("The temporary profile is not empty or is linked."));
        }
        Ok(Self { path, pin: std::sync::Mutex::new(Some(file)) })
    }

    pub fn finish(&self) {
        use std::os::windows::fs::MetadataExt;
        let Some(_pin) = crate::lock(&self.pin).take() else { return };
        // Only WebView's own child of the folder just created. Leave anything
        // unknown, redirected, elevated or still in use for manual inspection.
        if raised() { return; }
        for delay in [0, 100, 250, 500, 1000] {
            std::thread::sleep(Duration::from_millis(delay));
            if !direct(&self.path) { return; }
            let Ok(entries) = std::fs::read_dir(&self.path) else { return };
            let mut browser = None;
            for entry in entries {
                let Ok(entry) = entry else { return };
                let Ok(m) = std::fs::symlink_metadata(entry.path()) else { return };
                if !profile_child(&entry.file_name(), m.file_type(), m.file_attributes()) { return; }
                browser = Some(entry.path());
            }
            if let Some(child) = browser {
                if std::fs::remove_dir_all(child).is_err() { continue; }
            }
            drop(_pin);
            let _ = std::fs::remove_dir(&self.path);
            return;
        }
    }
}

#[test]
fn only_the_setup_browser_child() {
    let dir = std::fs::metadata(std::env::temp_dir()).unwrap().file_type();
    let file = std::fs::metadata(std::env::current_exe().unwrap()).unwrap().file_type();
    assert!(profile_child("EBWebView".as_ref(), dir, 0));
    assert!(!profile_child("Other".as_ref(), dir, 0));
    assert!(!profile_child("EBWebView".as_ref(), dir, 0x400));
    assert!(!profile_child("EBWebView".as_ref(), file, 0));
}

pub fn launch() -> Result<(), String> {
    quietly(|| Command::new(dir().join(EXE)).current_dir(dir()).spawn()).map(|_| ()).map_err(|e| fill("Couldn't open Kura. {why}", &[("why", &e)]))
}

fn wait_for_exit(mut closed: impl FnMut() -> bool, mut pause: impl FnMut()) -> bool {
    for _ in 0..60 {
        if closed() { return true; }
        pause();
    }
    closed()
}

#[test]
fn wait_before_removal() {
    let mut tries = 0;
    assert!(wait_for_exit(|| { tries += 1; tries > 24 }, || {}));
    let mut pauses = 0;
    assert!(!wait_for_exit(|| false, || pauses += 1));
    assert_eq!(pauses, 60);
}

/// Only send a normal close request. If we cannot confirm that it worked,
/// leave files and registration in place so Try again is safe.
fn close_open(exe: &Path) -> Result<(), String> {
    if let Some(ids) = running(exe) {
        if ids.is_empty() { return Ok(()); }
        ask_to_close(&ids);
    }
    if wait_for_exit(|| running(exe).is_some_and(|ids| ids.is_empty()), || std::thread::sleep(Duration::from_millis(250))) {
        Ok(())
    } else {
        Err(tr("Kura may still be open. Close Kura, wait for it to finish saving and try again.").into())
    }
}

/// Process ids running exactly this exe.
fn running(exe: &Path) -> Option<Vec<u32>> {
    let want = exe.to_string_lossy().to_lowercase();
    let name = exe.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    let mut ids = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snap, &mut e);
        while more != 0 {
            let len = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
            if e.th32ProcessID != std::process::id() && String::from_utf16_lossy(&e.szExeFile[..len]).to_lowercase() == name {
                let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, e.th32ProcessID);
                if p.is_null() {
                    // Another person's Kura, in a sign-in of their own. Everyone has their own copy, so it isn't this one.
                    if !elsewhere(e.th32ProcessID) {
                        CloseHandle(snap);
                        return None;
                    }
                } else {
                    let (mut buf, mut n) = ([0u16; 1024], 1024u32);
                    if QueryFullProcessImageNameW(p, 0, buf.as_mut_ptr(), &mut n) == 0 {
                        CloseHandle(p);
                        CloseHandle(snap);
                        return None;
                    }
                    if std::ffi::OsString::from_wide(&buf[..n as usize]).to_string_lossy().to_lowercase() == want
                    {
                        ids.push(e.th32ProcessID);
                    }
                    CloseHandle(p);
                }
            }
            more = Process32NextW(snap, &mut e);
        }
        let end = windows_sys::Win32::Foundation::GetLastError();
        CloseHandle(snap);
        if end != windows_sys::Win32::Foundation::ERROR_NO_MORE_FILES { return None; }
    }
    Some(ids)
}

/// Whether a program belongs to another sign-in than this one. No if Windows doesn't say. ProcessIdToSessionId is refused
/// for the very programs this is about, and this list isn't.
fn elsewhere(id: u32) -> bool {
    #[repr(C)]
    struct Process {
        session: u32,
        id: u32,
        name: *const u16,
        user: *const std::ffi::c_void,
    }
    #[link(name = "wtsapi32")]
    extern "system" {
        fn WTSEnumerateProcessesW(server: *const std::ffi::c_void, reserved: u32, version: u32, list: *mut *mut Process, count: *mut u32) -> BOOL;
        fn WTSFreeMemory(list: *mut Process);
    }
    let (mut list, mut count) = (std::ptr::null_mut(), 0);
    unsafe {
        if WTSEnumerateProcessesW(std::ptr::null(), 0, 1, &mut list, &mut count) == 0 || list.is_null() {
            return false;
        }
        let all = std::slice::from_raw_parts(list, count as usize);
        let session = |id: u32| all.iter().find(|p| p.id == id).map(|p| p.session);
        let other = session(id).zip(session(std::process::id())).is_some_and(|(theirs, ours)| theirs != ours);
        WTSFreeMemory(list);
        other
    }
}

/// Asks windows to close, as their X button would. Only windows Alt+Tab would show: Tauri keeps a
/// helper window, and closing that one leaves the app running with no window.
fn ask_to_close(ids: &[u32]) {
    unsafe extern "system" fn each(h: HWND, ids: LPARAM) -> BOOL {
        let ids = &*(ids as *const &[u32]);
        let mut pid = 0;
        GetWindowThreadProcessId(h, &mut pid);
        let real = GetWindow(h, GW_OWNER).is_null() && GetWindowLongW(h, GWL_EXSTYLE) as u32 & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE) == 0;
        if ids.contains(&pid) && IsWindowVisible(h) != 0 && real {
            PostMessageW(h, WM_CLOSE, 0, 0);
        }
        1
    }
    unsafe { EnumWindows(Some(each), &ids as *const &[u32] as LPARAM) };
}

/// services.exe runs beside the sign-ins, and Windows lets no ordinary program look at it: the same as another person's Kura.
#[test]
fn a_program_of_another_sign_in_is_not_in_the_way() {
    assert!(running(Path::new(r"C:\Made up\services.exe")).is_some_and(|ids| ids.is_empty()));
    // One of this sign-in that can't be looked at still counts as "can't tell". csrss.exe runs in each of them.
    assert!(raised() || running(Path::new(r"C:\Made up\csrss.exe")).is_none());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_shelf_names() {
        assert!(damaged_name("kura-damaged-copy-34.json"));
        assert!(damaged_name("kura-damaged-1.json"));
        assert!(!damaged_name("kura-damaged-my-notes.json"));
        assert!(!direct(Path::new("Kura")));
        assert!(!direct(Path::new(r"C:\test\..\Kura")));
    }

    #[test]
    fn removing_never_empties_another_folder() {
        use std::fs;
        let root = std::env::temp_dir().join(format!("kura-links-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let (data, other) = (root.join("data"), root.join("other"));
        let link = |at: &Path, to: &Path| assert!(Command::new("cmd").args(["/c", "mklink", "/J"]).arg(at).arg(to).output().unwrap().status.success());
        let fill = |dir: &Path| {
            for f in ["Problems/problems.txt", "Problems/open.txt", "kura.json", "kura.json.bak", "kura-damaged-1.json", "covers/x", "cache/covers/x"] {
                fs::create_dir_all(dir.join(f).parent().unwrap()).unwrap();
                fs::write(dir.join(f), "x").unwrap();
            }
        };
        // As it is on every PC. The shelf stays, unless someone wants it gone.
        fill(&data);
        assert!(forget_problems(&data, true) && empty(&data, false, true).is_empty());
        assert!(!data.join("Problems").exists() && !data.join("cache").exists() && data.join("kura.json").exists() && data.join("covers/x").exists());
        assert!(empty(&data, true, true).is_empty() && !data.exists());
        // The data folder is a link: an administrator's rights aren't used behind it, and that is said.
        fill(&other);
        fs::write(other.join("Problems/theirs.txt"), "x").unwrap();
        fs::write(other.join("theirs.txt"), "x").unwrap();
        link(&data, &other);
        assert!(!forget_problems(&data, true) && empty(&data, true, true).contains("through a link"));
        for f in ["Problems/problems.txt", "kura.json", "covers/x", "cache/covers/x"] {
            assert!(other.join(f).exists(), "{f}");
        }
        // The same if the link is higher up.
        link(&root.join("up"), &root);
        assert!(!forget_problems(&root.join("up/other"), true) && empty(&root.join("up/other"), true, true).contains("through a link") && other.join("kura.json").exists());
        // A redirected folder is left alone with either set of rights.
        assert!(!forget_problems(&data, false) && empty(&data, true, false).contains("through a link"));
        assert!(other.join("Problems/problems.txt").exists() && other.join("kura.json").exists() && other.join("covers").exists());
        assert!(other.join("Problems/theirs.txt").exists() && other.join("theirs.txt").exists());
        assert!(data.exists(), "someone's own link to a folder with other things in it stays");
        // Something behind the link is in use. Then it isn't gone, and the link stays with it.
        use std::os::windows::fs::OpenOptionsExt;
        let tight = fs::OpenOptions::new().read(true).share_mode(1).open(other.join("kura.json")).unwrap();
        assert!(empty(&data, true, false).contains("through a link") && data.join("kura.json").exists());
        drop(tight);
        // Folders inside are links: only the links go, or nothing.
        fs::remove_dir(&data).unwrap();
        fill(&other);
        fs::create_dir_all(&data).unwrap();
        for f in ["Problems", "covers", "cache"] {
            link(&data.join(f), &other.join(f));
        }
        assert!(forget_problems(&data, true) && empty(&data, true, true).is_empty());
        assert!(fs::symlink_metadata(data.join("Problems")).is_err(), "only the link went");
        for f in ["Problems/problems.txt", "covers/x", "cache/covers/x"] {
            assert!(other.join(f).exists(), "{f}");
        }
        // Something in use stays, and that is said.
        fill(&data);
        let tight = fs::OpenOptions::new().read(true).share_mode(1).open(data.join("kura.json.bak")).unwrap();
        assert!(empty(&data, true, false).contains("couldn't be deleted"));
        drop(tight);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn modes() {
        let m = |exe: &str, args: &[&str]| mode(&args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), Path::new(exe));
        assert_eq!(m("Kura.exe", &[]), Mode::App);
        assert_eq!(m("Kura.exe", &["--silent"]), Mode::App);
        assert_eq!(m("Kura.exe", &[r"D:\Games\Some game"]), Mode::App);
        assert_eq!(m("Kura-Setup-0.3.0 (1).exe", &[]), Mode::Install);
        assert_eq!(m("Kura-Setup-0.3.0.exe", &["--silent"]), Mode::Silent);
        assert_eq!(m("Kura.exe", &["--uninstall"]), Mode::Uninstall);
    }
}

/// Check before closing the app, changing registration or removing any shortcuts.
/// A missing leaf is normal. An unreadable or redirected ancestor is not.
fn removal_root(root: &std::path::Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    removal_chain(root, |p| match std::fs::symlink_metadata(p) {
        Ok(m) => m.is_dir() && m.file_attributes() & 0x400 == 0,
        Err(e) => e.kind() == std::io::ErrorKind::NotFound,
    })
}
fn removal_chain(root: &std::path::Path, check: impl FnMut(&std::path::Path) -> bool) -> bool {
    use std::path::{Component, Prefix};
    root.is_absolute() && matches!(root.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)))
        && root.file_name().is_some()
        && !root.to_string_lossy().split(['/', '\\']).skip(1).any(|s| s.contains(':') || s.ends_with([' ', '.']))
        && root.ancestors().collect::<Vec<_>>().into_iter().rev().all(check)
}

#[test]
fn both_modes_stop_before_a_linked_root() {
    use std::path::Path;
    let root = Path::new(r"Q:\Sample\Books\Local");
    assert!(removal_chain(root, |_| true));
    for denied in root.ancestors() {
        let mut reached = false;
        assert!(!removal_chain(root, |p| {
            assert!(!reached);
            reached = p == denied;
            !reached
        }));
        assert!(reached);
    }
    for bad in [r"relative", r"Q:\Sample\..\Local", r"Q:\Sample. \Local", r"Q:\", r"\\server\share\App"] {
        assert!(!removal_chain(Path::new(bad), |_| true));
    }
}

#[test]
fn the_uninstaller_knows_the_shelfs_temporary_files() {
    let data = std::env::temp_dir().join(format!("kura-leftover-{}-{}", std::process::id(), crate::now_ms() as u64));
    std::fs::create_dir_all(&data).unwrap();
    std::fs::write(data.join("kura.json"), "{}").unwrap();
    std::fs::write(data.join("kura-123-456.tmp"), "{\"games\":[{\"path\":\"secret\"}]}").unwrap();
    let said = empty(&data, true, false);
    eprintln!("SAID: {said:?} TMP LEFT: {} FOLDER LEFT: {}", data.join("kura-123-456.tmp").exists(), data.exists());
    assert!(said.is_empty() && !data.exists());
    assert!(temp_name("kura-1-2.bak.tmp") && temp_name("kura-choice-9.tmp") && !temp_name("kura-notes.tmp") && !temp_name("kura-1-x.tmp"));
}
