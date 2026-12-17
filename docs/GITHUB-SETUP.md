# Creating the GitHub repo (one time)

On github.com → **New repository**:

- **Owner / name:** `PranjalSahu295` / `SilkGet`
- **Description:** paste this:
  `SilkGet: free open-source download manager & media downloader for Windows. IDM / FDM alternative: multi-connection downloads, resume, browser extension, YouTube, Instagram & Pinterest video downloader.`
- **Public**
- Do **not** add a README, .gitignore or licence (we already have them).

After it is created, on the repo page → ⚙ next to **About**:

- **Website:** leave empty for now.
- **Topics:** add these:
  `download-manager` `idm-alternative` `fdm-alternative` `internet-download-manager` `video-downloader` `media-downloader` `youtube-downloader` `instagram-downloader` `pinterest-downloader` `yt-dlp` `windows` `chrome-extension` `downloader` `accelerator` `open-source`
- Tick **Releases**.

## First release

Repo → **Releases** → **Draft a new release**:

- **Tag:** `v1.0.0`. The app compares this with its own version, so always start the tag with `v` and bump it for each new release.
- **Title:** `SilkGet 1.0.0`
- **Attach:** `build\out\SilkGet-Setup.exe`. The file name must contain "Setup": the app's auto-update looks for it.
- **Text:** paste the short install steps from `docs/INSTALL.md`.

## Getting found ("IDM alternative" searches)

- The repo name, description and topics above are what GitHub and Google read first.
- List SilkGet on **alternativeto.net** as an alternative to *Internet Download Manager* and *Free Download Manager*. That site ranks very high for "X alternative" searches.
- Post it where people ask for IDM alternatives, for example Reddit r/software, r/windows and r/opensource, with a short GIF.
- Stars help ranking, so ask friends who use it to star the repo.
