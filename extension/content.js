// SilkGet - "Download this video" buttons, like IDM's video panel.
// Every visible video on the page gets its own button (IDM does the same), and
// the button knows that video's own file when the page plays a normal URL.
// For players that hide the file (blob:, YouTube) it offers the page's
// quality list and the streams the background worker caught.
(() => {
  if (window.top !== window) return;
  if (!(globalThis.chrome && chrome.runtime && chrome.runtime.id)) return;   // extension was reloaded: nothing to talk to
  // a newer copy of this script (after an update) takes over from an older one in the same page
  const ME = String(Math.random());
  document.documentElement.dataset.silkget = ME;
  document.querySelectorAll("[data-silkget-host]").forEach(h => h.remove());
  const current = () => document.documentElement.dataset.silkget === ME;
  let media = [];
  const panels = new Map();          // <video> -> { host, btn, menu, hidden }
  const MIN_W = 120, MIN_H = 80;
  const LABEL = "Download this video";
  const ARROW = '<i><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12m0 0-5-5m5 5 5-5M6 20h12"/></svg></i>';
  let theme = null;

  function human(n) {
    if (!n) return "";
    const u = ["B", "KB", "MB", "GB"]; let i = 0;
    while (n >= 1024 && i < 3) { n /= 1024; i++; }
    return n.toFixed(i ? 1 : 0) + " " + u[i];
  }

  // ---------- talking to the extension (survives an extension reload) ----------
  let timer;
  let off = false;                   // this website is switched off in SilkGet
  function alive() { try { return !!chrome.runtime?.id; } catch { return false; } }
  function orphan() {
    clearInterval(timer);
    for (const p of panels.values()) {
      p.btn.textContent = "SilkGet was updated, refresh this page";
      p.btn.onclick = () => location.reload();
      p.menu.style.display = "none";
    }
  }
  function ask(msg, cb) {
    if (!alive()) return orphan();
    try {
      chrome.runtime.sendMessage(msg, r => {
        if (chrome.runtime.lastError) { if (!alive()) orphan(); cb && cb(null); } else cb && cb(r);
      });
    } catch { orphan(); }
  }

  // ---------- which file does this <video> play? ----------
  function sourceOf(v) {
    const cands = [v.currentSrc, v.src, ...[...v.querySelectorAll("source")].map(s => s.src)];
    return cands.find(u => u && /^https?:/i.test(u)) || "";
  }
  function sizeOf(url) {
    const m = media.find(m => m.url === url || m.url.split("?")[0] === url.split("?")[0]);
    return m ? m.size : 0;
  }
  function kindOf(url) { return /\.(m3u8|mpd)(\?|$)/i.test(url) ? "stream" : "file"; }

  // ---------- one panel per video ----------
  function makePanel(v) {
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;z-index:2147483647;top:0;left:0;display:none;";
    host.setAttribute("data-silkget-host", "");
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        :host{--d0:#010806;--d1:#06392a;--d2:#2a9c77;--d3:#b9ffe4;--acc:#c9f7e3;--r:2px;--rm:3px}
        *{box-sizing:border-box}
        .bar{display:flex;gap:3px;align-items:center;filter:drop-shadow(0 6px 18px rgba(0,0,0,.45))}
        .b{display:flex;align-items:center;gap:7px;font:600 11.5px/1 "Segoe UI",system-ui,sans-serif;letter-spacing:-.005em;
           color:var(--d0);border:0;border-radius:var(--r);padding:7px 11px 7px 8px;cursor:pointer;white-space:nowrap;
           background:linear-gradient(135deg,var(--d3),var(--acc) 45%,var(--d2));opacity:.94;transition:opacity .15s,transform .15s}
        .b:hover{opacity:1;transform:translateY(-1px)}
        .b i{width:16px;height:16px;border-radius:var(--r);display:grid;place-items:center;background:var(--d0);color:var(--d3)}
        .x{font:600 11px/1 "Segoe UI",system-ui,sans-serif;background:rgba(6,8,8,.72);color:#fff;border:0;border-radius:var(--r);
           padding:8px 8px;cursor:pointer;backdrop-filter:blur(6px)}
        .x:hover{background:rgba(6,8,8,.9)}
        .m{display:none;margin-top:6px;width:330px;max-height:60vh;overflow-y:auto;border-radius:var(--rm);
           background:linear-gradient(180deg,color-mix(in srgb,var(--d1) 55%,#050606),#050606 70%);color:#eef2f0;
           border:1px solid rgba(255,255,255,.1);box-shadow:0 24px 60px -12px rgba(0,0,0,.7);
           font:12px/1.35 "Segoe UI",system-ui,sans-serif}
        .h{padding:9px 12px 7px;font:600 9.5px/1 Consolas,monospace;letter-spacing:.1em;text-transform:uppercase;color:color-mix(in srgb,var(--d3) 70%,#fff)}
        .i{padding:9px 12px;cursor:pointer;border-top:1px solid rgba(255,255,255,.07);word-break:break-all}
        .i:hover{background:rgba(255,255,255,.07);box-shadow:inset 2px 0 0 var(--d3)}
        .t{font-weight:600}.s{color:rgba(238,242,240,.6);font:10.5px/1.4 Consolas,monospace;margin-top:2px}
      </style>
      <div class="bar"><button class="b">${ARROW}<span>${LABEL}</span></button><button class="x" title="Hide for this video">✕</button></div>
      <div class="m"></div>`;
    const p = { host, btn: root.querySelector(".b span"), menu: root.querySelector(".m"), hidden: false };
    paint(host);
    root.querySelector(".b").addEventListener("click", e => {
      e.stopPropagation(); e.preventDefault();
      if (!alive()) return orphan();
      const open = p.menu.style.display === "block";
      closeAll();
      if (!open) { fill(p, v); p.menu.style.display = "block"; }
    });
    root.querySelector(".x").addEventListener("click", e => {
      e.stopPropagation(); e.preventDefault();
      p.hidden = true; host.style.display = "none";
    });
    host.addEventListener("click", e => e.stopPropagation());
    document.documentElement.appendChild(host);
    panels.set(v, p);
    return p;
  }

  function closeAll() { for (const p of panels.values()) p.menu.style.display = "none"; }

  function item(p, label, sub, onClick) {
    const d = document.createElement("div");
    d.className = "i";
    d.innerHTML = `<div class="t"></div><div class="s"></div>`;
    d.querySelector(".t").textContent = label;
    d.querySelector(".s").textContent = sub;
    d.addEventListener("click", e => { e.stopPropagation(); onClick(d); });
    p.menu.appendChild(d);
    return d;
  }

  function send(p, payload) {
    ask({ type: "sia-send", item: payload }, r => {
      p.btn.textContent = r && r.ok ? "Sent to SilkGet" : "Open the SilkGet app first";
      setTimeout(() => (p.btn.textContent = LABEL), 2500);
    });
    p.menu.style.display = "none";
  }

  // Instagram / Pinterest play separate video and sound pieces, so the file in the player is never
  // a whole video. Find the post this video belongs to and let the app fetch it in best quality.
  const SOCIAL = /(^|\.)(instagram\.com|pinterest\.[a-z.]+)$/.test(location.hostname);
  function postUrl(v) {
    const ig = /instagram\.com$/.test(location.hostname);
    const re = ig ? /\/(p|reel|reels|tv)\/([\w-]+)/ : /\/pin\/([\w-]+)/;
    const fmt = (m) => ig ? `${location.origin}/${m[1] === "reels" ? "reel" : m[1]}/${m[2]}/` : location.origin + m[0] + "/";
    for (let el = v.parentElement, i = 0; el && el !== document.body && i < 80; el = el.parentElement, i++) {
      const ids = new Set(), links = [];
      for (const a of el.querySelectorAll("a[href]")) {
        const m = new URL(a.href, location.href).pathname.match(re);
        if (m) { ids.add(m[m.length - 1]); links.push(m); }
      }
      if (ids.size === 1) return fmt(links[0]);     // the nearest box that links to exactly one post
      if (ids.size > 1) break;                       // reached a box holding several posts
    }
    const own = location.pathname.match(re);         // the post page itself (its main video)
    return own ? fmt(own) : location.href;
  }
  function fillSocial(p, v) {
    const url = postUrl(v);
    p.menu.innerHTML = '<div class="h">SilkGet · best quality</div>';
    if (url === location.href && !/\/(p|reel|reels|tv|pin)\//.test(location.pathname)) {
      item(p, "Open this post first", "Click the post's date or open the reel, then press Download again", () => closeAll());
      return;
    }
    item(p, "Best quality · MP4 with sound", "Video and sound joined into one file",
      () => send(p, { url, kind: "page", title: document.title }));
    item(p, "Audio only · MP3", "Just the sound",
      () => send(p, { url, kind: "page", title: document.title, format: "ba/b", audio: "mp3", label: "Audio only · MP3" }));
  }

  function fill(p, v) {
    if (SOCIAL) return fillSocial(p, v);
    p.menu.innerHTML = '<div class="h">SilkGet · choose what to save</div>';
    const src = sourceOf(v);
    if (src) {
      // the exact file this video plays - what IDM grabs
      const size = sizeOf(src);
      const ext = ((src.split("?")[0].match(/\.(\w{2,4})$/) || [])[1] || "video").toUpperCase();
      const res = v.videoWidth ? `${v.videoWidth}×${v.videoHeight}` : "";
      item(p, `This video · ${ext}`, [res, human(size), src.slice(0, 90)].filter(Boolean).join(" · "),
        () => send(p, { url: src, kind: kindOf(src), title: document.title, referer: location.href, size }));
    }
    const pick = item(p, "Choose quality… (whole page)", "1080p, 720p, audio only… with sizes", d => {
      d.querySelector(".s").textContent = "Reading qualities…";
      ask({ type: "sia-formats", url: location.href }, res => {
        if (!res || !res.options) {
          d.querySelector(".s").textContent = (res && res.error) || "Could not read qualities";
          return;
        }
        p.menu.innerHTML = '<div class="h">' + (res.title || document.title).replace(/[<>&]/g, "").slice(0, 60) + '</div>';
        for (const o of res.options) {
          const sub = [o.size ? "~" + human(o.size) : "", o.note || ""].filter(Boolean).join(" · ");
          item(p, o.label, sub, () => send(p, { url: location.href, kind: "page", title: res.title || document.title,
                                                format: o.format, audio: o.audio, label: o.label, size: o.size }));
        }
      });
    });
    if (src) pick.querySelector(".t").textContent = "Other qualities… (whole page)";
    if (!src) {
      // player hides its file: offer what the network sniffer caught
      for (const m of media.slice().reverse()) {
        const what = m.kind === "stream" ? "Stream (" + m.format + ")" : (m.format || "media").toUpperCase();
        item(p, what + (m.size ? " · " + human(m.size) : ""), m.url.slice(0, 120),
          () => send(p, { url: m.url, kind: m.kind, title: document.title, referer: location.href, size: m.size }));
      }
    }
  }

  // ---------- keep panels on their videos ----------
  function scan() {
    if (off || !current()) return;
    const seen = new Set();
    for (const v of document.querySelectorAll("video")) {
      const r = v.getBoundingClientRect();
      if (r.width < MIN_W || r.height < MIN_H) continue;
      seen.add(v);
      const p = panels.get(v) || makePanel(v);
      if (p.hidden) continue;
      const onScreen = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      const style = getComputedStyle(v);
      if (!onScreen || style.visibility === "hidden" || style.display === "none") { p.host.style.display = "none"; continue; }
      p.host.style.display = "block";
      const bw = p.btn.parentElement.parentElement.offsetWidth || 200;
      p.host.style.top = (scrollY + r.top + 6) + "px";
      p.host.style.left = (scrollX + Math.max(r.left + 6, r.right - bw - 6)) + "px";
    }
    for (const [v, p] of panels) {
      if (!seen.has(v)) { p.host.remove(); panels.delete(v); }
    }
  }

  const PAL = {
    emerald: ["#010806", "#06392a", "#2a9c77", "#b9ffe4", "#c9f7e3"], sapphire: ["#01030b", "#0a1e57", "#2e63d6", "#d2e2ff", "#d6e4ff"],
    amethyst: ["#06020c", "#2b0f4d", "#7d47cc", "#eedfff", "#e9dcff"], bordeaux: ["#0b0103", "#4b0a1b", "#b33152", "#ffd7df", "#ffdce3"],
    champagne: ["#090603", "#3d2a10", "#b1823b", "#fff1d0", "#fbe7bf"], onyx: ["#040405", "#1d1e22", "#6c6f79", "#f4f5f8", "#eeeff3"],
  };
  function paint(host) {
    const c = PAL[(theme && theme.color) || "emerald"] || PAL.emerald, soft = theme && theme.corners === "soft";
    ["--d0", "--d1", "--d2", "--d3", "--acc"].forEach((k, i) => host.style.setProperty(k, c[i]));
    host.style.setProperty("--r", soft ? "8px" : "2px"); host.style.setProperty("--rm", soft ? "12px" : "3px");
  }
  const setOff = (v) => {
    off = !!v;
    if (off) { for (const p of panels.values()) p.host.remove(); panels.clear(); }
    else scan();
  };
  ask({ type: "sia-theme" }, t => { theme = t; setOff(t && t._off); for (const p of panels.values()) paint(p.host); });
  document.addEventListener("click", closeAll);
  if (chrome.runtime && chrome.runtime.onMessage) chrome.runtime.onMessage.addListener(msg => {
    if (msg.type === "sia-off") return setOff(msg.off);
    if (msg.type !== "sia-media") return;
    media = msg.media || [];
    scan();
  });
  ask({ type: "sia-get-media" }, list => { media = list || []; scan(); });
  timer = setInterval(() => { if (!alive()) return orphan(); scan(); }, 800);
  addEventListener("scroll", scan, { passive: true });
  addEventListener("resize", scan);
  scan();
})();
