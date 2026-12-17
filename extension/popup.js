const SERVER = "http://127.0.0.1:9615";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const I = {
  dl: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>', pause: '<path d="M9 6v12M15 6v12"/>', play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  x: '<path d="M6.5 6.5l11 11m0-11-11 11"/>', open: '<path d="M14 5h5v5M19 5l-8 8M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V9a1.5 1.5 0 0 1 1.5-1.5h4"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>', check: '<path d="M5 12.5 10 17.5 19.5 7"/>',
};
const ic = (n, s = 14, w = 1.9) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${I[n]}</svg>`;

function human(n) {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return (i ? n.toFixed(n < 10 ? 2 : 1) : n.toFixed(0)) + " " + u[i];
}
const mbs = (b) => (b / 1048576).toFixed(1);
function dur(s) {
  if (!isFinite(s) || s < 0) return "";
  s = Math.round(s);
  if (s < 60) return s + " s";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
}
const clock = (t) => new Date(t).toTimeString().slice(0, 5);
function post(path, body) {
  return fetch(SERVER + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
    .then((r) => r.json()).catch(() => null);
}

/* ---------- videos on this page ---------- */
function mediaRow(name, sub, item) {
  const r = document.createElement("div");
  r.className = "row";
  r.innerHTML = `<div class="grow"><div class="nm"></div><div class="sub"></div></div><button class="btn pri sm">${ic("dl", 13, 2.2)}Download</button>`;
  r.querySelector(".nm").textContent = name;
  r.querySelector(".sub").textContent = sub;
  const b = r.querySelector("button");
  b.onclick = async () => {
    b.disabled = true;
    const res = await chrome.runtime.sendMessage({ type: "sia-send", item: item() });
    b.innerHTML = res && res.ok ? ic("check", 13, 2.4) + "Sent" : "Not sent";
    setTimeout(refreshJobs, 400);
  };
  return r;
}
async function loadMedia() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const box = $("media");
  box.textContent = "";
  if (!tab || !/^https?:/.test(tab.url)) { box.innerHTML = `<div class="empty">Open a web page first.</div>`; return; }
  const q = document.createElement("div");
  q.innerHTML = `<div class="empty">Reading qualities…</div>`;
  box.appendChild(q);
  chrome.runtime.sendMessage({ type: "sia-formats", url: tab.url }).then((res) => {
    q.textContent = "";
    if (!res || !res.options) {
      q.appendChild(mediaRow("Best quality (whole page)", res && res.error ? res.error : tab.title,
        () => ({ url: tab.url, kind: "page", title: tab.title })));
      return;
    }
    const title = res.title || tab.title;
    for (const o of res.options) {
      const sub = [o.size ? "~" + human(o.size) : "", o.note || ""].filter(Boolean).join(" · ");
      q.appendChild(mediaRow(o.label, sub || title,
        () => ({ url: tab.url, kind: "page", title, format: o.format, audio: o.audio, label: o.label, size: o.size })));
    }
  });
  if (/^https?:\/\/([^/]+\.)?(instagram\.com|pinterest\.[a-z.]+)\//.test(tab.url)) return;  // pieces without sound: use the list above
  const media = (await chrome.runtime.sendMessage({ type: "sia-get-media", tabId: tab.id })) || [];
  if (!media.length && !/youtube\.com|youtu\.be/.test(tab.url)) {
    const d = document.createElement("div");
    d.className = "empty";
    d.textContent = "No video seen yet. Press play on the video.";
    box.appendChild(d);
  }
  for (const m of media.slice().reverse()) {
    const kind = m.kind === "stream" ? "Stream " + m.format : (m.format || "media").toUpperCase();
    box.appendChild(mediaRow(kind + (m.size ? " · " + human(m.size) : ""), m.url,
      () => ({ url: m.url, kind: m.kind, title: tab.title, referer: tab.url })));
  }
}

/* ---------- downloads ---------- */
const ema = {};
async function refreshJobs() {
  const box = $("jobs");
  let jobs;
  try {
    const r = await fetch(SERVER + "/status");
    jobs = await r.json();
    if (!r.ok || !Array.isArray(jobs)) throw new Error("server said " + r.status);
  } catch (e) {
    $("status").textContent = "not running";
    $("speed").innerHTML = `—<small>MB/s</small>`; $("eta").textContent = "";
    box.innerHTML = `<div class="empty">The SilkGet app is not open. Start it from the Start menu, then try again.</div>`;
    return;
  }
  $("status").textContent = "● running";
  let total = 0, remain = 0;
  for (const j of jobs) {
    const v = j.state === "downloading" ? j.speed || 0 : 0;
    ema[j.id] = ema[j.id] == null || !v ? v : ema[j.id] * 0.7 + v * 0.3;
    if (j.state === "downloading") { total += ema[j.id]; if (j.total) remain += Math.max(0, j.total - j.done); }
  }
  $("speed").innerHTML = `${mbs(total)}<small>MB/s</small>`;
  const left = total > 1000 && remain ? remain / total : NaN;
  $("eta").innerHTML = isFinite(left) ? `all done in ${dur(left)}<br>at ${clock(Date.now() + left * 1000)}` : "";
  box.textContent = "";
  if (!jobs.length) { box.innerHTML = `<div class="empty">Nothing yet.</div>`; return; }
  for (const j of jobs.slice(0, 6)) {
    const pct = j.state === "done" ? 100 : j.total ? Math.min(100, (j.done / j.total) * 100) : 0;
    const sp = ema[j.id] || 0, eta = j.total && sp > 1000 ? (j.total - j.done) / sp : NaN;
    let sub, cls = "";
    switch (j.state) {
      case "downloading": sub = `${pct.toFixed(1)}% · <b>${mbs(sp)} MB/s</b>${isFinite(eta) ? ` · <b>${dur(eta)} left</b>` : ""}`; if (!j.total) cls = "indet"; break;
      case "waiting": sub = "choose where to save in the SilkGet window…"; cls = "indet"; break;
      case "queued": sub = "reading the link…"; cls = "indet"; break;
      case "paused": sub = `paused · ${pct.toFixed(0)}% · ${human(j.done)}${j.total ? " of " + human(j.total) : ""}`; cls = "paused"; break;
      case "error": sub = `<span class="er">${esc((j.error || "failed").replace(/^ERROR:\s*/, "").slice(0, 90))}</span>`; cls = "err"; break;
      case "cancelled": sub = "cancelled"; cls = "paused"; break;
      default: sub = `done · ${human(j.total || j.done)}`; cls = "done";
    }
    const r = document.createElement("div");
    r.className = "row";
    r.innerHTML = `<div class="grow"><div class="nm"></div><div class="sub">${sub}</div><div class="bar ${cls}"><i style="width:${pct}%"></i></div></div>`;
    r.querySelector(".nm").textContent = j.name;
    const btn = (icon, hot, title, path) => {
      const b = document.createElement("button");
      b.className = "ab" + (hot ? " hot" : ""); b.title = title; b.innerHTML = ic(icon);
      b.onclick = () => post(path, { id: j.id }).then(refreshJobs);
      r.appendChild(b);
    };
    if (j.state === "downloading") btn("pause", 0, "Pause — keep what is downloaded", "/pause");
    if (["paused", "error"].includes(j.state) && j.path) btn("play", 1, "Resume", "/resume");
    if (["queued", "waiting", "downloading", "paused", "error"].includes(j.state)) btn("x", 0, "Cancel and delete the unfinished file", "/cancel");
    if (j.state === "done") { btn("open", 1, "Open", "/openfile"); btn("folder", 0, "Show in folder", "/reveal"); }
    box.appendChild(r);
  }
}

/* ---------- settings + theme from the app ---------- */
function showSettings(st) {
  if (!st || !st.folder) return;
  $("folder").textContent = st.folder; $("folder").title = st.folder;
  $("ask").checked = !!st.ask;
  $("donewin").checked = st.done_window !== false;
  $("catch").checked = st.takeover !== false;
  chrome.storage.local.set({ catch: st.takeover !== false });
  if (st.theme) SiaTheme.apply(st.theme);
  showSite(st);
}
/* switch SilkGet off / on for the website in this tab */
let SITE = "", SITE_TAB = null, OFFS = [];
const siteHost = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => {
  SITE_TAB = t; SITE = t && /^https?:/.test(t.url) ? siteHost(t.url) : "";
  if (!SITE) $("siteRow").style.display = "none"; else $("siteName").textContent = SITE;
});
function showSite(st) {
  OFFS = st.off_sites || [];
  const off = SITE && OFFS.some((s) => SITE === s || SITE.endsWith("." + s));
  $("siteOn").checked = !off;
}
$("siteOn").onchange = async (e) => {
  if (!SITE) return;
  const on = e.target.checked;
  const list = on ? OFFS.filter((s) => !(SITE === s || SITE.endsWith("." + s))) : [...OFFS, SITE];
  showSettings(await post("/settings", { off_sites: list }));
  if (SITE_TAB) chrome.tabs.sendMessage(SITE_TAB.id, { type: "sia-off", off: !on }).catch(() => {});
};
$("ask").onchange = (e) => post("/settings", { ask: e.target.checked }).then(showSettings);
$("donewin").onchange = (e) => post("/settings", { done_window: e.target.checked }).then(showSettings);
$("catch").onchange = (e) => { chrome.storage.local.set({ catch: e.target.checked }); post("/settings", { takeover: e.target.checked }).then(showSettings); };
$("open").onclick = () => post("/open");
$("show").onclick = () => post("/show");
$("change").onclick = async () => { $("change").textContent = "…"; showSettings(await post("/choose-folder")); $("change").textContent = "Change"; };

SiaTheme.apply(SiaTheme.DEF);
SiaTheme.silk($("mat"), [0.3, 0.1]);
fetch(SERVER + "/settings").then((r) => r.json()).then(showSettings).catch(() => {
  chrome.storage.local.get("catch").then((v) => ($("catch").checked = v.catch !== false));
});
loadMedia();
refreshJobs();
setInterval(refreshJobs, 1000);
