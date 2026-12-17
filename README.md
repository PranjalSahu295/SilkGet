<p align="center"><img src="docs/icon.png" width="112" alt="SilkGet icon"></p>

<h1 align="center">SilkGet — Download Manager &amp; Media Downloader for Windows</h1>
<p align="center"><b>A free, open-source download manager and video downloader.</b><br>
A modern alternative to IDM (Internet Download Manager) and FDM (Free Download Manager):<br>
multi-connection downloads, pause and resume, browser integration and one-click video saving.</p>

<p align="center"><a href="https://github.com/PranjalSahu295/SilkGet/releases/latest"><b>⬇ Download SilkGet for Windows</b></a> · <a href="docs/INSTALL.md">Install guide</a></p>

---

## What it does

- **Fast downloads:** up to 8 connections per file, with live speed and time left ("all done at 13:50").
- **Pause and resume:** even after closing the app or restarting the PC.
- **Catches browser downloads:** zip, exe, pdf, mp4 and more go to SilkGet instead of the browser.
- **Paste a link:** press `Ctrl + V` anywhere in the app, or copy a download link and SilkGet offers to save it.
- **Save videos:** a *Download this video* button appears on videos in your browser.
  - YouTube: choose the quality (1080p, 720p, audio only…).
  - Instagram and Pinterest: best quality, video with sound, in one MP4.
- **Turn it off per website:** from the extension popup or the app's Settings.
- **Looks good:** live silk background, 6 colours, light/dark mode, sharp or soft corners.
- **Stays out of the way:** lives in the tray and can start with Windows.

## Why SilkGet? (IDM and FDM alternative)

Looking for an **IDM alternative** or an **FDM alternative**? SilkGet does the everyday jobs people use them for, for free:

| | SilkGet |
|---|---|
| Price | Free, forever. No trial, no serial key, no ads |
| Source code | Open source (MIT) |
| Speed | Splits each file into up to 8 parts and downloads them at once |
| Resume | Pause, close the app, restart the PC: continue where you stopped |
| Browser integration | Chrome, Edge, Brave and other Chromium browsers |
| Video download button | On videos in the browser, like IDM's video panel |
| YouTube | Pick 1080p, 720p, audio only (MP3/M4A)… |
| Instagram and Pinterest | Best quality, video with sound, in one MP4 |
| Look | Modern design, 6 colours, dark and light mode |

SilkGet is not made by, or connected to, the makers of Internet Download Manager or Free Download Manager. Their names are used only to compare.

## Install

👉 **[Step-by-step install guide](docs/INSTALL.md)**

Short version:

1. Download **`SilkGet-Setup.exe`** from the [latest release](https://github.com/PranjalSahu295/SilkGet/releases/latest).
2. Run it. If Windows shows *"Windows protected your PC"*, click **More info → Run anyway** (the app is not code-signed yet).
3. Add the browser extension once: `chrome://extensions` → **Developer mode** on → **Load unpacked** → choose the folder the installer opens.

Needs Windows 10 or 11 (64-bit) and Chrome, Edge, Brave or another Chromium browser. No Python or anything else is needed: everything is inside the installer.

## Build it yourself

You need Windows, Python 3.12+, and `ffmpeg`, `ffprobe` and `node` on your PATH.

```powershell
py -m pip install pywebview pystray pillow numpy yt-dlp pyinstaller
powershell -ExecutionPolicy Bypass -File build\build.ps1
```

The installer is written to `build\out\SilkGet-Setup.exe`.

To run from source without building: `py sia_app.py`.

| Part | File |
|---|---|
| App window, tray, small windows | `sia_app.py`, `ui/` |
| Local server the extension talks to (127.0.0.1:9615) | `sia_server.py` |
| Download engine (multi-connection, resume) | `sia_dl.py` |
| Browser extension | `extension/` |
| Installer | `build/` |

## Please use it fairly

SilkGet does not break DRM or copy protection and never will. Only download what you have the right to download, and follow each website's terms.

## Credits and licences

SilkGet is open source under the [MIT licence](LICENSE).

It ships with these tools, each under its own licence (copies are in the `licenses` folder of the install):

- [yt-dlp](https://github.com/yt-dlp/yt-dlp): Unlicense.
- [FFmpeg](https://ffmpeg.org): GPL. Source at ffmpeg.org.
- [Node.js](https://nodejs.org): MIT.
- Fonts: Bricolage Grotesque and Fragment Mono, under the SIL Open Font License.

Made by **Pranjal**.
