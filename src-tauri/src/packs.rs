// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

// WOLF RPG Editor archives (.wolf). They are DxLib "DXA" archives:
//
//   v5 (WOLF 2.01, 2.10)  32-bit tables, a 12-byte XOR key, LZ compression
//   v6 (WOLF 2.20)        the same with 64-bit tables
//   v8 (WOLF 2.225 to 3.14 and Pro v1) a plain header, tables Huffman + LZ packed, a 7-byte
//                         XOR key made per file from the archive key and the file's path
//
// Archives are read in place and never written. Newer schemes (WOLF 3.31 and later, the
// ChaCha20 and Pro v2 ones) are recognised and reported as not supported yet.

use crate::words::tr;
use std::{
    collections::HashSet,
    fs::File,
    os::windows::fs::FileExt,
    path::Path,
};

const FILE_ATTRIBUTE_DIRECTORY: u64 = 0x10;
const DEFAULT_KEY: &[u8] = b"DXBDXARC";

/// Keys WOLF has shipped with for v8 archives, by the crypt version stored in the header.
const V8_KEYS: [(u16, &str, &[u8]); 5] = [
    (0x12C, "3.00", &[
        0x0F, 0x53, 0xE1, 0x3E, 0x8E, 0xB5, 0x41, 0x91, 0x52, 0x16, 0x55, 0xAE, 0x34, 0xC9, 0x8F, 0x79, 0x59, 0x2F, 0x59, 0x6B,
        0x95, 0x19, 0x9B, 0x1B, 0x35, 0x9A, 0x2F, 0xDE, 0xC9, 0x7C, 0x12, 0x96, 0xC3, 0x14, 0xB5, 0x0F, 0x53, 0xE1, 0x3E, 0x8E,
    ]),
    (0x13A, "3.14", &[
        0x31, 0xF9, 0x01, 0x36, 0xA3, 0xE3, 0x8D, 0x3C, 0x7B, 0xC3, 0x7D, 0x25, 0xAD, 0x63, 0x28, 0x19, 0x1B, 0xF7, 0x8E, 0x6C,
        0xC4, 0xE5, 0xE2, 0x76, 0x82, 0xEA, 0x4F, 0xED, 0x61, 0xDA, 0xE0, 0x44, 0x5B, 0xB6, 0x46, 0x3B, 0x06, 0xD5, 0xCE, 0xB6,
        0x78, 0x58, 0xD0, 0x7C, 0x82,
    ]),
    (0, "2.225", b"WLFRPrO!p(;s5((8P@((UFWlu$#5(="),
    (0, "One Way Heroics", b"nGui9('&1=@3#a"),
    (0, "One Way Heroics Plus", b"Ph=X3^]o2A(,1=@3#a"),
];

/// Key strings for v5 and v6 archives, before KeyCreate scrambles them.
const OLD_KEYS: [(&str, &[u8]); 3] = [
    ("2.01", &[0x0f, 0x53, 0xe1, 0x3e, 0x04, 0x37, 0x12, 0x17, 0x60, 0x0f, 0x53, 0xe1]),
    ("2.10", &[0x4c, 0xd9, 0x2a, 0xb7, 0x28, 0x9b, 0xac, 0x07, 0x3e, 0x77, 0xec, 0x4c]),
    ("2.20", &[0x38, 0x50, 0x40, 0x28, 0x72, 0x4f, 0x21, 0x70, 0x3b, 0x73, 0x35, 0x38]),
];

pub struct WolfFile {
    /// Path inside the archive with "/" between folders, in the archive's own names.
    pub path: String,
    pub size: u64,
    addr: u64,
    press: Option<u64>,
    huff: Option<u64>,
    key: Option<[u8; 7]>,
}

enum Crypt {
    /// v5 / v6: one 12-byte key for everything.
    Old { key: [u8; 12], version: u16 },
    /// v8: each file carries its own 7-byte key.
    V8 { huff_kb: u8 },
}

pub struct Archive {
    file: File,
    data_start: u64,
    crypt: Crypt,
    pub files: Vec<WolfFile>,
    /// Which WOLF the key belongs to, e.g. "WOLF 3.14".
    pub label: String,
}

// ------------------------------------------------------------------ small helpers

fn u16le(b: &[u8], o: usize) -> Option<u16> {
    Some(u16::from_le_bytes(b.get(o..o + 2)?.try_into().ok()?))
}
fn u32le(b: &[u8], o: usize) -> Option<u32> {
    Some(u32::from_le_bytes(b.get(o..o + 4)?.try_into().ok()?))
}
fn u64le(b: &[u8], o: usize) -> Option<u64> {
    Some(u64::from_le_bytes(b.get(o..o + 8)?.try_into().ok()?))
}

fn read_at(f: &File, mut off: u64, buf: &mut [u8]) -> Result<(), String> {
    let mut done = 0;
    while done < buf.len() {
        match f.seek_read(&mut buf[done..], off) {
            Ok(0) => return Err(tr("The archive ends early.").into()),
            Ok(n) => {
                done += n;
                off += n as u64;
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(())
}

fn read_vec(f: &File, off: u64, len: u64) -> Result<Vec<u8>, String> {
    // Checked before making room for it: a damaged table can claim anything.
    let end = f.metadata().map_err(|e| e.to_string())?.len();
    if len > MAX_PICTURE as u64 || off.checked_add(len).is_none_or(|e| e > end) {
        return Err(tr("The archive's tables are damaged.").into());
    }
    let mut v = vec![0u8; len as usize];
    read_at(f, off, &mut v)?;
    Ok(v)
}

fn xor(data: &mut [u8], pos: u64, key: &[u8]) {
    let n = key.len();
    let mut j = (pos % n as u64) as usize;
    for b in data.iter_mut() {
        *b ^= key[j];
        j += 1;
        if j == n {
            j = 0;
        }
    }
}

fn crc32(data: &[u8]) -> u32 {
    static TABLE: std::sync::OnceLock<[u32; 256]> = std::sync::OnceLock::new();
    let t = TABLE.get_or_init(|| {
        let mut t = [0u32; 256];
        for (i, v) in t.iter_mut().enumerate() {
            let mut d = i as u32;
            for _ in 0..8 {
                d = if d & 1 != 0 { (d >> 1) ^ 0xedb8_8320 } else { d >> 1 };
            }
            *v = d;
        }
        t
    });
    let mut c = 0xffff_ffffu32;
    for b in data {
        c = t[((c ^ *b as u32) & 0xff) as usize] ^ (c >> 8);
    }
    c ^ 0xffff_ffff
}

/// DXA v8 KeyCreate: CRC32 of the even bytes and of the odd bytes.
fn key_create8(src: &[u8]) -> [u8; 7] {
    let mut s = src.to_vec();
    if s.len() < 4 {
        s.extend_from_slice(DEFAULT_KEY);
    }
    let even: Vec<u8> = s.iter().step_by(2).copied().collect();
    let odd: Vec<u8> = s.iter().skip(1).step_by(2).copied().collect();
    let (a, b) = (crc32(&even).to_le_bytes(), crc32(&odd).to_le_bytes());
    [a[0], a[1], a[2], a[3], b[0], b[1], b[2]]
}

/// DXA v5 / v6 KeyCreate: the key string repeated to 12 bytes, then scrambled.
fn key_create_old(src: Option<&[u8]>) -> [u8; 12] {
    let mut k = [0xaau8; 12];
    if let Some(s) = src.filter(|s| !s.is_empty()) {
        for (i, b) in k.iter_mut().enumerate() {
            *b = s[i % s.len()];
        }
    }
    k[0] = !k[0];
    k[1] = k[1].rotate_left(4);
    k[2] ^= 0x8a;
    k[3] = !k[3].rotate_left(4);
    k[4] = !k[4];
    k[5] ^= 0xac;
    k[6] = !k[6];
    k[7] = !k[7].rotate_right(3);
    k[8] = k[8].rotate_right(5);
    k[9] ^= 0x7f;
    k[10] = k[10].rotate_left(4) ^ 0xd6;
    k[11] ^= 0xcc;
    k
}

// ------------------------------------------------------------------ decompression

/// DxLib's LZ: a 9-byte header (unpacked size, packed size, escape byte), then literals and
/// escaped back references. Stops once `limit` bytes are out, and treats a short input as the end.
/// Refuses to unpack more than `max`.
fn lz_decode(src: &[u8], limit: usize, max: usize) -> Result<Vec<u8>, String> {
    let bad = || "The archive's compressed data is damaged.".to_string();
    let dest = u32le(src, 0).ok_or_else(bad)? as usize;
    let packed = u32le(src, 4).ok_or_else(bad)? as usize;
    let key = *src.get(8).ok_or_else(bad)?;
    let end = packed.min(src.len());
    let want = dest.min(limit);
    if want > max {
        return Err(bad());
    }
    // Grown as it goes: a damaged header can claim far more than the data holds.
    let mut out: Vec<u8> = Vec::with_capacity(want.min(src.len().saturating_mul(4)));
    let mut sp = 9;
    while sp < end && out.len() < want {
        let b = src[sp];
        if b != key {
            out.push(b);
            sp += 1;
            continue;
        }
        let Some(&c1) = src.get(sp + 1) else { break };
        if c1 == key {
            out.push(key);
            sp += 2;
            continue;
        }
        let mut code = c1 as u32;
        if code > key as u32 {
            code -= 1;
        }
        sp += 2;
        let mut run = code >> 3;
        if code & 4 != 0 {
            let Some(&x) = src.get(sp) else { break };
            run |= (x as u32) << 5;
            sp += 1;
        }
        run += 4;
        let back = match code & 3 {
            0 => {
                let Some(&x) = src.get(sp) else { break };
                sp += 1;
                x as usize
            }
            1 => {
                let Some(x) = u16le(src, sp) else { break };
                sp += 2;
                x as usize
            }
            2 => {
                let (Some(x), Some(&y)) = (u16le(src, sp), src.get(sp + 2)) else { break };
                sp += 3;
                x as usize | (y as usize) << 16
            }
            _ => return Err(bad()),
        } + 1;
        if back > out.len() {
            return Err(bad());
        }
        let start = out.len() - back;
        for k in 0..run as usize {
            let v = out[start + k];
            out.push(v);
        }
    }
    out.truncate(want);
    Ok(out)
}

/// No picture is this big unpacked, and no archive's tables or list of names.
const MAX_PICTURE: usize = 256 << 20;
const MAX_TABLE: usize = 64 << 20;
const MAX_FILES: usize = 500_000;
/// The longest name Windows allows takes about half of this.
const MAX_NAME: usize = 1024;

/// How much packed data is enough for the first `limit` unpacked bytes: at worst every byte
/// takes two, after the 9-byte header.
fn packed_enough(limit: usize) -> usize {
    limit.saturating_mul(2).saturating_add(64)
}

struct BitsMsb<'a> {
    b: &'a [u8],
    pos: usize,
}

impl BitsMsb<'_> {
    fn read(&mut self, n: u32) -> Option<u64> {
        let mut r = 0u64;
        for _ in 0..n {
            let byte = *self.b.get(self.pos >> 3)?;
            r = (r << 1) | ((byte >> (7 - (self.pos & 7))) & 1) as u64;
            self.pos += 1;
        }
        Some(r)
    }
}

/// DxLib's Huffman coder: a bit-packed table of 256 weights, then codes read low bit first.
/// The tree is rebuilt exactly as the encoder built it, ties included.
fn huffman_decode(src: &[u8], limit: usize, max: usize) -> Result<Vec<u8>, String> {
    let bad = || "The archive's compressed data is damaged.".to_string();
    let mut br = BitsMsb { b: src, pos: 0 };
    let n = br.read(6).ok_or_else(bad)? as u32 + 1;
    let original = br.read(n).ok_or_else(bad)?;
    let n = br.read(6).ok_or_else(bad)? as u32 + 1;
    br.read(n).ok_or_else(bad)?;
    let mut w = [0u16; 256];
    for i in 0..256 {
        let bits = (br.read(3).ok_or_else(bad)? as u32 + 1) * 2;
        let minus = br.read(1).ok_or_else(bad)?;
        let v = br.read(bits).ok_or_else(bad)? as u16;
        w[i] = if i == 0 {
            v
        } else if minus == 1 {
            w[i - 1].wrapping_sub(v)
        } else {
            w[i - 1].wrapping_add(v)
        };
    }
    let head = (br.pos + 7) / 8;

    let mut weight = [0u64; 511];
    let mut parent = [-1i32; 511];
    let mut child = [[-1i32; 2]; 511];
    for i in 0..256 {
        weight[i] = w[i] as u64;
    }
    let (mut data_num, mut node_num) = (256usize, 256usize);
    while data_num > 1 {
        let (mut m1, mut m2) = (-1i32, -1i32);
        let (mut seen, mut ni) = (0usize, 0usize);
        while seen < data_num {
            if parent[ni] != -1 {
                ni += 1;
                continue;
            }
            seen += 1;
            if m1 == -1 || weight[m1 as usize] > weight[ni] {
                m2 = m1;
                m1 = ni as i32;
            } else if m2 == -1 || weight[m2 as usize] > weight[ni] {
                m2 = ni as i32;
            }
            ni += 1;
        }
        weight[node_num] = weight[m1 as usize] + weight[m2 as usize];
        child[node_num] = [m1, m2];
        parent[m1 as usize] = node_num as i32;
        parent[m2 as usize] = node_num as i32;
        node_num += 1;
        data_num -= 1;
    }

    let data = &src[head.min(src.len())..];
    let want = (original as usize).min(limit);
    if want > max {
        return Err(bad());
    }
    // Every byte takes at least one bit, so a bigger claim is a damaged file or a wrong key.
    if want > data.len().saturating_mul(8) {
        return Err(bad());
    }
    let mut out = Vec::with_capacity(want);
    let mut bit = 0usize;
    for _ in 0..want {
        let mut node = 510usize;
        while node > 255 {
            let Some(&byte) = data.get(bit >> 3) else {
                return if out.len() >= want { Ok(out) } else { Err(bad()) };
            };
            let b = ((byte >> (bit & 7)) & 1) as usize;
            bit += 1;
            let c = child[node][b];
            if c < 0 {
                return Err(bad());
            }
            node = c as usize;
        }
        out.push(node as u8);
    }
    Ok(out)
}

// ------------------------------------------------------------------ tables

struct Layout {
    /// Width of the address fields: 4 before v6, 8 from v6.
    w: usize,
    file_head: usize,
    has_press: bool,
    has_huff: bool,
}

impl Layout {
    fn get(&self, b: &[u8], o: usize) -> Option<u64> {
        if self.w == 8 { u64le(b, o) } else { u32le(b, o).map(|v| v as u64) }
    }
    fn none(&self) -> u64 {
        if self.w == 8 { u64::MAX } else { u32::MAX as u64 }
    }
}

struct Tables<'a> {
    names: &'a [u8],
    files: &'a [u8],
    dirs: &'a [u8],
    lay: Layout,
    /// Bytes per character: 2 for UTF-16 archives.
    unit: usize,
    code_page: u32,
}

/// What a walk through the folders has come across so far.
#[derive(Default)]
struct Seen {
    dirs: HashSet<u64>,
    entries: usize,
    text: usize,
}

impl Tables<'_> {
    /// A NUL-terminated string in the name table. None if it goes on for too long to be a name.
    fn cstr(&self, off: usize) -> Option<&[u8]> {
        let s = self.names.get(off..)?;
        let mut i = 0;
        while i + self.unit <= s.len() {
            if i > MAX_NAME {
                return None;
            }
            if s[i..i + self.unit].iter().all(|b| *b == 0) {
                return Some(&s[..i]);
            }
            i += self.unit;
        }
        Some(s)
    }

    /// (upper-case name used for keys, the name as the author wrote it)
    fn name(&self, addr: u64) -> Option<(&[u8], String)> {
        let a = addr as usize;
        let len4 = u16le(self.names, a)? as usize;
        let upper = self.cstr(a + 4)?;
        let orig = self.cstr(a + 4 + len4 * 4)?;
        Some((upper, decode_name(orig, self.code_page)))
    }

    fn walk(
        &self,
        dir_off: u64,
        prefix: &str,
        chain: &[u8],
        base_key: Option<&[u8]>,
        depth: usize,
        seen: &mut Seen,
        out: &mut Vec<WolfFile>,
    ) -> Option<()> {
        if depth > 32 || !seen.dirs.insert(dir_off) {
            return Some(());
        }
        let w = self.lay.w;
        let d = dir_off as usize;
        let count = self.lay.get(self.dirs, d + 2 * w)?;
        let first = self.lay.get(self.dirs, d + 3 * w)? as usize;
        if count > 1_000_000 {
            return None;
        }
        let none = self.lay.none();
        for i in 0..count as usize {
            let f = first + i * self.lay.file_head;
            let name_addr = self.lay.get(self.files, f)?;
            let attr = self.lay.get(self.files, f + w)?;
            let p = f + 2 * w + 24;
            let addr = self.lay.get(self.files, p)?;
            let size = self.lay.get(self.files, p + w)?;
            let press = if self.lay.has_press { self.lay.get(self.files, p + 2 * w)? } else { none };
            let huff = if self.lay.has_huff { self.lay.get(self.files, p + 3 * w)? } else { none };
            let (upper, name) = self.name(name_addr)?;
            // Folders can share their entries, so a tiny archive could list millions.
            seen.entries += 1;
            seen.text += prefix.len() + name.len();
            if seen.entries > MAX_FILES || seen.text > MAX_TABLE {
                return None;
            }
            if attr & FILE_ATTRIBUTE_DIRECTORY != 0 {
                let mut c = upper.to_vec();
                c.extend_from_slice(chain);
                self.walk(addr, &format!("{prefix}{name}/"), &c, base_key, depth + 1, seen, out)?;
            } else {
                // The v8 per-file key: archive key, the file's name, then each folder up to the root.
                let key = base_key.map(|k| {
                    let mut s = k.to_vec();
                    s.extend_from_slice(upper);
                    s.extend_from_slice(chain);
                    s.truncate(2040);
                    key_create8(&s)
                });
                out.push(WolfFile {
                    path: format!("{prefix}{name}"),
                    size,
                    addr,
                    press: (press != none).then_some(press),
                    huff: (huff != none).then_some(huff),
                    key,
                });
            }
        }
        Some(())
    }

    fn list(&self, base_key: Option<&[u8]>) -> Option<Vec<WolfFile>> {
        // The root directory has no parent.
        let w = self.lay.w;
        if self.lay.get(self.dirs, w)? != self.lay.none() {
            return None;
        }
        let mut out = Vec::new();
        self.walk(0, "", &[], base_key, 0, &mut Seen::default(), &mut out)?;
        Some(out)
    }
}

fn decode_name(b: &[u8], code_page: u32) -> String {
    let enc = match code_page {
        65001 => encoding_rs::UTF_8,
        1200 => encoding_rs::UTF_16LE,
        936 => encoding_rs::GBK,
        949 => encoding_rs::EUC_KR,
        950 => encoding_rs::BIG5,
        _ => encoding_rs::SHIFT_JIS,
    };
    enc.decode_without_bom_handling(b).0.into_owned()
}

fn tables<'a>(buf: &'a [u8], file_start: u64, dir_start: u64, lay: Layout, code_page: u32) -> Option<Tables<'a>> {
    let (fs_, ds) = (file_start as usize, dir_start as usize);
    if fs_ > buf.len() || ds > buf.len() {
        return None;
    }
    Some(Tables { names: buf, files: &buf[fs_..], dirs: &buf[ds..], lay, unit: if code_page == 1200 { 2 } else { 1 }, code_page })
}

// ------------------------------------------------------------------ opening

/// A Pro v1 game keeps its archive key scrambled in a "special file" beside the archives.
fn pro_v1_key(data_dir: &Path) -> Option<Vec<u8>> {
    const NAMES: [&str; 5] = ["Game", "List", "Data2", "GameFile", "BasicData2"];
    const EXTS: [&str; 8] = ["wolf", "data", "pak", "bin", "assets", "content", "res", "resource"];
    for n in NAMES {
        for x in EXTS {
            // The key sits near the start; these names can also be archives of several GB.
            let Ok(f) = File::open(data_dir.join(format!("{n}.{x}"))) else { continue };
            let mut b = vec![0u8; 0x5CB8];
            if read_at(&f, 0, &mut b).is_err() || b[0] != 0xA0 {
                continue;
            }
            // MSVC rand(), seeded from the file.
            let mut seed = b[4] as u32;
            for v in b.iter_mut().skip(20) {
                seed = seed.wrapping_mul(214013).wrapping_add(2531011);
                *v ^= (((seed >> 16) & 0x7fff) >> 12) as u8;
            }
            let len = b[19] as usize;
            if len == 0 {
                continue;
            }
            let step = 0x58B1 / len;
            let key: Vec<u8> = (0..len).filter_map(|i| b.get(30 + i * step).copied()).collect();
            let key: Vec<u8> = key.into_iter().take_while(|c| *c != 0).collect();
            if !key.is_empty() {
                return Some(key);
            }
        }
    }
    None
}

/// Why an archive stays closed. `images::archive_notes` has the sentence for each.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Closed {
    /// Locked in a way Kura can't open yet, by its name.
    Encryption(String),
    /// Its key isn't one Kura knows.
    Key,
    /// It isn't a WOLF archive Kura knows.
    Unknown,
    /// Damaged, or it couldn't be read: a sentence of its own.
    Other(String),
}

impl From<String> for Closed {
    fn from(why: String) -> Closed {
        Closed::Other(why)
    }
}

pub fn open(path: &Path) -> Result<Archive, Closed> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let len = file.metadata().map_err(|e| e.to_string())?.len();
    if len < 32 {
        return Err(Closed::Other(tr("This archive is empty.").into()));
    }
    let mut head = vec![0u8; len.min(64) as usize];
    read_at(&file, 0, &mut head)?;
    if &head[0..2] == b"DX" && u16le(&head, 2) == Some(8) {
        open_v8(file, len, &head, path)
    } else {
        open_old(file, len, &head)
    }
}

fn open_v8(file: File, len: u64, head: &[u8], path: &Path) -> Result<Archive, Closed> {
    let short = || Closed::Other(tr("This archive's header is cut short.").into());
    let head_size = u32le(head, 4).ok_or_else(short)? as u64;
    let data_start = u64le(head, 8).ok_or_else(short)?;
    let name_start = u64le(head, 0x10).ok_or_else(short)?;
    let file_start = u64le(head, 0x18).ok_or_else(short)?;
    let dir_start = u64le(head, 0x20).ok_or_else(short)?;
    let code_page = u32le(head, 0x28).ok_or_else(short)?;
    let flags = u32le(head, 0x2c).ok_or_else(short)?;
    let huff_kb = *head.get(0x30).ok_or_else(short)?;
    let cv = (flags >> 16) as u16;
    let no_key = flags & 1 != 0;
    let no_press = flags & 2 != 0;

    if (331..1000).contains(&cv) || cv >= 1010 {
        let v = if cv >= 1010 { "WOLF Pro 2+".to_string() } else { format!("WOLF {}.{:02}", cv / 100, cv % 100) };
        return Err(Closed::Encryption(v));
    }
    if cv == 0x64 || cv == 0xC8 {
        return Err(Closed::Encryption("WOLF ChaCha20".into()));
    }
    if name_start >= len || head_size == 0 || head_size > MAX_TABLE as u64 || (!no_press && len - name_start > MAX_TABLE as u64) {
        return Err(short());
    }
    let region = if no_press {
        read_vec(&file, name_start, head_size.min(len - name_start))?
    } else {
        read_vec(&file, name_start, len - name_start)?
    };

    // Which key strings to try: the one named by the header first, then the rest.
    let mut candidates: Vec<(String, Option<Vec<u8>>)> = Vec::new();
    if no_key {
        candidates.push(("no key".into(), None));
    } else {
        let data_dir = path.parent().unwrap_or(Path::new("."));
        if cv == 1000 {
            if let Some(k) = pro_v1_key(data_dir) {
                candidates.push(("WOLF Pro".into(), Some(k)));
            }
        }
        for (v, name, k) in V8_KEYS.iter() {
            if *v == cv && cv != 0 {
                candidates.insert(0, (format!("WOLF {name}"), Some(k.to_vec())));
            } else {
                candidates.push((format!("WOLF {name}"), Some(k.to_vec())));
            }
        }
        if cv != 1000 {
            if let Some(k) = pro_v1_key(data_dir) {
                candidates.push(("WOLF Pro".into(), Some(k)));
            }
        }
    }

    for (label, ks) in candidates {
        let ks = ks.map(|mut k| {
            k.truncate(63);
            k
        });
        let mut buf = region.clone();
        if let Some(k) = &ks {
            xor(&mut buf, 0, &key_create8(k));
        }
        let table = if no_press {
            buf
        } else {
            let Ok(lz) = huffman_decode(&buf, usize::MAX, MAX_TABLE) else { continue };
            if u32le(&lz, 0).map(u64::from) != Some(head_size) {
                continue;
            }
            match lz_decode(&lz, usize::MAX, MAX_TABLE) {
                Ok(t) if t.len() as u64 == head_size => t,
                _ => continue,
            }
        };
        let lay = Layout { w: 8, file_head: 72, has_press: true, has_huff: true };
        let Some(t) = tables(&table, file_start, dir_start, lay, code_page) else { continue };
        let Some(files) = t.list(ks.as_deref()) else { continue };
        return Ok(Archive { file, data_start, crypt: Crypt::V8 { huff_kb }, files, label });
    }
    Err(Closed::Key)
}

fn open_old(file: File, len: u64, enc: &[u8]) -> Result<Archive, Closed> {
    let mut keys: Vec<(String, [u8; 12])> = Vec::new();
    // v6 headers have the high halves of four 64-bit offsets at zero, which hands over the
    // whole 12-byte key whatever string it came from.
    if enc.len() >= 0x20 {
        let mut k = [0u8; 12];
        k[0..4].copy_from_slice(&enc[0x0C..0x10]);
        k[4..8].copy_from_slice(&enc[0x1C..0x20]);
        k[8..12].copy_from_slice(&enc[0x14..0x18]);
        let label = OLD_KEYS.iter().find(|(_, s)| key_create_old(Some(s)) == k).map(|(n, _)| n.to_string()).unwrap_or("2.2x".into());
        keys.push((format!("WOLF {label}"), k));
    }
    for (n, s) in OLD_KEYS.iter() {
        keys.push((format!("WOLF {n}"), key_create_old(Some(s))));
    }
    keys.push(("no key".into(), key_create_old(None)));
    keys.push(("no key".into(), [0xff; 12]));
    keys.push(("plain".into(), [0; 12]));

    for (label, key) in keys {
        let mut h = enc.to_vec();
        xor(&mut h, 0, &key);
        if &h[0..2] != b"DX" {
            continue;
        }
        let Some(version) = u16le(&h, 2) else { continue };
        let (head_size, data_start, name_start, file_start, dir_start, code_page, lay) = if version == 6 {
            let (Some(a), Some(b), Some(c), Some(d), Some(e), Some(f)) =
                (u32le(&h, 4), u64le(&h, 8), u64le(&h, 0x10), u64le(&h, 0x18), u64le(&h, 0x20), u64le(&h, 0x28))
            else {
                continue;
            };
            (a as u64, b, c, d, e, f as u32, Layout { w: 8, file_head: 64, has_press: true, has_huff: false })
        } else if (1..=5).contains(&version) {
            let g = |o| u32le(&h, o).map(|v| v as u64);
            let (Some(a), Some(b), Some(c), Some(d), Some(e)) = (g(4), g(8), g(0xC), g(0x10), g(0x14)) else { continue };
            let cp = if version >= 4 { g(0x18).unwrap_or(932) as u32 } else { 932 };
            let fh = if version >= 2 { 44 } else { 40 };
            (a, b, c, d, e, cp, Layout { w: 4, file_head: fh, has_press: version >= 2, has_huff: false })
        } else {
            continue;
        };
        if head_size == 0 || head_size > MAX_TABLE as u64 || name_start.saturating_add(head_size) > len {
            continue;
        }
        let Ok(mut table) = read_vec(&file, name_start, head_size) else { continue };
        xor(&mut table, if version >= 5 { 0 } else { name_start }, &key);
        let Some(t) = tables(&table, file_start, dir_start, lay, code_page) else { continue };
        let Some(files) = t.list(None) else { continue };
        return Ok(Archive { file, data_start, crypt: Crypt::Old { key, version }, files, label });
    }
    Err(Closed::Unknown)
}

// ------------------------------------------------------------------ reading

impl Archive {
    /// The file's bytes as the author saved them. With a limit, only that many leading
    /// bytes are wanted, which lets picture sizes be read without unpacking the whole file.
    pub fn read(&self, f: &WolfFile, limit: Option<usize>) -> Result<Vec<u8>, String> {
        let limit = limit.unwrap_or(usize::MAX);
        let pos = self.data_start.saturating_add(f.addr);
        match &self.crypt {
            Crypt::Old { key, version } => {
                let kpos = |p: u64| if *version >= 5 { f.size } else { p };
                match f.press {
                    Some(press) => {
                        let mut raw = read_vec(&self.file, pos, press.min(packed_enough(limit) as u64))?;
                        xor(&mut raw, kpos(pos), key);
                        lz_decode(&raw, limit, MAX_PICTURE)
                    }
                    None => {
                        let mut raw = read_vec(&self.file, pos, f.size.min(limit as u64))?;
                        xor(&mut raw, kpos(pos), key);
                        Ok(raw)
                    }
                }
            }
            Crypt::V8 { huff_kb } => {
                let k = f.key;
                let conv = |d: &mut [u8], p: u64| {
                    if let Some(k) = &k {
                        xor(d, p, k);
                    }
                };
                let packed = match f.huff {
                    None => {
                        let n = f.press.unwrap_or(f.size);
                        let n = n.min(if f.press.is_none() { limit } else { packed_enough(limit) } as u64);
                        let mut raw = read_vec(&self.file, pos, n)?;
                        conv(&mut raw, f.size);
                        raw
                    }
                    Some(huff) => {
                        let total = f.press.unwrap_or(f.size);
                        let part = *huff_kb as u64 * 1024;
                        let split = *huff_kb != 0xff && total > part * 2;
                        // A short prefix never reaches past the first part.
                        let need = if f.press.is_some() { packed_enough(limit) } else { limit };
                        let prefix_only = split && need as u64 <= part;
                        let need = if split && !prefix_only { usize::MAX } else { need };
                        // No code is longer than 255 bits, and the table in front takes under 700 bytes.
                        let mut raw = read_vec(&self.file, pos, huff.min(need.saturating_mul(32).saturating_add(1024) as u64))?;
                        conv(&mut raw, f.size);
                        let dec = huffman_decode(&raw, need, MAX_PICTURE)?;
                        if !split || prefix_only {
                            dec
                        } else {
                            // Only the first and last `part` bytes were Huffman coded; the middle
                            // follows them as it is.
                            let p = part as usize;
                            if dec.len() < p * 2 {
                                return Err(tr("The archive's compressed data is damaged.").into());
                            }
                            let mid_len = total - part * 2;
                            let mut mid = read_vec(&self.file, pos.saturating_add(huff), mid_len)?;
                            conv(&mut mid, f.size.wrapping_add(huff));
                            let mut all = Vec::with_capacity(total as usize);
                            all.extend_from_slice(&dec[..p]);
                            all.extend_from_slice(&mid);
                            all.extend_from_slice(&dec[p..p * 2]);
                            all
                        }
                    }
                };
                if f.press.is_some() {
                    lz_decode(&packed, limit, MAX_PICTURE)
                } else {
                    let mut v = packed;
                    v.truncate(limit.min(f.size as usize));
                    Ok(v)
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn small_file(name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("kura-{name}-{}.wolf", std::process::id()));
        fs::write(&p, bytes).unwrap();
        p
    }

    /// A plain v8 archive: header, names, files, folders, with nothing packed.
    fn v8(names: &[u8], files: &[u8], dirs: &[u8]) -> Vec<u8> {
        let mut b = vec![0u8; 0x40];
        let (f, d) = (names.len() as u64, (names.len() + files.len()) as u64);
        b[0..2].copy_from_slice(b"DX");
        b[2] = 8;
        b[4..8].copy_from_slice(&((names.len() + files.len() + dirs.len()) as u32).to_le_bytes());
        b[8..16].copy_from_slice(&0x40u64.to_le_bytes());
        b[16..24].copy_from_slice(&0x40u64.to_le_bytes());
        b[24..32].copy_from_slice(&f.to_le_bytes());
        b[32..40].copy_from_slice(&d.to_le_bytes());
        b[0x28..0x2c].copy_from_slice(&932u32.to_le_bytes());
        b[0x2c] = 3;
        b[0x30] = 0xff;
        for part in [names, files, dirs] {
            b.extend_from_slice(part);
        }
        b
    }

    fn row(values: &[u64]) -> Vec<u8> {
        values.iter().flat_map(|v| v.to_le_bytes()).collect()
    }

    const NAME: &[u8] = b"\x01\0\0\0A\0\0\0a\0\0\0";

    #[test]
    fn claims_past_the_end_are_refused() {
        // One file that says it is 200 MB, in an archive of a few hundred bytes.
        let file = row(&[0, 0, 0, 0, 0, 0, 200 << 20, u64::MAX, u64::MAX]);
        let p = small_file("claim", &v8(NAME, &file, &row(&[0, u64::MAX, 1, 0])));
        let a = open(&p).unwrap();
        assert_eq!((a.files.len(), a.files[0].path.as_str()), (1, "a"));
        assert!(a.read(&a.files[0], None).is_err());
        assert!(a.read(&a.files[0], Some(32)).is_ok_and(|b| b.len() == 32));
        drop(a);
        let _ = fs::remove_file(p);
    }

    /// Asking for a picture's first bytes must not read all of a file that is packed far too big.
    #[test]
    fn the_first_bytes_never_read_the_whole_file() {
        // 64 bytes unpacked, 64 packed, and every byte as common as the next.
        let bits: String = format!("{:06b}{:07b}{:06b}{:07b}000000001{}", 6, 64, 6, 64, format!("{:03b}0{:02b}", 0, 0).repeat(255));
        let mut packed: Vec<u8> = bits.as_bytes().chunks(8).map(|b| b.iter().enumerate().fold(0, |v, (i, c)| v | (c - b'0') << (7 - i))).collect();
        packed.extend(0..64u8);
        let whole = huffman_decode(&packed, usize::MAX, MAX_PICTURE).unwrap();
        assert_eq!(whole.len(), 64);
        let (names, dirs) = (NAME, row(&[0, u64::MAX, 1, 0]));
        let at = (names.len() + 72 + dirs.len()) as u64;
        let archive = |huff: u64| {
            let mut b = v8(names, &row(&[0, 0, 0, 0, 0, at, 64, u64::MAX, huff]), &dirs);
            b.extend_from_slice(&packed);
            b.resize(b.len() + 4096, 0);
            b
        };
        for claimed in [packed.len() as u64, 200 << 20] {
            let p = small_file("huff", &archive(claimed));
            let a = open(&p).unwrap();
            assert_eq!(a.read(&a.files[0], Some(32)).as_deref(), Ok(&whole[..32]), "{claimed}");
            assert_eq!(a.read(&a.files[0], None).is_ok(), claimed < 4096);
            drop(a);
            let _ = fs::remove_file(p);
        }
    }

    #[test]
    fn folders_sharing_entries_are_refused() {
        // 1,000 entries, every one a folder with the same 1,000 entries.
        let n = 1000u64;
        let files: Vec<u8> = (0..n).flat_map(|i| row(&[0, FILE_ATTRIBUTE_DIRECTORY, 0, 0, 0, (i + 1) * 32, 0, u64::MAX, u64::MAX])).collect();
        let dirs: Vec<u8> = (0..=n).flat_map(|_| row(&[0, u64::MAX, n, 0])).collect();
        let p = small_file("share", &v8(NAME, &files, &dirs));
        assert!(open(&p).is_err());
        let _ = fs::remove_file(p);
    }

    #[test]
    fn unpacking_has_a_limit() {
        let mut lz = (100u32 << 20).to_le_bytes().to_vec();
        lz.extend_from_slice(&20u32.to_le_bytes());
        lz.extend_from_slice(&[7, b'x', b'y', b'z']);
        assert!(lz_decode(&lz, usize::MAX, MAX_TABLE).is_err());
        assert_eq!(lz_decode(&lz, 2, MAX_TABLE).unwrap(), b"xy");
    }

    /// Every picture's first bytes, read the short way, must match the whole file. Prints counts only.
    /// KURA_WOLF_TEST="folder;folder" cargo test --release prefixes_agree -- --ignored --nocapture
    #[test]
    #[ignore]
    fn prefixes_agree() {
        let Ok(dirs) = std::env::var("KURA_WOLF_TEST") else { return };
        let mut stack: Vec<std::path::PathBuf> = dirs.split(';').map(Into::into).collect();
        let (mut archives, mut closed, mut pictures, mut wrong) = (0, 0, 0, 0);
        while let Some(d) = stack.pop() {
            for e in fs::read_dir(&d).into_iter().flatten().flatten() {
                let p = e.path();
                if e.file_type().is_ok_and(|t| t.is_dir()) {
                    stack.push(p);
                } else if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("wolf")) {
                    let Ok(a) = open(&p) else {
                        closed += 1;
                        continue;
                    };
                    archives += 1;
                    let is_pic = |f: &&WolfFile| [".png", ".jpg", ".bmp"].iter().any(|x| f.path.to_lowercase().ends_with(x)) && f.size > 0;
                    let pics: Vec<&WolfFile> = a.files.iter().filter(is_pic).collect();
                    for f in pics.iter().step_by(pics.len() / 30 + 1) {
                        pictures += 1;
                        let full = a.read(f, None).unwrap_or_default();
                        let good = [32usize, 5000, 256 * 1024].iter().all(|n| a.read(f, Some(*n)).is_ok_and(|h| h == full[..full.len().min(*n)]));
                        if full.len() as u64 != f.size || !good {
                            wrong += 1;
                        }
                    }
                }
            }
        }
        println!("{archives} archives opened, {closed} not, {pictures} pictures checked, {wrong} wrong");
        assert_eq!(wrong, 0);
    }

    /// KURA_WOLF_TEST=folder cargo test wolf -- --nocapture --ignored
    #[test]
    #[ignore]
    fn open_real_archives() {
        let Ok(dir) = std::env::var("KURA_WOLF_TEST") else { return };
        let mut stack = vec![std::path::PathBuf::from(dir)];
        while let Some(d) = stack.pop() {
            let Ok(rd) = fs::read_dir(&d) else { continue };
            for e in rd.flatten() {
                let p = e.path();
                if p.is_dir() {
                    stack.push(p);
                } else if p.extension().map(|x| x.eq_ignore_ascii_case("wolf")).unwrap_or(false) {
                    let t = std::time::Instant::now();
                    match open(&p) {
                        Ok(a) => {
                            let imgs: Vec<&WolfFile> = a.files.iter().filter(|f| {
                                let l = f.path.to_lowercase();
                                l.ends_with(".png") || l.ends_with(".jpg") || l.ends_with(".bmp")
                            }).collect();
                            let mut ok = 0;
                            let mut fail = Vec::new();
                            for f in imgs.iter().take(6) {
                                match a.read(f, None) {
                                    Ok(b) if b.len() as u64 == f.size && (b.starts_with(b"\x89PNG") || b.starts_with(&[0xFF, 0xD8]) || b.starts_with(b"BM")) => ok += 1,
                                    Ok(b) => fail.push(format!("{} len {} vs {} head {:02x?}", f.path, b.len(), f.size, &b[..b.len().min(8)])),
                                    Err(e) => fail.push(format!("{}: {e}", f.path)),
                                }
                                // prefix read must agree with the full read
                                if let (Ok(h), Ok(b)) = (a.read(f, Some(64)), a.read(f, None)) {
                                    if !b.starts_with(&h) { fail.push(format!("{} prefix mismatch", f.path)); }
                                }
                            }
                            println!("OK  {} [{}] {} files, {} images, sample {}/{} {:?} {:?}", p.display(), a.label, a.files.len(), imgs.len(), ok, imgs.len().min(6), t.elapsed(), fail);
                        }
                        Err(e) => println!("ERR {} {e:?}", p.display()),
                    }
                }
            }
        }
    }
}

