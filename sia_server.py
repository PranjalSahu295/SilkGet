"""SilkGet - local server the Chrome extension talks to.

Like IDM's IDMMsgHost + IDMan pair: the browser extension finds links and
playing videos, then hands them here. This server listens ONLY on
127.0.0.1:9615 and only accepts requests from a Chrome extension (web pages
cannot fake the Origin header), so a website cannot start downloads.

  kind "file"   -> sia_dl.Downloader (multi-connection, resumable)
  kind "stream" -> yt-dlp (HLS .m3u8 / DASH .mpd, fragments in parallel, ffmpeg merges)
  kind "page"   -> yt-dlp on the page URL (YouTube, Instagram, X, Vimeo ... best quality)

Run:  py sia_server.py        (or double-click Start SilkGet.bat)
Files go to the default folder (settings.json), or wherever the Save As window says
"""
import itertools, json, os, re, shutil, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sia_dl import Downloader  # noqa: E402
import sia_dialog  # noqa: E402

PORT = int(os.environ.get("SIA_PORT", 9615))    # SIA_PORT / SIA_DATA: for testing next to a running SilkGet
APP_NAME = "SilkGet"                                 # one place to rename the app
APP_VERSION = "1.0.0"                                # bump for every GitHub release (tag v1.0.0)
UPDATE_REPO = "PranjalSahu295/SilkGet"                                   # "owner/repo" on GitHub; empty = update check off
FROZEN = getattr(sys, "frozen", False)             # running from the installed .exe
HERE = os.path.dirname(os.path.abspath(__file__))
BUNDLE = getattr(sys, "_MEIPASS", HERE)            # where ui/ and tools/ live
# settings, download list and log: next to the code while developing, %APPDATA%\SilkGet when installed
DATA = os.environ.get("SIA_DATA") or (os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), APP_NAME) if FROZEN else HERE)
os.makedirs(DATA, exist_ok=True)
SETTINGS_FILE = os.path.join(DATA, "settings.json")
DEFAULTS = {"folder": os.path.join(os.path.expanduser("~"), "Downloads", APP_NAME), "ask": True, "done_window": True,
            "takeover": True, "close_to_tray": True, "clipboard": True, "off_sites": [],
            "theme": {"color": "emerald", "mode": "dark", "corners": "sharp", "motion": "live"}}
UI = sia_dialog                                     # the app swaps in its own windows (sia_windows)


def load_settings():
    st = dict(DEFAULTS)
    try:
        st.update(json.load(open(SETTINGS_FILE, encoding="utf-8")))
    except (OSError, ValueError):
        pass
    return st


settings = load_settings()


def save_settings():
    with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
        json.dump(settings, f, indent=2)


def folder():
    os.makedirs(settings["folder"], exist_ok=True)
    return settings["folder"]

jobs, jobs_lock, ids = {}, threading.Lock(), itertools.count(1)
LOG = os.path.join(DATA, "sia_server.log")
log_lock = threading.Lock()


def log(msg):
    """Keep a small log next to the app, so problems can be read later."""
    with log_lock:
        try:
            if os.path.exists(LOG) and os.path.getsize(LOG) > 1_000_000:
                os.replace(LOG, LOG + ".old")
            with open(LOG, "a", encoding="utf-8") as f:
                f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")
        except OSError:
            pass


def find_tool(name):
    for d in (os.path.join(BUNDLE, "tools"), os.path.join(os.path.dirname(sys.executable), "tools")):
        if os.path.isfile(os.path.join(d, name + ".exe")):
            return os.path.join(d, name + ".exe")
    p = shutil.which(name)
    if p:
        return p
    for root in (os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WinGet\Packages"),):
        for dirpath, _, files in os.walk(root):
            if name + ".exe" in files:
                return os.path.join(dirpath, name + ".exe")
    return None


YTDLP, FFMPEG, NODE = find_tool("yt-dlp"), find_tool("ffmpeg"), find_tool("node")


DENO = find_tool("deno")


def js_args():
    # YouTube now sends a JavaScript challenge; yt-dlp needs a JS engine to solve it,
    # otherwise video data comes back "403 Forbidden". The installed app ships Deno; a dev PC has Node.js.
    if DENO:
        return ["--js-runtimes", f"deno:{DENO}"]
    return ["--js-runtimes", f"node:{NODE}"] if NODE else []


formats_cache = {}


def is_youtube(url):
    return re.search(r"(^|\.)(youtube\.com|youtu\.be)(/|$|:)", re.sub(r"^https?://", "", url).split("/")[0] + "/") is not None


def cookie_file(jar):
    """Write the browser's cookies for this site to a private temp file in the
    Netscape format yt-dlp reads (--cookies). Deleted right after use."""
    if not jar:
        return None
    import tempfile
    fd, path = tempfile.mkstemp(prefix="sia-cookies-", suffix=".txt")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write("# Netscape HTTP Cookie File\n")
        for c in jar:
            dom = c.get("domain") or ""
            if not dom or "\t" in c.get("value", "") or "\n" in c.get("value", ""):
                continue
            sub = "FALSE" if c.get("hostOnly") else "TRUE"
            if sub == "TRUE" and not dom.startswith("."):
                dom = "." + dom
            f.write("\t".join([dom, sub, c.get("path") or "/", "TRUE" if c.get("secure") else "FALSE",
                               str(int(c.get("expires") or 0)), c.get("name", ""), c.get("value", "")]) + "\n")
    return path


def drop(path):
    if path:
        try:
            os.remove(path)
        except OSError:
            pass
# best H.264 video + AAC audio (opens everywhere, Premiere included); else whatever is best
BEST_EDIT = "bv*[vcodec^=avc1]+ba[ext=m4a]/bv*[vcodec^=avc1]+ba/bv*+ba/b"


def is_social(url):
    """Sites whose player plays separate video / audio pieces: always fetch the post through yt-dlp."""
    host = re.sub(r"^https?://", "", url).split("/")[0].lower()
    return re.search(r"(^|\.)(instagram\.com|pinterest\.[a-z.]+|pin\.it)$", host) is not None


def list_formats(url, jar=None, ua=None):
    """Ask yt-dlp what qualities a page has, like IDM's quality menu."""
    hit = formats_cache.get(url)
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    if is_youtube(url):          # YouTube works without them; account cookies risk the account
        jar, ua = None, None
    cfile = cookie_file(jar)
    extra = (["--cookies", cfile] if cfile else []) + (["--user-agent", ua] if ua else [])
    try:
        p = _run_json(url, extra)
    finally:
        drop(cfile)
    return _parse_formats(url, p)


def _run_json(url, extra):
    return subprocess.run([YTDLP, "-J", "--no-playlist", "--no-warnings", *js_args(), *extra, url],
                       env=dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1"), stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8",
                       errors="replace", timeout=120, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _parse_formats(url, p):
    if p.returncode != 0:
        err = [l for l in p.stderr.splitlines() if l.startswith("ERROR")]
        raise RuntimeError(err[-1] if err else "yt-dlp could not read this page")
    data = json.loads(p.stdout)
    fmts = data.get("formats") or []
    size = lambda f: f.get("filesize") or f.get("filesize_approx") or 0
    audios = [f for f in fmts if f.get("vcodec") == "none" and f.get("acodec") not in (None, "none")]
    m4a = [f for f in audios if (f.get("acodec") or "").startswith("mp4a")] or audios
    m4a = [f for f in m4a if "drc" not in f.get("format_id", "")] or m4a   # skip volume-squashed copies
    best_audio = max(m4a, key=lambda f: f.get("abr") or f.get("tbr") or 0) if m4a else None
    if is_social(url):                               # Instagram / Pinterest: just the best file with sound
        vids = [f for f in fmts if f.get("vcodec") != "none" and (f.get("height") or f.get("width"))]
        with_sound = [f for f in vids if f.get("acodec") not in (None, "none")]
        pool = vids     # yt-dlp joins the sharpest picture with the sound
        top = max(pool, key=lambda f: ((f.get("height") or 0) * (f.get("width") or 0), f.get("tbr") or 0)) if pool else {}
        res = min(top.get("height") or 0, top.get("width") or top.get("height") or 0)
        total = size(top) + (size(best_audio) if best_audio and top.get("acodec") in (None, "none") else 0)
        _ = with_sound
        options = [{"label": f"Best quality{f' · {res}p' if res else ''} · MP4 with sound", "format": BEST_EDIT,
                    "size": total, "kind": "video"},
                   {"label": "Audio only · MP3", "format": "ba/b", "size": size(best_audio) if best_audio else 0,
                    "kind": "audio", "audio": "mp3"}]
        result = {"title": data.get("title"), "duration": data.get("duration"), "options": options}
        formats_cache[url] = (time.time(), result)
        return result
    options = [{"label": "Best · H.264 (Premiere-ready)", "format": BEST_EDIT, "size": 0, "kind": "video"}]
    heights = sorted({f["height"] for f in fmts if f.get("height") and f.get("vcodec") not in (None, "none")}, reverse=True)
    for h in heights:
        pool = [f for f in fmts if f.get("height") == h and f.get("vcodec") not in (None, "none")
                and f.get("protocol", "https").startswith("http") and "m3u8" not in f.get("protocol", "")] \
            or [f for f in fmts if f.get("height") == h and f.get("vcodec") not in (None, "none")]
        pick = max(pool, key=lambda f: ((f.get("vcodec") or "").startswith("avc1"), f.get("tbr") or 0))
        fmt, total = pick["format_id"], size(pick)
        if pick.get("acodec") in (None, "none") and best_audio:
            fmt += "+" + best_audio["format_id"]; total += size(best_audio)
        codec = (pick.get("vcodec") or "").split(".")[0]
        codec_name = {"avc1": "H.264", "vp09": "VP9", "vp9": "VP9", "av01": "AV1", "hev1": "H.265", "hvc1": "H.265"}.get(codec, codec.upper())
        fps = pick.get("fps") or 0
        label = f"{h}p" + (f" {int(fps)}fps" if fps >= 50 else "") + f" · MP4 · {codec_name}"
        options.append({"label": label, "format": fmt, "size": total, "kind": "video",
                        "note": "" if codec_name == "H.264" else "may not open in Premiere"})
    h264 = [o for o in options[1:] if "H.264" in o["label"]]
    if h264:
        options[0]["size"] = h264[0]["size"]
        options[0]["label"] = f"Best · {h264[0]['label'].split(' ·')[0]} H.264 (Premiere-ready)"
    if best_audio:
        options.append({"label": "Audio only · M4A", "format": "ba[ext=m4a]/ba", "size": size(best_audio), "kind": "audio"})
        options.append({"label": "Audio only · MP3", "format": "ba/b", "size": size(best_audio), "kind": "audio", "audio": "mp3"})
    result = {"title": data.get("title"), "duration": data.get("duration"), "options": options}
    formats_cache[url] = (time.time(), result)
    return result


def safe_name(s, fallback="video"):
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", s or "").strip(" .")
    return s[:120] or fallback


def unique(path):
    base, ext = os.path.splitext(path)
    i = 1
    while os.path.exists(path) or os.path.exists(path + ".part"):
        path = f"{base} ({i}){ext}"; i += 1
    return path


def typical_speed():
    """Average speed of the last few finished downloads (bytes/s), for time estimates."""
    with jobs_lock:
        done = [j for j in jobs.values() if j.get("state") == "done" and j.get("finished") and j.get("total")]
    done.sort(key=lambda j: -j["finished"])
    rates = [j["total"] / max(1.0, j["finished"] - (j.get("began") or j["started"])) for j in done[:5]]
    live = sum(j.get("speed") or 0 for j in jobs.values() if j.get("state") == "downloading")
    return max(live, sum(rates) / len(rates) if rates else 0)


def choose_path(job, name, size, url, what, options=None, selected=None, noask=False):
    """Ask where to save (IDM's "Download File Info") or use the default folder.
    Returns (full path, chosen option index or None), or None when the user pressed Cancel."""
    target = unique(os.path.join(folder(), name))
    if noask or not settings.get("ask", True):
        return target, None
    job["state"] = "waiting"
    try:
        got = UI.ask_save(os.path.basename(target), size, url, folder(), what,
                          options=options, selected=selected, speed=typical_speed(), title=job.get("title"))
    except Exception as e:                            # no desktop -> just use the default
        log(f"dialog failed: {e}")
        return target, None
    if got is None or job.get("cancelled"):
        return None
    path, remember = got[0], got[1]
    choice = got[2] if len(got) > 2 else None
    if remember:
        settings["folder"] = os.path.dirname(path); save_settings()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path, choice


def remove_partials(base):
    """Delete the unfinished pieces of a cancelled download (never a finished file)."""
    d, stem = os.path.dirname(base), os.path.basename(base)
    try:
        names = os.listdir(d)
    except OSError:
        return
    for n in names:
        if not n.startswith(stem):
            continue
        rest = n[len(stem):]
        if (".part" in rest or rest.endswith((".ytdl", ".sia.json", ".sia.json.tmp")) or "-Frag" in rest
                or re.match(r"^\.f[\w-]+\.\w+$", rest) or re.match(r"^\.temp\.\w+$", rest)):
            try:
                os.remove(os.path.join(d, n))
            except OSError:
                pass


def new_job(info):
    jid = next(ids)
    job = {"id": jid, "name": info.get("filename") or info.get("title") or info["url"][:80],
           "kind": info["kind"], "state": "queued", "done": 0, "total": None, "speed": 0,
           "conns": 0, "error": None, "path": None, "started": time.time()}
    with jobs_lock:
        jobs[jid] = job
    return job


JOBS_FILE = os.path.join(DATA, "jobs.json")
SECRET = ("cookies", "cookieJar")                      # never written to disk


def persist():
    """Remember the download list, so paused downloads survive closing SilkGet."""
    with jobs_lock:
        keep = sorted(jobs.values(), key=lambda j: -j["id"])[:50]
        data = []
        for j in keep:
            row = {k: v for k, v in j.items() if not k.startswith("_")}
            row["info"] = {k: v for k, v in (j.get("_info") or {}).items() if k not in SECRET}
            data.append(row)
    try:
        tmp = JOBS_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=1)
        os.replace(tmp, JOBS_FILE)
    except OSError as e:
        log(f"could not save jobs: {e}")


def load_jobs():
    global ids
    try:
        data = json.load(open(JOBS_FILE, encoding="utf-8"))
    except (OSError, ValueError):
        return
    for row in data:
        info = row.pop("info", {}) or {}
        if row.get("state") in ("downloading", "waiting", "queued", "paused"):
            if not row.get("path"):
                continue                               # never got a file name: nothing to resume
            row.update(state="paused", speed=0, conns=0)
        row["_info"] = info
        jobs[row["id"]] = row
    ids = itertools.count(max(jobs, default=0) + 1)


def kill_tree(p):
    # yt-dlp.exe is a launcher with a python child: stop the whole tree
    subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True,
                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def partial_base(job):
    path = job.get("path") or ""
    return path if job.get("kind") == "file" else os.path.splitext(path)[0]


def finish(job, ok_size=0):
    """Common end of every download: state, saved list, complete window."""
    if job.get("cancelled"):
        job.update(state="cancelled", error=None, speed=0)
        if job.get("path"):
            time.sleep(0.5)
            remove_partials(partial_base(job))
    elif job.get("paused"):
        job.update(state="paused", error=None, speed=0)
    if job["state"] == "done":
        job["finished"] = time.time()
    persist()
    if job["state"] == "done" and settings.get("done_window", True) and job.get("path"):
        def show():
            try:
                took = time.time() - (job.get("began") or job["started"])
                if UI.done(job["path"], ok_size or job.get("total") or job.get("done"), took=took):
                    settings["done_window"] = False; save_settings()
            except Exception as e:
                log(f"done window failed: {e}")
        threading.Thread(target=show, daemon=True).start()


def run_file(job, info):
    headers = {}
    if info.get("userAgent"): headers["User-Agent"] = info["userAgent"]
    if info.get("referer"):   headers["Referer"] = info["referer"]
    if info.get("cookies"):   headers["Cookie"] = info["cookies"]
    if info.get("_path"):                             # resume: same file, no questions
        path = info["_path"]
        return _download_file(job, info, headers, path)
    d = Downloader(info["url"], None, 8, headers, 0, quiet=True)
    try:
        name, _, _ = d.probe()                         # learn the real name and size first
    except BaseException as e:
        job.update(state="error", error=str(e) or type(e).__name__); return
    import urllib.parse as up
    name = safe_name(info.get("filename") or name or up.unquote(os.path.basename(up.urlparse(d.url).path)), "download.bin")
    if not os.path.splitext(name)[1]:                 # link without ".mp4": take it from Content-Type
        import mimetypes
        ext = {"video/mp4": ".mp4", "video/webm": ".webm", "audio/mpeg": ".mp3", "audio/mp4": ".m4a",
               "video/quicktime": ".mov"}.get(getattr(d, "ctype", ""), None) or mimetypes.guess_extension(getattr(d, "ctype", "") or "")
        if ext:
            name += ext
    got = choose_path(job, name, d.total, info["url"], "", noask=info.get("noask"))
    if got is None:
        job.update(state="cancelled", cancelled=True); persist(); return
    job["total"] = d.total
    _download_file(job, info, headers, got[0])


def _download_file(job, info, headers, path):
    job.update(state="downloading", name=os.path.basename(path), path=path, error=None)
    job.setdefault("began", time.time())
    persist()
    d = Downloader(info["url"], path, 8, headers, 0, quiet=True)
    job["_status"], job["_dl"] = d.status, d
    try:
        rc = d.run()                                   # picks up <file>.sia.json if it exists
        job.update({k: v for k, v in d.status.items() if k in ("done", "total")})
        job["state"] = "done" if rc == 0 else "paused" if rc == 2 else "error"
        job["error"] = None if rc in (0, 2) else (d.errors[0] if d.errors else "failed")
    except BaseException as e:                       # SystemExit from probe included
        job.update(state="error", error=str(e) or type(e).__name__)
    job.pop("_status", None); job.pop("_dl", None)
    finish(job, job.get("total"))


PROG = re.compile(r"^SIA (\S+) (\S+) (\S+) (\S+)")


def ytdlp_name(info, opt=None):
    """File name for a yt-dlp download: "Title [1080p H.264].mp4"."""
    opt = opt or info
    title = re.sub(r"\s+-\s+YouTube$", "", info.get("title") or "")
    title = safe_name(title, "video")
    tag = safe_name(opt.get("label") or "", "")
    tag = re.sub(r"\s*·\s*", " ", tag).replace(" (Premiere-ready)", "").replace("Best ", "")
    fmt = opt.get("format") or ""
    ext = "mp3" if opt.get("audio") == "mp3" else "m4a" if fmt.startswith("ba") else "mp4"
    return f"{title}{f' [{tag}]' if tag else ''}.{ext}"


def run_ytdlp(job, info):
    if not YTDLP:
        job.update(state="error", error="yt-dlp is not installed"); return
    path = info.get("_path")
    if not path:
        opts = None
        hit = formats_cache.get(info["url"]) if info["kind"] == "page" else None
        if hit:
            opts = [dict(o, name=ytdlp_name(info, o)) for o in hit[1]["options"]]
        sel = next((i for i, o in enumerate(opts or []) if o["format"] == info.get("format") and (o.get("audio") or "") == (info.get("audio") or "")), None)
        got = choose_path(job, ytdlp_name(info), info.get("size") or 0, info["url"], info.get("label") or "",
                          options=opts, selected=sel, noask=info.get("noask"))
        if got is None:
            job.update(state="cancelled", cancelled=True); persist(); return
        path, choice = got
        if opts and choice is not None and choice != sel:          # picked another quality in the window
            o = opts[choice]
            info.update(format=o["format"], audio=o.get("audio", ""), label=o["label"], size=o.get("size") or 0)
            job.update(format=o["format"], label=o["label"])
    fmt = info.get("format") or ""
    base = os.path.splitext(path)[0]
    job.update(name=os.path.basename(path), path=path, _base=base, label=info.get("label") or job.get("label"))
    job.setdefault("began", time.time())
    cmd = [YTDLP, "--newline", "--progress", "--no-playlist", "--no-mtime", "-N", "8",
           "--progress-template", "download:SIA %(progress.downloaded_bytes)s %(progress.total_bytes)s "
                                  "%(progress.total_bytes_estimate)s %(progress.speed)s",
           "--print", "after_move:filepath",
           "-o", base.replace("%", "%%") + ".%(ext)s"]
    if FFMPEG:
        cmd += ["--ffmpeg-location", os.path.dirname(FFMPEG), "--merge-output-format", "mp4"]
    if info["kind"] == "stream":
        if info.get("referer"):   cmd += ["--add-headers", f"Referer:{info['referer']}"]
        if info.get("cookies"):   cmd += ["--add-headers", f"Cookie:{info['cookies']}"]
        if info.get("userAgent"): cmd += ["--add-headers", f"User-Agent:{info['userAgent']}"]
    else:
        cmd += ["-f", fmt or BEST_EDIT]
        if info.get("audio") == "mp3":
            cmd += ["-x", "--audio-format", "mp3"]
        elif info.get("format", "").startswith("ba"):
            cmd = [c for c in cmd if c not in ("--merge-output-format", "mp4")]
    cmd += js_args()
    cfile = None if is_youtube(info["url"]) else cookie_file(info.get("cookieJar"))
    if cfile:
        cmd += ["--cookies", cfile]                 # logged-in pages (Instagram, Pinterest...)
    if info.get("userAgent") and info["kind"] == "page" and not is_youtube(info["url"]):
        cmd += ["--user-agent", info["userAgent"]]
    cmd.append(info["url"])
    job.update(state="downloading", error=None)
    persist()
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")   # names with any language survive the pipe
    p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                         encoding="utf-8", errors="replace", env=env,
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    job["_proc"] = p
    last_err = ""
    for line in p.stdout:
        line = line.strip()
        m = PROG.match(line)
        if m:
            num = lambda v: float(v) if v not in ("NA", "None") else None
            done, tot, est, spd = (num(x) for x in m.groups())
            job.update(done=done or 0, total=tot or est, speed=spd or 0)
        elif line.startswith("ERROR"):
            last_err = line
        elif os.path.isabs(line) and os.path.exists(line):
            job["path"], job["name"] = line, os.path.basename(line)
    p.wait()
    drop(cfile)
    job.pop("_proc", None)
    if job.get("cancelled") or job.get("paused"):
        return finish(job)
    if p.returncode == 0:
        job.update(state="done", done=job["total"] or job["done"], speed=0)
        try:
            job["total"] = os.path.getsize(job["path"])
        except OSError:
            pass
    else:
        job.update(state="error", error=last_err or f"yt-dlp exit {p.returncode}")
    finish(job, job.get("total"))


def start(info):
    log(f"download {info['kind']}: {info['url'][:200]}")
    with jobs_lock:                                  # same link already running -> show that one
        for j in jobs.values():
            if j.get("url") == info["url"] and j.get("format") == info.get("format") \
                    and j["state"] in ("queued", "waiting", "downloading"):
                return j
    job = new_job(info)
    job["url"], job["format"], job["_info"] = info["url"], info.get("format"), info
    job["title"], job["label"], job["referer"] = info.get("title") or "", info.get("label") or "", info.get("referer") or ""
    if info.get("label"):
        job["name"] = f"{info.get('title') or job['name']} · {info['label']}"
    target = run_file if info["kind"] == "file" else run_ytdlp
    threading.Thread(target=target, args=(job, info), daemon=True).start()
    return job


def public(job):
    j = {k: v for k, v in job.items() if not k.startswith("_")}
    st = job.get("_status")
    if st and not job.get("cancelled"):
        j.update(done=st["done"], total=st["total"], speed=st["speed"], conns=st["conns"],
                 state=st["state"] if st["state"] != "starting" else "downloading")
        if st.get("name"): j["name"] = st["name"]
    return j


def control(action, jid):
    """pause / resume / cancel / openfile / reveal / remove one download. Used by the HTTP API and the app."""
    job = jobs.get(int(jid or 0))
    if not job:
        if action == "reveal":
            os.startfile(folder())
        return None
    running = job.get("_dl") or job.get("_proc")
    if action == "cancel":                         # stop and delete the unfinished file
        job["cancelled"] = True
        if job.get("_dl"): job["_dl"].stop.set()
        if job.get("_proc"): kill_tree(job["_proc"])
        job["state"] = "cancelled"
        if not running:                            # paused / failed: clean up now
            threading.Thread(target=finish, args=(job,), daemon=True).start()
    elif action == "pause":                        # stop but keep the unfinished file
        if running:
            job["paused"] = True
            if job.get("_dl"): job["_dl"].stop.set()
            if job.get("_proc"): kill_tree(job["_proc"])
    elif action == "resume":
        if not running and job.get("path") and job["state"] in ("paused", "error"):
            info2 = dict(job.get("_info") or {}, _path=job["path"])
            info2.setdefault("url", job["url"]); info2.setdefault("kind", job["kind"])
            job.update(paused=False, cancelled=False, state="downloading", error=None)
            target = run_file if job["kind"] == "file" else run_ytdlp
            threading.Thread(target=target, args=(job, info2), daemon=True).start()
    elif action == "openfile":
        if job.get("path") and os.path.exists(job["path"]):
            os.startfile(job["path"])
    elif action == "reveal":
        if job.get("path") and os.path.exists(job["path"]):
            subprocess.Popen(["explorer", "/select,", job["path"]])
        else:
            os.startfile(folder())
    elif action == "remove":                       # take a finished / cancelled row off the list (file stays)
        if job["state"] in ("done", "cancelled", "error") and not running:
            with jobs_lock:
                jobs.pop(job["id"], None)
            persist()
    return public(job)


def update_settings(info):
    for k in ("ask", "done_window", "takeover", "close_to_tray", "clipboard"):
        if k in info:
            settings[k] = bool(info[k])
    if isinstance(info.get("theme"), dict):
        t = dict(settings.get("theme") or {})
        for k, ok in (("color", ("emerald", "sapphire", "amethyst", "bordeaux", "champagne", "onyx")),
                      ("mode", ("dark", "light", "auto")), ("corners", ("sharp", "soft")), ("motion", ("live", "still"))):
            if info["theme"].get(k) in ok:
                t[k] = info["theme"][k]
        settings["theme"] = t
    if isinstance(info.get("off_sites"), list):      # websites where the extension stays quiet
        clean = []
        for x in info["off_sites"][:300]:
            h = re.sub(r"^[a-z]+://", "", str(x).strip().lower()).split("/")[0].split(":")[0]
            h = h[4:] if h.startswith("www.") else h
            if h and re.fullmatch(r"[a-z0-9.-]+", h) and h not in clean:
                clean.append(h)
        settings["off_sites"] = clean
    if info.get("folder") and os.path.isabs(str(info["folder"])):
        settings["folder"] = os.path.normpath(info["folder"])
    save_settings()
    return settings


def all_status(limit=200):
    with jobs_lock:
        return [public(j) for j in sorted(jobs.values(), key=lambda j: -j["id"])][:limit]


class Handler(BaseHTTPRequestHandler):
    def allowed(self):
        # A web page always sends its own Origin on these requests, so any
        # Origin that is not an extension is refused. Some Chromium browsers
        # (Ulaa) send no Origin from an extension that has host permission;
        # that is allowed. A page cannot reach /download without an Origin,
        # because a JSON POST from a page needs CORS approval we never give.
        origin = self.headers.get("Origin")
        return origin is None or origin.startswith(("chrome-extension://", "moz-extension://", "extension://"))

    def reply(self, code, obj):
        log(f"{self.command} {self.path} -> {code}  origin={self.headers.get('Origin')} "
            f"site={self.headers.get('Sec-Fetch-Site')}")
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.allowed():
            return self.reply(403, {"error": "forbidden"})
        if self.path == "/ping":
            return self.reply(200, {"ok": True, "folder": folder(), "ytdlp": bool(YTDLP), "ffmpeg": bool(FFMPEG)})
        if self.path == "/settings":
            return self.reply(200, settings)
        if self.path == "/status":
            return self.reply(200, all_status(30))
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        if not self.allowed() or "application/json" not in self.headers.get("Content-Type", ""):
            return self.reply(403, {"error": "forbidden"})
        try:
            info = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        except ValueError:
            return self.reply(400, {"error": "bad json"})
        if self.path == "/download":
            if not str(info.get("url", "")).startswith(("http://", "https://")):
                return self.reply(400, {"error": "only http(s) links"})
            info.setdefault("kind", "file")
            if info["kind"] not in ("file", "stream", "page"):
                return self.reply(400, {"error": "bad kind"})
            return self.reply(200, public(start(info)))
        if self.path == "/formats":
            if not str(info.get("url", "")).startswith(("http://", "https://")):
                return self.reply(400, {"error": "only http(s) links"})
            try:
                return self.reply(200, list_formats(info["url"], info.get("cookieJar"), info.get("userAgent")))
            except subprocess.TimeoutExpired:
                return self.reply(504, {"error": "the site took too long to answer"})
            except (RuntimeError, ValueError) as e:
                return self.reply(502, {"error": str(e)})
        if self.path in ("/cancel", "/pause", "/resume", "/openfile"):
            j = control(self.path[1:], info.get("id"))
            return self.reply(200, j) if j else self.reply(404, {"error": "no such download"})
        if self.path == "/settings":
            return self.reply(200, update_settings({k: v for k, v in info.items() if k != "folder"}))
        if self.path == "/choose-folder":            # native folder picker for the default folder
            got = UI.choose_folder(folder())
            if got:
                settings["folder"] = got; save_settings()
            return self.reply(200, settings)
        if self.path == "/reveal":                   # show a finished file in Explorer
            control("reveal", info.get("id"))
            return self.reply(200, {"ok": True})
        if self.path == "/show":                     # extension: bring the app window to the front
            UI.show_main()
            return self.reply(200, {"ok": True})
        if self.path == "/open":                     # open the download folder
            os.startfile(folder())
            return self.reply(200, {"ok": True})
        self.reply(404, {"error": "not found"})

    def log_message(self, *a):
        pass


def make_server():
    """Load the saved list and bind 127.0.0.1:9615. Returns None if SilkGet already runs."""
    load_jobs()
    ThreadingHTTPServer.allow_reuse_address = False  # on Windows reuse would let two servers share the port
    try:
        return ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        return None


if __name__ == "__main__":
    sys.stdout.reconfigure(line_buffering=True)
    print(f"SilkGet server on http://127.0.0.1:{PORT}")
    print(f"Saving to {folder()}  (ask where to save: {'yes' if settings['ask'] else 'no'})")
    print(f"yt-dlp: {YTDLP or 'NOT FOUND'}\nffmpeg: {FFMPEG or 'NOT FOUND'}\nnode:   {NODE or 'NOT FOUND (YouTube may fail)'}")
    print("Keep this window open. Ctrl+C to stop.")
    srv = make_server()
    if not srv:
        sys.exit("SilkGet is already running (port %d is busy)." % PORT)
    srv.serve_forever()
