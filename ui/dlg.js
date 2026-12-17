/* Shared bits for the small windows (new.html, done.html). Python side: sia_app.DialogApi */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const api = () => window.pywebview.api;
function human(n) {
  if (!n) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return (i ? n.toFixed(n < 10 ? 2 : 1) : n.toFixed(0)) + ' ' + u[i];
}
function roughly(s) {
  if (!isFinite(s) || s <= 0) return '';
  if (s < 60) return `~${Math.max(1, Math.round(s))} s`;
  if (s < 3600) return `~${Math.round(s / 60)} min`;
  return `~${(s / 3600).toFixed(1)} h`;
}
function took(s) {
  s = Math.round(s || 0);
  if (s < 60) return s + ' s';
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  return h ? `${h} h ${m} min` : `${m} min ${ss} s`;
}
const clock = (t) => new Date(t).toTimeString().slice(0, 5);
const ICON = {
  x: '<path d="M6.5 6.5l11 11m0-11-11 11"/>', min: '<path d="M6 12h12"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  dl: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>', check: '<path d="M5 12.5 10 17.5 19.5 7"/>',
  open: '<path d="M14 5h5v5M19 5l-8 8M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V9a1.5 1.5 0 0 1 1.5-1.5h4"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/>',
};
const ic = (n, s = 15, w = 1.8) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;
function titleBar(label) {
  return `<div class="tb pywebview-drag-region"><span class="t pywebview-drag-region">${esc(label)}</span><span class="wc">
    <button data-win="min" title="Minimize">${ic('min', 14, 1.6)}</button>
    <button data-win="close" class="close" title="Close">${ic('x', 14, 1.6)}</button></span></div>`;
}
window.applyTheme = (t) => SiaTheme.apply(t);
/* boot: calls start(info) once pywebview is ready */
function boot(start) {
  window.addEventListener('pywebviewready', async () => {
    const info = await api().init();
    SiaTheme.apply(info.theme || SiaTheme.DEF);
    start(info);
    document.querySelectorAll("[data-win]").forEach((b) => { if (!b.onclick) b.onclick = () => api().win(b.dataset.win); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') api().win('close'); });
  });
}
