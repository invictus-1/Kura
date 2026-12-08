// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

//! Kura's own setup. It is Kura itself: an exe named "Kura-Setup..." opens the setup window, and
//! installing copies that same file. Per user, no administrator. `--silent` shows no window
//! (Seikatsu updates Kura that way).

use mslnk::ShellLink;
use serde::Serialize;
use std::os::windows::ffi::OsStringExt;
use std::os::windows::process::CommandExt;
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
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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
fn test_dir() -> Option<PathBuf> {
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
    let (exe, fresh) = (dir.join(EXE), dir.join("Kura.new"));
    std::fs::create_dir_all(&dir).map_err(|e| format!("Couldn't make {}. {e}", dir.display()))?;
    std::fs::copy(&me, &fresh).map_err(|e| format!("Couldn't copy Kura. {e}"))?;
    close_open(&exe);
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
        return Err("Kura is open. Close it and try again.".into());
    }
    let link = |to: PathBuf| -> Result<(), String> {
        let mut l = ShellLink::new(&exe).map_err(|e| format!("Couldn't make the shortcut. {e}"))?;
        l.set_working_dir(Some(dir.display().to_string()));
        l.create_lnk(to).map_err(|e| format!("Couldn't make the shortcut. {e}"))
    };
    // First, so Windows can remove Kura whatever happens next.
    if test_dir().is_none() {
        register(&dir, &exe).map_err(|e| format!("Couldn't add Kura to Windows' app list. {e}"))?;
    }
    if desktop {
        let _ = link(desktop_link()); // a locked or moved desktop is no reason to fail
    } else {
        let _ = std::fs::remove_file(desktop_link());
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

/// Removes Kura. The games are never touched, and the library stays unless `forget` is set.
pub fn uninstall(forget: bool) {
    close_open(&dir().join(EXE));
    // Only what Kura itself keeps, by name.
    let data = crate::data_dir();
    let _ = std::fs::remove_dir_all(data.join("cache"));
    if forget {
        let _ = std::fs::remove_dir_all(data.join("covers"));
        for file in ["kura.json", "kura.json.bak", "kura.json.tmp", "kura.json.bak.tmp"] {
            let _ = std::fs::remove_file(data.join(file));
        }
        for e in std::fs::read_dir(&data).into_iter().flatten().map_while(Result::ok) {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with("kura-damaged-") && name.ends_with(".json") {
                let _ = std::fs::remove_file(e.path());
            }
        }
        let _ = std::fs::remove_dir(&data);
        // The window's place and the browser part's own files.
        if test_dir().is_none() && std::env::var_os("KURA_DATA").is_none() {
            for base in ["APPDATA", "LOCALAPPDATA"] {
                let _ = std::fs::remove_dir_all(env(base).join("dev.seikatsu.kura"));
            }
        }
    }
    let _ = std::fs::remove_file(start_link());
    let _ = std::fs::remove_file(desktop_link());
    if test_dir().is_none() {
        let _ = RegKey::predef(HKEY_CURRENT_USER).delete_subkey_all(KEY);
    }
    REMOVED.store(true, Ordering::SeqCst);
}

static REMOVED: AtomicBool = AtomicBool::new(false);

/// Called as the uninstaller closes: its own exe can only go after that.
pub fn sweep() {
    if !REMOVED.load(Ordering::SeqCst) {
        return;
    }
    // The path goes in through an environment variable, so
    // nothing in it is read as a command.
    let script = format!("/d /c for /l %i in (1,1,60) do @(ping -n 2 127.0.0.1 >nul & del /f /q \"%KURA_DIR%\\{EXE}\" 2>nul & if not exist \"%KURA_DIR%\\{EXE}\" (rmdir \"%KURA_DIR%\" 2>nul & exit))");
    let _ = Command::new(env("SystemRoot").join(r"System32\cmd.exe"))
        .env("KURA_DIR", dir())
        .raw_arg(script)
        .current_dir(env("SystemRoot").join("System32"))
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

/// The setup runs from the Downloads folder, where anything could lie beside it: DLLs only come from Windows.
pub fn only_windows_dlls() {
    unsafe { SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32) };
}

pub fn launch() -> Result<(), String> {
    Command::new(dir().join(EXE)).current_dir(dir()).spawn().map(|_| ()).map_err(|e| format!("Couldn't open Kura. {e}"))
}

/// Closes the installed copy if it is open, and waits a moment for it.
fn close_open(exe: &Path) {
    // The uninstaller is the installed exe too, so it leaves itself out.
    let open = || running(exe).into_iter().filter(|id| *id != std::process::id()).collect::<Vec<_>>();
    ask_to_close(&open());
    for _ in 0..20 {
        if open().is_empty() {
            break;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

/// Process ids running exactly this exe.
fn running(exe: &Path) -> Vec<u32> {
    let want = exe.to_string_lossy().to_lowercase();
    let name = exe.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    let mut ids = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return ids;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snap, &mut e);
        while more != 0 {
            let len = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
            if String::from_utf16_lossy(&e.szExeFile[..len]).to_lowercase() == name {
                let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, e.th32ProcessID);
                if !p.is_null() {
                    let (mut buf, mut n) = ([0u16; 1024], 1024u32);
                    if QueryFullProcessImageNameW(p, 0, buf.as_mut_ptr(), &mut n) != 0
                        && std::ffi::OsString::from_wide(&buf[..n as usize]).to_string_lossy().to_lowercase() == want
                    {
                        ids.push(e.th32ProcessID);
                    }
                    CloseHandle(p);
                }
            }
            more = Process32NextW(snap, &mut e);
        }
        CloseHandle(snap);
    }
    ids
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

#[cfg(test)]
mod tests {
    use super::*;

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
