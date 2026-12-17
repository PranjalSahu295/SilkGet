"""SilkGet - the desktop app.

One process: the download server (sia_server, 127.0.0.1:9615, the extension talks to it)
+ the main window (pywebview / Edge WebView2, HTML in ui/) + the small windows
(New download, Download complete) + a tray icon.

Run:   py sia_app.py            (or pythonw sia_app.py for no console)
       py sia_app.py --tray     start hidden in the tray (used by "Start with Windows")
"""
import json, os, re, subprocess, sys, threading, time, urllib.request

import webview

import sia_server as S

UI_DIR = os.path.join(S.BUNDLE, "ui")
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
main = None                       # the main window
tray = None
quitting = False
maxed = False


def page(name):
    return os.path.join(UI_DIR, name)


# ---------------------------------------------------------------- start with Windows
def launch_cmd():
    if S.FROZEN:
        return f'"{sys.executable}" --tray'
    pyw = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
    return f'"{pyw if os.path.exists(pyw) else sys.executable}" "{os.path.abspath(__file__)}" --tray'


def autostart_get():
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            winreg.QueryValueEx(k, S.APP_NAME)
            return True
    except OSError:
        return False


def autostart_set(on):
    import winreg
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as k:
        if on:
            winreg.SetValueEx(k, S.APP_NAME, 0, winreg.REG_SZ, launch_cmd())
        else:
            try:
                winreg.DeleteValue(k, S.APP_NAME)
            except OSError:
                pass
    return autostart_get()


# ---------------------------------------------------------------- main window API (JS: pywebview.api.*)
class MainApi:
    def status(self):
        return {"jobs": S.all_status(), "typical": S.typical_speed()}

    def check_update(self):
        return check_update()

    def install_update(self, url):
        return install_update(url)

    def boot(self):
        return {"settings": S.settings, "autostart": autostart_get(), "name": S.APP_NAME, "version": S.APP_VERSION,
                "tools": {"ytdlp": bool(S.YTDLP), "ffmpeg": bool(S.FFMPEG), "js": bool(S.DENO or S.NODE)}}

    def control(self, action, jid):
        return S.control(action, jid)

    def control_all(self, action):
        for j in S.all_status():
            if (action == "pause" and j["state"] == "downloading") or (action == "resume" and j["state"] == "paused"):
                S.control(action, j["id"])
        return True

    def clear_finished(self):
        for j in S.all_status():
            if j["state"] in ("done", "cancelled", "error"):
                S.control("remove", j["id"])
        return True

    def set_settings(self, d):
        st = S.update_settings(d or {})
        if "theme" in (d or {}):
            for w in webview.windows:
                if w is not main:
                    try:
                        w.evaluate_js(f"window.applyTheme && applyTheme({json.dumps(st['theme'])})")
                    except Exception:
                        pass
        return st

    def autostart(self, on):
        return autostart_set(bool(on))

    def choose_folder(self):
        got = choose_folder(S.folder())
        if got:
            S.update_settings({"folder": got})
        return S.settings

    def open_folder(self):
        os.startfile(S.folder())

    def formats(self, url):
        try:
            return S.list_formats(url)
        except Exception as e:                      # not a video page -> plain file
            return {"error": str(e)}

    def add(self, url, opt=None, title=""):
        url = (url or "").strip()
        if not url.startswith(("http://", "https://")):
            return {"error": "Paste a link that starts with http:// or https://"}
        info = {"url": url, "kind": "file", "noask": True, "title": title or ""}
        if opt:
            info.update(kind="page", format=opt.get("format", ""), audio=opt.get("audio", ""),
                        label=opt.get("label", ""), size=opt.get("size") or 0)
        return S.public(S.start(info))

    def win(self, action):
        if action == "min":
            main.minimize()
        elif action == "max":
            toggle_max(main)
        elif action == "close":
            main.hide() if S.settings.get("close_to_tray", True) and tray else quit_app()

    def quit(self):
        quit_app()


# ---------------------------------------------------------------- small windows
_dlg_lock = threading.Lock()


class DialogApi:
    """API of one small window. answer() ends it."""
    def __init__(self, kind, payload):
        self._kind, self._payload, self._ev, self._res, self._win = kind, payload, threading.Event(), None, None

    def init(self):
        return {"kind": self._kind, "data": self._payload, "theme": S.settings.get("theme"), "name": S.APP_NAME}

    def answer(self, res):
        self._res = res
        self._ev.set()
        threading.Thread(target=self._win.destroy, daemon=True).start()

    def browse(self, path):
        d, n = os.path.split(path or "")
        got = self._win.create_file_dialog(webview.FileDialog.SAVE, directory=d or S.folder(), save_filename=n)
        if not got:
            return None
        return os.path.normpath(got if isinstance(got, str) else got[0])

    def open(self, path, folder=False):
        if folder:
            import subprocess
            subprocess.Popen(["explorer", "/select,", path])
        elif os.path.exists(path):
            os.startfile(path)

    def win(self, action):
        if action == "min":
            self._win.minimize()
        elif action == "close":
            self.answer(None)


def run_dialog(kind, payload, w, h):
    api = DialogApi(kind, payload)
    with _dlg_lock:                                 # one small window at a time, like before
        win = webview.create_window(S.APP_NAME, page(f"{kind}.html"), js_api=api, width=w, height=h,
                                    resizable=False, frameless=True, easy_drag=False, on_top=True,
                                    background_color=bg_color())
        api._win = win
        win.events.closed += lambda: api._ev.set()
        win.events.shown += lambda: (center_on_screen(win), bring_front(win))
        api._ev.wait()
    return api._res


def bg_color():
    t = S.settings.get("theme") or {}
    return "#fbf9f3" if t.get("mode") == "light" else "#040b08"


class AppWindows:
    """Drop-in for sia_dialog: the server calls these from its worker threads."""
    @staticmethod
    def ask_save(name, size, url, folder, what="", options=None, selected=None, speed=0, title=None, **_):
        res = run_dialog("new", {"name": name, "folder": folder, "size": size, "url": url, "what": what,
                                 "options": options, "selected": selected, "speed": speed, "title": title or ""},
                         560, 640 if options else 470)
        if not res or not res.get("path"):
            return None
        return os.path.normpath(res["path"]), bool(res.get("remember")), res.get("choice")

    @staticmethod
    def done(path, size, took=0, **_):
        res = run_dialog("done", {"path": path, "name": os.path.basename(path), "size": size, "took": took}, 480, 340)
        return bool(res and res.get("never"))

    @staticmethod
    def choose_folder(initial):
        return choose_folder(initial)

    @staticmethod
    def show_main():
        show_main()


def choose_folder(initial):
    got = main.create_file_dialog(webview.FileDialog.FOLDER, directory=initial or "")
    if not got:
        return None
    return os.path.normpath(got if isinstance(got, str) else got[0])


# ---------------------------------------------------------------- window placement (Win32)
class _RECT(__import__("ctypes").Structure):
    _fields_ = [(n, __import__("ctypes").c_long) for n in ("left", "top", "right", "bottom")]


def _hwnd(win):
    try:
        return int(str(win.native.Handle)) if getattr(win, "native", None) else None
    except Exception:
        return None


def _work_area(hwnd=None):
    """Screen area without the taskbar, on the monitor under the mouse (or the window's monitor)."""
    import ctypes
    u = ctypes.windll.user32

    class MI(ctypes.Structure):
        _fields_ = [("cbSize", ctypes.c_ulong), ("rcMonitor", _RECT), ("rcWork", _RECT), ("dwFlags", ctypes.c_ulong)]
    if hwnd:
        mon = u.MonitorFromWindow(hwnd, 2)
    else:
        pt = (ctypes.c_long * 2)()
        u.GetCursorPos(pt)
        mon = u.MonitorFromPoint(ctypes.c_int64((pt[1] << 32) | (pt[0] & 0xFFFFFFFF)), 2)
    mi = MI(); mi.cbSize = ctypes.sizeof(MI)
    u.GetMonitorInfoW(mon, ctypes.byref(mi))
    return mi.rcWork


def center_on_screen(win):
    """Small windows open in the middle of the screen the mouse is on."""
    try:
        import ctypes
        u = ctypes.windll.user32
        h = _hwnd(win)
        if not h:
            return
        r = _RECT(); u.GetWindowRect(h, ctypes.byref(r))
        w, ht = r.right - r.left, r.bottom - r.top
        a = _work_area()
        x = a.left + (a.right - a.left - w) // 2
        y = a.top + (a.bottom - a.top - ht) // 2
        u.SetWindowPos(h, 0, x, y, 0, 0, 0x0001 | 0x0004 | 0x0010)   # NOSIZE | NOZORDER | NOACTIVATE
    except Exception as e:
        S.log(f"center: {e}")


_normal_rect = None


def toggle_max(win):
    """Frameless windows maximize with a gap, so fill the screen (minus the taskbar) ourselves."""
    global maxed, _normal_rect
    try:
        import ctypes
        u = ctypes.windll.user32
        h = _hwnd(win)
        if not maxed:
            r = _RECT(); u.GetWindowRect(h, ctypes.byref(r))
            _normal_rect = (r.left, r.top, r.right - r.left, r.bottom - r.top)
            a = _work_area(h)
            u.SetWindowPos(h, 0, a.left, a.top, a.right - a.left, a.bottom - a.top, 0x0004)
        elif _normal_rect:
            u.SetWindowPos(h, 0, *_normal_rect, 0x0004)
        maxed = not maxed
    except Exception as e:
        S.log(f"max: {e}")
        win.restore() if maxed else win.maximize()
        maxed = not maxed


def bring_front(win):
    """Windows only lets the active app take the focus. A download that starts from the browser
    must still show its window on top, so tap Alt (this unlocks SetForegroundWindow) and raise it."""
    try:
        import ctypes
        u = ctypes.windll.user32
        hwnd = int(str(win.native.Handle)) if hasattr(win, "native") and win.native else None
        if not hwnd:
            return
        u.keybd_event(0x12, 0, 0, 0)               # Alt down
        u.keybd_event(0x12, 0, 2, 0)               # Alt up
        u.ShowWindow(hwnd, 9)                      # SW_RESTORE
        u.SetForegroundWindow(hwnd)
        u.BringWindowToTop(hwnd)
    except Exception as e:
        S.log(f"bring_front: {e}")


def show_main():
    if not main:
        return
    main.show()
    main.restore()
    bring_front(main)


# ---------------------------------------------------------------- tray
def tray_image():
    from PIL import Image
    return Image.open(os.path.join(UI_DIR, "icon.png")).resize((64, 64), Image.LANCZOS)


def start_tray():
    global tray
    try:
        import pystray
    except ImportError:
        return
    menu = pystray.Menu(
        pystray.MenuItem(f"Open {S.APP_NAME}", lambda: show_main(), default=True),
        pystray.MenuItem("Pause all", lambda: MainApi().control_all("pause")),
        pystray.MenuItem("Resume all", lambda: MainApi().control_all("resume")),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Quit", lambda: quit_app()))
    tray = pystray.Icon(S.APP_NAME, tray_image(), S.APP_NAME, menu)
    tray.run_detached()


# ---------------------------------------------------------------- updates (GitHub Releases)
def _ver(v):
    return tuple(int(x) for x in re.findall(r"\d+", v or "")[:3]) or (0,)


def check_update():
    """Ask GitHub for the newest release. Returns {"available": bool, "version", "notes", "url"}."""
    if not S.UPDATE_REPO:
        return {"available": False, "error": "Updates are not set up yet"}
    try:
        req = urllib.request.Request(f"https://api.github.com/repos/{S.UPDATE_REPO}/releases/latest",
                                     headers={"User-Agent": f"{S.APP_NAME}/{S.APP_VERSION}",
                                              "Accept": "application/vnd.github+json"})
        rel = json.load(urllib.request.urlopen(req, timeout=15))
        tag = rel.get("tag_name") or ""
        exes = [a for a in rel.get("assets", []) if a.get("name", "").lower().endswith(".exe")]
        exe = next((a for a in exes if "setup" in a["name"].lower()), exes[0] if exes else None)
        newer = _ver(tag) > _ver(S.APP_VERSION)
        return {"available": bool(newer and exe), "version": tag.lstrip("vV"), "current": S.APP_VERSION,
                "notes": (rel.get("body") or "")[:600], "url": exe and exe.get("browser_download_url"),
                "size": exe and exe.get("size")}
    except Exception as e:
        return {"available": False, "error": str(e)[:200]}


def install_update(url):
    """Download the new installer next to the app's data and run it. The installer stops this app itself."""
    if not (url and url.startswith(f"https://github.com/{S.UPDATE_REPO}/releases/download/")):
        return {"ok": False, "error": "Not a SilkGet release file"}
    try:
        dest = os.path.join(S.DATA, "SilkGet-Update.exe")
        req = urllib.request.Request(url, headers={"User-Agent": f"{S.APP_NAME}/{S.APP_VERSION}"})
        with urllib.request.urlopen(req, timeout=60) as r, open(dest + ".part", "wb") as f:
            while True:
                b = r.read(1 << 20)
                if not b:
                    break
                f.write(b)
        os.replace(dest + ".part", dest)
        S.log(f"update: running {dest}")
        for j in S.all_status():                    # keep running downloads resumable
            if j["state"] == "downloading":
                S.control("pause", j["id"])
        S.persist()
        subprocess.Popen([dest], cwd=S.DATA, creationflags=0x00000008)   # DETACHED_PROCESS
        return {"ok": True}
    except Exception as e:
        return {"ok": False, "error": str(e)[:200]}


def quit_app():
    global quitting
    quitting = True
    for j in S.all_status():                        # keep unfinished files resumable
        if j["state"] == "downloading":
            S.control("pause", j["id"])
    time.sleep(0.6)
    S.persist()
    if tray:
        try:
            tray.stop()
        except Exception:
            pass
    os._exit(0)


def on_closing():
    if quitting:
        return True
    if S.settings.get("close_to_tray", True) and tray:
        main.hide()
        return False
    quit_app()


# ---------------------------------------------------------------- clipboard (IDM-style: copy a link -> SilkGet offers it)
LINK_EXT = (".zip", ".rar", ".7z", ".tar", ".gz", ".exe", ".msi", ".iso", ".apk", ".dmg", ".mp4", ".mkv", ".mov", ".avi",
            ".webm", ".mp3", ".wav", ".flac", ".m4a", ".pdf", ".psd", ".prproj", ".aep", ".mogrt", ".cube", ".ttf", ".otf",
            ".m3u8", ".mpd", ".torrent")
VIDEO_SITES = ("youtube.com/watch", "youtu.be/", "youtube.com/shorts", "instagram.com/reel", "instagram.com/p/",
               "pinterest.", "pin.it/", "x.com/", "twitter.com/", "vimeo.com/", "tiktok.com/", "facebook.com/")


def clip_text():
    import ctypes
    u, k = ctypes.windll.user32, ctypes.windll.kernel32
    u.GetClipboardData.restype = ctypes.c_void_p
    k.GlobalLock.restype = ctypes.c_void_p
    k.GlobalLock.argtypes = k.GlobalUnlock.argtypes = [ctypes.c_void_p]
    if not u.OpenClipboard(None):
        return ""
    try:
        h = u.GetClipboardData(13)                  # CF_UNICODETEXT
        if not h:
            return ""
        p = k.GlobalLock(h)
        try:
            return ctypes.wstring_at(p)[:2048] if p else ""
        finally:
            k.GlobalUnlock(h)
    finally:
        u.CloseClipboard()


def looks_like_download(t):
    t = t.strip()
    if " " in t or "\n" in t or not t.startswith(("http://", "https://")):
        return False
    low = t.lower().split("#")[0]
    path = low.split("?")[0]
    return path.endswith(LINK_EXT) or any(s in low for s in VIDEO_SITES)


def watch_clipboard():
    import ctypes
    seq, seen = ctypes.windll.user32.GetClipboardSequenceNumber(), set()
    while True:
        time.sleep(0.7)
        n = ctypes.windll.user32.GetClipboardSequenceNumber()
        if n == seq:
            continue
        seq = n
        if not S.settings.get("clipboard", True):
            continue
        try:
            t = clip_text().strip()
        except Exception:
            continue
        if t in seen or not looks_like_download(t):
            continue
        seen.add(t)
        show_main()
        main.evaluate_js(f"window.openAdd && openAdd({json.dumps(t)}, true)")


# ---------------------------------------------------------------- start
def already_running():
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{S.PORT}/show", data=b"{}",
                                     headers={"Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=3).read()
    except Exception:
        pass


def main_entry():
    global main
    srv = S.make_server()
    if not srv:                                     # SilkGet is already open: bring it to the front
        already_running()
        return
    S.UI = AppWindows
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    hidden = "--tray" in sys.argv
    main = webview.create_window(S.APP_NAME, page("app.html"), js_api=MainApi(), width=1180, height=760,
                                 min_size=(980, 640), frameless=True, easy_drag=False, hidden=hidden,
                                 background_color=bg_color())
    main.events.closing += on_closing
    start_tray()
    threading.Thread(target=watch_clipboard, daemon=True).start()
    webview.start(gui="edgechromium", private_mode=False,
                  storage_path=os.path.join(S.DATA, "webview"), debug="--debug" in sys.argv)
    quit_app()


if __name__ == "__main__":
    main_entry()
