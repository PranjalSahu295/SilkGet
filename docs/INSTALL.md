# Installing SilkGet — step by step

Takes about 2 minutes. You need Windows 10 or 11 (64-bit) and Chrome, Edge, Brave or another Chromium browser.

## 1. Download

Go to the [latest release](https://github.com/PranjalSahu295/SilkGet/releases/latest) and download **`SilkGet-Setup.exe`** (about 270 MB, because it includes everything SilkGet needs).

## 2. Run the installer

1. Double-click `SilkGet-Setup.exe`.
2. Windows may show a blue box: **"Windows protected your PC"**. This happens because SilkGet is new and not code-signed yet.
   Click **More info**, then **Run anyway**.
3. Wait a few seconds. SilkGet installs for your user only, so no admin password is needed.
4. When it finishes:
   - SilkGet opens.
   - A message explains the extension step.
   - The **extension folder** opens in File Explorer. Keep it open for step 3.

SilkGet is now in the Start menu and on your desktop, and its icon sits in the tray (bottom-right, near the clock).

## 3. Add the browser extension (one time)

The extension adds the *Download this video* button and sends browser downloads to SilkGet.

1. In Chrome, open `chrome://extensions`. In Edge, open `edge://extensions`.
2. Turn on **Developer mode**:
   - Chrome: top right.
   - Edge: left side.
3. Click **Load unpacked**.
4. Choose the extension folder that opened in step 2. If you closed it, it is here:
   `%LOCALAPPDATA%\Programs\SilkGet\extension`
   (paste that into the folder box and press Enter).
5. Click the puzzle icon in the toolbar and **pin** SilkGet.

If Chrome shows a **"Disable developer mode extensions"** warning when it starts, click the **✕** to close it. Do not click *Disable*.

## 4. Try it

- **Any download link:** copy it, open SilkGet, press `Ctrl + V`, then **Download**.
- **A video:** play it in the browser, then click **Download this video** on the video.
- **YouTube:** pick the quality you want.
- **Instagram or Pinterest:** pick **Best quality · MP4 with sound**.

Files go to `Downloads\SilkGet`. You can change this in **Settings**.

## Updating

Download the new `SilkGet-Setup.exe` and run it. It installs over the old version and keeps your settings and download list.

After updating, open `chrome://extensions` and press the **↻ reload** button on SilkGet.

## Uninstalling

Open **Settings → Apps → Installed apps**, find **SilkGet**, and click **Uninstall**.

Then remove the extension from `chrome://extensions`.

## Problems?

| Problem | Fix |
|---|---|
| No download button on a video | Refresh the page. Check that SilkGet is running (tray icon). In the extension popup, check that SilkGet is **on** for that website. |
| "Open the SilkGet app first" | Start SilkGet from the Start menu. |
| A website's downloads should stay in the browser | Extension popup → switch **SilkGet on this site** off, or add it in the app: **Settings → Websites where SilkGet stays off**. |
| Instagram says "Open this post first" | Open the post (click its date) or the reel, then try again. Make sure you are logged in to Instagram in that browser. |
