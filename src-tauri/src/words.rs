// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 invictus-1. Additional terms under section 7: see ADDITIONAL-TERMS.md

//! What Kura says, in the language of whoever reads it. The English text is the key; a missing translation
//! stays English. `lang/*.json` hold the rest, and `words_list.rs` finds every key and checks them.
//! The page has the same functions in `ui/words.js`.
//!
//! In a key, `{n}` is a place to fill, and what follows `||` is a hint for translators that nobody sees.

use std::{collections::HashMap, fmt::Display, sync::OnceLock};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lang {
    En,
    De,
    Es,
    Ru,
    Zh,
    Ja,
    Ko,
}

impl Lang {
    pub const ALL: [Self; 7] = [Self::En, Self::De, Self::Es, Self::Ru, Self::Zh, Self::Ja, Self::Ko];

    pub fn tag(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::De => "de",
            Self::Es => "es",
            Self::Ru => "ru",
            Self::Zh => "zh",
            Self::Ja => "ja",
            Self::Ko => "ko",
        }
    }

    /// `de`, `de-AT` or `zh_Hans_CN`. None if Kura doesn't speak it.
    pub fn from_tag(tag: &str) -> Option<Self> {
        let first = tag.split(['-', '_', '.']).next().unwrap_or("");
        Self::ALL.into_iter().find(|l| l.tag().eq_ignore_ascii_case(first))
    }

    /// The one chosen in Settings. None: the same as Windows, also for anything that isn't a language Kura speaks.
    pub fn chosen(settings: &serde_json::Value) -> Option<Self> {
        settings.get("language")?.as_str().and_then(Self::from_tag)
    }

    /// The language Windows itself is shown in.
    fn from_windows() -> Self {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetUserDefaultUILanguage() -> u16;
        }
        Self::from_id(unsafe { GetUserDefaultUILanguage() })
    }

    fn from_id(id: u16) -> Self {
        // The lower ten bits are the language, the others where it's spoken.
        match id & 0x3ff {
            0x07 => Self::De,
            0x0a => Self::Es,
            0x19 => Self::Ru,
            0x04 => Self::Zh,
            0x11 => Self::Ja,
            0x12 => Self::Ko,
            _ => Self::En,
        }
    }

    /// The file with its texts, and of English the one with its two forms for counting.
    fn file(self) -> &'static str {
        match self {
            Self::En => include_str!("../../lang/en.json"),
            Self::De => include_str!("../../lang/de.json"),
            Self::Es => include_str!("../../lang/es.json"),
            Self::Ru => include_str!("../../lang/ru.json"),
            Self::Zh => include_str!("../../lang/zh.json"),
            Self::Ja => include_str!("../../lang/ja.json"),
            Self::Ko => include_str!("../../lang/ko.json"),
        }
    }

    /// How many forms a counted thing has.
    #[cfg(test)]
    pub fn forms(self) -> usize {
        match self {
            Self::Ru => 3,
            Self::Zh | Self::Ja | Self::Ko => 1,
            _ => 2,
        }
    }

    /// Which of them belongs to `n`.
    fn form(self, n: usize) -> usize {
        match self {
            Self::Ru if n % 10 == 1 && n % 100 != 11 => 0,
            Self::Ru if (2..=4).contains(&(n % 10)) && !(12..=14).contains(&(n % 100)) => 1,
            Self::Ru => 2,
            Self::Zh | Self::Ja | Self::Ko => 0,
            _ => (n != 1) as usize,
        }
    }
}

#[cfg(not(test))]
mod now {
    use super::Lang;
    use std::sync::atomic::{AtomicU8, Ordering::Relaxed};

    static NOW: AtomicU8 = AtomicU8::new(0);

    pub fn set(l: Lang) {
        NOW.store(l as u8, Relaxed);
    }

    pub fn lang() -> Lang {
        Lang::ALL[NOW.load(Relaxed) as usize]
    }
}

/// Tests run side by side, so each has its own, and starts in English.
#[cfg(test)]
mod now {
    use super::Lang;
    use std::cell::Cell;

    thread_local!(static NOW: Cell<Lang> = const { Cell::new(Lang::En) });

    pub fn set(l: Lang) {
        NOW.set(l);
    }

    pub fn lang() -> Lang {
        NOW.get()
    }
}

pub use now::{lang, set};

/// The language that was chosen, or else the one of Windows.
pub fn speak(chosen: Option<Lang>) {
    set(chosen.unwrap_or_else(|| system(crate::test_data().is_some() || crate::setup::test_dir().is_some(), std::env::var("KURA_LANG").ok())));
}

/// Kura with a shelf made for a test speaks English on every PC, unless the test asks for another
/// language, or for "windows".
fn system(testing: bool, asked: Option<String>) -> Lang {
    match asked {
        Some(tag) if testing && tag != "windows" => Lang::from_tag(&tag).unwrap_or(Lang::En),
        None if testing => Lang::En,
        _ => Lang::from_windows(),
    }
}

enum Said {
    One(String),
    Counted(Vec<String>),
}

type Table = HashMap<String, Said>;

/// Each read once, when its language is first used, and then kept.
fn table(l: Lang) -> &'static Table {
    static TABLES: [OnceLock<Table>; Lang::ALL.len()] = [const { OnceLock::new() }; Lang::ALL.len()];
    TABLES[l as usize].get_or_init(|| {
        let all: serde_json::Map<String, serde_json::Value> = serde_json::from_str(l.file()).unwrap_or_default();
        let said = |v| match v {
            serde_json::Value::String(s) => Some(Said::One(s)),
            serde_json::Value::Array(a) => Some(Said::Counted(a.iter().filter_map(|f| Some(f.as_str()?.to_string())).collect())),
            _ => None,
        };
        all.into_iter().filter_map(|(k, v)| Some((k, said(v)?))).collect()
    })
}

/// What is shown of a key in English.
fn plain(key: &str) -> &str {
    key.split_once("||").map_or(key, |(text, _)| text)
}

pub fn tr(key: &'static str) -> &'static str {
    match table(lang()).get(key) {
        Some(Said::One(text)) => text,
        _ => plain(key),
    }
}

/// `fill("Couldn't save {file}", &[("file", &name)])`
pub fn fill(key: &'static str, with: &[(&str, &dyn Display)]) -> String {
    put(tr(key), with)
}

/// `count("{n} archives", 3, &[])`: `{n}` is the number, and the form fits it.
pub fn count(key: &'static str, n: usize, with: &[(&str, &dyn Display)]) -> String {
    let from = |l: Lang| match table(l).get(key) {
        Some(Said::Counted(forms)) => forms.get(l.form(n)).or(forms.last()).map(String::as_str),
        _ => None,
    };
    let mut all = with.to_vec();
    all.push(("n", &n));
    put(from(lang()).or_else(|| from(Lang::En)).unwrap_or(plain(key)), &all)
}

/// Fills the places of a text. What is put in is never looked at again: a folder may be called `{n}`.
fn put(text: &str, with: &[(&str, &dyn Display)]) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(text.len() + 32);
    let mut rest = text;
    while let Some(at) = rest.find('{') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let place = rest.find('}').and_then(|end| Some((end, with.iter().find(|w| w.0 == &rest[1..end])?)));
        match place {
            Some((end, w)) => {
                let _ = write!(out, "{}", w.1);
                rest = &rest[end + 1..];
            }
            None => {
                out.push('{');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// Whole sentences, one after the other. Those left empty don't count.
pub fn sentences(all: &[String]) -> String {
    let all: Vec<_> = all.iter().map(String::as_str).filter(|s| !s.is_empty()).collect();
    all.join(if matches!(lang(), Lang::Zh | Lang::Ja) { "" } else { " " })
}

/// For the page: the language, its texts, and English's forms for counting, as JSON.
pub fn json() -> String {
    let l = lang();
    format!(r#"{{"lang":"{}","table":{},"en":{}}}"#, l.tag(), l.file().trim(), Lang::En.file().trim())
}

/// Runs before the page's own scripts, so its first words are the right ones already.
pub fn script() -> String {
    format!("window.KURA_WORDS = {};", json())
}

/// Another language, chosen in Settings, or the one of Windows. The page gets its words back. Not async: two
/// quick choices are answered in their order.
#[tauri::command]
pub fn words(chosen: String) -> tauri::ipc::Response {
    speak(Lang::from_tag(&chosen));
    tauri::ipc::Response::new(json())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn languages_are_found() {
        for (tag, l) in [("de-AT", Some(Lang::De)), ("zh-TW", Some(Lang::Zh)), ("zh_Hans_CN", Some(Lang::Zh)), ("KO", Some(Lang::Ko)), ("en-GB", Some(Lang::En)), ("pt-BR", None), ("", None), ("deu", None)] {
            assert_eq!(Lang::from_tag(tag), l, "{tag}");
        }
        // German in Austria, Spanish in Mexico, Chinese in Taiwan, Portuguese in Brazil.
        for (id, l) in [(0x0409, Lang::En), (0x0c07, Lang::De), (0x080a, Lang::Es), (0x0419, Lang::Ru), (0x0404, Lang::Zh), (0x0411, Lang::Ja), (0x0412, Lang::Ko), (0x0416, Lang::En)] {
            assert_eq!(Lang::from_id(id), l);
        }
    }

    #[test]
    fn a_damaged_choice_means_the_same_as_windows() {
        use serde_json::json;
        assert_eq!(Lang::chosen(&json!({ "language": "ja" })), Some(Lang::Ja));
        for odd in [json!({}), json!(null), json!({ "language": "" }), json!({ "language": "klingon" }), json!({ "language": 7 }), json!({ "language": ["de"] })] {
            assert_eq!(Lang::chosen(&odd), None, "{odd}");
        }
    }

    #[test]
    fn a_test_never_depends_on_this_pc() {
        assert_eq!(system(true, None), Lang::En);
        assert_eq!(system(true, Some("ru".into())), Lang::Ru);
        assert_eq!(system(true, Some("windows".into())), Lang::from_windows());
        assert_eq!(system(false, Some("ru".into())), Lang::from_windows());
    }

    #[test]
    fn russian_counts_by_the_last_digits() {
        let forms: Vec<_> = [1, 21, 101, 2, 4, 22, 0, 5, 11, 12, 14, 111, 112].map(|n| Lang::Ru.form(n)).into();
        assert_eq!(forms, [0, 0, 0, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2]);
        assert_eq!([0, 1, 2].map(|n| Lang::De.form(n)), [1, 0, 1]);
        assert_eq!([0, 1, 2].map(|n| Lang::Ja.form(n)), [0, 0, 0]);
    }

    #[test]
    fn places_are_filled_once() {
        assert_eq!(put("{a} of {b}, {c}", &[("a", &"{b}"), ("b", &2)]), "{b} of 2, {c}");
        assert_eq!(put("100 { {}", &[]), "100 { {}");
        assert_eq!(fill("Open||button", &[]), "Open");
        assert_eq!(count("{n} made-up things", 3, &[]), "3 made-up things");
    }

    /// The page's half reads the same files, so what it gets has to be whole.
    #[test]
    fn the_page_gets_its_words_in_every_language() {
        for l in Lang::ALL {
            set(l);
            let all: serde_json::Value = serde_json::from_str(&json()).unwrap();
            assert_eq!(all["lang"], l.tag());
            assert!(all["en"]["{n} games"].is_array());
            assert!(l == Lang::En || all["table"]["Settings"].is_string(), "{l:?}");
        }
    }
}
