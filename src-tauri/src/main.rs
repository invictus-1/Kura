// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// Kura: a shelf for games bought outside Steam, and a viewer for the encrypted
// pictures inside RPG Maker MV / MZ and WOLF RPG games.
//
// The window shows the cached library straight away (load_state), then a background
// rescan patches what changed. Images are served to the webview through the kura://
// protocol so the UI never holds picture bytes in script memory.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod images;
mod placement;
mod library;
mod problem_list;
mod problems;
mod setup;
mod trouble;
mod turn;
mod webview2;
#[path = "packs.rs"]
mod wolf;
mod words;
#[cfg(test)]
mod words_list;

use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering},
        Arc, Condvar, Mutex, MutexGuard, OnceLock,
    },
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use tauri::{http, window::Color, AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use images::ImageSet;
use library::{Game, Library};
use problem_list::Problem;
use problems::Detail;
use words::{tr, Lang};

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Data {
    pub libraries: Vec<Library>,
    pub games: Vec<Game>,
    pub hidden: Vec<String>,
    pub covers_dir: Option<String>,
    pub settings: serde_json::Value,
}

/// A lock that stays usable after a panic: one broken picture must not take the shelf down.
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Runs something that reads a game's files; a panic on a damaged one becomes an error.
pub fn guarded<T>(f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| trouble::caught(f))).unwrap_or_else(|_| {
        trouble::no_game();
        Err(tr("A damaged file couldn't be read.").into())
    })
}

/// Windows treats paths that differ only in case as one.
pub fn key(path: &str) -> String {
    path.to_lowercase()
}

type Job = Box<dyn FnOnce(bool) + Send>;

/// Last-in first-out work queue: the picture asked for most recently is the one on screen.
pub struct Jobs {
    q: Mutex<Vec<Job>>,
    cv: Condvar,
}

impl Jobs {
    fn new() -> Arc<Jobs> {
        let jobs = Arc::new(Jobs { q: Mutex::new(Vec::new()), cv: Condvar::new() });
        let n = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).saturating_sub(1).clamp(2, 8);
        for _ in 0..n {
            let j = jobs.clone();
            std::thread::spawn(move || loop {
                let job = {
                    let mut q = lock(&j.q);
                    while q.is_empty() {
                        q = j.cv.wait(q).unwrap_or_else(|e| e.into_inner());
                    }
                    q.pop().unwrap()
                };
                job(true);
            });
        }
        jobs
    }

    /// Nothing waits any more.
    fn quiet(&self) -> bool {
        lock(&self.q).is_empty()
    }

    fn push(&self, job: Job) {
        let dropped = {
            let mut q = lock(&self.q);
            q.push(job);
            if q.len() > 1500 { Some(q.remove(0)) } else { None }
        };
        self.cv.notify_one();
        if let Some(old) = dropped {
            old(false);
        }
    }
}

#[derive(Default)]
pub struct ThumbCache {
    map: HashMap<(u64, u32, u32), Arc<Vec<u8>>>,
    bytes: usize,
}

pub struct Core {
    pub dir: PathBuf,
    pub data: Mutex<Data>,
    candidates: Mutex<Option<Candidates>>,
    pub images: Mutex<Option<Arc<ImageSet>>>,
    pub next_set: AtomicU64,
    pub thumbs: Mutex<ThumbCache>,
    pub jobs: Arc<Jobs>,
    pub scanning: AtomicBool,
    /// A rescan asked for while one was running: it runs once more.
    pub scan_again: AtomicBool,
    /// Set when kura.json is there but can't be read: nothing is written over it.
    pub read_only: bool,
    unsaved: AtomicBool,
    /// What was wrong with kura.json, for the problem log, which opens later, and for the page.
    found: Option<(Problem, Detail)>,
    told: AtomicBool,
    pub app: OnceLock<AppHandle>,
    pub export_cancel: AtomicBool,
    /// Libraries the last scan couldn't open. Asking here keeps a sleeping drive from holding up the window.
    pub missing: Mutex<HashSet<String>>,
}

pub fn moved() -> String {
    tr("This folder has moved, or its drive isn't connected.").into()
}

/// KURA_DATA gives a test its own shelf.
pub fn test_data() -> Option<PathBuf> {
    std::env::var_os("KURA_DATA").map(PathBuf::from)
}

/// A setup that keeps everything in one folder (KURA_TEST_DIR) never touches the real shelf either.
pub fn data_dir() -> PathBuf {
    test_data().or_else(|| Some(setup::test_dir()?.join("data"))).unwrap_or_else(|| std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(".")).join("Kura"))
}

impl Core {
    fn load() -> Core {
        Core::at(data_dir())
    }

    fn at(dir: PathBuf) -> Core {
        let _ = fs::create_dir_all(dir.join("covers"));
        let _ = fs::create_dir_all(dir.join("cache").join("covers"));
        let mut candidates = None;
        let (data, found) = read_start(&dir, &mut candidates);
        Core {
            dir,
            data: Mutex::new(data),
            candidates: Mutex::new(candidates),
            images: Mutex::new(None),
            next_set: AtomicU64::new(now_ms() as u64),
            thumbs: Mutex::new(ThumbCache::default()),
            jobs: Jobs::new(),
            scanning: AtomicBool::new(false),
            scan_again: AtomicBool::new(false),
            read_only: matches!(found, Some((Problem::ShelfLocked, _))),
            found,
            told: AtomicBool::new(false),
            unsaved: AtomicBool::new(false),
            app: OnceLock::new(),
            export_cancel: AtomicBool::new(false),
            missing: Mutex::default(),
        }
    }

    /// Write kura.json through a temporary file so a crash can never leave half a library.
    pub fn save(&self, data: &Data) {
        // A shelf that couldn't be read is never written: the window already says nothing can be saved, so
        // closing doesn't ask about it. Only a write that was tried and failed counts as unsaved.
        let blocked = self.read_only || lock(&self.candidates).is_some();
        let res = if blocked {
            Err(tr("It couldn't be read when Kura started. Close Kura and open it again.").to_string())
        } else {
            self.write(data).map_err(|e| {
                trouble::note(Problem::Save, &e);
                e.to_string()
            })
        };
        let before = self.unsaved.swap(res.is_err() && !blocked, Ordering::AcqRel);
        let Some(app) = self.app.get() else { return };
        match res {
            Err(e) => {
                let _ = app.emit("save-failed", e);
            }
            // The page says that the last one failed until it hears this.
            Ok(()) if before => {
                let _ = app.emit("saved", ());
            }
            Ok(()) => {}
        }
    }

    fn write(&self, data: &Data) -> std::io::Result<()> {
        write_shelf(&self.dir, data)
    }
}

/// Writes kura.json through a temporary file, which never stays behind.
fn write_shelf(dir: &Path, data: &Data) -> std::io::Result<()> {
    let tmp = dir.join(format!("kura-{}-{}.tmp", std::process::id(), now_ms() as u64));
    let dest = dir.join("kura.json");
    let done = write_new(&tmp, &serde_json::to_vec(data)?).and_then(|()| patiently(|| fs::rename(&tmp, &dest)));
    if done.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    done
}

#[test]
fn a_failed_shelf_write_leaves_no_temporary_file() {
    let dir = std::env::temp_dir().join(format!("kura-failed-write-{}-{}", std::process::id(), now_ms() as u64));
    // kura.json is a folder here, so the last step, the rename, fails.
    fs::create_dir_all(dir.join("kura.json")).unwrap();
    assert!(write_shelf(&dir, &Data::default()).is_err());
    let left: Vec<_> = fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name()).collect();
    assert_eq!(left, ["kura.json"]);
    let _ = fs::remove_dir_all(&dir);
}

/// An antivirus or a sync program may hold a file for a moment.
fn patiently<T>(f: impl Fn() -> std::io::Result<T>) -> std::io::Result<T> {
    let mut tries = 0;
    loop {
        match f() {
            Err(e) if tries < 8 && e.kind() != std::io::ErrorKind::NotFound => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(40 * tries));
            }
            r => return r,
        }
    }
}

/// The library, and what was wrong with its files. After ShelfLocked they must be left alone.
///
/// Games never leave the shelf's file by themselves, also not with their library. So one without games, next to a
/// spare copy, is a shelf that got lost. Whatever can't be used is moved aside, and nothing is ever written over it.
type Candidates = [Vec<u8>; 2];

/// Never update the spare until we know this is a healthy shelf. Keep both
/// exact inputs, including fields this version might not understand.
#[cfg(test)]
fn read_data(dir: &Path) -> (Data, Option<(Problem, Detail)>) {
    read_start(dir, &mut None)
}

#[derive(Serialize)]
struct ShelfPreview {
    missing: usize,
    games: Vec<(String, bool, u32)>,
}

fn preview(bytes: &[u8]) -> Option<ShelfPreview> {
    let data: Data = serde_json::from_slice(bytes).ok()?;
    let total = data.games.len();
    let games: Vec<_> = data.games.into_iter().filter(|g| !g.path.trim().is_empty()).map(|g| {
        (if g.name.is_empty() { g.path } else { g.name }, g.favorite, g.plays)
    }).collect();
    Some(ShelfPreview { missing: total - games.len(), games })
}

#[tauri::command(async)]
fn shelf_options(core: State<'_, Arc<Core>>) -> Option<[ShelfPreview; 2]> {
    let guard = lock(&core.candidates);
    let [current, spare] = guard.as_ref()?;
    Some([preview(current)?, preview(spare)?])
}

fn write_new(path: &Path, raw: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    fill(fs::File::create_new(path)?, path, |f| f.write_all(raw).and_then(|()| f.sync_all()))
}

/// Fills a file the caller just made. If that fails it goes again: half a file must not stay under its name.
pub fn fill(mut file: fs::File, path: &Path, write: impl FnOnce(&mut fs::File) -> std::io::Result<()>) -> std::io::Result<()> {
    let done = write(&mut file);
    drop(file);
    if done.is_err() {
        let _ = fs::remove_file(path);
    }
    done
}

#[test]
fn a_file_that_cannot_be_filled_goes_again() {
    use std::io::Write;
    let dir = std::env::temp_dir().join(format!("kura-fill-{}-{}", std::process::id(), now_ms()));
    fs::create_dir(&dir).unwrap();
    let path = dir.join("cg12.png");
    let full = |f: &mut fs::File| f.write_all(b"cg1").and_then(|()| Err(std::io::Error::from_raw_os_error(112)));
    assert_eq!(fill(fs::File::create_new(&path).unwrap(), &path, full).unwrap_err().raw_os_error(), Some(112));
    assert!(!path.exists());
}

fn choose(dir: &Path, versions: &Candidates, older: bool) -> std::io::Result<Data> {
    let main = dir.join("kura.json");
    let backup = dir.join("kura.json.bak");
    let unchanged = || -> std::io::Result<()> {
        if fs::read(&main)? != versions[0] || fs::read(&backup)? != versions[1] {
            return Err(std::io::Error::other(tr("a shelf changed while you were choosing||a reason, inside brackets")));
        }
        Ok(())
    };
    unchanged()?;
    let mut chosen: Data = serde_json::from_slice(&versions[older as usize])?;
    chosen.games.retain(|g| !g.path.trim().is_empty());
    if chosen.games.is_empty() { return Err(std::io::Error::other(tr("no usable games||a reason, inside brackets"))); }
    // Preserve the unchosen shelf as well, even after the next startup copy.
    let when = now_ms() as u64;
    write_new(&dir.join(format!("kura-damaged-{when}.json")), &versions[0])?;
    write_new(&dir.join(format!("kura-damaged-copy-{when}.json")), &versions[1])?;
    let tmp = dir.join(format!("kura-choice-{when}.tmp"));
    let done = write_new(&tmp, &serde_json::to_vec(&chosen)?).and_then(|()| unchanged()).and_then(|()| fs::rename(&tmp, main));
    if done.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    done.map(|()| chosen)
}

#[tauri::command(async)]
fn choose_shelf(core: State<'_, Arc<Core>>, older: bool) -> Result<(), String> {
    let mut data = lock(&core.data);
    let mut guard = lock(&core.candidates);
    let versions = guard.as_ref().ok_or("There is no pending shelf choice.")?;
    *data = choose(&core.dir, versions, older).map_err(|e| words::fill("Couldn’t save your choice ({why}). Close Kura and try again.", &[("why", &e)]))?;
    *guard = None;
    Ok(())
}

fn read_start(dir: &Path, choices: &mut Option<Candidates>) -> (Data, Option<(Problem, Detail)>) {
    use std::io::ErrorKind::NotFound;
    let (file, bak) = (dir.join("kura.json"), dir.join("kura.json.bak"));
    // None: it's there, but damaged for good. An error: it's missing, or something is in the way for now.
    let read = |p: &Path| match patiently(|| fs::read(p)) {
        Ok(b) => Ok(serde_json::from_slice::<Data>(&b).ok().map(|d| (d, b))),
        // A bad spot on the disk, or a folder with that name. Waiting doesn't help.
        Err(e) if matches!(e.raw_os_error(), Some(23 | 1392)) || p.is_dir() => Ok(None),
        Err(e) => Err(e),
    };
    let aside = |p: &Path, name: &str| match patiently(|| fs::rename(p, dir.join(format!("{name}-{}.json", now_ms() as u64)))) {
        Err(e) if e.kind() != NotFound => Err(e),
        _ => Ok(()),
    };
    let locked = |d: Data, e: std::io::Error| (d, Some((Problem::ShelfLocked, Detail::from(&e))));

    // A folder on a drive or server that is away for now also looks as if there were no files.
    let names = match fs::read_dir(dir).and_then(|all| all.map(|e| Ok(e?.file_name().to_string_lossy().into_owned())).collect::<std::io::Result<Vec<_>>>()) {
        Ok(names) => names,
        Err(e) => return locked(Data::default(), e),
    };
    let listed = |p: &Path| names.iter().any(|n| p.ends_with(n));
    // A missing path gets an empty string from serde. No game can be matched to that on a rescan.
    let has_games = |d: &Data| d.games.iter().any(|g| !g.path.trim().is_empty());
    let (now, there) = match read(&file) {
        Ok(Some((d, b))) if has_games(&d) => {
            if d.games.iter().any(|g| g.path.trim().is_empty()) {
                match read(&bak) {
                    Ok(Some((other, raw))) if has_games(&other) && raw != b => {
                        *choices = Some([b, raw]);
                        return (Data::default(), None);
                    }
                    Err(e) if e.kind() != NotFound || listed(&bak) => return locked(d, e),
                    // With no usable alternative leave the spare untouched.
                    _ => return (d, None),
                }
            }
            // The last good one, kept for the day kura.json is damaged.
            let tmp = dir.join(format!("kura-{}-{}.bak.tmp", std::process::id(), now_ms() as u64));
            let copied = write_new(&tmp, &b).and_then(|()| fs::rename(&tmp, &bak));
            if copied.is_err() {
                let _ = fs::remove_file(&tmp);
            }
            return (d, copied.err().map(|e| (Problem::ShelfCopy, Detail::from(&e))));
        }
        Ok(d) => (d.map(|d| d.0), true),
        Err(e) if e.kind() == NotFound && !listed(&file) => (None, false),
        Err(e) => return locked(read(&bak).ok().flatten().map(|d| d.0).unwrap_or_default(), e),
    };
    let (spare, found) = match read(&bak) {
        Ok(Some((d, _))) if has_games(&d) || (now.is_none() && d.games.is_empty()) => (Some(d), Problem::ShelfBack),
        Ok(None) => match aside(&bak, "kura-damaged-copy") {
            Ok(()) => (None, Problem::ShelfEmpty),
            Err(e) => return locked(now.unwrap_or_default(), e),
        },
        Err(e) if e.kind() != NotFound || listed(&bak) => return locked(now.unwrap_or_default(), e),
        // No copy: a shelf nothing was ever on, or the first start. Unless something was moved aside.
        _ if now.is_some() || !(there || names.iter().any(|n| n.starts_with("kura-damaged-"))) => return (now.unwrap_or_default(), None),
        _ => (None, Problem::ShelfEmpty),
    };
    // One without games is only in the way of a copy that has some. One that wasn't there a moment ago is from a Kura
    // that is open already, and good.
    if there && (now.is_none() || spare.is_some()) {
        if let Err(e) = aside(&file, "kura-damaged") {
            return locked(spare.unwrap_or_default(), e);
        }
    }
    (spare.or(now).unwrap_or_default(), Some((found, Detail::None)))
}

pub fn now_ms() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as f64).unwrap_or(0.0)
}

pub fn time_ms(t: std::io::Result<SystemTime>) -> f64 {
    t.ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as f64).unwrap_or(0.0)
}

pub fn fnv(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Opens a folder, or its parent with the file selected.
pub fn explorer(path: &Path, select: bool) {
    use std::os::windows::process::CommandExt;
    // Explorer opening a file would run it.
    if !select && !path.is_dir() {
        return;
    }
    let p = path.to_string_lossy().replace('/', "\\");
    let windows = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("C:\\Windows"));
    // Quoted by hand: Explorer splits an unquoted path at its commas.
    let arg = if select { format!("/select,\"{p}\"") } else { format!("\"{p}\"") };
    if let Err(e) = trouble::quietly(|| std::process::Command::new(windows.join("explorer.exe")).raw_arg(arg).creation_flags(trouble::ITS_OWN_BOXES).spawn()) {
        trouble::note(Problem::Folder, &e);
    }
}

// ------------------------------------------------------------------ snapshot

#[derive(Serialize)]
struct LibView {
    path: String,
    name: String,
    missing: bool,
}

#[derive(Serialize, Clone)]
struct Snapshot {
    libraries: Vec<serde_json::Value>,
    games: Vec<Game>,
    /// How many games were removed from the shelf.
    hidden: usize,
    settings: serde_json::Value,
    covers_dir: Option<String>,
    scanning: bool,
}

fn snapshot(core: &Core) -> Snapshot {
    let d = lock(&core.data).clone();
    let missing = lock(&core.missing).clone();
    let libs: Vec<LibView> = d
        .libraries
        .iter()
        .map(|l| LibView { path: l.path.clone(), name: l.name.clone(), missing: missing.contains(&l.path) })
        .collect();
    let hidden: HashSet<String> = d.hidden.iter().map(|p| key(p)).collect();
    let games = d
        .games
        .iter()
        .filter(|g| g.present && !hidden.contains(&key(&g.path)) && d.libraries.iter().any(|l| l.path == g.lib))
        .cloned()
        .collect();
    Snapshot {
        libraries: libs.iter().map(|l| serde_json::to_value(l).unwrap()).collect(),
        games,
        hidden: hidden.len(),
        settings: d.settings,
        covers_dir: d.covers_dir,
        scanning: core.scanning.load(Ordering::Relaxed),
    }
}

// ------------------------------------------------------------------ library commands

#[tauri::command(async)]
fn load_state(core: State<'_, Arc<Core>>) -> Snapshot {
    snapshot(&core)
}

fn copy_time(file: &Path) -> Option<f64> {
    use std::io::Read;
    let mut f = fs::File::open(file).ok()?;
    let stamp = time_ms(f.metadata().ok()?.modified());
    let mut raw = Vec::new();
    f.read_to_end(&mut raw).ok()?;
    let data: Data = serde_json::from_slice(&raw).ok()?;
    (stamp > 0.0 && !data.games.is_empty() && data.games.iter().all(|g| !g.path.trim().is_empty())).then_some(stamp)
}

#[tauri::command(async)]
fn last_good_copy(core: State<'_, Arc<Core>>) -> Option<f64> {
    copy_time(&core.dir.join("kura.json.bak"))
}

#[test]
fn only_date_a_readable_spare() {
    let dir = std::env::temp_dir().join(format!("kura-copy-time-{}-{}", std::process::id(), now_ms()));
    fs::create_dir(&dir).unwrap();
    for (i, text) in ["{", "{}", r#"{"games":[{},{"path":"one"}]}"#, r#"{"games":[{"path":"one"}]}"#].iter().enumerate() {
        let path = dir.join(format!("test-{i}.json"));
        write_new(&path, text.as_bytes()).unwrap();
        assert_eq!(copy_time(&path).is_some(), i == 3);
    }
}

/// What someone has to know about their shelf: "back", "empty" or "locked", and the folder it is in. Says it once.
#[tauri::command]
fn shelf_news(core: State<'_, Arc<Core>>) -> Option<(&'static str, String)> {
    let news = match core.found?.0 {
        Problem::ShelfBack => "back",
        Problem::ShelfEmpty => "empty",
        Problem::ShelfLocked => "locked",
        _ => return None,
    };
    (!core.told.swap(true, Ordering::SeqCst)).then(|| (news, core.dir.display().to_string()))
}

#[tauri::command]
fn rescan(app: AppHandle, core: State<'_, Arc<Core>>) {
    if lock(&core.candidates).is_some() { return; }
    core.scan_again.store(true, Ordering::SeqCst);
    if core.scanning.swap(true, Ordering::SeqCst) {
        return;
    }
    let core = core.inner().clone();
    std::thread::spawn(move || loop {
        while core.scan_again.swap(false, Ordering::SeqCst) {
            // Looking into a game is guarded in there. A crash outside of that is Kura's own.
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| library::scan_all(&core)));
        }
        core.scanning.store(false, Ordering::SeqCst);
        let _ = app.emit("library", snapshot(&core));
        // One asked for in between.
        if !core.scan_again.load(Ordering::SeqCst) || core.scanning.swap(true, Ordering::SeqCst) {
            break;
        }
    });
}

#[tauri::command(async)]
fn add_library(core: State<'_, Arc<Core>>, path: String) -> Snapshot {
    {
        let mut d = lock(&core.data);
        let mut p = path.trim_end_matches(['\\', '/']).to_string();
        // "D:" alone means whatever folder is current on D; the drive itself is "D:\\".
        if p.ends_with(':') {
            p.push('\\');
        }
        if !d.libraries.iter().any(|l| l.path.to_lowercase() == key(&p)) {
            let name = Path::new(&p).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| p.clone());
            d.libraries.push(Library { path: p, name });
            core.save(&d);
        }
    }
    snapshot(&core)
}

#[tauri::command(async)]
fn remove_library(core: State<'_, Arc<Core>>, path: String) -> Snapshot {
    {
        let mut d = lock(&core.data);
        d.libraries.retain(|l| l.path != path);
        core.save(&d);
    }
    snapshot(&core)
}

#[tauri::command(async)]
fn rename_library(core: State<'_, Arc<Core>>, path: String, name: String) -> Snapshot {
    {
        let mut d = lock(&core.data);
        if let Some(l) = d.libraries.iter_mut().find(|l| l.path == path) {
            l.name = name;
        }
        core.save(&d);
    }
    snapshot(&core)
}

#[tauri::command(async)]
fn set_covers_dir(core: State<'_, Arc<Core>>, path: Option<String>) {
    let mut d = lock(&core.data);
    d.covers_dir = path;
    core.save(&d);
}

/// The page has drained its pending commands. Take the same lock as the scan
/// and retry a failed save before allowing the window to disappear.
#[tauri::command(async)]
fn finish_saves(core: State<'_, Arc<Core>>) -> Result<(), String> {
    let data = lock(&core.data);
    if core.unsaved.load(Ordering::Acquire) {
        core.save(&data);
    }
    if core.unsaved.load(Ordering::Acquire) { Err("Changes are still unsaved.".into()) } else { Ok(()) }
}

#[tauri::command(async)]
fn save_settings(core: State<'_, Arc<Core>>, settings: serde_json::Value) {
    let mut d = lock(&core.data);
    d.settings = settings;
    core.save(&d);
}

#[tauri::command(async)]
fn patch_game(core: State<'_, Arc<Core>>, path: String, patch: serde_json::Value) -> Option<Game> {
    let mut d = lock(&core.data);
    let g = d.games.iter_mut().find(|g| g.path == path)?;
    if let Some(v) = patch.get("favorite").and_then(|v| v.as_bool()) {
        g.favorite = v;
    }
    if let Some(v) = patch.get("finished").and_then(|v| v.as_bool()) {
        g.finished = v;
    }
    if let Some(v) = patch.get("plays").and_then(|v| v.as_u64()) {
        g.plays = v as u32;
    }
    if let Some(v) = patch.get("exe") {
        g.exe = v.as_str().map(|s| s.to_string());
    }
    let out = g.clone();
    core.save(&d);
    Some(out)
}

#[tauri::command(async)]
fn set_cover(core: State<'_, Arc<Core>>, path: String, src: Option<String>) -> Result<Game, String> {
    cover(&core, path, src)
}

/// A picture someone chose, and its ending. Looked into first: the chooser only goes by the ending.
fn read_cover(src: &str) -> Result<(Vec<u8>, String), String> {
    let src = Path::new(src);
    fs::File::open(src).map_err(no_cover)?;
    let raw = images::read_capped(src, images::MAX_PICTURE).map_err(|e| words::fill("Couldn't copy the cover: {why}", &[("why", &e)]))?;
    guarded(|| images::decode(&raw)).map_err(|_| tr("Kura can't read this picture. The cover stays as it was."))?;
    Ok((raw, src.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_else(|| "png".into())))
}

fn no_cover(e: std::io::Error) -> String {
    trouble::no_copy(&e);
    words::fill("Couldn't copy the cover: {why}", &[("why", &e)])
}

/// Takes away the covers a game had before. One the spare copy of the shelf still names stays, for the day that is needed.
fn forget_covers(dir: &Path, path: &str, now: &str) {
    let spare = match fs::read(dir.join("kura.json.bak")) {
        Ok(b) => String::from_utf8_lossy(&b).into_owned(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(_) => return,
    };
    let own = format!("{:016x}", fnv(path));
    for e in fs::read_dir(dir.join("covers")).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with(&own) && e.path() != Path::new(now) && !spare.contains(&name) {
            let _ = fs::remove_file(e.path());
        }
    }
}

fn cover(core: &Core, path: String, src: Option<String>) -> Result<Game, String> {
    if core.read_only || lock(&core.candidates).is_some() {
        return Err(tr("Nothing can be saved now. Close Kura and open it again.").into()); // it would replace an earlier cover
    }
    // Read from the disk before taking the lock.
    let chosen = src.as_deref().map(read_cover).transpose()?;
    let found = match chosen {
        Some(_) => None,
        None => {
            let dir = lock(&core.data).covers_dir.clone();
            Some((library::covers_index(dir.as_deref()), library::probe(Path::new(&path)).cover))
        }
    };
    let mut d = lock(&core.data);
    let g = d.games.iter_mut().find(|g| g.path == path).ok_or_else(|| tr("That game is no longer on the shelf."))?;
    let mut new = None;
    match chosen {
        Some((raw, ext)) => {
            // A name of its own each time: the cover before stays until the shelf is saved.
            let dest = core.dir.join("covers").join(format!("{:016x}-{}.{ext}", fnv(&path), now_ms() as u64));
            write_new(&dest, &raw).map_err(no_cover)?;
            new = Some(dest.to_string_lossy().into_owned());
            g.cover = new.clone();
            g.cover_user = true;
        }
        None => {
            let (covers, auto) = found.unwrap_or_default();
            g.cover_user = false;
            g.auto_cover = auto;
            g.cover = covers.get(&g.name.to_lowercase()).cloned().or_else(|| g.auto_cover.clone());
        }
    }
    g.cover_v = now_ms() as u64;
    let out = g.clone();
    core.save(&d);
    if let (Some(new), false) = (new, core.unsaved.load(Ordering::Acquire)) {
        forget_covers(&core.dir, &path, &new);
    }
    Ok(out)
}

#[tauri::command(async)]
fn hide_game(core: State<'_, Arc<Core>>, path: String, hidden: bool) -> Snapshot {
    {
        let mut d = lock(&core.data);
        d.hidden.retain(|p| key(p) != key(&path));
        if hidden {
            d.hidden.push(path);
        }
        core.save(&d);
    }
    snapshot(&core)
}

/// Every game that was removed from the shelf comes back.
#[tauri::command(async)]
fn unhide_games(core: State<'_, Arc<Core>>) -> Snapshot {
    unhide_all(&core)
}

fn unhide_all(core: &Core) -> Snapshot {
    {
        let mut d = lock(&core.data);
        d.hidden.clear();
        core.save(&d);
    }
    snapshot(core)
}

#[derive(Serialize)]
struct Played {
    game: Game,
    launched: bool,
    exe: Option<String>,
}

#[tauri::command(async)]
fn play(core: State<'_, Arc<Core>>, path: String) -> Result<Played, String> {
    let dir = PathBuf::from(&path);
    if !dir.is_dir() {
        return Err(moved());
    }
    let chosen = lock(&core.data).games.iter().find(|g| g.path == path).and_then(|g| g.exe.clone());
    let exe = chosen.map(PathBuf::from).filter(|p| p.is_file()).or_else(|| library::find_exe(&dir));
    let launched = match &exe {
        Some(exe) => {
            library::launch(exe)?;
            true
        }
        None => {
            explorer(&dir, false);
            false
        }
    };
    let mut d = lock(&core.data);
    let g = d.games.iter_mut().find(|g| g.path == path).ok_or_else(|| tr("That game is no longer on the shelf."))?;
    // Opening the folder because there was nothing to start isn't a play.
    if launched {
        g.plays += 1;
        g.last_played = now_ms();
    }
    let game = g.clone();
    core.save(&d);
    Ok(Played { game, launched, exe: exe.map(|e| e.to_string_lossy().into_owned()) })
}

#[tauri::command(async)]
fn open_path(path: String, select: bool) -> bool {
    let p = PathBuf::from(&path);
    if !(if select { p.exists() } else { p.is_dir() }) {
        return false;
    }
    explorer(&p, select);
    true
}

#[tauri::command(async)]
fn is_folder(path: String) -> bool {
    Path::new(&path).is_dir()
}

/// Open the game's "CG Set" folder if it has one.
#[tauri::command(async)]
fn open_cg(path: String) -> bool {
    let Ok(rd) = fs::read_dir(&path) else { return false };
    for e in rd.map_while(Result::ok) {
        if e.file_name().to_string_lossy().eq_ignore_ascii_case(images::CG_SET_DIR) && e.path().is_dir() {
            explorer(&e.path(), false);
            return true;
        }
    }
    false
}

/// A folder or exe dropped on Kura.exe or passed on the command line, or "--settings" from the
/// suite's hub. The folder comes back as a full path.
fn wanted(args: &[String], cwd: &Path) -> Option<String> {
    let a = args.get(1)?;
    if a == "--settings" {
        return Some(a.clone());
    }
    let p = cwd.join(a);
    p.exists().then(|| p.to_string_lossy().into_owned())
}

#[tauri::command(async)]
fn initial_arg() -> Option<String> {
    static TAKEN: AtomicBool = AtomicBool::new(false);
    if TAKEN.swap(true, Ordering::SeqCst) {
        return None;
    }
    let args: Vec<String> = std::env::args_os().map(|a| a.to_string_lossy().into_owned()).collect();
    wanted(&args, &std::env::current_dir().unwrap_or_default())
}

// ------------------------------------------------------------------ image commands

#[tauri::command(async)]
fn open_images(app: AppHandle, core: State<'_, Arc<Core>>, path: String, sizes_first: Option<bool>) -> Result<images::SetView, String> {
    let id = core.next_set.fetch_add(1, Ordering::SeqCst);
    let set = Arc::new(guarded(|| images::scan(Path::new(&path), id))?);
    let view = set.view();
    {
        let mut open = lock(&core.images);
        // Another game was asked for meanwhile: that one stays.
        if core.next_set.load(Ordering::SeqCst) != id + 1 {
            return Err("Another game was opened.".into());
        }
        *open = Some(set.clone());
    }
    {
        let mut t = lock(&core.thumbs);
        t.map.clear();
        t.bytes = 0;
    }
    let core = core.inner().clone();
    std::thread::spawn(move || {
        let open = || lock(&core.images).as_ref().is_some_and(|s| s.id == id);
        // Only the captions need the sizes, unless the pictures stand in that order. On a hard disk they must not hold up
        // the pictures on the screen, so those come first, and then two threads are enough.
        let first = sizes_first.unwrap_or(false);
        let mut calm = if first { 2 } else { 0 };
        while calm < 2 && open() {
            std::thread::sleep(std::time::Duration::from_millis(250));
            calm = if core.jobs.quiet() { calm + 1 } else { 0 };
        }
        let sizes = set.read_sizes(if first { 0 } else { 2 }, open);
        if open() {
            let _ = app.emit("image-sizes", serde_json::json!({ "set": id, "sizes": sizes }));
        }
    });
    Ok(view)
}

#[tauri::command]
fn close_images(core: State<'_, Arc<Core>>) {
    *lock(&core.images) = None;
    let mut t = lock(&core.thumbs);
    t.map.clear();
    t.bytes = 0;
}

fn current_set(core: &Core, id: u64) -> Result<Arc<ImageSet>, String> {
    lock(&core.images).clone().filter(|s| s.id == id).ok_or_else(|| tr("That game is no longer open.").to_string())
}

#[tauri::command(async)]
fn save_image(core: State<'_, Arc<Core>>, set: u64, index: usize, dest: String) -> Result<String, String> {
    let s = current_set(&core, set)?;
    let e = s.entries.get(index).ok_or("No such image.")?;
    save_picture(dest, &e.out_ext, &guarded(|| s.read_noted(e))?)
}

fn save_picture(dest: String, ext: &str, data: &[u8]) -> Result<String, String> {
    let mut out = PathBuf::from(dest);
    let result = if out.to_string_lossy().to_lowercase().ends_with(ext) {
        // Beside it first: a full disk must not cost the picture that is there.
        let tmp = out.with_file_name(format!("kura-{}-{}.tmp", std::process::id(), now_ms() as u64));
        write_new(&tmp, data).and_then(|()| patiently(|| fs::rename(&tmp, &out)).inspect_err(|_| {
            let _ = fs::remove_file(&tmp);
        }))
    } else {
        // The save dialog never asked about replacing this other name.
        out = PathBuf::from(format!("{}{}", out.to_string_lossy(), ext));
        write_new(&out, data)
    };
    result.map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            return words::fill("{file} is already there. Choose another name.", &[("file", &out.display())]);
        }
        trouble::no_copy(&e);
        words::fill("Couldn't save: {why}", &[("why", &e)])
    })?;
    Ok(out.to_string_lossy().into_owned())
}

#[tauri::command(async)]
fn reveal_image(core: State<'_, Arc<Core>>, set: u64, index: usize) {
    if let Ok(s) = current_set(&core, set) {
        if let Some(e) = s.entries.get(index) {
            explorer(&e.path, true);
        }
    }
}

#[tauri::command]
fn export_images(
    app: AppHandle,
    core: State<'_, Arc<Core>>,
    set: u64,
    indices: Vec<usize>,
    dir: String,
    skip_small: bool,
    open_after: bool,
) -> Result<(), String> {
    let s = current_set(&core, set)?;
    let core = core.inner().clone();
    core.export_cancel.store(false, Ordering::SeqCst);
    std::thread::spawn(move || {
        let out = PathBuf::from(&dir);
        let total = indices.len();
        let res = guarded(|| images::export(&s, &indices, &out, skip_small, &core.export_cancel, |done| {
            let _ = app.emit("export-progress", serde_json::json!({ "done": done, "total": total }));
        }));
        let cancelled = core.export_cancel.load(Ordering::SeqCst);
        match res {
            Ok((written, failed)) => {
                if open_after && written > 0 {
                    explorer(&out, false);
                }
                let _ = app.emit("export-done", serde_json::json!({ "written": written, "failed": failed, "cancelled": cancelled, "dir": dir }));
            }
            Err(e) => {
                let _ = app.emit("export-done", serde_json::json!({ "error": e, "dir": dir }));
            }
        }
    });
    Ok(())
}

#[tauri::command]
fn cancel_export(core: State<'_, Arc<Core>>) {
    core.export_cancel.store(true, Ordering::SeqCst);
}

// ------------------------------------------------------------------ kura:// protocol

fn respond(responder: tauri::UriSchemeResponder, status: u16, mime: &str, body: Vec<u8>) {
    let r = http::Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", if status == 200 { "max-age=31536000, immutable" } else { "no-store" })
        .body(body)
        .unwrap();
    responder.respond(r);
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() && s.is_char_boundary(i + 1) && s.is_char_boundary(i + 3) {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn query(q: Option<&str>, key: &str) -> Option<String> {
    q?.split('&').find_map(|kv| {
        let (k, v) = kv.split_once('=')?;
        (k == key).then(|| percent_decode(v))
    })
}

fn serve(core: &Core, path: &str, q: Option<&str>) -> Result<(&'static str, Vec<u8>), String> {
    let parts: Vec<&str> = path.trim_matches('/').split('/').collect();
    match parts.as_slice() {
        ["cover"] => {
            let p = query(q, "p").ok_or("no path")?;
            let version = lock(&core.data).games.iter().find(|g| g.cover.as_deref() == Some(p.as_str())).map(|g| g.cover_v);
            Ok(("image/jpeg", library::cover_bytes(&core.dir, Path::new(&p), version.ok_or("unknown cover")?)?))
        }
        ["full", set, idx] => {
            let s = current_set(core, set.parse().map_err(|_| "bad set")?)?;
            let e = s.entries.get(idx.parse::<usize>().map_err(|_| "bad index")?).ok_or("no such image")?;
            let b = s.read_noted(e)?;
            Ok((images::mime(&b), b))
        }
        ["thumb", set, idx] => {
            let id: u64 = set.parse().map_err(|_| "bad set")?;
            let i: u32 = idx.parse().map_err(|_| "bad index")?;
            let size: u32 = query(q, "s").and_then(|s| s.parse().ok()).unwrap_or(256).clamp(64, 1024);
            if let Some(hit) = lock(&core.thumbs).map.get(&(id, i, size)) {
                return Ok((images::mime(hit), hit.as_ref().clone()));
            }
            let s = current_set(core, id)?;
            let e = s.entries.get(i as usize).ok_or("no such image")?;
            let bytes = Arc::new(images::thumb(&s, e, size)?);
            let mut t = lock(&core.thumbs);
            if t.bytes > 256 << 20 {
                t.map.clear();
                t.bytes = 0;
            }
            t.bytes += bytes.len();
            t.map.insert((id, i, size), bytes.clone());
            Ok((images::mime(&bytes), bytes.as_ref().clone()))
        }
        _ => Err("not found".into()),
    }
}

// ------------------------------------------------------------------ setup commands

#[derive(Serialize)]
struct SetupInfo {
    mode: setup::Mode,
    version: &'static str,
    existing: bool,
    desktop: bool,
    theme: Option<String>,
    dir: String,
}

#[tauri::command]
fn setup_info(mode: State<setup::Mode>) -> SetupInfo {
    let existing = setup::existing();
    let data = fs::read(data_dir().join("kura.json")).ok().and_then(|b| serde_json::from_slice::<Data>(&b).ok()).unwrap_or_default();
    let theme = data.settings.get("theme").and_then(|t| t.as_str()).map(String::from);
    SetupInfo { mode: *mode, version: env!("CARGO_PKG_VERSION"), existing, desktop: !existing || setup::has_desktop_link(), theme, dir: setup::dir().display().to_string() }
}

/// `tick`: a desktop shortcut when installing, forgetting the shelf when removing.
/// Says what had to stay, or nothing.
#[tauri::command(async)]
fn setup_run(mode: State<setup::Mode>, tick: bool) -> Result<String, String> {
    match *mode {
        setup::Mode::Install => setup::install(tick).map(|()| String::new()),
        setup::Mode::Uninstall => setup::uninstall(tick),
        _ => Err("This copy isn't a setup.".into()),
    }
}

#[tauri::command]
fn setup_launch(app: AppHandle) -> Result<(), String> {
    setup::launch()?;
    app.exit(0);
    Ok(())
}

/// The page shows the window once it has painted; this is the fallback. The window is placed and
/// shown on the main thread, like the page's own call: never from this timer's thread.
fn show_soon(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(2500));
        let main = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(w) = main.get_webview_window("main") {
                if main.try_state::<Arc<Core>>().is_some() {
                    placement::show(&w);
                } else {
                    let _ = w.show();
                }
            }
        });
    });
}

fn setup_window(mode: setup::Mode) {
    tauri::Builder::default()
        .manage(mode)
        .invoke_handler(tauri::generate_handler![setup_info, setup_run, setup_launch])
        .setup(move |app| {
            let profile = setup::SetupProfile::create()?;
            let path = profile.path.clone();
            app.manage(profile);
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("setup.html".into()))
                .title(if mode == setup::Mode::Uninstall { tr("Uninstall Kura") } else { tr("Kura Setup") })
                .initialization_script(words::script())
                .inner_size(860.0, 540.0)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .shadow(true)
                .center()
                .visible(false)
                .background_color(Color(18, 14, 18, 255))
                .data_directory(path)
                .build()?;
            if let Ok(hwnd) = window.hwnd() {
                trouble::opens_no_menu(hwnd.0);
            }
            show_soon(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Kura's setup couldn't start")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(profile) = app.try_state::<setup::SetupProfile>() {
                    profile.finish();
                }
                setup::sweep();
            }
        });
}

/// The Tauri plugin handles normal relaunches. A lower integrity process may be
/// denied access to its mutex and must still stop before opening either shelf.
fn writer_gate(name: &str) -> Option<std::os::windows::io::OwnedHandle> {
    use std::os::windows::io::{FromRawHandle, OwnedHandle};
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
    use windows_sys::Win32::System::Threading::CreateMutexW;
    let wide: Vec<u16> = name.encode_utf16().chain([0]).collect();
    let handle = unsafe { CreateMutexW(std::ptr::null(), 0, wide.as_ptr()) };
    if handle.is_null() {
        return None;
    }
    let exists = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
    let owned = unsafe { OwnedHandle::from_raw_handle(handle) };
    (!exists).then_some(owned)
}

/// The Kura before this one may still be closing, so this waits a moment for its gate.
fn writer_gate_soon(name: &str) -> Option<std::os::windows::io::OwnedHandle> {
    for _ in 0..50 {
        if let Some(gate) = writer_gate(name) {
            return Some(gate);
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    None
}

/// The last start that reached this Kura, and when. One that came after Kura was asked to close
/// would go with it, so Kura opens again for it once it has closed. An older one is forgotten: it
/// got its window.
static AGAIN: Mutex<Option<(u32, Vec<String>, String)>> = Mutex::new(None);

/// When Windows was last asked to close the window, or 0. Taken as the message arrives
/// (`trouble::at_sign_out`): when Kura is busy, Windows hands it a later start before that message.
pub static ASKED_TO_CLOSE: AtomicU32 = AtomicU32::new(0);

/// Whether the start came after the close was asked for. The clock starts over every 49 days.
fn came_after(start: u32, close: u32) -> bool {
    start.wrapping_sub(close) as i32 >= 0
}

/// Asked to close: forgets a start from before that.
fn closing() {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetMessageTime;
    // Kura's own X doesn't go through Windows' message, so it leaves no time there.
    let asked = match ASKED_TO_CLOSE.swap(0, Ordering::SeqCst) {
        0 => unsafe { GetMessageTime() as u32 },
        at => at,
    };
    lock(&AGAIN).take_if(|(start, ..)| !came_after(*start, asked));
}

#[test]
fn a_start_before_the_close_stays_closed() {
    assert!(came_after(101, 100) && came_after(100, 100) && came_after(3, u32::MAX));
    assert!(!came_after(100, 101) && !came_after(u32::MAX, 3));
}

/// Takes in what is already on its way, then lets go of "Kura is running": a later start opens its
/// own Kura, which waits for this one to be gone. Not while one is just looking whether Kura runs.
fn stop_taking_starts(app: &AppHandle) {
    let _turn = turn::Turn::take(&app.config().identifier);
    turn::take_in();
    tauri_plugin_single_instance::destroy(app);
}

fn open_again() {
    use windows_sys::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow;
    let Some((_, args, cwd)) = lock(&AGAIN).take() else { return };
    let Ok(exe) = std::env::current_exe() else { return };
    let mut new = std::process::Command::new(exe);
    new.args(args.into_iter().skip(1));
    if Path::new(&cwd).is_dir() {
        new.current_dir(cwd);
    }
    if let Ok(child) = new.spawn() {
        unsafe { AllowSetForegroundWindow(child.id()) };
    }
}

#[test]
fn a_start_waits_for_the_kura_that_is_closing() {
    let name = format!(r"Local\Kura-closing-{}", std::process::id());
    let old = writer_gate(&name).unwrap();
    let wait = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(400));
        drop(old);
    });
    assert!(writer_gate_soon(&name).is_some());
    wait.join().unwrap();
}

#[test]
fn only_one_shelf_writer() {
    let name = format!(r"Local\Kura-review-{}", std::process::id());
    let first = writer_gate(&name).unwrap();
    assert!(writer_gate(&name).is_none());
    drop(first);
    assert!(writer_gate(&name).is_some());
}

const SHELF_WRITER: &str = r"Local\dev.seikatsu.kura.shelf-writer";

/// Kura, its setup and its uninstaller work with files, shortcuts and settings that any program of this person can change,
/// so none of them goes on with "Run as administrator". Says whether to show a message, and the exit code. The silent
/// setup has no window: it only fails, and has changed nothing.
fn refusal(mode: setup::Mode, raised: bool) -> Option<(bool, i32)> {
    raised.then_some(if mode == setup::Mode::Silent { (false, 1) } else { (true, 0) })
}

#[test]
fn nothing_of_kura_runs_as_administrator() {
    use setup::Mode::*;
    for mode in [App, Install, Silent, Uninstall] {
        assert_eq!(refusal(mode, false), None);
        assert_eq!(refusal(mode, true), Some(if mode == Silent { (false, 1) } else { (true, 0) }));
    }
}

fn main() {
    // The setup stays with this. Kura itself looks into its settings as soon as it has them.
    words::speak(None);
    let args: Vec<String> = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned()).collect();
    let mode = setup::mode(&args, &std::env::current_exe().unwrap_or_default());
    if mode != setup::Mode::App {
        setup::only_windows_dlls();
    }
    // Before anything is written or started, and before the open Kura is looked for.
    if let Some((say, code)) = refusal(mode, trouble::raised()) {
        if say {
            webview2::normal_start();
        }
        std::process::exit(code);
    }
    if mode == setup::Mode::App {
        trouble::before_window();
    }
    if !webview2::ensure("Kura", mode == setup::Mode::Silent) {
        std::process::exit(1);
    }
    match mode {
        setup::Mode::App => {}
        setup::Mode::Silent => std::process::exit(setup::install(setup::has_desktop_link()).is_err() as i32),
        _ => return setup_window(mode),
    }
    let context = tauri::generate_context!();
    // Until this copy has handed over or is the running one (turn.rs).
    let turn = test_data().is_none().then(|| turn::Turn::take(&context.config().identifier));
    let mut builder = tauri::Builder::default();
    if test_data().is_none() {
        // Must come first: a second start brings the open window forward instead.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let now = unsafe { windows_sys::Win32::System::SystemInformation::GetTickCount() };
            *lock(&AGAIN) = Some((now, argv.clone(), cwd.clone()));
            if let Some(w) = app.get_webview_window("main") {
                // Also a window that is still hidden: the person asked for Kura, so it shows now.
                placement::show(&w);
                placement::unhide(&w);
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            if let Some(arg) = wanted(&argv, Path::new(&cwd)) {
                let _ = app.emit("open-arg", arg);
            }
        }));
        // Full screen belongs to a picture. Save the normal rectangle on an ordinary close.
        builder = builder.on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { .. } => {
                closing();
                placement::remember(window.app_handle(), true);
            }
            tauri::WindowEvent::Focused(false) => placement::remember(window.app_handle(), false),
            _ => {}
        });
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .setup({
            move |app| {
                drop(turn);
                if test_data().is_none() {
                    let Some(gate) = writer_gate_soon(SHELF_WRITER) else {
                        std::process::exit(0);
                    };
                    app.manage(gate);
                }
                trouble::start();
                trouble::no_boxes();
                let core = Arc::new(Core::load());
                words::speak(Lang::chosen(&lock(&core.data).settings));
                app.manage(core.clone());
                if let Some((problem, detail)) = core.found {
                    trouble::note(problem, detail);
                }
                let _ = core.app.set(app.handle().clone());
                // The theme's own ground, seen for a moment while the window grows.
                let ground = lock(&core.data).settings.get("ground").and_then(|g| g.as_str()).and_then(|g| g.parse::<Color>().ok());
                let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                    .title("Kura")
                    .initialization_script(words::script())
                    .inner_size(1280.0, 820.0)
                    .min_inner_size(760.0, 480.0)
                    .decorations(false)
                    .shadow(true)
                    .center()
                    .visible(false)
                    .background_color(ground.unwrap_or(Color(18, 14, 18, 255)));
                if let Some(d) = test_data() {
                    window = window.data_directory(d.join("webview"));
                }
                let window = window.build()?;
                if let Ok(hwnd) = window.hwnd() {
                    trouble::at_sign_out(hwnd.0);
                    trouble::opens_no_menu(hwnd.0);
                }
                show_soon(app.handle());
                Ok(())
            }
        })
        .register_asynchronous_uri_scheme_protocol("kura", move |ctx, request, responder| {
            let core = ctx.app_handle().state::<Arc<Core>>().inner().clone();
            let path = request.uri().path().to_string();
            let q = request.uri().query().map(|s| s.to_string());
            let jobs = core.jobs.clone();
            jobs.push(Box::new(move |run| {
                if !run {
                    return respond(responder, 503, "text/plain", b"busy".to_vec());
                }
                match guarded(|| serve(&core, &path, q.as_deref())) {
                    Ok((mime, body)) => respond(responder, 200, mime, body),
                    Err(e) => respond(responder, 404, "text/plain", e.into_bytes()),
                }
            }));
        })
        .invoke_handler(tauri::generate_handler![
            load_state,
            rescan,
            add_library,
            remove_library,
            rename_library,
            set_covers_dir,
            save_settings,
            finish_saves,
            patch_game,
            set_cover,
            hide_game,
            unhide_games,
            play,
            open_path,
            open_cg,
            is_folder,
            initial_arg,
            open_images,
            close_images,
            save_image,
            reveal_image,
            export_images,
            cancel_export,
            shelf_news,
            placement::reveal,
            shelf_options,
            last_good_copy,
            choose_shelf,
            trouble::problem_log,
            trouble::clear_problems,
            trouble::record_problems,
            trouble::ended_badly,
            trouble::page_problem,
            words::words
        ])
        .build(context)
        .expect("Kura couldn't start")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                // At a shutdown Windows tells the window library, which ends the process right after this. After an
                // ordinary close the window is gone, and its place is kept already.
                placement::remember(app, true);
                if test_data().is_none() {
                    stop_taking_starts(app);
                }
                problems::finish();
                open_again();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A shelf in a folder of its own, with one made-up game on it. The game's path comes last.
    fn shelf(name: &str) -> (PathBuf, Core, String) {
        let dir = std::env::temp_dir().join(format!("kura-{name}-{}-{}", std::process::id(), now_ms()));
        let (lib, game) = (dir.join("Games"), dir.join("Games").join("Paper Lily"));
        fs::create_dir_all(&game).unwrap();
        let core = Core::at(dir.join("data"));
        let (lib, path) = (lib.to_string_lossy().into_owned(), game.to_string_lossy().into_owned());
        {
            let mut d = lock(&core.data);
            d.libraries.push(Library { path: lib.clone(), name: "Games".into() });
            d.games.push(Game { path: path.clone(), name: "Paper Lily".into(), lib, present: true, ..Default::default() });
        }
        (dir, core, path)
    }

    /// A small picture in one color.
    fn picture(at: &Path, color: u8) -> Option<String> {
        let mut png = std::io::Cursor::new(Vec::new());
        image::RgbImage::from_pixel(8, 6, image::Rgb([color; 3])).write_to(&mut png, image::ImageFormat::Png).unwrap();
        fs::write(at, png.into_inner()).unwrap();
        Some(at.to_string_lossy().into_owned())
    }

    #[test]
    fn a_picture_that_cannot_be_read_leaves_the_cover_alone() {
        let (dir, core, path) = shelf("bad-cover");
        let good = picture(&dir.join("good.png"), 9);
        let kept = cover(&core, path.clone(), good.clone()).unwrap().cover.unwrap();
        fs::write(dir.join("bad.png"), "x").unwrap();
        assert!(cover(&core, path, Some(dir.join("bad.png").to_string_lossy().into_owned())).is_err());
        assert_eq!(fs::read(&kept).unwrap(), fs::read(good.unwrap()).unwrap());
        assert_eq!(lock(&core.data).games[0].cover.as_ref(), Some(&kept));
    }

    #[test]
    fn a_cover_can_follow_a_write_protected_one() {
        let (dir, core, path) = shelf("protected-cover");
        let first = picture(&dir.join("first.png"), 1).unwrap();
        let mut marks = fs::metadata(&first).unwrap().permissions();
        marks.set_readonly(true);
        fs::set_permissions(&first, marks).unwrap();
        cover(&core, path.clone(), Some(first)).unwrap();
        let second = picture(&dir.join("second.png"), 2);
        let now = cover(&core, path, second.clone()).unwrap().cover.unwrap();
        assert_eq!(fs::read(now).unwrap(), fs::read(second.unwrap()).unwrap());
    }

    #[test]
    fn an_earlier_cover_goes_once_nothing_needs_it() {
        let (dir, core, path) = shelf("earlier-cover");
        let set = |color: u8| cover(&core, path.clone(), picture(&dir.join("new.png"), color)).unwrap().cover.unwrap();
        let there = |file: &str| Path::new(file).exists();
        let (one, two) = (set(1), set(2));
        assert!(one != two && !there(&one) && there(&two));
        // The spare copy of the shelf has the second one: going back to it must find the picture.
        fs::copy(dir.join("data/kura.json"), dir.join("data/kura.json.bak")).unwrap();
        let (three, four) = (set(3), set(4));
        assert!(there(&two) && !there(&three) && there(&four));
        // Not saved: the shelf on the disk still has the fourth.
        fs::remove_file(dir.join("data/kura.json")).unwrap();
        fs::create_dir(dir.join("data/kura.json")).unwrap();
        let five = set(5);
        assert!(there(&four) && there(&five));
    }

    #[test]
    fn removed_games_come_back_with_what_was_known() {
        let (_, core, path) = shelf("removed");
        {
            let mut d = lock(&core.data);
            d.games[0].plays = 7;
            d.hidden.push(path.to_uppercase());
        }
        let now = snapshot(&core);
        assert_eq!((now.games.len(), now.hidden), (0, 1));
        let back = unhide_all(&core);
        assert_eq!((back.games.len(), back.games[0].plays, back.hidden), (1, 7, 0));
        assert!(serde_json::from_slice::<Data>(&fs::read(core.dir.join("kura.json")).unwrap()).unwrap().hidden.is_empty());
    }

    #[test]
    fn adding_an_extension_cannot_replace_a_different_file() {
        let dir = std::env::temp_dir().join(format!("kura-picture-{}-{}", std::process::id(), now_ms()));
        fs::create_dir(&dir).unwrap();
        let path = |name: &str| dir.join(name).to_string_lossy().into_owned();
        let original = b"watercolour";
        fs::write(path("Dawn.jpg.png"), original).unwrap();
        let saved = save_picture(path("Dawn.jpg"), ".png", b"copy");
        assert_eq!(fs::read(path("Dawn.jpg.png")).unwrap(), original);
        assert!(saved.is_err());
        assert_eq!(save_picture(path("New"), ".png", b"copy").unwrap(), path("New.png"));
        assert_eq!(save_picture(path("Sky.PNG"), ".png", b"copy").unwrap(), path("Sky.PNG"));
    }

    /// The old picture has a second name here. Written into, it would change under both.
    #[test]
    fn saving_over_a_picture_never_writes_into_it() {
        let dir = std::env::temp_dir().join(format!("kura-over-{}-{}", std::process::id(), now_ms()));
        fs::create_dir(&dir).unwrap();
        let (file, second) = (dir.join("Dawn.png"), dir.join("second name.png"));
        fs::write(&file, b"old").unwrap();
        fs::hard_link(&file, &second).unwrap();
        save_picture(file.to_string_lossy().into_owned(), ".png", b"new").unwrap();
        assert_eq!((fs::read(&file).unwrap(), fs::read(&second).unwrap()), (b"new".to_vec(), b"old".to_vec()));
        // A folder has the name: said, and nothing is left behind.
        fs::create_dir(dir.join("taken.png")).unwrap();
        assert!(save_picture(dir.join("taken.png").to_string_lossy().into_owned(), ".png", b"new").is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 3);
    }

    #[test]
    fn mixed_shelves_keep_both_versions() {
        let current = br#"{"games":[{"path":"new","name":"Latest","favorite":true},{},{"path":" "}]}"#;
        let spare = br#"{"games":[{"path":"old","plays":9},{"path":"other"}]}"#;
        for older in [true, false] {
            let dir = std::env::temp_dir().join(format!("kura-choice-{}-{older}-{}", std::process::id(), now_ms()));
            fs::create_dir(&dir).unwrap();
            let (file, bak) = (dir.join("kura.json"), dir.join("kura.json.bak"));
            write_new(&file, current).unwrap();
            write_new(&bak, spare).unwrap();
            let mut pending = None;
            assert!(read_start(&dir, &mut pending).0.games.is_empty());
            let versions = pending.unwrap();
            assert_eq!(preview(&versions[0]).unwrap().missing, 2);
            assert_eq!(fs::read(&file).unwrap(), current);
            assert_eq!(fs::read(&bak).unwrap(), spare);
            let changed = [versions[0].clone(), Vec::new()];
            assert!(choose(&dir, &changed, older).is_err());
            let data = choose(&dir, &versions, older).unwrap();
            assert_eq!(data.games.len(), if older { 2 } else { 1 });
            assert_eq!(data.games[0].favorite, !older);
            assert_eq!(data.games[0].plays, if older { 9 } else { 0 });
            assert_eq!(fs::read(&bak).unwrap(), spare);
            for raw in versions {
                assert!(fs::read_dir(&dir).unwrap().flatten().any(|p| p.file_name().to_string_lossy().starts_with("kura-damaged-") && fs::read(p.path()).unwrap() == raw));
            }
        }
    }

    #[test]
    fn blank_records_cannot_replace_the_last_good_copy() {
        let dir = std::env::temp_dir().join(format!("kura-blank-{}-{}", std::process::id(), now_ms()));
        fs::create_dir(&dir).unwrap();
        let good = r#"{"games":[{"path":"D:\\Paper Lily","plays":12,"favorite":true}]}"#;
        let bad = r#"{"games":[{}]}"#;
        fs::write(dir.join("kura.json"), bad).unwrap();
        fs::write(dir.join("kura.json.bak"), good).unwrap();
        let (data, news) = read_data(&dir);
        assert_eq!(fs::read_to_string(dir.join("kura.json.bak")).unwrap(), good);
        assert!(matches!(news, Some((Problem::ShelfBack, _))));
        assert!(data.games[0].favorite && data.games[0].plays == 12);
        assert!(fs::read_dir(dir).unwrap().flatten().any(|e| fs::read_to_string(e.path()).unwrap() == bad));
    }

    /// What is on the shelf and what the problem log hears, however the files were found.
    #[test]
    fn a_damaged_shelf_is_noticed() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = std::env::temp_dir().join(format!("kura-shelf-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let good = |name: &str| format!(r#"{{"games":[{{"path":"D:\\\\{name}","name":"{name}","plays":3}}]}}"#);
        let name = |(d, found): (Data, Option<(Problem, Detail)>)| (d.games.first().map(|g| g.name.clone()).unwrap_or_default(), found);
        let put = |file: &str, text: &str| fs::write(dir.join(file), text).unwrap();
        let all = || fs::read_dir(&dir).unwrap().flatten().map(|e| e.path());
        let kept = |text: &str| all().any(|p| p.to_string_lossy().contains("kura-damaged-") && fs::read_to_string(p).is_ok_and(|t| t == text));
        let hold = |file: &str| fs::OpenOptions::new().read(true).share_mode(0).open(dir.join(file)).unwrap();
        // Every case starts in a folder with nothing in it but these.
        let fresh = |file: Option<&str>, bak: Option<&str>| {
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            for (name, text) in [("kura.json", file), ("kura.json.bak", bak)] {
                if let Some(text) = text {
                    put(name, text);
                }
            }
        };
        let (golem, older) = (good("Paper Golem"), good("Older"));
        let (back, empty, held) = (Some((Problem::ShelfBack, Detail::None)), Some((Problem::ShelfEmpty, Detail::None)), Some((Problem::ShelfLocked, Detail::System(32))));
        let look = || name(read_data(&dir));

        // The folder is away, so the shelf may be fine.
        assert!(matches!(look(), (n, Some((Problem::ShelfLocked, Detail::System(_)))) if n.is_empty()));
        // The first start, a shelf nothing was put on yet, and one as it should be: nothing to say.
        fresh(None, None);
        assert_eq!(look(), (String::new(), None));
        fresh(Some("{}"), None);
        assert_eq!(look(), (String::new(), None));
        fresh(Some(&golem), Some(&older));
        assert_eq!(look(), ("Paper Golem".into(), None));
        assert_eq!(fs::read_to_string(dir.join("kura.json.bak")).unwrap(), golem);
        assert_eq!(all().count(), 2);
        // The copy can't be written: a folder is in its way. The shelf is fine all the same.
        fs::remove_file(dir.join("kura.json.bak")).unwrap();
        fs::create_dir(dir.join("kura.json.bak")).unwrap();
        assert!(matches!(look(), (n, Some((Problem::ShelfCopy, _))) if n == "Paper Golem"));

        // Damaged, cut to nothing, without any games, or gone: the copy, and again until something is saved.
        for bad in [Some("{ Paper Golem"), Some(""), Some(r#"{"libraries":[]}"#), None] {
            fresh(bad, Some(&older));
            assert_eq!(look(), ("Older".into(), back), "{bad:?}");
            assert!(bad.is_none_or(&kept), "{bad:?}");
            assert_eq!(look(), ("Older".into(), back), "{bad:?}");
            assert_eq!(fs::read_to_string(dir.join("kura.json.bak")).unwrap(), older);
        }
        // The copy is no good either: empty, also until something is saved. What is left of both is kept for good.
        for (bad, copy) in [(Some("x"), Some("left")), (None, Some("left")), (Some("x"), None)] {
            fresh(bad, copy);
            assert_eq!((look(), look()), ((String::new(), empty), (String::new(), empty)), "{bad:?} {copy:?}");
            put("kura.json", &golem);
            assert_eq!((look(), look()), (("Paper Golem".into(), None), ("Paper Golem".into(), None)));
            assert!(bad.is_none_or(&kept) && copy.is_none_or(&kept), "{bad:?} {copy:?}");
        }
        // A folder has the file's name. It will tomorrow too, so it goes aside.
        fresh(None, Some(&older));
        fs::create_dir(dir.join("kura.json")).unwrap();
        assert_eq!(look(), ("Older".into(), back));
        assert!(!dir.join("kura.json").exists());

        // Another program holds one of them. Nothing is moved or written, and once it lets go all is well.
        fresh(Some(&golem), Some(&older));
        let h = hold("kura.json");
        assert_eq!(look(), ("Older".into(), held));
        drop(h);
        assert_eq!((look(), all().count()), (("Paper Golem".into(), None), 2));
        for bad in [Some("x"), Some("{}"), None] {
            fresh(bad, Some(&older));
            let h = hold("kura.json.bak");
            assert_eq!(look(), (String::new(), held), "{bad:?}");
            drop(h);
            assert!(!all().any(|p| p.to_string_lossy().contains("damaged")));
            assert_eq!(look(), ("Older".into(), back), "{bad:?}");
        }
        fs::remove_dir_all(&dir).unwrap();
    }
}
