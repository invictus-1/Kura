// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

//! Windows keeps the normal rectangle even while Kura is minimized or maximized.
use serde_json::{Value, json};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, Monitor, WebviewWindow};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

static SHOWN: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Place {
    screen: Option<String>,
    x: i32, y: i32, width: i32, height: i32,
    #[serde(default)]
    minimized: bool,
    maximized: bool,
}

struct Area {
    name: Option<String>,
    x: i32, y: i32, width: i32, height: i32, scale: f64,
}

impl Area {
    fn new(m: &Monitor) -> Self {
        // WINDOWPLACEMENT uses workspace coordinates. Do not add a left or top taskbar twice.
        let size = m.work_area().size;
        Self { name: m.name().cloned(), x: m.position().x, y: m.position().y,
            width: size.width as i32, height: size.height as i32, scale: m.scale_factor() }
    }

    fn usable(&self) -> bool {
        self.width > 0 && self.height > 0 && self.scale.is_finite() && self.scale > 0.0
    }

    fn contains(&self, p: &Place) -> bool {
        self.usable() && p.screen == self.name && p.width > 0 && p.height > 0 &&
            p.x >= self.x && p.y >= self.y &&
            i64::from(p.x) + i64::from(p.width) <= i64::from(self.x) + i64::from(self.width) &&
            i64::from(p.y) + i64::from(p.height) <= i64::from(self.y) + i64::from(self.height)
    }

    fn fit(&self, old: Option<&Place>) -> (Place, f64) {
        let scale = self.scale.min(self.width as f64 / 760.).min(self.height as f64 / 480.);
        let dim = |size: i32, min: f64, limit| size.max((min * scale).ceil() as i32).min(limit);
        let width = dim(old.map_or((1280. * scale) as i32, |p| p.width), 760., self.width);
        let height = dim(old.map_or((820. * scale) as i32, |p| p.height), 480., self.height);
        let pos = old.filter(|p| self.contains(p));
        let x = pos.map_or(self.x + (self.width - width) / 2, |p| p.x.min(self.x + self.width - width));
        let y = pos.map_or(self.y + (self.height - height) / 2, |p| p.y.min(self.y + self.height - height));
        (Place { screen: self.name.clone(), x, y, width, height,
            minimized: old.is_some_and(|p| p.minimized), maximized: old.is_some_and(|p| p.maximized) }, scale)
    }
}

fn current(w: &WebviewWindow) -> Option<WINDOWPLACEMENT> {
    let mut p: WINDOWPLACEMENT = unsafe { std::mem::zeroed() };
    p.length = std::mem::size_of_val(&p) as u32;
    (unsafe { GetWindowPlacement(w.hwnd().ok()?.0.cast(), &mut p) } != 0).then_some(p)
}

/// When Kura closes, and each time its window is left: at a shutdown Windows ends an open Kura without asking.
pub fn remember(app: &AppHandle, closing: bool) {
    let Some(w) = app.get_webview_window("main") else { return };
    let Some(p) = current(&w) else { return };
    if !SHOWN.load(Ordering::Acquire) || UNREAD.load(Ordering::Acquire) || p.showCmd == SW_HIDE as u32 { return; }
    let rect = p.rcNormalPosition;
    let mut saved = Place {
        screen: w.current_monitor().ok().flatten().and_then(|m| m.name().cloned()),
        x: rect.left, y: rect.top, width: rect.right.saturating_sub(rect.left), height: rect.bottom.saturating_sub(rect.top),
        minimized: p.showCmd == SW_SHOWMINIMIZED as u32,
        maximized: p.showCmd == SW_SHOWMAXIMIZED as u32 || p.flags & WPF_RESTORETOMAXIMIZED != 0,
    };
    // A minimized HWND can report the primary screen. Use its normal rectangle.
    for area in w.available_monitors().unwrap_or_default().iter().map(Area::new) {
        let mut candidate = saved.clone();
        candidate.screen = area.name.clone();
        if area.contains(&candidate) {
            saved = candidate;
            break;
        }
    }
    if w.is_fullscreen().unwrap_or(true) { return; }
    let Some(path) = state_file(app) else { return };
    keep(&path, &saved, closing);
}

/// `patient`: waits for a file another program holds. Not while someone works with Kura.
fn keep(path: &std::path::Path, saved: &Place, patient: bool) {
    let Some(mut all) = load(path) else { return };
    let before = all.clone();
    let Some(root) = all.as_object_mut() else { return };
    let main = root.entry("main").or_insert_with(|| json!({}));
    if !main.is_object() { *main = json!({}); }
    let Some(fields) = main.as_object_mut() else { return };
    // Keep the previous plugin's file and keys, including any other window.
    let Ok(Value::Object(values)) = serde_json::to_value(saved) else { return };
    fields.extend(values);
    fields.insert("prev_x".into(), saved.x.into());
    fields.insert("prev_y".into(), saved.y.into());
    for (name, value) in [("decorated", false), ("fullscreen", false), ("visible", true)] {
        fields.entry(name).or_insert(value.into());
    }
    if all == before { return; }
    let Some(dir) = path.parent() else { return };
    let tmp = dir.join(format!(".window-{}-{}.tmp", std::process::id(), crate::now_ms() as u64));
    if let Ok(bytes) = serde_json::to_vec_pretty(&all) {
        if std::fs::create_dir_all(dir).and_then(|_| crate::write_new(&tmp, &bytes)).is_ok() {
            let put = || std::fs::rename(&tmp, path);
            if (if patient { crate::patiently(put) } else { put() }).is_err() {
                let _ = std::fs::remove_file(&tmp);
            }
        }
    }
}

fn state_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    if crate::trouble::raised() { return None; }
    Some(crate::test_data().or_else(|| app.path().app_config_dir().ok())?.join(".window-state.json"))
}

/// `None` if it can't be read now. A damaged one counts as empty, so the next place replaces it.
fn load(path: &std::path::Path) -> Option<Value> {
    match std::fs::read(path) {
        Ok(bytes) => Some(serde_json::from_slice(&bytes).ok().filter(Value::is_object).unwrap_or_else(|| json!({}))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(json!({})),
        Err(_) => None,
    }
}

fn decode(all: &Value) -> Option<Place> {
    let main = all.get("main")?;
    let mut p: Place = serde_json::from_value(main.clone()).ok()?;
    if p.maximized {
        if let (Some(x), Some(y)) = (main["prev_x"].as_i64(), main["prev_y"].as_i64()) {
            p.x = i32::try_from(x).ok()?;
            p.y = i32::try_from(y).ok()?;
        }
    }
    Some(p)
}

/// The kept place couldn't be read at the start, so where the window is now isn't where the person had it.
static UNREAD: AtomicBool = AtomicBool::new(false);

/// Like `load`, for a file something may hold for a moment.
fn load_soon(path: &std::path::Path) -> Option<Value> {
    for wait in [50, 100, 200] {
        if let Some(all) = load(path) { return Some(all); }
        std::thread::sleep(std::time::Duration::from_millis(wait));
    }
    load(path)
}

fn restore(w: &WebviewWindow) -> Option<()> {
    let all = state_file(w.app_handle()).map(|path| load_soon(&path));
    UNREAD.store(all == Some(None), Ordering::Release);
    let mut old = all.flatten().and_then(|all| decode(&all));
    if let Some(p) = old.as_mut().filter(|p| p.screen.is_none()) {
        for area in w.available_monitors().ok()?.iter().map(Area::new) {
            p.screen = area.name.clone();
            if area.contains(p) { break; }
        }
    }
    let area = w.available_monitors().ok()?.iter().map(Area::new)
        .find(|a| old.as_ref().is_some_and(|p| a.contains(p)))
        .or_else(|| w.primary_monitor().ok().flatten().as_ref().map(Area::new).filter(Area::usable))?;
    let (p, scale) = area.fit(old.as_ref());
    let mut native = current(w)?;
    let hwnd = w.hwnd().ok()?;
    let _ = w.set_min_size(Some(tauri::PhysicalSize::new((760. * scale).round() as u32, (480. * scale).round() as u32)));
    if scale < area.scale { let _ = w.set_zoom(scale / area.scale); }
    native.rcNormalPosition = windows_sys::Win32::Foundation::RECT {
        left: p.x, top: p.y, right: p.x + p.width, bottom: p.y + p.height,
    };
    // Never open minimized: someone starting Kura expects to see it.
    native.showCmd = (if p.maximized { SW_SHOWMAXIMIZED } else { SW_SHOWNORMAL }) as u32;
    native.flags = 0;
    if unsafe { SetWindowPlacement(hwnd.0.cast(), &native) } == 0 { return None; }
    // SetWindowPlacement alone may leave Tauri and WebView2 thinking the window is hidden.
    let _ = w.show();
    let _ = w.set_focus();
    Some(())
}

/// The page and its slow-start fallback share one reveal. Never unminimize on the timer.
#[tauri::command]
pub fn reveal(window: WebviewWindow) {
    show(&window);
}

/// Called on the main thread only (the page's command, the main-thread fallback, a second start).
pub fn show(w: &WebviewWindow) {
    if !SHOWN.swap(true, Ordering::AcqRel) && restore(w).is_none() {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Another program can hide the window behind Tauri's back. Tauri still counts it as shown then, and its show() does nothing.
pub fn unhide(w: &WebviewWindow) {
    if let Ok(h) = w.hwnd() {
        unsafe { if IsWindowVisible(h.0.cast()) == 0 { ShowWindow(h.0.cast(), SW_SHOW); } }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_place_is_written_only_when_it_changed_and_leaves_nothing_behind() {
        let dir = std::env::temp_dir().join(format!("kura-place-{}-{}", std::process::id(), crate::now_ms()));
        let path = dir.join(".window-state.json");
        let mut place = Place { screen: None, x: 10, y: 20, width: 900, height: 600, minimized: false, maximized: false };
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(&path, r#"{"other":{"x":1}}"#).unwrap();
        keep(&path, &place, true);
        let all = load(&path).unwrap();
        assert_eq!((decode(&all).as_ref(), &all["other"]["x"]), (Some(&place), &json!(1)));
        // Write-protected, so a try to write it again would fail and leave its temporary file.
        let marks = |on: bool| { let mut m = std::fs::metadata(&path).unwrap().permissions(); m.set_readonly(on); std::fs::set_permissions(&path, m).unwrap(); };
        marks(true);
        let since = std::time::Instant::now();
        keep(&path, &place, true);
        assert!(since.elapsed().as_millis() < 500, "the same place was written again");
        place.x = 30;
        keep(&path, &place, true);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        marks(false);
        keep(&path, &place, true);
        assert_eq!(decode(&load(&path).unwrap()), Some(place));
    }

    #[test]
    fn a_place_held_for_a_moment_is_read_all_the_same() {
        use std::os::windows::fs::OpenOptionsExt;
        let file = std::env::temp_dir().join(format!("kura-held-place-{}-{}", std::process::id(), crate::now_ms()));
        std::fs::write(&file, r#"{"main":{"x":1}}"#).unwrap();
        let held = std::fs::File::options().read(true).share_mode(0).open(&file).unwrap();
        assert_eq!(load_soon(&file), None);
        let wait = std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(80)); drop(held); });
        assert!(load_soon(&file).is_some_and(|all| all["main"]["x"] == 1));
        wait.join().unwrap();
        std::fs::remove_file(&file).unwrap();
    }

    #[test]
    fn a_damaged_place_is_replaced_and_a_held_one_is_not() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = std::env::temp_dir().join(format!("kura-damaged-place-{}-{}", std::process::id(), crate::now_ms()));
        let path = dir.join(".window-state.json");
        let place = Place { screen: None, x: 10, y: 20, width: 900, height: 600, minimized: false, maximized: false };
        std::fs::create_dir(&dir).unwrap();
        for damaged in ["", r#"{"main":{"x":1,"#, "\0\0\0\0", "[]", r#"{"main":5}"#] {
            std::fs::write(&path, damaged).unwrap();
            assert_eq!(load(&path).as_ref().and_then(decode), None);
            keep(&path, &place, true);
            assert_eq!(load(&path).as_ref().and_then(decode).as_ref(), Some(&place), "{damaged:?}");
        }
        let before = std::fs::read(&path).unwrap();
        let held = std::fs::File::options().write(true).share_mode(6).open(&path).unwrap();
        keep(&path, &Place { x: 30, ..place }, true);
        drop(held);
        assert_eq!(std::fs::read(&path).unwrap(), before);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn round_two_window_reads_the_previous_plugin() {
        let p = decode(&json!({"main":{"x":0,"y":0,"width":1000,"height":600,"prev_x":130,"prev_y":24,"maximized":true}})).unwrap();
        assert_eq!((p.x,p.y,p.minimized), (130,24,false));
    }

    #[test]
    fn round_two_window_remembers_negative_screen_and_both_states() {
        let left = Area { name: Some("Left".into()), x: -1920, y: 0, width: 1920, height: 1040, scale: 1. };
        let saved = Place { screen: left.name.clone(), x: -1600, y: 100, width: 1200, height: 800, minimized: true, maximized: true };
        assert_eq!(left.fit(Some(&saved)).0, saved);
        let main = Area { name: Some("Main".into()), x: 0, ..left };
        assert!(!main.contains(&saved));
        let (next, _) = main.fit(Some(&saved));
        assert!(main.contains(&next) && next.minimized && next.maximized);
        assert_eq!((next.x, next.y), (360, 120));
    }

    #[test]
    fn round_two_window_bounds_damaged_data_and_fits_scaled_screens() {
        let mut area = Area { name: None, x: 0, y: 0, width: 1920, height: 1080, scale: 1.5 };
        let mut p = area.fit(None).0;
        p.x = i32::MAX;
        p.height = i32::MIN;
        p.width = i32::MAX;
        assert!(!area.contains(&p));
        let next = area.fit(Some(&p)).0;
        assert!(area.contains(&next));
        assert_eq!((next.width, next.height), (1920, 720));
        area.width = 760;
        area.height = 480;
        assert_eq!(area.fit(Some(&p)).1, 1.);
        area.width = 684;
        area.height = 432;
        let (tiny, scale) = area.fit(Some(&p));
        assert!(area.contains(&tiny) && scale < 1.);
        assert_eq!(tiny.height, 432);
    }
}
