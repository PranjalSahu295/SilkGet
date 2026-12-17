/* SilkGet — main window logic. Talks to Python through pywebview.api (see sia_app.MainApi). */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const I = {
  dl: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>', pause: '<path d="M9 6v12M15 6v12"/>', play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  x: '<path d="M6.5 6.5l11 11m0-11-11 11"/>', folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  open: '<path d="M14 5h5v5M19 5l-8 8M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V9a1.5 1.5 0 0 1 1.5-1.5h4"/>',
  video: '<rect x="3.5" y="6" width="12" height="12" rx="2.5"/><path d="M15.5 10.5 20.5 8v8l-5-2.5"/>', music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  doc: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5V8h4"/>', app: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M4 9h16"/>',
  zip: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M12 3.5v2m0 2v2m0 2v2"/>', file: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/>',
  all: '<path d="M4 7h16M4 12h16M4 17h10"/>', down: '<path d="M12 4v12m0 0-4-4m4 4 4-4"/>', check: '<path d="M5 12.5 10 17.5 19.5 7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>', plus: '<path d="M12 5v14M5 12h14"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/>', warn: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17v.5"/>', trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>',
};
const ic = (n, s = 16, w = 1.8) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${I[n]}</svg>`;
const LOGO = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0-5-5m5 5 5-5M6 20h12"/></svg>';

/* ---------- formatting ---------- */
function human(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return (i ? n.toFixed(n < 10 ? 2 : 1) : n.toFixed(0)) + ' ' + u[i];
}
const mbs = (b) => (b / 1048576).toFixed(b >= 104857600 ? 0 : 1);
function dur(s) {
  if (!isFinite(s) || s < 0) return '—';
  s = Math.round(s);
  if (s < 60) return '0:' + String(s).padStart(2, '0');
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`;
}
function roughly(s) {
  if (!isFinite(s)) return '';
  if (s < 60) return `~${Math.max(1, Math.round(s))} s`;
  if (s < 3600) return `~${Math.round(s / 60)} min`;
  return `~${(s / 3600).toFixed(1)} h`;
}
const clock = (t) => new Date(t).toTimeString().slice(0, 5);
function ago(t) {
  const s = (Date.now() / 1000 - t);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  const d = new Date(t * 1000), today = new Date();
  if (d.toDateString() === today.toDateString()) return 'today ' + clock(t * 1000);
  const y = new Date(today - 864e5);
  if (d.toDateString() === y.toDateString()) return 'yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }

/* ---------- categories ---------- */
const CATS = [
  ['video', 'Video', '#ff6a3d', /\.(mp4|mkv|webm|mov|m4v|avi|flv|wmv|ts)$/i],
  ['music', 'Music', '#e0469a', /\.(mp3|m4a|wav|flac|aac|ogg|opus|wma)$/i],
  ['doc', 'Documents', '#3d8bff', /\.(pdf|docx?|xlsx?|pptx?|txt|csv|psd|ai|prproj|aep|mogrt|cube|ttf|otf|png|jpe?g|webp|gif|svg)$/i],
  ['app', 'Programs', '#2fae80', /\.(exe|msi|apk|dmg|appx|msix)$/i],
  ['zip', 'Compressed', '#d8a21b', /\.(zip|rar|7z|tar|gz|bz2|xz|iso)$/i],
];
function cat(j) {
  const n = (j.path || j.name || '');
  for (const c of CATS) if (c[3].test(n)) return c;
  if (j.kind !== 'file') return CATS[0];
  return ['file', 'Other', '#8a8f98', null];
}
const STATES = [
  ['all', 'All downloads', 'all', () => true],
  ['active', 'Downloading', 'down', (j) => ['downloading', 'queued', 'waiting'].includes(j.state)],
  ['paused', 'Paused', 'pause', (j) => j.state === 'paused' || j.state === 'error'],
  ['done', 'Completed', 'check', (j) => j.state === 'done'],
];

/* ---------- state ---------- */
const api = () => window.pywebview.api;
let JOBS = [], ST = {}, AUTO = false, filter = 'all', catF = null, sel = null, query = '';
const ema = {};                       // smoothed speed per download
const hist = new Array(60).fill(0);   // total speed, last 60 s

/* ---------- static bits ---------- */
$('#logoMk').innerHTML = LOGO;
$('#icSearch').innerHTML = ic('search', 14);
$('#btnAdd').innerHTML = ic('plus', 15, 2.2) + 'New download';
$('#navSettings').innerHTML = ic('gear') + 'Settings';
$('#icFolder').innerHTML = ic('folder', 15); $('#icFolder2').innerHTML = ic('folder', 15); $('#icLink').innerHTML = ic('link', 15);
document.querySelectorAll('[data-win]').forEach((b) => (b.onclick = () => api().win(b.dataset.win)));

function renderNav() {
  const count = (f) => JOBS.filter(f).length;
  $('#navs').innerHTML = STATES.map(([k, label, icn, f]) =>
    `<button class="nav ${filter === k && !catF && view === 'list' ? 'on' : ''}" data-f="${k}">${ic(icn)}${label}<span class="c">${count(f)}</span></button>`).join('');
  $('#cats').innerHTML = CATS.map(([k, label, col]) =>
    `<button class="nav ${catF === k && view === 'list' ? 'on' : ''}" data-c="${k}"><span class="dot" style="background:${col}"></span>${label}<span class="c">${JOBS.filter((j) => cat(j)[0] === k).length}</span></button>`).join('');
  $('#navSettings').classList.toggle('on', view === 'settings');
}
let view = 'list';
function show(v) {
  view = v;
  $('#vList').classList.toggle('on', v === 'list'); $('#vSettings').classList.toggle('on', v === 'settings');
  renderNav();
  if (v === 'settings') renderSettings();
}
document.addEventListener('click', (e) => {
  const n = e.target.closest('[data-f],[data-c],[data-view]');
  if (!n) return;
  if (n.dataset.f) { filter = n.dataset.f; catF = null; show('list'); }
  else if (n.dataset.c) { catF = catF === n.dataset.c ? null : n.dataset.c; filter = 'all'; show('list'); }
  else if (n.dataset.view) show(n.dataset.view);
  renderList();
});

/* ---------- list ---------- */
function rowHTML(j) {
  const c = cat(j), L = !SiaTheme.isDark();
  const pct = j.state === 'done' ? 100 : j.total ? Math.min(100, j.done / j.total * 100) : 0;
  const sp = ema[j.id] || 0;
  const left = j.total && sp > 1000 ? (j.total - j.done) / sp : NaN;
  const meta = [host(j.url || j.referer), j.total ? human(j.total) : ''].filter(Boolean).map(esc).join(' · ');
  const chip = j.label ? `<span class="chip">${esc(j.label.replace(/ \(Premiere-ready\)/, '').replace(/^Best · /, '').replace(/ · MP4/, ''))}</span>`
    : j.conns > 1 ? `<span class="chip">${j.conns} conn</span>` : '';
  let big, s1, s2 = '', barCls = '';
  switch (j.state) {
    case 'downloading':
      big = sp ? mbs(sp) + ' MB/s' : 'Starting';
      s1 = `${pct.toFixed(pct < 10 ? 1 : 0)}% · <b>${isFinite(left) ? dur(left) + ' left' : 'working…'}</b>`;
      s2 = isFinite(left) ? 'done ' + clock(Date.now() + left * 1000) : (j.total ? human(j.done) + ' of ' + human(j.total) : human(j.done));
      if (!j.total) barCls = 'indet';
      break;
    case 'waiting': big = 'Waiting'; s1 = 'choose where to save…'; barCls = 'indet'; break;
    case 'queued': big = 'Starting'; s1 = 'reading the link…'; barCls = 'indet'; break;
    case 'paused':
      big = pct.toFixed(0) + '%'; barCls = 'paused';
      s1 = j.total ? `${human(j.done)} of ${human(j.total)}` : human(j.done);
      s2 = TYP > 1000 && j.total ? roughly((j.total - j.done) / TYP) + ' to finish' : 'paused';
      break;
    case 'error': big = 'Failed'; barCls = 'err'; s1 = 'press Resume to retry'; break;
    case 'cancelled': big = 'Cancelled'; barCls = 'paused'; s1 = ''; break;
    default: // done
      big = 'Done'; barCls = 'done';
      { const t = j.finished && (j.began || j.started) ? j.finished - (j.began || j.started) : 0;
        s1 = t ? 'took ' + (t < 60 ? Math.max(1, Math.round(t)) + ' s' : dur(t)) : human(j.total || j.done); }
      s2 = j.finished ? ago(j.finished) : '';
  }
  const b = (a, n, t, hot) => `<button class="ab ${hot ? 'hot' : ''}" data-a="${a}" data-id="${j.id}" title="${t}">${ic(n, 15)}</button>`;
  let acts = '';
  if (j.state === 'downloading') acts = b('pause', 'pause', 'Pause — keep what is downloaded') + b('cancel', 'x', 'Cancel and delete the unfinished file');
  else if (['paused', 'error'].includes(j.state) && j.path) acts = b('resume', 'play', 'Resume', 1) + b('cancel', 'x', 'Cancel and delete the unfinished file');
  else if (['queued', 'waiting'].includes(j.state)) acts = b('cancel', 'x', 'Cancel');
  else if (j.state === 'done') acts = b('openfile', 'open', 'Open', 1) + b('reveal', 'folder', 'Show in folder');
  else acts = b('remove', 'trash', 'Remove from the list');
  const err = j.state === 'error' ? `<span class="er" title="${esc(j.error)}">${esc((j.error || '').replace(/^ERROR:\s*/, '').slice(0, 120))}</span>` : '';
  return `<div class="row ${sel === j.id ? 'sel' : ''}" data-row="${j.id}">
    <span class="ic" style="background:${c[2]}${L ? '17' : '26'};color:${c[2]}">${ic(c[0] === 'file' ? 'file' : c[0] === 'doc' ? 'doc' : c[0], 18)}</span>
    <div style="min-width:0"><div class="nm" title="${esc(j.path || j.name)}">${esc(j.name)}</div><div class="meta">${err || meta}${err ? '' : chip}</div>
      <div class="bar ${barCls}"><i style="width:${pct}%"></i></div></div>
    <div class="rate"><div class="big">${big}</div><div class="s">${s1}</div>${s2 ? `<div class="s">${s2}</div>` : ''}</div>
    <div class="acts">${acts}</div></div>`;
}
let TYP = 0;
function visible() {
  let list = JOBS.filter(STATES.find((s) => s[0] === filter)[3]);
  if (catF) list = list.filter((j) => cat(j)[0] === catF);
  if (query) list = list.filter((j) => (j.name + ' ' + (j.url || '')).toLowerCase().includes(query));
  return list;
}
function renderList() {
  const box = $('#list'), list = visible();
  $('#listTitle').textContent = catF ? CATS.find((c) => c[0] === catF)[1] : STATES.find((s) => s[0] === filter)[1].replace('All downloads', 'Downloads');
  if (!list.length) {
    box.innerHTML = JOBS.length
      ? `<div class="empty"><div><b>Nothing here</b>Try another filter or search.</div></div>`
      : `<div class="empty"><div><b>Ready when you are</b>Press play on any video in your browser, copy a download link, or press <kbd>Ctrl V</kbd> here.</div></div>`;
    box.dataset.keys = '';
    return;
  }
  const keys = list.map((j) => j.id).join(',');
  if (box.dataset.keys !== keys) {                 // list changed: rebuild
    box.innerHTML = list.map(rowHTML).join('');
    box.dataset.keys = keys;
    return;
  }
  list.forEach((j) => {                            // same rows: update only what changed
    const el = box.querySelector(`[data-row="${j.id}"]`);
    const html = rowHTML(j);
    if (el && el._h !== html) { const t = document.createElement('div'); t.innerHTML = html; el.replaceWith(t.firstElementChild); box.querySelector(`[data-row="${j.id}"]`)._h = html; }
  });
}
$('#list').addEventListener('click', async (e) => {
  const a = e.target.closest('[data-a]');
  if (a) { await api().control(a.dataset.a, +a.dataset.id); poll(); return; }
  const r = e.target.closest('[data-row]');
  if (r) { sel = +r.dataset.row; renderList(); $('#list').dataset.keys = ''; renderList(); }
});
/* right-click a download: open, show in folder, pause/resume, copy link, remove from list */
const cmEl = $('#cm');
function hideMenu() { cmEl.classList.remove('on'); }
$('#list').addEventListener('contextmenu', (e) => {
  const r = e.target.closest('[data-row]');
  const j = r && JOBS.find((x) => x.id === +r.dataset.row);
  if (!j) return;
  e.preventDefault();
  const busy = ['downloading', 'queued', 'waiting'].includes(j.state);
  const it = (a, n, t, red) => `<button data-cm="${a}" class="${red ? 'red' : ''}">${ic(n, 15)}${t}</button>`;
  let h = '';
  if (j.state === 'done') h += it('openfile', 'open', 'Open file') + it('reveal', 'folder', 'Open folder location');
  if (j.state === 'downloading') h += it('pause', 'pause', 'Pause');
  if (['paused', 'error'].includes(j.state) && j.path) h += it('resume', 'play', 'Resume');
  if (j.url) h += it('copy', 'link', 'Copy download link');
  h += '<hr>';
  if (busy || (['paused', 'error'].includes(j.state) && j.path)) h += it('cancel', 'x', 'Cancel download', 1);
  if (!busy) h += it('remove', 'trash', 'Remove from list', 1);
  cmEl.innerHTML = h; cmEl.dataset.id = j.id; cmEl.classList.add('on');
  const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  const w = cmEl.offsetWidth, ht = cmEl.offsetHeight, W = innerWidth / z, H = innerHeight / z;
  cmEl.style.left = Math.min(e.clientX / z, W - w - 6) + 'px';
  cmEl.style.top = Math.min(e.clientY / z, H - ht - 6) + 'px';
});
cmEl.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cm]'); if (!b) return;
  const id = +cmEl.dataset.id, a = b.dataset.cm; hideMenu();
  if (a === 'copy') { const j = JOBS.find((x) => x.id === id); if (j) navigator.clipboard.writeText(j.url).catch(() => {}); return; }
  if (a === 'remove') { const j = JOBS.find((x) => x.id === id); if (j && j.state !== 'done' && j.state !== 'cancelled' && j.state !== 'error') await api().control('cancel', id); }
  await api().control(a, id); poll();
});
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#cm')) hideMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideMenu(); });
window.addEventListener('blur', hideMenu);
$('#list').addEventListener('dblclick', (e) => {
  const r = e.target.closest('[data-row]');
  const j = r && JOBS.find((x) => x.id === +r.dataset.row);
  if (j && j.state === 'done') api().control('openfile', j.id);
});
$('#q').addEventListener('input', (e) => { query = e.target.value.trim().toLowerCase(); renderList(); });

/* ---------- hero ---------- */
function renderHero() {
  const act = JOBS.filter((j) => j.state === 'downloading');
  const total = act.reduce((a, j) => a + (ema[j.id] || 0), 0);
  hist.push(total); hist.shift();
  $('#speed').innerHTML = `${mbs(total)}<small>MB/s</small>`;
  const remain = act.reduce((a, j) => a + (j.total ? Math.max(0, j.total - j.done) : 0), 0);
  const left = total > 1000 ? remain / total : NaN;
  $('#eta').innerHTML = act.length ? (isFinite(left) && remain ? `All done in <b>${roughly(left)}</b> · at ${clock(Date.now() + left * 1000)}` : 'Working…')
    : JOBS.some((j) => j.state === 'paused') ? 'Paused downloads are waiting' : 'Nothing downloading';
  $('#kActive').textContent = act.length;
  $('#kPaused').textContent = JOBS.filter((j) => j.state === 'paused').length;
  const day = new Date(); day.setHours(0, 0, 0, 0);
  $('#kToday').textContent = human(JOBS.filter((j) => j.state === 'done' && j.finished * 1000 >= day).reduce((a, j) => a + (j.total || 0), 0));
  const max = Math.max(...hist, 1), pts = hist.map((v, i) => [i * 300 / 59, 66 - v / max * 58]);
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; d += ` C ${x0 + 2.5} ${y0}, ${x1 - 2.5} ${y1}, ${x1} ${y1}`; }
  $('#sparkL').setAttribute('d', d); $('#sparkA').setAttribute('d', d + ' L300 70 L0 70Z');
}

/* ---------- polling ---------- */
async function poll() {
  try {
    const r = await api().status();
    JOBS = r.jobs; TYP = r.typical || 0;
    for (const j of JOBS) {
      const v = j.state === 'downloading' ? (j.speed || 0) : 0;
      ema[j.id] = ema[j.id] == null || !v ? v : ema[j.id] * 0.7 + v * 0.3;
    }
    renderHero(); renderNav(); if (view === 'list') renderList();
  } catch (e) { console.warn(e); }
}

/* ---------- settings ---------- */
function toggleRow(key, title, sub, on) {
  return `<label class="opt-row"><span class="tx"><b>${title}</b><span>${sub}</span></span><input type="checkbox" data-set="${key}" ${on ? 'checked' : ''}><span class="sw"></span></label>`;
}
function renderSettings() {
  $('#folder').textContent = ST.folder; $('#folder').title = ST.folder; $('#folder2').textContent = ST.folder;
  $('#sw1').innerHTML = toggleRow('ask', 'Ask where to save', 'Show the New download window for every download.', ST.ask)
    + toggleRow('done_window', 'Download complete window', 'Show it when a download finishes.', ST.done_window);
  $('#sw2').innerHTML = toggleRow('takeover', 'Take over browser downloads', 'Zip, exe, mp4, pdf… from the browser go to SilkGet.', ST.takeover)
    + toggleRow('clipboard', 'Catch links I copy', 'Copy a download link anywhere and SilkGet offers to download it.', ST.clipboard)
    + toggleRow('autostart', 'Start with Windows', 'SilkGet waits quietly in the tray.', AUTO)
    + toggleRow('close_to_tray', 'Keep running when closed', 'The close button hides SilkGet to the tray.', ST.close_to_tray);
  $('#offList').innerHTML = (ST.off_sites || []).map((h) => `<span class="offchip">${esc(h)}<i data-off="${esc(h)}" title="Turn SilkGet back on here">✕</i></span>`).join('')
    || '<span style="font-size:12px;color:var(--mut2)">None yet. You can also switch a site off from the extension.</span>';
  const t = ST.theme, P = SiaTheme.PAL;
  $('#swg').innerHTML = Object.entries(P).map(([k, p]) => `<button class="swc ${t.color === k ? 'on' : ''}" data-color="${k}"><div class="chipbg" style="background:${SiaTheme.isDark() ? SiaTheme.silkD(p, 135) : SiaTheme.silkL(p, 135)}"></div><div class="n">${p.name}${k === 'emerald' ? '<i>DEFAULT</i>' : ''}</div></button>`).join('');
  document.querySelectorAll('.seg[data-key]').forEach((s) => s.querySelectorAll('button').forEach((b) => b.classList.toggle('on', t[s.dataset.key] === b.dataset.v)));
  $('#prevName').textContent = P[t.color].name;
}
document.addEventListener('change', async (e) => {
  const k = e.target.dataset.set;
  if (!k) return;
  if (k === 'autostart') AUTO = await api().autostart(e.target.checked);
  else ST = await api().set_settings({ [k]: e.target.checked });
  renderSettings();
});
async function addOff() {
  const v = $('#offIn').value.trim(); if (!v) return;
  ST = await api().set_settings({ off_sites: [...(ST.off_sites || []), v] }); $('#offIn').value = ''; renderSettings();
}
$('#offAdd').addEventListener('click', addOff);
$('#offIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') addOff(); e.stopPropagation(); });
$('#offList').addEventListener('click', async (e) => {
  const x = e.target.closest('[data-off]'); if (!x) return;
  ST = await api().set_settings({ off_sites: (ST.off_sites || []).filter((h) => h !== x.dataset.off) }); renderSettings();
});
async function setTheme(part) {
  ST.theme = Object.assign({}, ST.theme, part);
  SiaTheme.apply(ST.theme);
  renderSettings(); $('#list').dataset.keys = ''; renderList();
  ST = await api().set_settings({ theme: ST.theme });
}
$('#swg').addEventListener('click', (e) => { const b = e.target.closest('[data-color]'); if (b) setTheme({ color: b.dataset.color }); });
document.querySelectorAll('.seg[data-key]').forEach((s) => s.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]'); if (b) setTheme({ [s.dataset.key]: b.dataset.v });
}));
const pickFolder = async () => { ST = await api().choose_folder(); renderSettings(); };
$('#chgFolder').onclick = pickFolder; $('#chgFolder2').onclick = pickFolder;
$('#openFolder').onclick = () => api().open_folder();

/* ---------- new download (paste a link) ---------- */
let addOpts = null, addPick = null, addTitle = '', addTimer = 0;
function openAdd(url, fromClipboard) {
  $('#scrim').classList.add('on');
  $('#url').value = url || '';
  $('#folder2').textContent = ST.folder;
  $('#addBody').innerHTML = fromClipboard ? `<div class="msg">Copied link caught. Start it, or press Cancel.</div>` : '';
  addOpts = null; addPick = null; addTitle = '';
  $('#addGo').innerHTML = ic('dl', 15, 2.2) + 'Start download'; $('#addGo').disabled = !url; $('#addEta').innerHTML = '';
  if (url) inspect(url); else setTimeout(() => $('#url').focus(), 50);
}
window.openAdd = openAdd;
function closeAdd() { $('#scrim').classList.remove('on'); }
async function inspect(url) {
  url = url.trim();
  if (!/^https?:\/\//i.test(url)) { $('#addBody').innerHTML = url ? `<div class="msg er">That is not a link. It should start with http:// or https://</div>` : ''; $('#addGo').disabled = true; return; }
  $('#addGo').disabled = false;
  const looksFile = /\.(zip|rar|7z|exe|msi|iso|apk|pdf|mp3|wav|flac|psd|prproj|aep|cube|ttf|otf|dmg|tar|gz)(\?|#|$)/i.test(url);
  if (looksFile) { $('#addBody').innerHTML = `<div class="msg">File link — SilkGet downloads it with 8 connections.</div>`; return; }
  $('#addBody').innerHTML = `<div class="msg">Reading qualities…</div>`;
  const mine = ++addTimer;
  const r = await api().formats(url);
  if (mine !== addTimer) return;
  if (!r || r.error || !r.options) { addOpts = null; $('#addBody').innerHTML = `<div class="msg">Plain download link — SilkGet downloads it with 8 connections.</div>`; return; }
  addOpts = r.options; addPick = 0; addTitle = r.title || '';
  const sp = TYP || 0;
  $('#addBody').innerHTML = `<div class="lbl">${esc(addTitle).slice(0, 70)}${sp ? ` · time at ${mbs(sp)} MB/s` : ''}</div><div class="opts">` + addOpts.map((o, i) =>
    `<button class="opt ${i === 0 ? 'on' : ''}" data-o="${i}">${esc(o.label.replace(/ · MP4/, ''))}<small><span>${o.size ? human(o.size) : ''}${o.note ? ' · ' + esc(o.note) : ''}</span><em>${sp && o.size ? roughly(o.size / sp) : ''}</em></small></button>`).join('') + '</div>';
  showAddEta();
}
function showAddEta() {
  const o = addOpts && addOpts[addPick];
  $('#addEta').innerHTML = o && o.size && TYP ? ic('clock', 13) + ' ready at ~' + clock(Date.now() + o.size / TYP * 1000) : '';
}
$('#addBody').addEventListener('click', (e) => {
  const b = e.target.closest('[data-o]'); if (!b) return;
  addPick = +b.dataset.o; document.querySelectorAll('#addBody .opt').forEach((x) => x.classList.toggle('on', x === b)); showAddEta();
});
let inspT;
$('#url').addEventListener('input', () => { clearTimeout(inspT); inspT = setTimeout(() => inspect($('#url').value), 450); });
$('#paste').onclick = async () => { try { const t = await navigator.clipboard.readText(); $('#url').value = t; inspect(t); } catch { $('#url').focus(); } };
$('#btnAdd').onclick = () => openAdd('');
$('#addCancel').onclick = closeAdd;
$('#scrim').addEventListener('mousedown', (e) => { if (e.target.id === 'scrim') closeAdd(); });
$('#addGo').onclick = async () => {
  const r = await api().add($('#url').value, addOpts ? addOpts[addPick] : null, addTitle);
  if (r && r.error) { $('#addBody').innerHTML = `<div class="msg er">${esc(r.error)}</div>`; return; }
  closeAdd(); filter = 'all'; catF = null; show('list'); poll();
};
document.addEventListener('paste', (e) => {
  if (e.target.closest && e.target.closest('input')) return;
  const t = (e.clipboardData.getData('text') || '').trim();
  if (t) openAdd(t);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAdd();
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); show('list'); $('#q').focus(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); openAdd(''); }
  if (e.key === 'Enter' && $('#scrim').classList.contains('on') && !$('#addGo').disabled) $('#addGo').click();
});

/* ---------- boot ---------- */
window.addEventListener('pywebviewready', async () => {
  const b = await api().boot();
  ST = b.settings; AUTO = b.autostart;
  $('#appName').textContent = b.name;
  SiaTheme.apply(ST.theme);
  SiaTheme.silk($('#heroMat'), [0, 0]); SiaTheme.silk($('#sideSilk'), [1.7, 0.4]); SiaTheme.silk($('#prevMat'), [2.4, 0.8]);
  $('#tools').innerHTML = `<b>${esc(b.name)}</b> · download engine with 8 connections, resume, video catching<br>`
    + `yt-dlp: <b>${b.tools.ytdlp ? 'ready' : 'missing'}</b> · ffmpeg: <b>${b.tools.ffmpeg ? 'ready' : 'missing'}</b> · YouTube helper: <b>${b.tools.js ? 'ready' : 'missing'}</b><br>`
    + `Fonts: Bricolage Grotesque, Fragment Mono (SIL Open Font License)`;
  $('#verTx').textContent = `${b.name} ${b.version || ''}`;
  show('list'); poll(); setInterval(poll, 1000);
  setTimeout(() => checkUpdate(false), 6000);                 // quietly look for a new version
  setInterval(() => checkUpdate(false), 6 * 3600 * 1000);
});

/* ---------- updates from GitHub Releases ---------- */
let UPD = null;
async function checkUpdate(manual) {
  const btn = $('#updCheck');
  if (manual) { btn.textContent = 'Checking…'; btn.disabled = true; }
  const r = await api().check_update();
  if (manual) { btn.disabled = false; btn.textContent = r.available ? 'Update available' : (r.error ? 'Could not check' : "You're up to date"); setTimeout(() => (btn.textContent = 'Check for updates'), 4000); }
  if (r.available && (manual || localStorage.updSkip !== r.version)) {
    UPD = r;
    $('#updTx').innerHTML = `<b>${esc(ST && $('#appName').textContent)} ${esc(r.version)}</b> is ready${r.size ? ' · ' + human(r.size) : ''}. Your downloads keep going after the update.`;
    $('#upd').classList.add('on');
    if (manual) show('list');
  }
}
$('#updCheck').addEventListener('click', () => checkUpdate(true));
$('#updLater').addEventListener('click', () => { if (UPD) localStorage.updSkip = UPD.version; $('#upd').classList.remove('on'); });
$('#updGo').addEventListener('click', async () => {
  if (!UPD) return;
  const go = $('#updGo'); go.disabled = true; go.textContent = 'Downloading…';
  const r = await api().install_update(UPD.url);
  if (r && r.ok) { go.textContent = 'Installing…'; $('#updTx').textContent = 'Installing the update. SilkGet will open again by itself.'; }
  else { go.disabled = false; go.textContent = 'Try again'; $('#updTx').textContent = 'Update failed: ' + ((r && r.error) || 'unknown error'); }
});
