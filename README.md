<div align="center">

<img src="docs/social.jpg" width="100%" alt="Kura 蔵: a beautiful shelf for all your games">

### [⬇ Download for Windows](https://github.com/invictus-1/Kura/releases/latest)

Free · No account · Nothing leaves your PC

**Want the whole suite?** [Get Seikatsu](https://github.com/invictus-1/Seikatsu/releases/latest): one installer for every app, and it keeps them up to date.

</div>

Kura gives the games you bought outside Steam a home. Point it at the folder they are in, and they are on the shelf. [Install](#install) · [Build](#build)

<img src="docs/kura.webp" width="100%" alt="Kura picking a game, changing themes, and showing games as spines on a shelf">

- 🎮 **Every game on one shelf.** Kura finds the covers, starts the games, and counts your plays.
- 🎲 **Can't decide?** "Pick for me" riffles through the shelf and gives unfinished games first pick.
- 📚 **Boxes, spines or a list.** Covers keep their own shape, and spines take the colours of their cover.
- 🖼️ **Made for RPG Maker fans.** Kura began as a way to look at the artwork inside RPG Maker and WOLF RPG games. That part is still here, switched off until you want it.
- ⚡ **Quick.** The shelf is on screen in about half a second with 1,500 games on it.
- 🌏 **English, Deutsch, Español, Русский, 中文, 日本語 and 한국어.** In the language of Windows, or the one you choose in Settings.

## Fifteen themes

Each has its own scene, shelves and lettering, with petals, sparks or fireflies drifting by. Movement can be switched off.

<img src="docs/themes.webp" width="100%" alt="Kura in all fifteen themes: Storehouse, Festival, Candy Shop, Dungeon, Arcade, Quest, Indigo, Wisteria, Tea Hills, Ink, White Walls, Blossom, Autumn, Summer Sky and Pocket">

| A game up close | The whole shelf as spines |
|:---:|:---:|
| <img src="docs/screenshots/shelf.webp" alt="A game's details beside the shelf"> | <img src="docs/screenshots/spines.webp" alt="Games standing on the shelf with their spines out"> |

*The games in these pictures are made up.*

## Install

<img src="docs/screenshots/setup.webp" width="430" align="right" alt="Kura's setup, with the shelf filled">

Run the setup. It installs for your account only, with no administrator. It isn't signed with a paid certificate, so Windows may warn the first time: choose **More info**, then **Run anyway**.

Windows 10 or 11, 64-bit.

<br clear="right">

## Good to know

- **A library** is a folder with each game in a folder of its own. Add as many as you like, or drop a folder on the window.
- **Covers** come from a picture in the game's folder, from a covers folder you choose in Settings, or from one you set by hand.
- **Game pictures** are off at first. Switch them on in Settings to view the artwork inside a game and save it. The game's own files are never changed. Works with RPG Maker MV and MZ, and WOLF RPG 2.01 to 3.14. WOLF RPG 3.31 and later and Pro v2 don't open yet. Use this for games you own. The artwork still belongs to the people who made it.
- **Your shelf** is kept in `%APPDATA%\Kura`. Removing Kura keeps it, unless you tick the box. Your games are never touched.
- **When something goes wrong**, Settings, then **Problems** lists what it was and what to try. It never names your games, folders or pictures, and it's never sent anywhere. The list is in `%LOCALAPPDATA%\Kura`, keeps 30 days, and goes when you remove Kura.

| | |
| --- | --- |
| Search | Ctrl+F |
| Boxes, spines, list | Ctrl+1, Ctrl+2, Ctrl+3 |
| Play the selected game | Enter |
| Open a game's pictures, when switched on | Ctrl+O |
| Themes and settings | Ctrl+, |
| Look for new games | F5 |
| Show or hide the rail | Ctrl+B |
| In an open picture | arrows to step, wheel to zoom, 1 for actual size, 0 to fit, F11 for full screen |

## Part of the 生活 Suite

<a href="https://github.com/invictus-1/Seikatsu/releases/latest"><img src="https://raw.githubusercontent.com/invictus-1/Seikatsu/main/docs/banner.svg" width="100%" alt="Seikatsu: one home for the whole suite"></a>

Kura is one of the apps in the 生活 Suite. [**Seikatsu**](https://github.com/invictus-1/Seikatsu/releases/latest) is the hub: pick the apps you want, install them together, and update them all from one window. [See the whole suite](https://github.com/invictus-1/Seikatsu).

## Build

Needs Rust (stable, MSVC), Node and PowerShell 7. `npm install`, then `pwsh -File scripts/build.ps1` makes `dist/Kura-Setup-<version>.exe`. The setup and Kura are the same program: its file name decides which one opens.

- `src-tauri/`: the Rust side (Tauri 2). `library.rs` finds and starts games, `images.rs` and `packs.rs` read pictures, `problems.rs` keeps the list of problems, `setup.rs` is the installer
- `ui/`: the window, in plain HTML, CSS and JavaScript. `themes.js` draws the scenes, `pictures.js` shows the pictures inside a game
- `design/`: the design system. `python scripts/tokens.py` checks every theme's contrast and writes `ui/tokens.css`
- `dev/`: `python dev/serve.py` shows the window in a browser with made-up games, at http://localhost:4180/ui/index.html

`Kura.exe <game folder>` opens that game's pictures if they are switched on, and `Kura.exe --settings` opens Settings. `KURA_DATA` gives a test its own shelf, and `KURA_TEST_DIR` keeps a test install in one folder.

## Licence

Kura is free software under the [GPLv3](LICENSE) with [additional terms](ADDITIONAL-TERMS.md). Use it, change it and share it. If you share it, include the source code, keep the credits, and don't pass it off as your own. The fonts are under the [SIL Open Font License](ui/fonts/OFL.txt).

**Kura is free, and this page is its only home.** If you paid someone for it, the money didn't go to the people who made it.
