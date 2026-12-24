// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// The pictures inside a game, wherever they live:
//
// - RPG Maker MV (.rpgmvp) and MZ (.png_): a 16-byte "RPGMV" header, then a PNG whose first
//   16 bytes are XOR'd with the game's key. Those 16 bytes are always the PNG signature and the
//   start of the IHDR chunk, so they can be put back without knowing the key.
// - WOLF RPG (.wolf): encrypted DxLib archives, read in place by packs.rs.
// - Plain PNG, JPEG, BMP, WebP and GIF files lying in the game's folders.

use std::{
    cmp::Ordering,
    collections::{BTreeMap, HashSet},
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering as AtomicOrdering},
        Mutex,
    },
};

use rayon::prelude::*;
use serde::Serialize;

use crate::{guarded, lock, time_ms, trouble, wolf, wolf::Closed, words::{count, fill, tr}};

/// No picture worth showing is bigger than this on disk.
pub const MAX_PICTURE: u64 = 256 << 20;

/// Reads a whole file, unless it is far too big for what it should be.
pub fn read_capped(path: &Path, max: u64) -> Result<Vec<u8>, String> {
    let f = fs::File::open(path).map_err(|e| e.to_string())?;
    let len = f.metadata().map_err(|e| e.to_string())?.len();
    if len > max {
        return Err(tr("This file is too big.").into());
    }
    let mut b = Vec::with_capacity(len as usize);
    f.take(max).read_to_end(&mut b).map_err(|e| e.to_string())?;
    Ok(b)
}

/// Decodes a picture. Huge ones take turns, so a folder full of them can't use up the memory.
pub fn decode(data: &[u8]) -> Result<image::DynamicImage, String> {
    static HUGE: Mutex<()> = Mutex::new(());
    let open = || image::ImageReader::new(std::io::Cursor::new(data)).with_guessed_format().map_err(|e| e.to_string());
    let (w, h) = open()?.into_dimensions().map_err(|e| e.to_string())?;
    if w.max(h) > 65_535 {
        return Err(tr("This picture is too big.").into()); // a very long one is small until it's resized
    }
    let _turn = (w as u64 * h as u64 > 16_000_000).then(|| lock(&HUGE));
    open()?.decode().map_err(|e| e.to_string())
}

const PNG_HEAD: [u8; 16] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D, b'I', b'H', b'D', b'R'];
const HEADER_LEN: usize = 16;
/// Loose picture files, longest first so ".png_" wins over ".png".
const EXTS: [&str; 8] = [".rpgmvp", ".png_", ".jpeg", ".webp", ".png", ".jpg", ".bmp", ".gif"];
const ARCHIVE_IMAGE_EXTS: [&str; 6] = [".png", ".jpg", ".jpeg", ".bmp", ".webp", ".gif"];
const SMALL_AREA: u64 = 300 * 300;
pub const CG_SET_DIR: &str = "CG Set";
const SKIP_DIRS: [&str; 13] = [
    "audio", "movies", "js", "fonts", "locales", "node_modules", "swiftshader", "save", "save_mtool", ".git", "effects", "lib", "cg set",
];

pub enum Source {
    /// A picture file as it is.
    Plain,
    /// An RPG Maker MV / MZ encrypted picture.
    Rpgm,
    /// A file inside one of the set's WOLF archives.
    Wolf { arc: usize, file: usize },
}

pub struct Entry {
    /// The file on disk: the picture itself, or the archive holding it.
    pub path: PathBuf,
    pub name: String,
    pub folder: String,
    /// The extension the game stores it with, e.g. ".rpgmvp" or ".jpg".
    pub ext: String,
    /// The extension a saved copy gets: ".png" for RPG Maker pictures, else the same.
    pub out_ext: String,
    pub src: Source,
    pub bytes: u64,
    pub modified: f64,
}

pub struct ImageSet {
    pub id: u64,
    pub root: PathBuf,
    pub title: String,
    pub entries: Vec<Entry>,
    archives: Vec<wolf::Archive>,
    /// Archives that could not be opened, said plainly.
    notes: Vec<String>,
    wolf_labels: Vec<String>,
}

#[derive(Serialize)]
pub struct EntryView {
    n: String,
    f: usize,
    e: bool,
    x: String,
    o: String,
    b: u64,
    m: f64,
}

#[derive(Serialize)]
pub struct SetView {
    id: u64,
    root: String,
    title: String,
    kind: String,
    cg_dir: String,
    notes: Vec<String>,
    folders: Vec<String>,
    entries: Vec<EntryView>,
}

fn is_png(d: &[u8]) -> bool {
    d.len() >= 8 && d[0] == 0x89 && &d[1..4] == b"PNG"
}

/// The content type a browser needs for these bytes.
pub fn mime(d: &[u8]) -> &'static str {
    if is_png(d) {
        "image/png"
    } else if d.starts_with(&[0xFF, 0xD8]) {
        "image/jpeg"
    } else if d.starts_with(b"BM") {
        "image/bmp"
    } else if d.starts_with(b"GIF8") {
        "image/gif"
    } else if d.len() >= 12 && &d[0..4] == b"RIFF" && &d[8..12] == b"WEBP" {
        "image/webp"
    } else {
        "application/octet-stream"
    }
}

pub fn decrypt(d: Vec<u8>) -> Result<Vec<u8>, String> {
    if is_png(&d) {
        return Ok(d);
    }
    if d.len() < HEADER_LEN * 2 {
        return Err(tr("This file is too short to be a picture.").into());
    }
    let mut out = d[HEADER_LEN..].to_vec();
    out[..16].copy_from_slice(&PNG_HEAD);
    Ok(out)
}

fn read_head_of_file(path: &Path, n: usize) -> Option<Vec<u8>> {
    let mut b = vec![0u8; n];
    let mut f = fs::File::open(path).ok()?;
    let mut got = 0;
    while got < n {
        match f.read(&mut b[got..]) {
            Ok(0) | Err(_) => break,
            Ok(k) => got += k,
        }
    }
    b.truncate(got);
    Some(b)
}

fn be(b: &[u8], o: usize) -> u32 {
    u32::from_be_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]])
}

impl ImageSet {
    /// The picture's bytes, byte for byte as the game's author saved them.
    pub fn read(&self, e: &Entry) -> Result<Vec<u8>, String> {
        match e.src {
            Source::Plain => read_capped(&e.path, MAX_PICTURE),
            Source::Rpgm => decrypt(read_capped(&e.path, MAX_PICTURE)?),
            Source::Wolf { arc, file } => {
                let a = self.archives.get(arc).ok_or_else(|| tr("That archive is no longer open."))?;
                a.read(&a.files[file], None)
            }
        }
    }

    /// The same for a picture someone wants to see or save, so it's worth a line in the problem log if it can't be
    /// read. Not if its drive is gone, which is nothing wrong with the game.
    pub fn read_noted(&self, e: &Entry) -> Result<Vec<u8>, String> {
        self.read(e).inspect_err(|_| {
            if e.path.exists() {
                trouble::no_game();
            }
        })
    }

    /// The first `n` bytes of the decrypted picture (fewer if it is shorter).
    fn head(&self, e: &Entry, n: usize) -> Option<Vec<u8>> {
        match e.src {
            Source::Plain => read_head_of_file(&e.path, n),
            Source::Rpgm => {
                let b = read_head_of_file(&e.path, n + HEADER_LEN)?;
                if is_png(&b) {
                    return Some(b);
                }
                decrypt(b).ok()
            }
            Source::Wolf { arc, file } => {
                let a = self.archives.get(arc)?;
                a.read(&a.files[file], Some(n)).ok()
            }
        }
    }

    /// Width and height from the picture's header, without decoding it.
    pub fn read_size(&self, e: &Entry) -> Option<(u32, u32)> {
        let b = self.head(e, 32)?;
        let ok = |w: u32, h: u32| (w > 0 && h > 0 && w < 65536 && h < 65536).then_some((w, h));
        if is_png(&b) {
            return if b.len() >= 24 { ok(be(&b, 16), be(&b, 20)) } else { None };
        }
        // JPEG and the rest keep their size further in.
        let b = self.head(e, 256 * 1024)?;
        let (w, h) = image::ImageReader::new(std::io::Cursor::new(b)).with_guessed_format().ok()?.into_dimensions().ok()?;
        ok(w, h)
    }

    /// Every picture's size, read by so many threads, 0 for all there are. Stops looking once `wanted` says the game
    /// was closed.
    pub fn read_sizes(&self, threads: usize, wanted: impl Fn() -> bool + Sync) -> Vec<[u32; 2]> {
        let read = || {
            self.entries
                .par_iter()
                .map(|e| if !wanted() { [0, 0] } else { guarded(|| Ok(self.read_size(e))).ok().flatten().map(|(w, h)| [w, h]).unwrap_or([0, 0]) })
                .collect()
        };
        match (threads > 0).then(|| rayon::ThreadPoolBuilder::new().num_threads(threads).build()) {
            Some(Ok(few)) => few.install(read),
            _ => read(),
        }
    }

    /// The folder holding the game's exe: above www, img or Data when one of those was opened.
    fn game_folder(&self) -> PathBuf {
        let is = |p: &Path, n: &str| p.file_name().map(|x| x.to_string_lossy().eq_ignore_ascii_case(n)).unwrap_or(false);
        let mut dir = self.root.clone();
        if is(&dir, "img") {
            dir = dir.parent().map(|p| p.to_path_buf()).unwrap_or(dir);
        }
        if is(&dir, "www") || (is(&dir, "data") && !self.archives.is_empty()) {
            dir = dir.parent().map(|p| p.to_path_buf()).unwrap_or(dir);
        }
        dir
    }

    pub fn view(&self) -> SetView {
        let mut folders: Vec<String> = Vec::new();
        let mut entries = Vec::with_capacity(self.entries.len());
        let (mut rpgm, mut mz) = (0, false);
        for e in &self.entries {
            if folders.last() != Some(&e.folder) {
                folders.push(e.folder.clone());
            }
            if let Source::Rpgm = e.src {
                rpgm += 1;
                mz |= e.ext == ".png_";
            }
            entries.push(EntryView {
                n: e.name.clone(),
                f: folders.len() - 1,
                e: !matches!(e.src, Source::Plain),
                x: e.ext.clone(),
                o: e.out_ext.clone(),
                b: e.bytes,
                m: e.modified,
            });
        }
        let kind = if !self.wolf_labels.is_empty() {
            let label = |l: &String| match l.as_str() {
                "no key" => tr("no key||how a game's archive is locked").to_string(),
                "plain" => tr("not encrypted||how a game's pictures are kept").to_string(),
                _ => l.clone(),
            };
            let labels: Vec<_> = self.wolf_labels.iter().map(label).collect();
            fill("WOLF RPG archives ({versions})", &[("versions", &labels.join(", "))])
        } else if rpgm == 0 {
            tr("not encrypted||how a game's pictures are kept").into()
        } else if mz {
            tr("MZ encrypted (.png_)||how a game's pictures are kept").into()
        } else {
            tr("MV encrypted (.rpgmvp)||how a game's pictures are kept").into()
        };
        SetView {
            id: self.id,
            root: self.root.to_string_lossy().into_owned(),
            title: self.title.clone(),
            kind,
            cg_dir: self.game_folder().join(CG_SET_DIR).to_string_lossy().into_owned(),
            notes: self.notes.clone(),
            folders,
            entries,
        }
    }
}

pub fn thumb(set: &ImageSet, e: &Entry, size: u32) -> Result<Vec<u8>, String> {
    let data = set.read(e)?;
    if (24..4 << 20).contains(&data.len()) && is_png(&data) && be(&data, 16).max(be(&data, 20)) <= size {
        return Ok(data);
    }
    let img = decode(&data)?;
    let small = img.thumbnail(size, size);
    let mut out = Vec::new();
    let enc = image::codecs::png::PngEncoder::new_with_quality(
        &mut out,
        image::codecs::png::CompressionType::Fast,
        image::codecs::png::FilterType::Sub,
    );
    small.write_with_encoder(enc).map_err(|x| x.to_string())?;
    Ok(out)
}

/// Natural order, so "CG2" sorts before "CG10".
pub fn nat_cmp(a: &str, b: &str) -> Ordering {
    let (a_c, b_c): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let (mut i, mut j) = (0, 0);
    while i < a_c.len() && j < b_c.len() {
        if a_c[i].is_ascii_digit() && b_c[j].is_ascii_digit() {
            let (si, sj) = (i, j);
            while i < a_c.len() && a_c[i].is_ascii_digit() {
                i += 1;
            }
            while j < b_c.len() && b_c[j].is_ascii_digit() {
                j += 1;
            }
            let trim = |s: &[char]| -> String {
                let t: String = s.iter().collect();
                let z = t.trim_start_matches('0');
                if z.is_empty() { "0".to_string() } else { z.to_string() }
            };
            let (da, db) = (trim(&a_c[si..i]), trim(&b_c[sj..j]));
            let c = da.len().cmp(&db.len()).then_with(|| da.cmp(&db));
            if c != Ordering::Equal {
                return c;
            }
        } else {
            let c = a_c[i].to_lowercase().cmp(b_c[j].to_lowercase());
            if c != Ordering::Equal {
                return c;
            }
            i += 1;
            j += 1;
        }
    }
    (a_c.len() - i).cmp(&(b_c.len() - j)).then_with(|| a.cmp(b))
}

/// The folders below the game's picture root: below "img" for RPG Maker ("pictures/cg"),
/// below "Data" for WOLF ("Picture/ev").
fn rel_dirs(root: &Path, dir: &Path) -> (Vec<String>, bool) {
    let rel: Vec<String> = dir
        .strip_prefix(root)
        .ok()
        .map(|p| p.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect())
        .unwrap_or_default();
    let root_is = |n: &str| root.file_name().map(|x| x.to_string_lossy().eq_ignore_ascii_case(n)).unwrap_or(false);
    if let Some(i) = rel.iter().rposition(|c| c.eq_ignore_ascii_case("img")) {
        return (rel[i + 1..].to_vec(), true);
    }
    if root_is("img") {
        return (rel, true);
    }
    if let Some(i) = rel.iter().position(|c| c.eq_ignore_ascii_case("data")) {
        return (rel[i + 1..].to_vec(), false);
    }
    (rel, false)
}

fn folder_key(root: &Path, file: &Path) -> String {
    let (rel, under_img) = rel_dirs(root, file.parent().unwrap_or(root));
    let label = rel.join("/");
    if !label.is_empty() {
        label
    } else if under_img {
        "(img)".into()
    } else {
        "(game folder)".into()
    }
}

fn walk(root: &Path, dir: &Path, depth: usize, out: &mut Vec<Entry>, archives: &mut Vec<PathBuf>, system_json: &mut Option<PathBuf>) {
    if depth > 12 || out.len() > 200_000 {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.map_while(Result::ok) {
        let name = e.file_name().to_string_lossy().into_owned();
        let lower = name.to_lowercase();
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() {
            if !SKIP_DIRS.contains(&lower.as_str()) {
                walk(root, &e.path(), depth + 1, out, archives, system_json);
            }
        } else if lower.ends_with(".wolf") {
            archives.push(e.path());
        } else if let Some(x) = EXTS.iter().find(|x| lower.ends_with(*x)) {
            let meta = e.metadata().ok();
            if meta.as_ref().map(|m| m.len() == 0).unwrap_or(false) {
                continue;
            }
            let path = e.path();
            let rpgm = *x == ".rpgmvp" || *x == ".png_";
            out.push(Entry {
                name: name[..name.len() - x.len()].to_string(),
                folder: folder_key(root, &path),
                ext: x.to_string(),
                out_ext: if rpgm { ".png".into() } else { x.to_string() },
                src: if rpgm { Source::Rpgm } else { Source::Plain },
                bytes: meta.as_ref().map(|m| m.len()).unwrap_or(0),
                modified: meta.as_ref().map(|m| time_ms(m.modified())).unwrap_or(0.0),
                path,
            });
        } else if system_json.is_none() && lower == "system.json" {
            let in_data = dir.file_name().map(|n| n.to_string_lossy().eq_ignore_ascii_case("data")).unwrap_or(false);
            if in_data {
                *system_json = Some(e.path());
            }
        }
    }
}

/// One sentence for each reason, with the archive's name, or how many there are.
fn archive_notes(failed: Vec<(String, Closed)>) -> Vec<String> {
    let mut by_reason: BTreeMap<Closed, Vec<String>> = BTreeMap::new();
    for (name, why) in failed {
        by_reason.entry(why).or_default().push(name);
    }
    by_reason
        .into_iter()
        .map(|(why, names)| match (why, names.as_slice()) {
            (Closed::Encryption(e), [name]) => fill("{name} uses {encryption} encryption, which Kura can't open yet.", &[("name", name), ("encryption", &e)]),
            (Closed::Encryption(e), all) => count("{n} archives use {encryption} encryption, which Kura can't open yet.", all.len(), &[("encryption", &e)]),
            (Closed::Key, [name]) => fill("{name} couldn't be opened: its key isn't one Kura knows.", &[("name", name)]),
            (Closed::Key, all) => count("{n} archives couldn't be opened: their keys aren't ones Kura knows.", all.len(), &[]),
            (Closed::Unknown, [name]) => fill("{name} couldn't be opened: it isn't a WOLF archive Kura knows.", &[("name", name)]),
            (Closed::Unknown, all) => count("{n} archives couldn't be opened: they aren't WOLF archives Kura knows.", all.len(), &[]),
            (Closed::Other(why), [name]) => fill("{name} couldn't be opened. {why}", &[("name", name), ("why", &why)]),
            (Closed::Other(why), all) => count("{n} archives couldn't be opened. {why}", all.len(), &[("why", &why)]),
        })
        .collect()
}

#[test]
fn archives_that_stay_closed_are_named_or_counted() {
    let notes = |all: &[(&str, Closed)]| archive_notes(all.iter().map(|(n, c)| (n.to_string(), c.clone())).collect());
    let pro = Closed::Encryption("WOLF Pro 2+".into());
    assert_eq!(notes(&[("a.wolf", pro.clone())]), ["a.wolf uses WOLF Pro 2+ encryption, which Kura can't open yet."]);
    assert_eq!(notes(&[("a.wolf", pro.clone()), ("b.wolf", Closed::Key), ("c.wolf", pro.clone())]).len(), 2);
    crate::words::set(crate::words::Lang::Ru);
    assert!(notes(&[("a", pro.clone()), ("b", pro.clone())])[0].contains("2 архива"), "{:?}", notes(&[("a", pro.clone()), ("b", pro)]));
}

pub fn scan(input: &Path, id: u64) -> Result<ImageSet, String> {
    let root = if input.is_file() { input.parent().unwrap_or(input).to_path_buf() } else { input.to_path_buf() };
    if !root.is_dir() {
        return Err(crate::moved());
    }
    let mut entries = Vec::new();
    let mut wolf_paths = Vec::new();
    let mut system_json = None;
    walk(&root, &root, 0, &mut entries, &mut wolf_paths, &mut system_json);

    // Open the WOLF archives, a few side by side; keep the ones that hold pictures.
    wolf_paths.sort();
    let mut opened: Vec<(PathBuf, Result<wolf::Archive, Closed>)> = Vec::new();
    let mut listed = 0;
    for few in wolf_paths.chunks(4) {
        if listed > 1_000_000 {
            break; // far more than any game has
        }
        opened.par_extend(few.par_iter().map(|p| (p.clone(), guarded(|| Ok(wolf::open(p))).unwrap_or_else(|e| Err(e.into())))));
        listed += opened[opened.len() - few.len()..].iter().map(|(_, a)| a.as_ref().map_or(0, |a| a.files.len())).sum::<usize>();
    }
    let mut archives = Vec::new();
    let mut failed = Vec::new();
    let mut labels: Vec<String> = Vec::new();
    for (path, res) in opened {
        let file_name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let a = match res {
            Ok(a) => a,
            Err(e) => {
                failed.push((file_name, e));
                continue;
            }
        };
        let meta = fs::metadata(&path).ok();
        let modified = meta.as_ref().map(|m| time_ms(m.modified())).unwrap_or(0.0);
        let (outer, _) = rel_dirs(&root, path.parent().unwrap_or(&root));
        let arc = archives.len();
        let mut any = false;
        for (fi, f) in a.files.iter().enumerate() {
            let lower = f.path.to_lowercase();
            let Some(x) = ARCHIVE_IMAGE_EXTS.iter().find(|x| lower.ends_with(*x)) else { continue };
            // Games ship empty placeholders; there is nothing to show.
            if f.size == 0 {
                continue;
            }
            let (inner_dir, file) = match f.path.rfind('/') {
                Some(i) => (&f.path[..i], &f.path[i + 1..]),
                None => ("", f.path.as_str()),
            };
            let mut parts = outer.clone();
            parts.push(file_name.clone());
            if !inner_dir.is_empty() {
                parts.push(inner_dir.to_string());
            }
            entries.push(Entry {
                path: path.clone(),
                name: file[..file.len() - x.len()].to_string(),
                folder: parts.join("/"),
                ext: x.to_string(),
                out_ext: x.to_string(),
                src: Source::Wolf { arc, file: fi },
                bytes: f.size,
                modified,
            });
            any = true;
        }
        if any {
            if !labels.contains(&a.label) {
                labels.push(a.label.clone());
            }
            archives.push(a);
        }
    }
    entries.sort_by(|a, b| nat_cmp(&a.folder, &b.folder).then_with(|| nat_cmp(&a.name, &b.name)));

    let from_json = system_json
        .and_then(|p| read_capped(&p, 16 << 20).ok())
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(b.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&b)).ok())
        .and_then(|v| v.get("gameTitle").and_then(|t| t.as_str()).map(|s| s.replace(['\n', '\t'], " ").trim().to_string()))
        .filter(|s| !s.is_empty());
    let title = from_json.unwrap_or_else(|| {
        let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().into_owned());
        match name(&root) {
            Some(n) if n.eq_ignore_ascii_case("www") || n.eq_ignore_ascii_case("data") => root.parent().and_then(name).unwrap_or(n),
            Some(n) => n,
            None => root.to_string_lossy().into_owned(),
        }
    });
    labels.sort();
    Ok(ImageSet { id, root, title, entries, archives, notes: archive_notes(failed), wolf_labels: labels })
}

fn safe_name(n: &str) -> String {
    let s: String = n.chars().map(|c| if "\\/:*?\"<>|".contains(c) || c.is_control() { '_' } else { c }).collect();
    // Short enough to leave room for the folder and a number.
    let s: String = s.trim().chars().take(120).collect();
    let s = s.trim_end_matches(['.', ' ']).to_string();
    // Names Windows keeps for devices, with or without an extension.
    let first = s.split('.').next().unwrap_or("").trim().to_lowercase();
    let device = matches!(first.as_str(), "con" | "prn" | "aux" | "nul")
        || (first.len() == 4 && (first.starts_with("com") || first.starts_with("lpt")) && first.ends_with(|c: char| c.is_ascii_digit()));
    if s.is_empty() {
        "image".into()
    } else if device {
        format!("_{s}")
    } else {
        s
    }
}

/// Whether a file is already there with exactly these bytes.
fn same_file(path: &Path, data: &[u8]) -> bool {
    use std::io::Read;
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    let Ok(f) = fs::File::options().read(true).custom_flags(0x00200000).open(path) else { return false };
    let mut b = Vec::new();
    f.metadata().is_ok_and(|m| m.is_file() && m.file_attributes() & 0x400 == 0 && m.len() == data.len() as u64)
        && f.take(data.len() as u64 + 1).read_to_end(&mut b).is_ok() && b == data
}

/// Reserve the name at the write itself. A concurrent export can win the
/// free name, in which case the caller tries the next number.
fn reserve_picture(path: &Path, data: &[u8]) -> std::io::Result<bool> {
    use std::io::Write;
    match fs::File::create_new(path) {
        Ok(f) => crate::fill(f, path, |f| f.write_all(data)).map(|()| true),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists || fs::symlink_metadata(path).is_ok() => Ok(same_file(path, data)),
        Err(e) => Err(e),
    }
}

#[test]
fn competing_picture_exports() {
    let dir = std::env::temp_dir().join(format!("kura-race-{}-{}", std::process::id(), crate::now_ms()));
    fs::create_dir(&dir).unwrap();
    let file = dir.join("two.bin");
    let (a, b) = std::thread::scope(|s| {
        let a = s.spawn(|| reserve_picture(&file, b"A").unwrap());
        let b = s.spawn(|| reserve_picture(&file, b"B").unwrap());
        (a.join().unwrap(), b.join().unwrap())
    });
    assert_ne!(a, b);
    let first = if a { b"A" } else { b"B" };
    assert_eq!(fs::read(&file).unwrap(), first);
    assert!(reserve_picture(&file, first).unwrap());
}

/// Writes the pictures (the original bytes, never re-encoded) straight into dir, no subfolders.
/// Same-named images from different folders get " (2)", " (3)", and so does one whose name is taken
/// by a different file already there: nothing is ever overwritten, and exporting twice adds nothing.
/// Returns how many are there now, and how many couldn't be read.
pub fn export(
    set: &ImageSet,
    indices: &[usize],
    dir: &Path,
    skip_small: bool,
    cancel: &AtomicBool,
    mut progress: impl FnMut(usize),
) -> Result<(usize, usize), String> {
    fs::create_dir_all(dir).map_err(|e| {
        trouble::no_copy(&e);
        fill("Couldn't create {folder}: {why}", &[("folder", &dir.display()), ("why", &e)])
    })?;
    let mut used = HashSet::new();
    let (mut written, mut failed) = (0, 0);
    for (i, idx) in indices.iter().enumerate() {
        if cancel.load(AtomicOrdering::SeqCst) {
            break;
        }
        if i % 8 == 0 || i + 1 == indices.len() {
            progress(i + 1);
        }
        let Some(e) = set.entries.get(*idx) else { continue };
        if skip_small {
            if let Some((w, h)) = set.read_size(e) {
                if (w as u64) * (h as u64) < SMALL_AREA {
                    continue;
                }
            }
        }
        // One damaged picture doesn't end the export.
        let Ok(data) = guarded(|| set.read_noted(e)) else {
            failed += 1;
            continue;
        };
        let n = safe_name(&e.name);
        let x = &e.out_ext;
        let mut out = dir.join(format!("{n}{x}"));
        let mut k = 2;
        loop {
            if used.insert(out.to_string_lossy().to_lowercase()) && reserve_picture(&out, &data).map_err(|e| {
                trouble::no_copy(&e);
                fill("Couldn't write {file}: {why}", &[("file", &out.display()), ("why", &e)])
            })? {
                break;
            }
            out = dir.join(format!("{n} ({k}){x}"));
            k += 1;
        }
        written += 1;
    }
    Ok((written, failed))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_far_too_wide_picture_is_refused() {
        let mut png = std::io::Cursor::new(Vec::new());
        image::RgbImage::new(70_000, 1).write_to(&mut png, image::ImageFormat::Png).unwrap();
        assert!(decode(png.get_ref()).is_err());
    }

    #[test]
    fn sizes_are_read_by_few_when_nobody_waits_for_them() {
        let dir = std::env::temp_dir().join(format!("kura-sizes-{}-{}", std::process::id(), crate::now_ms()));
        fs::create_dir_all(&dir).unwrap();
        for i in 1..=40u32 {
            image::RgbImage::new(i, 7).save(dir.join(format!("cg{i}.png"))).unwrap();
        }
        let set = scan(&dir, 1).unwrap();
        for (threads, most) in [(0, usize::MAX), (2, 2)] {
            let by = Mutex::new(HashSet::new());
            let sizes = set.read_sizes(threads, || lock(&by).insert(std::thread::current().id()) || true);
            assert_eq!(sizes, (1..=40).map(|i| [i, 7]).collect::<Vec<_>>());
            assert!(lock(&by).len() <= most, "{} threads", lock(&by).len());
        }
    }

    #[test]
    fn export_never_overwrites() {
        let dir = std::env::temp_dir().join(format!("kura-export-{}", std::process::id()));
        let game = dir.join("game");
        fs::create_dir_all(game.join("a")).unwrap();
        fs::create_dir_all(game.join("b")).unwrap();
        fs::write(game.join("a/cg.png"), b"one").unwrap();
        fs::write(game.join("b/cg.png"), b"two").unwrap();
        fs::write(game.join("b/broken.rpgmvp"), b"short").unwrap();
        let out = dir.join("out");
        fs::create_dir_all(&out).unwrap();
        fs::write(out.join("cg.png"), b"mine").unwrap();
        let set = scan(&game, 1).unwrap();
        let all: Vec<usize> = (0..set.entries.len()).collect();
        for _ in 0..2 {
            assert_eq!(export(&set, &all, &out, false, &AtomicBool::new(false), |_| {}).unwrap(), (2, 1));
            assert_eq!(fs::read_dir(&out).unwrap().count(), 3);
        }
        assert_eq!(fs::read(out.join("cg.png")).unwrap(), b"mine");
        assert_eq!(safe_name("aux"), "_aux");
        assert_eq!(safe_name("com1.old"), "_com1.old");
        assert_eq!(safe_name("comet"), "comet");
    }

    /// Opens real games end to end: scan, sizes, thumbnails and an export whose files must decode.
    /// KURA_SET_TEST="game;game" KURA_SET_OUT=dir cargo test set_end_to_end -- --ignored --nocapture
    #[test]
    #[ignore]
    fn set_end_to_end() {
        let (Ok(games), Ok(out)) = (std::env::var("KURA_SET_TEST"), std::env::var("KURA_SET_OUT")) else { return };
        for (gi, g) in games.split(';').enumerate() {
            let t = std::time::Instant::now();
            let set = scan(Path::new(g), 1).unwrap();
            let scan_t = t.elapsed();
            let v = set.view();
            let t2 = std::time::Instant::now();
            let sizes = set.read_sizes(0, || true);
            let unknown = sizes.iter().filter(|s| s[0] == 0).count();
            println!(
                "== {} | {} | {} images in {} folders | scan {scan_t:?} sizes {:?} ({unknown} unknown) | {} | notes {:?}",
                v.title, v.kind, v.entries.len(), v.folders.len(), t2.elapsed(), v.cg_dir, v.notes
            );
            println!("   folders: {:?}", v.folders.iter().take(12).collect::<Vec<_>>());
            let n = set.entries.len();
            let picks: Vec<usize> = (0..8).map(|k| k * n / 8).filter(|i| *i < n).collect();
            for &i in &picks {
                let e = &set.entries[i];
                let th = thumb(&set, e, 256).unwrap_or_else(|err| panic!("{}{} in {}: {err}", e.name, e.ext, e.folder));
                assert!(image::load_from_memory(&th).unwrap().width() > 0);
            }
            let dir = Path::new(&out).join(format!("set{gi}"));
            let wrote = export(&set, &picks, &dir, false, &AtomicBool::new(false), |_| {}).unwrap();
            let names: Vec<String> = fs::read_dir(&dir).unwrap().flatten().map(|f| f.file_name().to_string_lossy().into_owned()).collect();
            for f in fs::read_dir(&dir).unwrap().flatten() {
                assert!(image::load_from_memory(&fs::read(f.path()).unwrap()).unwrap().width() > 0);
            }
            println!("   exported {wrote:?}, all decode: {names:?}");
        }
    }
}
