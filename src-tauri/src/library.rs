// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// The shelf: libraries are folders whose subfolders are games.

use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU32, Ordering},
};

use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::{fnv, guarded, images, key, lock, time_ms, trouble, words::fill, Core};

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Library {
    pub path: String,
    pub name: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Game {
    pub path: String,
    pub name: String,
    pub lib: String,
    pub engine: String,
    /// An executable the user chose; otherwise one is found at play time.
    pub exe: Option<String>,
    pub cover: Option<String>,
    pub auto_cover: Option<String>,
    pub cover_v: u64,
    pub cover_user: bool,
    pub plays: u32,
    pub last_played: f64,
    pub added: f64,
    /// The folder's modified time when it was last probed.
    pub modified: f64,
    pub favorite: bool,
    pub finished: bool,
    pub present: bool,
    /// Which version of probe() last looked at this game; older ones are looked at again.
    pub probe_v: u32,
}

/// Raise when probe() learns something new, so every game on the shelf is looked at again once.
const PROBE_VERSION: u32 = 2;

const IMAGE_EXTS: [&str; 6] = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];

fn ext_of(p: &Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// Covers kept in one folder, named after the game's folder (how the old launcher stored them).
pub fn covers_index(dir: Option<&str>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some(dir) = dir else { return map };
    let Ok(rd) = fs::read_dir(dir) else { return map };
    for e in rd.flatten() {
        let p = e.path();
        if IMAGE_EXTS.contains(&ext_of(&p).as_str()) {
            if let Some(stem) = p.file_stem() {
                map.insert(stem.to_string_lossy().to_lowercase(), p.to_string_lossy().into_owned());
            }
        }
    }
    map
}

struct Listing {
    files: Vec<(String, PathBuf, u64)>,
    dirs: Vec<(String, PathBuf)>,
}

fn list(dir: &Path) -> Listing {
    let mut l = Listing { files: Vec::new(), dirs: Vec::new() };
    if let Ok(rd) = fs::read_dir(dir) {
        for e in rd.map_while(Result::ok) {
            let name = e.file_name().to_string_lossy().to_lowercase();
            // Windows leaves these in any folder.
            if name == "desktop.ini" || name == "thumbs.db" {
                continue;
            }
            match e.file_type() {
                Ok(t) if t.is_dir() => l.dirs.push((name, e.path())),
                Ok(_) => l.files.push((name, e.path(), e.metadata().map(|m| m.len()).unwrap_or(0))),
                Err(_) => {}
            }
        }
    }
    l
}

/// Some downloads unpack to a folder holding only one more folder. Step into it.
fn effective_root(dir: &Path) -> (PathBuf, Listing) {
    let l = list(dir);
    if l.files.is_empty() && l.dirs.len() == 1 {
        let inner = l.dirs[0].1.clone();
        let il = list(&inner);
        return (inner, il);
    }
    (dir.to_path_buf(), l)
}

pub struct Probe {
    pub engine: String,
    pub cover: Option<String>,
}

/// A WOLF RPG game keeps its archives (or, unpacked, its BasicData folder) in Data.
fn is_wolf_data(root: &Path) -> bool {
    let data = root.join("Data");
    if data.join("BasicData").is_dir() || data.join("BasicData.wolf").is_file() {
        return true;
    }
    fs::read_dir(&data)
        .map(|rd| rd.flatten().any(|e| e.file_name().to_string_lossy().to_lowercase().ends_with(".wolf")))
        .unwrap_or(false)
}

pub fn probe(dir: &Path) -> Probe {
    let (root, l) = effective_root(dir);
    let has_file = |n: &str| l.files.iter().any(|f| f.0 == n);
    let has_dir = |n: &str| l.dirs.iter().any(|d| d.0 == n);
    let file_ext = |x: &str| l.files.iter().any(|f| f.0.ends_with(x));

    let www = root.join("www");
    let base = if has_dir("www") && (www.join("js").is_dir() || www.join("img").is_dir()) { www } else { root.clone() };
    let js = base.join("js");

    let engine = if js.join("rmmz_core.js").is_file() {
        "RPG Maker MZ"
    } else if js.join("rpg_core.js").is_file() {
        "RPG Maker MV"
    } else if file_ext(".rgss3a") {
        "RPG Maker VX Ace"
    } else if file_ext(".rgss2a") {
        "RPG Maker VX"
    } else if file_ext(".rgssad") {
        "RPG Maker XP"
    } else if has_dir("renpy") {
        "Ren'Py"
    } else if has_file("unityplayer.dll") || l.dirs.iter().any(|d| d.0.ends_with("_data")) {
        "Unity"
    } else if file_ext(".xp3") {
        "Kirikiri"
    } else if file_ext(".wolf") || has_file("gamepro.exe") || is_wolf_data(&root) {
        "Wolf RPG"
    } else if has_file("nw.dll") || has_file("package.nw") {
        "NW.js"
    } else if file_ext(".swf") {
        "Flash"
    } else {
        ""
    };

    // A picture the game ships that makes a fair cover.
    let mut cover = None;
    for stem in ["cover", "folder", "thumb", "thumbnail", "poster", "title", "main"] {
        if let Some(f) = l.files.iter().find(|f| IMAGE_EXTS.iter().any(|x| f.0 == format!("{stem}.{x}"))) {
            cover = Some(f.1.to_string_lossy().into_owned());
            break;
        }
    }
    if cover.is_none() && engine.starts_with("RPG Maker M") {
        let mut titles: Vec<PathBuf> = fs::read_dir(base.join("img").join("titles1"))
            .map(|rd| rd.flatten().map(|e| e.path()).collect())
            .unwrap_or_default();
        titles.retain(|p| {
            let n = p.to_string_lossy().to_lowercase();
            n.ends_with(".png") || n.ends_with(".rpgmvp") || n.ends_with(".png_")
        });
        titles.sort();
        cover = titles.first().map(|p| p.to_string_lossy().into_owned());
    }
    Probe { engine: engine.to_string(), cover }
}

pub fn scan_all(core: &Core) {
    let (libs, covers_dir, old) = {
        let d = lock(&core.data);
        (d.libraries.clone(), d.covers_dir.clone(), d.games.clone())
    };
    let lib_paths: HashSet<String> = libs.iter().map(|l| l.path.to_lowercase()).collect();
    let covers = covers_index(covers_dir.as_deref());
    let old_map: HashMap<String, &Game> = old.iter().map(|g| (key(&g.path), g)).collect();

    struct Found {
        path: String,
        name: String,
        lib: String,
        modified: f64,
        created: f64,
    }
    let mut found = Vec::new();
    let mut seen = HashSet::new();
    let mut missing = HashSet::new();
    for lib in &libs {
        let Ok(rd) = fs::read_dir(&lib.path) else {
            missing.insert(lib.path.clone());
            continue;
        };
        for e in rd.map_while(Result::ok) {
            // A game can be a link to a folder on another drive.
            if !e.file_type().is_ok_and(|t| t.is_dir() || (t.is_symlink() && e.path().is_dir())) {
                continue;
            }
            let name = e.file_name().to_string_lossy().into_owned();
            let path = e.path().to_string_lossy().into_owned();
            // A library nested inside another library is its own shelf, not a game.
            // A whole drive as a library has Windows' own folders in it.
            if name.starts_with(['.', '$']) || name.eq_ignore_ascii_case("System Volume Information") || lib_paths.contains(&path.to_lowercase()) || !seen.insert(path.to_lowercase()) {
                continue;
            }
            let meta = e.metadata().ok();
            found.push(Found {
                path,
                name,
                lib: lib.path.clone(),
                modified: meta.as_ref().map(|m| time_ms(m.modified())).unwrap_or(0.0),
                created: meta.as_ref().map(|m| time_ms(m.created())).unwrap_or(0.0),
            });
        }
    }

    let Ok(mut games): Result<Vec<Game>, String> = found
        .par_iter()
        .map(|f| guarded(|| {
            let mut g = old_map.get(&key(&f.path)).map(|g| (*g).clone()).unwrap_or_else(|| Game {
                path: f.path.clone(),
                added: f.created,
                ..Default::default()
            });
            g.path = f.path.clone();
            g.name = f.name.clone();
            g.lib = f.lib.clone();
            g.present = true;
            if g.modified != f.modified || g.modified == 0.0 || g.probe_v < PROBE_VERSION {
                let p = probe(Path::new(&f.path));
                g.engine = p.engine;
                g.auto_cover = p.cover;
                g.modified = f.modified;
                g.probe_v = PROBE_VERSION;
            }
            if !g.cover_user {
                let c = covers.get(&g.name.to_lowercase()).cloned().or_else(|| g.auto_cover.clone());
                // The same picture can have been drawn over since.
                g.cover_v = c.as_ref().map(|c| time_ms(fs::metadata(c).and_then(|m| m.modified())) as u64).unwrap_or(0);
                g.cover = c;
            }
            Ok(g)
        }))
        .collect()
    else {
        return; // one of them crashed it, and that is noted
    };

    // Keep what we know about games that are gone for now (a drive not plugged in, a library removed):
    // their play counts come back when they do.
    let present: HashSet<String> = games.iter().map(|g| key(&g.path)).collect();
    let mut gone: Vec<Game> = old
        .iter()
        .filter(|g| !present.contains(&key(&g.path)))
        .map(|g| Game { present: false, ..g.clone() })
        .collect();
    games.append(&mut gone);

    *lock(&core.missing) = missing;
    let mut d = lock(&core.data);
    // Changes made while the scan ran (a play, a favorite) win over the copy the scan started from.
    let live: HashMap<String, Game> = d.games.iter().map(|g| (key(&g.path), g.clone())).collect();
    for g in games.iter_mut() {
        if let Some(l) = live.get(&key(&g.path)) {
            g.plays = l.plays;
            g.last_played = l.last_played;
            g.favorite = l.favorite;
            g.finished = l.finished;
            g.exe = l.exe.clone();
            // Set or reset by hand meanwhile.
            if l.cover_user || g.cover_user {
                g.cover_user = l.cover_user;
                g.cover = l.cover.clone();
                g.cover_v = l.cover_v;
            }
        }
    }
    d.games = games;
    core.save(&d);
}

const NOT_THE_GAME: [&str; 14] = [
    "unins", "setup", "install", "config", "crash", "helper", "redist", "dxweb", "vc_", "vcredist", "update", "patch", "dotnet", "directx",
];

/// The executable that starts the game: Game.exe if there is one, else the one named most
/// like the folder, else the biggest that is not an installer or a helper.
pub fn find_exe(dir: &Path) -> Option<PathBuf> {
    let (root, l) = effective_root(dir);
    let folder: String = root
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect();
    let stem = |e: &str| -> String { e.trim_end_matches(".exe").chars().filter(|c| c.is_alphanumeric()).collect() };
    // "Dispatch.exe" in a folder called Dispatch is the game, though it has "patch" in it.
    let fits = |e: &(String, PathBuf, u64)| {
        let s = stem(&e.0);
        e.0.ends_with(".exe") && (!NOT_THE_GAME.iter().any(|b| e.0.contains(b)) || (s.len() >= 6 && folder.starts_with(&s) && !NOT_THE_GAME.iter().any(|b| s.starts_with(b))))
    };
    let mut exes: Vec<(String, PathBuf, u64)> = l.files.iter().filter(|e| fits(e)).cloned().collect();
    // Only a setup or nothing at all beside the folders: the game is in one of them.
    if exes.is_empty() {
        for (name, sub) in &l.dirs {
            if NOT_THE_GAME.iter().any(|b| name.contains(b)) || name.starts_with('_') {
                continue;
            }
            exes.extend(list(sub).files.into_iter().filter(|e| fits(e)));
        }
    }
    if let Some(g) = exes.iter().find(|e| e.0 == "game.exe") {
        return Some(g.1.clone());
    }
    if let Some(m) = exes.iter().find(|e| {
        let s = stem(&e.0);
        s.len() >= 3 && folder.contains(&s)
    }) {
        return Some(m.1.clone());
    }
    exes.into_iter().max_by_key(|e| e.2).map(|e| e.1)
}

#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(hwnd: isize, verb: *const u16, file: *const u16, args: *const u16, dir: *const u16, show: i32) -> isize;
}
#[link(name = "ole32")]
extern "system" {
    fn CoInitializeEx(reserved: *const std::ffi::c_void, flags: u32) -> i32;
}

/// Starts a game. Windows itself starts what can't be spawned directly: games that ask for
/// administrator rights, and shortcuts. No command line is built, so any folder name is fine.
pub fn launch(exe: &Path) -> Result<(), String> {
    use std::os::windows::{ffi::OsStrExt, process::CommandExt};
    let dir = exe.parent().unwrap_or(Path::new("."));
    // No program at all, or for another kind of PC.
    let damaged = |e: i32| matches!(e, 129 | 188..=202 | 216);
    let sorry = || {
        trouble::no_game();
        Err(fill("{file} can't run on this PC. It may be damaged.", &[("file", &exe.display())]))
    };
    let is_exe = exe.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe"));
    if is_exe {
        match trouble::quietly(|| std::process::Command::new(exe).current_dir(dir).creation_flags(trouble::ITS_OWN_BOXES).spawn()) {
            Ok(_) => return Ok(()),
            Err(e) if e.raw_os_error().is_some_and(damaged) => return sorry(),
            Err(_) => {}
        }
    }
    let wide = |s: &std::ffi::OsStr| -> Vec<u16> { s.encode_wide().chain([0]).collect() };
    let (file, folder) = (wide(exe.as_os_str()), wide(dir.as_os_str()));
    let (code, why) = std::thread::spawn(move || unsafe {
        // Single-threaded, as the shell's own extensions expect.
        CoInitializeEx(std::ptr::null(), 2);
        trouble::quietly(|| {
            let code = ShellExecuteW(0, std::ptr::null(), file.as_ptr(), std::ptr::null(), folder.as_ptr(), 1);
            (code, std::io::Error::last_os_error().raw_os_error().unwrap_or(0))
        })
    })
    .join()
    .unwrap_or((0, 0));
    match code {
        c if c > 32 => Ok(()),
        // The same answer as for "no" at Windows' question, so the reason behind it decides.
        5 if damaged(why) => sorry(),
        5 => Err(fill("{file} wasn't started: Windows didn't allow it, or you said no.", &[("file", &exe.display())])),
        c => {
            trouble::no_game();
            Err(fill("Couldn't start {file} (Windows error {n}).", &[("file", &exe.display()), ("n", &c)]))
        }
    }
}

/// Two threads may make the same small cover at once: each has a temporary file of its own.
static NEXT: AtomicU32 = AtomicU32::new(0);

/// A cover scaled down once and kept on disk, so the grid never decodes a full-size picture.
/// `stamp` is the cover's version on the shelf, so a cover on a drive that is asleep or away comes
/// from the disk at once.
pub fn cover_bytes(app_dir: &Path, src: &Path, stamp: u64) -> Result<Vec<u8>, String> {
    let cached = app_dir.join("cache").join("covers").join(format!("{:016x}-{stamp}.jpg", fnv(&src.to_string_lossy())));
    // Whole from the first mark to the last: a full disk or a power cut can leave half of one, or nothing.
    if let Some(b) = fs::read(&cached).ok().filter(|b| b.starts_with(&[0xFF, 0xD8]) && b.ends_with(&[0xFF, 0xD9])) {
        return Ok(b);
    }
    let mut data = images::read_capped(src, images::MAX_PICTURE)?;
    let lower = src.to_string_lossy().to_lowercase();
    if lower.ends_with(".rpgmvp") || lower.ends_with(".png_") {
        data = images::decrypt(data)?;
    }
    let img = images::decode(&data)?;
    let img = if img.width().max(img.height()) > 640 { img.resize(640, 640, image::imageops::FilterType::Triangle) } else { img };
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 86)
        .encode_image(&img.to_rgb8())
        .map_err(|e| e.to_string())?;
    let tmp = cached.with_extension(format!("{}.tmp", NEXT.fetch_add(1, Ordering::Relaxed)));
    let made = fs::File::create(&tmp).and_then(|f| crate::fill(f, &tmp, |f| f.write_all(&out)));
    if made.is_ok() && fs::rename(&tmp, &cached).is_err() {
        let _ = fs::remove_file(&tmp);
    }
    Ok(out)
}

#[test]
fn a_cut_off_small_cover_is_made_again() {
    let dir = std::env::temp_dir().join(format!("kura-small-cover-{}-{}", std::process::id(), crate::now_ms()));
    let small = dir.join("cache").join("covers");
    fs::create_dir_all(&small).unwrap();
    let src = dir.join("cover.png");
    image::RgbImage::new(40, 30).save(&src).unwrap();
    let whole = cover_bytes(&dir, &src, 1).unwrap();
    let kept = fs::read_dir(&small).unwrap().next().unwrap().unwrap().path();
    for left in [0, whole.len() / 2] {
        fs::write(&kept, &whole[..left]).unwrap();
        assert!(images::decode(&cover_bytes(&dir, &src, 1).unwrap()).is_ok(), "{left} bytes left");
        assert_eq!(fs::read(&kept).unwrap(), whole);
    }
    assert_eq!(fs::read_dir(&small).unwrap().count(), 1);
}
