// SilkGet - background worker.
// 1. Sniffs network responses on every tab for video/audio (like IDM's video panel),
//    so a video can be saved even when the page has no download link.
// 2. Right-click menus for links, videos and pages.
// 3. Optionally takes over normal browser downloads.
const SERVER = "http://127.0.0.1:9615";

const MEDIA_TYPES = /^(video\/|audio\/|application\/(vnd\.apple\.mpegurl|x-mpegurl|dash\+xml))/i;
const MANIFEST_EXT = /\.(m3u8|mpd)(\?|$)/i;
const FILE_EXT = /\.(mp4|webm|mkv|mov|m4v|flv|mp3|m4a|aac|ogg|opus|wav)(\?|$)/i;
const SEGMENT = /\.(ts|m4s|aac|vtt|webvtt)(\?|$)|segment|\/seg-|\/frag|chunk-|init\.mp4/i;
const MIN_FILE = 512 * 1024; // ignore tiny clips (ads, previews, sound effects)
const CATCH_EXT = /\.(zip|rar|7z|tar|gz|exe|msi|iso|dmg|apk|mp4|mkv|mov|avi|webm|mp3|wav|flac|m4a|pdf|psd|prproj|aep|mogrt|cube|ttf|otf)(\?|$)/i;

// ---------- helpers ----------
async function getMedia(tabId) {
  const k = "tab" + tabId;
  return (await chrome.storage.session.get(k))[k] || [];
}
async function setMedia(tabId, list) {
  await chrome.storage.session.set({ ["tab" + tabId]: list });
  chrome.action.setBadgeText({ tabId, text: list.length ? String(list.length) : "" });
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#2f6fed" });
  chrome.tabs.sendMessage(tabId, { type: "sia-media", media: list }).catch(() => {});
}
function header(headers, name) {
  const h = (headers || []).find(h => h.name.toLowerCase() === name);
  return h ? h.value : "";
}
function cleanKey(url) {
  // the same video asked for in byte ranges must count once
  try {
    const u = new URL(url);
    ["range", "rn", "rbuf", "bytestart", "byteend", "_", "t"].forEach(p => u.searchParams.delete(p));
    return u.origin + u.pathname + u.search;
  } catch { return url; }
}
async function cookiesFor(url) {
  try {
    const list = await chrome.cookies.getAll({ url });
    return list.map(c => `${c.name}=${c.value}`).join("; ");
  } catch { return ""; }
}
// full cookie records (domain, path, expiry) so yt-dlp can log in as you on
// Instagram, Pinterest, X... They only go to SilkGet on this computer.
async function cookieJar(url) {
  try {
    return (await chrome.cookies.getAll({ url })).map(c => ({
      domain: c.domain, hostOnly: c.hostOnly, path: c.path, secure: c.secure,
      expires: c.expirationDate ? Math.floor(c.expirationDate) : 0, name: c.name, value: c.value
    }));
  } catch { return []; }
}
async function serverUp() {
  try { const r = await fetch(SERVER + "/ping"); return r.ok; } catch { return false; }
}

// ---------- 1. video sniffing ----------
chrome.webRequest.onHeadersReceived.addListener(async d => {
  if (d.tabId < 0 || d.statusCode >= 400) return;
  const url = d.url;
  if (url.startsWith("blob:") || url.startsWith("data:")) return;
  const type = header(d.responseHeaders, "content-type").split(";")[0].trim();
  const isManifest = MANIFEST_EXT.test(url) || /mpegurl|dash\+xml/i.test(type);
  const isMedia = isManifest || MEDIA_TYPES.test(type) || FILE_EXT.test(url);
  if (!isMedia) return;
  if (!isManifest && (SEGMENT.test(url) || /mp2t/i.test(type))) return; // pieces of a stream

  let size = 0;
  const cr = header(d.responseHeaders, "content-range");
  if (cr && cr.includes("/")) size = parseInt(cr.split("/")[1]) || 0;
  else size = parseInt(header(d.responseHeaders, "content-length")) || 0;
  if (!isManifest && size && size < MIN_FILE) return;

  const list = await getMedia(d.tabId);
  const key = cleanKey(url);
  if (list.some(m => m.key === key)) return;
  // a master playlist already caught makes its child playlists noise
  if (isManifest && /\.m3u8/i.test(url) && list.filter(m => m.kind === "stream").length >= 6) return;
  let tabTitle = "", pageUrl = "";
  try { const t = await chrome.tabs.get(d.tabId); tabTitle = t.title; pageUrl = t.url; } catch {}
  list.push({
    key, url, kind: isManifest ? "stream" : "file", type: type || (isManifest ? "stream" : "media"),
    size, title: tabTitle, pageUrl, format: (url.match(/\.(\w{2,4})(\?|$)/) || [])[1] || type.split("/")[1] || "",
    time: Date.now()
  });
  await setMedia(d.tabId, list.slice(-25));
}, { urls: ["<all_urls>"], types: ["media", "xmlhttprequest", "other", "object"] }, ["responseHeaders"]);

// new page in a tab -> forget the old page's videos
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.status === "loading" && info.url) setMedia(tabId, []); });
chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove("tab" + tabId));

// ---------- sending to the app ----------
async function send(item) {
  const ua = navigator.userAgent;
  const cookieUrl = item.kind === "page" ? item.url : item.url;
  const body = {
    url: item.url, kind: item.kind || "file", title: item.title || "",
    format: item.format || "", audio: item.audio || "", label: item.label || "", size: item.size || 0,
    referer: item.referer || item.pageUrl || "", filename: item.filename || "",
    cookies: await cookiesFor(cookieUrl), userAgent: ua,
    cookieJar: await cookieJar(item.kind === "page" ? item.url : (item.referer || item.pageUrl || item.url))
  };
  try {
    const r = await fetch(SERVER + "/download", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error((await r.json()).error || r.status);
    notify("Sent to SilkGet", body.title || body.url);
    return { ok: true };
  } catch (e) {
    notify("SilkGet is not running", "Open the SilkGet app, then try again.");
    return { ok: false, error: String(e) };
  }
}
function notify(title, msg) {
  chrome.action.setTitle({ title: `${title}: ${msg}`.slice(0, 200) });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "sia-send") { send(msg.item).then(reply); return true; }
  if (msg.type === "sia-formats") {
    cookieJar(msg.url).then(jar => fetch(SERVER + "/formats", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: msg.url, cookieJar: jar, userAgent: navigator.userAgent }) }))
      .then(r => r.json()).then(reply).catch(e => reply({ error: "SilkGet is not running" }));
    return true;
  }
  if (msg.type === "sia-theme") {                 // the on-page button wears the app's colours
    fetch(SERVER + "/settings").then(r => r.json())
      .then(st => reply(Object.assign({}, st.theme || {}, { _off: isOff(st, sender.tab && sender.tab.url) })))
      .catch(() => reply(null));
    return true;
  }
  if (msg.type === "sia-get-media") {
    const tabId = msg.tabId ?? sender.tab?.id;
    getMedia(tabId).then(reply); return true;
  }
});

// ---------- 2. right-click menus ----------
chrome.runtime.onInstalled.addListener(async () => {
  // pages that were already open get the new on-page buttons without a refresh
  try {
    for (const t of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }))
      chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["content.js"] }).catch(() => {});
  } catch {}
  chrome.contextMenus.create({ id: "sia-link", title: "Download link with SilkGet", contexts: ["link"] });
  chrome.contextMenus.create({ id: "sia-video", title: "Download this video with SilkGet", contexts: ["video", "audio"] });
  chrome.contextMenus.create({ id: "sia-page", title: "Download video on this page with SilkGet (best quality)", contexts: ["page"] });
  chrome.storage.local.get("catch").then(v => { if (v.catch === undefined) chrome.storage.local.set({ catch: true }); });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const pageUrl = tab?.url || "";
  if (info.menuItemId === "sia-link") return send({ url: info.linkUrl, kind: "file", referer: pageUrl });
  if (info.menuItemId === "sia-page") return send({ url: pageUrl, kind: "page", title: tab.title });
  if (info.menuItemId === "sia-video") {
    if (/^https?:\/\/([^/]+\.)?(instagram\.com|pinterest\.[a-z.]+)\//.test(pageUrl))
      return send({ url: pageUrl, kind: "page", title: tab.title });   // their player files have no sound
    const src = info.srcUrl || "";
    if (src.startsWith("http")) return send({ url: src, kind: MANIFEST_EXT.test(src) ? "stream" : "file", referer: pageUrl, title: tab.title });
    // blob: player -> use what the network sniffer saw, else let yt-dlp read the page
    const list = await getMedia(tab.id);
    const best = list.find(m => m.kind === "stream") || list.sort((a, b) => b.size - a.size)[0];
    if (best) return send({ ...best, referer: pageUrl });
    return send({ url: pageUrl, kind: "page", title: tab.title });
  }
});

// ---------- websites where SilkGet stays off (set in the popup or the app's Settings) ----------
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const isOff = (st, url) => { const h = hostOf(url); return !!h && ((st && st.off_sites) || []).some((s) => h === s || h.endsWith("." + s)); };

// ---------- 3. take over normal downloads ----------
// Chrome also replays its old download history through onCreated (on extension load / browser start),
// so only catch a download that is running right now and began in the last few seconds.
const recentSent = new Map();                      // url -> time, so one click is never sent twice
chrome.downloads.onCreated.addListener(async item => {
  if (item.state && item.state !== "in_progress") return;
  if (item.byExtensionId) return;                  // started by an extension (incl. us) -> leave it
  const started = Date.parse(item.startTime || "");
  if (!started || Date.now() - started > 15000) return;
  const { catch: on } = await chrome.storage.local.get("catch");
  if (!on) return;
  const url = item.finalUrl || item.url;
  if (!/^https?:/.test(url)) return;               // blob:/data: stay in Chrome
  const name = item.filename || url;
  if (!CATCH_EXT.test(name) && !CATCH_EXT.test(url)) return;
  if (!(await serverUp())) return;                 // app closed -> let Chrome download it
  try {                                            // the app's own "Take over browser downloads" switch wins
    const st = await (await fetch(SERVER + "/settings")).json();
    if (st && st.takeover === false) return;
    let page = item.referrer || "";
    if (!page) { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); page = (t && t.url) || ""; }
    if (isOff(st, page) || isOff(st, url)) return;  // this website is switched off -> Chrome keeps it
  } catch {}
  const now = Date.now();
  for (const [u, t] of recentSent) if (now - t > 10000) recentSent.delete(u);
  if (recentSent.has(url)) return;
  recentSent.set(url, now);
  try { await chrome.downloads.cancel(item.id); await chrome.downloads.erase({ id: item.id }); } catch {}
  send({ url, kind: "file", referer: item.referrer || "" });
});
