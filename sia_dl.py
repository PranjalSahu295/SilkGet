"""Sia Downloader - a small multi-connection downloader.

Ideas taken from how IDM and Free Download Manager work:
  * One probe request learns the size, ETag / Last-Modified and whether the
    server accepts byte ranges.
  * Dynamic segmentation: start with one segment; every free connection
    splits the LARGEST remaining segment in half (FDM: CreateAdditionalSection,
    IDM: Connection::OnChangeBounds). Fast connections keep stealing work, so
    no connection sits idle at the end.
  * Resume: progress of every segment is saved to <file>.sia.json next to a
    <file>.part file. On restart the ETag / Last-Modified / size are checked;
    every ranged request also sends If-Range, so a changed file is never
    stitched together.
  * Retries with a pause, stall detection, optional global speed limit.

Python 3.8+, standard library only.

Usage:
  py sia_dl.py URL [-o OUTPUT] [-c 8] [--limit 2M] [-H "Cookie: a=b"] [--referer URL]
"""
import argparse, json, os, re, sys, threading, time, urllib.error, urllib.parse, urllib.request
import socket as _socket

_gai = _socket.getaddrinfo


def _ipv4_first(*a, **k):
    """Try IPv4 addresses before IPv6: on many home networks IPv6 hangs until a timeout, so downloads sat at 0."""
    res = _gai(*a, **k)
    return sorted(res, key=lambda r: r[0] != _socket.AF_INET)


_socket.getaddrinfo = _ipv4_first

# Some servers drop a browser User-Agent that arrives without a browser's TLS
# handshake, so the default is our own name. The Chrome extension sends the
# real browser User-Agent; if a server refuses it, probe() falls back to this one.
UA = "SiaDownloader/1.0"
CHUNK = 256 * 1024
MIN_SPLIT = 1024 * 1024          # never create a segment smaller than 1 MB
STALL_SECONDS = 60               # reconnect if no bytes arrive for this long
RETRIES = 8
RETRY_PAUSE = 3


def human(n):
    for u in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024 or u == "TB":
            return f"{n:.1f} {u}" if u != "B" else f"{int(n)} B"
        n /= 1024


def parse_rate(s):
    if not s:
        return 0
    m = re.fullmatch(r"(\d+(?:\.\d+)?)([KMG]?)", s.strip().upper())
    if not m:
        raise SystemExit(f"Bad --limit value: {s}")
    return int(float(m.group(1)) * {"": 1, "K": 1024, "M": 1024**2, "G": 1024**3}[m.group(2)])


class RateLimiter:
    """Token bucket shared by all connections (FDM splits the limit per section;
    one shared bucket does the same job and rebalances itself)."""
    def __init__(self, rate):
        self.rate, self.tokens, self.last, self.lock = rate, rate, time.monotonic(), threading.Lock()

    def take(self, n):
        if not self.rate:
            return
        while True:
            with self.lock:
                now = time.monotonic()
                self.tokens = min(self.rate, self.tokens + (now - self.last) * self.rate)
                self.last = now
                if self.tokens >= n:
                    self.tokens -= n
                    return
                wait = (n - self.tokens) / self.rate
            time.sleep(min(wait, 0.25))


class Segment:
    def __init__(self, start, end, cur=None):
        self.start, self.end = start, end          # end is exclusive
        self.cur = start if cur is None else cur
        self.busy = False

    @property
    def left(self):
        return max(0, self.end - self.cur)

    def to_json(self):
        return [self.start, self.cur, self.end]


class Downloader:
    def __init__(self, url, out, conns, headers, limit, quiet=False, folder=None):
        self.url, self.out, self.conns = url, out, conns
        self.quiet, self.folder = quiet, folder
        self.status = {"state": "starting", "done": 0, "total": None, "speed": 0, "conns": 0, "error": None}
        self.headers = {"User-Agent": UA, "Accept": "*/*", "Accept-Encoding": "identity"}
        self.headers.update(headers)
        self.limiter = RateLimiter(limit)
        self.lock = threading.Lock()
        self.segments = []
        self.validator = None          # ETag or Last-Modified, used for If-Range
        self.total = None
        self.ranges = False
        self.errors = []
        self.stop = threading.Event()
        self.live_workers = 0

    # ---------- HTTP helpers ----------
    def request(self, start=None, end=None, timeout=30):
        h = dict(self.headers)
        if start is not None:
            h["Range"] = f"bytes={start}-" + ("" if end is None else str(end - 1))
            if self.validator:
                h["If-Range"] = self.validator
        return urllib.request.urlopen(urllib.request.Request(self.url, headers=h), timeout=timeout)

    def probe(self):
        """Ask for one byte. 206 + Content-Range tells us size and range support."""
        for attempt in range(4):
            try:
                r = self.request(0, 1)
                break
            except urllib.error.HTTPError as e:
                if e.code in (429, 503) and attempt < 3:    # busy server: wait as it asks, then try again
                    try:
                        wait = min(30, float(e.headers.get("Retry-After") or 0))
                    except ValueError:
                        wait = 0
                    time.sleep(wait or RETRY_PAUSE * (attempt + 2))
                    continue
                raise
            except (urllib.error.URLError, OSError) as e:
                if attempt == 3:
                    raise SystemExit(f"Cannot reach the server: {e}")
                if self.headers.get("User-Agent") != UA:
                    self.headers["User-Agent"] = UA     # browser UA refused: try our own
                    continue
                time.sleep(RETRY_PAUSE * (attempt + 1))
        self.url = r.geturl()                       # follow redirects once, reuse final URL
        cr = r.headers.get("Content-Range")
        if r.status == 206 and cr and "/" in cr and not cr.endswith("/*"):
            self.total, self.ranges = int(cr.rsplit("/", 1)[1]), True
        else:
            cl = r.headers.get("Content-Length")
            self.total = int(cl) if cl else None
        self.ctype = (r.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        etag, lm = r.headers.get("ETag"), r.headers.get("Last-Modified")
        self.validator = etag if etag and not etag.startswith("W/") else lm
        name = None
        cd = r.headers.get("Content-Disposition") or ""
        m = re.search(r"filename\*=UTF-8''([^;]+)", cd) or re.search(r'filename="?([^";]+)"?', cd)
        if m:
            name = urllib.parse.unquote(m.group(1))
        r.close()
        return name, etag, lm

    # ---------- segment scheduling (the IDM / FDM trick) ----------
    def next_segment(self):
        """Give a free connection work: an idle unfinished segment, or split
        the biggest busy one in half."""
        with self.lock:
            idle = [s for s in self.segments if not s.busy and s.left > 0]
            if idle:
                s = max(idle, key=lambda s: s.left)
                s.busy = True
                return s
            if not self.ranges:
                return None
            busy = [s for s in self.segments if s.busy and s.left > 0]
            if not busy:
                return None
            big = max(busy, key=lambda s: s.left)
            # leave the running connection a small head start (FDM projects ~20 s ahead)
            if big.left < 2 * MIN_SPLIT:
                return None
            mid = big.cur + big.left // 2
            new = Segment(mid, big.end)
            big.end = mid                              # running connection stops at mid
            new.busy = True
            self.segments.append(new)
            return new

    # ---------- worker ----------
    def worker(self, part_path):
        fh = open(part_path, "r+b")
        with self.lock:
            self.live_workers += 1
        dropped = False
        try:
            while not self.stop.is_set():
                seg = self.next_segment()
                if seg is None:
                    return
                dropped = self.fetch(seg, fh) == "drop"
                with self.lock:
                    seg.busy = False
                if dropped:
                    return
        finally:
            if not dropped:
                with self.lock:
                    self.live_workers -= 1
            fh.close()

    def fetch(self, seg, fh):
        tries = 0
        while seg.left > 0 and not self.stop.is_set():
            try:
                r = self.request(seg.cur, seg.end) if self.ranges else self.request()
                if self.ranges and r.status != 206:
                    raise RuntimeError("Server ignored the range or the file changed on the server "
                                       "(If-Range failed). Delete the .part file and start again.")
                last = time.monotonic()
                while not self.stop.is_set():
                    want = min(CHUNK, seg.left) if self.total else CHUNK
                    if want <= 0:
                        break                          # another connection took the rest
                    data = r.read1(want)            # whatever has arrived, so Stop is instant
                    if not data:
                        if time.monotonic() - last > STALL_SECONDS:
                            raise TimeoutError("stalled")
                        break
                    self.limiter.take(len(data))
                    with self.lock:                    # the end may have moved (split)
                        n = min(len(data), seg.left) if self.total else len(data)
                        pos = seg.cur
                        seg.cur += n
                    fh.seek(pos)
                    fh.write(data[:n])
                    last = time.monotonic()
                r.close()
                if self.stop.is_set():
                    return                             # stopped by the user
                if not self.total:
                    seg.end = seg.cur
                    self.total = seg.cur
                    return
                if seg.left > 0:
                    raise ConnectionError("connection closed early")
                return
            except RuntimeError as e:
                self.errors.append(str(e)); self.stop.set(); return
            except urllib.error.HTTPError as e:
                # "Too many connections": close this connection and let the others
                # finish its part (IDM/FDM both lower the count when a server objects)
                with self.lock:
                    if e.code in (429, 503) and self.live_workers > 1:
                        self.live_workers -= 1
                        return "drop"
                tries += 1
                if tries > RETRIES or e.code in (401, 403, 404, 410):
                    self.errors.append(f"server said {e.code} {e.reason}"); self.stop.set(); return
                self.stop.wait(RETRY_PAUSE * tries)   # wakes at once on Stop
            except (urllib.error.URLError, OSError, TimeoutError, ConnectionError) as e:
                tries += 1
                if tries > RETRIES:
                    self.errors.append(f"gave up after {RETRIES} retries: {e}"); self.stop.set(); return
                if not self.ranges:
                    # no ranges: must restart from zero (FDM: DE_RESTARTINGBECAUSENORANGES)
                    seg.cur = seg.start
                self.stop.wait(RETRY_PAUSE * tries)   # wakes at once on Stop

    # ---------- state (resume) ----------
    def save_state(self, path, etag, lm):
        with self.lock:
            st = {"url": self.url, "total": self.total, "etag": etag, "last_modified": lm,
                  "ranges": self.ranges, "segments": [s.to_json() for s in self.segments]}
        tmp = path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(st, f)
        os.replace(tmp, path)

    def run(self):
        name, etag, lm = self.probe()
        if not self.out:
            self.out = name or urllib.parse.unquote(os.path.basename(urllib.parse.urlparse(self.url).path)) or "download.bin"
            self.out = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", self.out).strip(" .") or "download.bin"
            if self.folder:
                self.out = os.path.join(self.folder, self.out)
                base, ext, i = *os.path.splitext(self.out), 1
                while os.path.exists(self.out) and not os.path.exists(self.out + ".part"):
                    self.out = f"{base} ({i}){ext}"; i += 1
        self.status.update(state="downloading", total=self.total, name=os.path.basename(self.out), path=self.out)
        part, state = self.out + ".part", self.out + ".sia.json"

        resumed = False
        if os.path.exists(part) and os.path.exists(state):
            st = json.load(open(state))
            same = st["total"] == self.total and st["etag"] == etag and st["last_modified"] == lm
            if same and self.ranges:
                self.segments = [Segment(a, c, b) for a, b, c in st["segments"]]
                resumed = True
            else:
                print("File on the server changed (or no resume support) - starting fresh.")
        if not resumed:
            with open(part, "wb") as f:
                if self.total:
                    f.truncate(self.total)            # pre-allocate, like IDM does
            self.segments = [Segment(0, self.total if self.total else 1 << 62)]

        conns = self.conns if self.ranges else 1
        done0 = sum(s.cur - s.start for s in self.segments)
        print(f"{self.out}  |  size {human(self.total) if self.total else 'unknown'}  |  "
              f"ranges {'yes' if self.ranges else 'NO (single connection)'}  |  "
              f"connections {conns}" + ("  |  resuming" if resumed else ""))

        threads = [threading.Thread(target=self.worker, args=(part,), daemon=True) for _ in range(conns)]
        t0 = time.monotonic()
        for i, t in enumerate(threads):
            t.start()
            time.sleep(0.3 if i == 0 else 0.05)        # let the first connection start, then fan out
        last_save = 0
        try:
            while any(t.is_alive() for t in threads):
                time.sleep(0.5)
                with self.lock:
                    done = sum(s.cur - s.start for s in self.segments)
                    active = sum(1 for s in self.segments if s.busy and s.left > 0)
                speed = (done - done0) / max(time.monotonic() - t0, 0.001)
                self.status.update(done=done, speed=speed, conns=active, total=self.total)
                if self.quiet:
                    pass
                elif self.total:
                    eta = (self.total - done) / speed if speed else 0
                    sys.stdout.write(f"\r{done*100/self.total:5.1f}%  {human(done)}/{human(self.total)}  "
                                     f"{human(speed)}/s  conns {active}  ETA {int(eta)}s   ")
                else:
                    sys.stdout.write(f"\r{human(done)}  {human(speed)}/s   ")
                if not self.quiet:
                    sys.stdout.flush()
                if time.monotonic() - last_save > 1 and self.ranges:
                    self.save_state(state, etag, lm); last_save = time.monotonic()
        except KeyboardInterrupt:
            self.stop.set()
            for t in threads:
                t.join()
            self.save_state(state, etag, lm)
            print("\nPaused. Run the same command again to resume.")
            return 1
        if not self.quiet:
            print()
        if self.stop.is_set() and not self.errors:      # stopped by the user: keep .part for resume
            self.save_state(state, etag, lm)
            self.status["state"] = "paused"
            return 2
        if self.errors:
            if self.ranges:
                self.save_state(state, etag, lm)
            print("Error:", self.errors[0])
            return 1
        with open(part, "r+b") as f:                  # unknown-size downloads: cut to real size
            f.truncate(self.total)
        if os.path.exists(self.out):
            os.remove(self.out)
        os.replace(part, self.out)
        if os.path.exists(state):
            os.remove(state)
        took = time.monotonic() - t0
        print(f"Done: {self.out}  ({human(self.total)} in {took:.1f}s, avg {human((self.total-done0)/max(took,0.001))}/s)")
        return 0


def main():
    ap = argparse.ArgumentParser(description="Sia Downloader - multi-connection, resumable")
    ap.add_argument("url")
    ap.add_argument("-o", "--output")
    ap.add_argument("-c", "--connections", type=int, default=8)
    ap.add_argument("--limit", help="speed limit, e.g. 500K or 2M (bytes per second)")
    ap.add_argument("-H", "--header", action="append", default=[], help='extra header, e.g. "Cookie: a=b"')
    ap.add_argument("--referer")
    a = ap.parse_args()
    headers = {}
    for h in a.header:
        k, _, v = h.partition(":")
        headers[k.strip()] = v.strip()
    if a.referer:
        headers["Referer"] = a.referer
    sys.exit(Downloader(a.url, a.output, max(1, min(a.connections, 32)), headers, parse_rate(a.limit)).run())


if __name__ == "__main__":
    main()
