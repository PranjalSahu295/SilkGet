/* SilkGet — themes. Shared by the app window, the small windows and the extension popup.
   applyTheme({color, mode, corners, motion}) puts the colours on <html> as CSS variables. */
(function () {
  const PAL = {
    emerald:   { name: 'Emerald',   d: ['#010806', '#06392a', '#2a9c77', '#b9ffe4'], bg: '#040b08', acc: '#c9f7e3', acc2: '#6ff0c4', prog: ['#1fae80', '#8dffd6'], l: ['#fbf9f3', '#e6f1ea', '#c9dccf'], ink: '#0f5c45', gold: '#c49a4a' },
    sapphire:  { name: 'Sapphire',  d: ['#01030b', '#0a1e57', '#2e63d6', '#d2e2ff'], bg: '#03050c', acc: '#d6e4ff', acc2: '#8fb4ff', prog: ['#3c74ff', '#a9c8ff'], l: ['#f8f9fc', '#e4ebf8', '#c6d3ee'], ink: '#1d3f9e', gold: '#b9a06a' },
    amethyst:  { name: 'Amethyst',  d: ['#06020c', '#2b0f4d', '#7d47cc', '#eedfff'], bg: '#07040c', acc: '#e9dcff', acc2: '#c3a2ff', prog: ['#8a55e8', '#dcc4ff'], l: ['#fbf9fc', '#efe6f8', '#dccbee'], ink: '#5b2ca8', gold: '#c4a36a' },
    bordeaux:  { name: 'Bordeaux',  d: ['#0b0103', '#4b0a1b', '#b33152', '#ffd7df'], bg: '#0b0405', acc: '#ffdce3', acc2: '#ff8fa8', prog: ['#c93a5e', '#ffb2c3'], l: ['#fcf8f7', '#f6e5e6', '#e9c9cd'], ink: '#8a1834', gold: '#c79a5a' },
    champagne: { name: 'Champagne', d: ['#090603', '#3d2a10', '#b1823b', '#fff1d0'], bg: '#0a0805', acc: '#fbe7bf', acc2: '#f3c77a', prog: ['#c3913f', '#ffe1a6'], l: ['#fcfaf5', '#f3eadb', '#e3d2b1'], ink: '#7a5419', gold: '#b8893b' },
    onyx:      { name: 'Onyx',      d: ['#040405', '#1d1e22', '#6c6f79', '#f4f5f8'], bg: '#060607', acc: '#eeeff3', acc2: '#d4d6de', prog: ['#8b8f9b', '#f4f5f8'], l: ['#f8f8f9', '#ebebee', '#d2d3d8'], ink: '#1d1e22', gold: '#a9abb3' },
  };
  const rgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a})`; };
  const silkD = (p, deg = 118) => `linear-gradient(${deg}deg,${p.d[0]} 8%,${p.d[1]} 22%,${p.d[2]} 30%,${p.d[3]} 34.5%,${p.d[2]} 38%,${p.d[0]} 50%,${p.d[1]} 63%,${p.d[2]} 69%,${p.d[1]} 74%,${p.d[0]} 86%)`;
  const silkL = (p, deg = 118) => `linear-gradient(${deg}deg,${p.l[1]} 8%,${p.l[0]} 22%,#ffffff 30%,${p.l[2]} 36%,${p.l[0]} 46%,#ffffff 58%,${p.l[1]} 68%,${p.l[0]} 78%,${p.l[2]} 90%)`;

  function vars(p, dark) {
    if (dark) return {
      fg: '#eef2f0', mut: rgba(p.d[3], .55), mut2: rgba(p.d[3], .32), line: rgba(p.d[3], .09), bg: p.bg, side: rgba(p.d[0], .55), sideop: .4,
      navon: 'rgba(255,255,255,.07)', navsh: 'none', card: rgba(p.d[1], .32), cardsh: 'none', rowhl: rgba(p.d[2], .14), field: 'rgba(255,255,255,.05)',
      fieldhov: 'rgba(255,255,255,.09)', logo: `linear-gradient(160deg,${p.d[3]},${p.d[2]} 50%,${p.d[1]})`, logofg: p.d[0], acc: p.acc, acc2: p.acc2, accfg: p.d[0],
      accsh: `0 8px 22px -8px ${rgba(p.acc2, .55)}`, herofg: '#ffffff', track: 'rgba(255,255,255,.07)', prog: `linear-gradient(90deg,${p.prog[0]},${p.prog[1]})`,
      paused: rgba(p.d[3], .22), done: '#e9eeec', chip: rgba(p.acc2, .13), chipfg: p.acc2, ring: rgba(p.acc2, .22), err: '#ff8f8f', shadow: 'rgba(0,0,0,.55)',
      silk: silkD(p), silkside: silkD(p, 160), swatch: silkD(p, 135),
    };
    return {
      fg: '#1d211f', mut: '#7d8179', mut2: '#aeb1aa', line: 'rgba(40,40,30,.10)', bg: p.l[0], side: 'rgba(255,255,255,.55)', sideop: .6,
      navon: '#ffffff', navsh: '0 1px 2px rgba(0,0,0,.06)', card: '#fffefb', cardsh: '0 1px 2px rgba(60,50,20,.05)', rowhl: rgba(p.ink, .06), field: p.l[1],
      fieldhov: p.l[2], logo: `linear-gradient(160deg,${p.l[2]},${p.ink})`, logofg: '#ffffff', acc: p.ink, acc2: p.ink, accfg: '#ffffff', accsh: 'none',
      herofg: '#1f231f', track: p.l[1], prog: `linear-gradient(90deg,${p.ink},${rgba(p.ink, .55)})`, paused: '#cfccc2', done: '#1d211f',
      chip: rgba(p.ink, .08), chipfg: p.ink, ring: rgba(p.ink, .15), err: '#c62828', shadow: 'rgba(40,30,10,.18)',
      silk: silkL(p), silkside: silkL(p, 160), swatch: silkL(p, 135),
    };
  }

  const DEF = { color: 'emerald', mode: 'dark', corners: 'sharp', motion: 'live' };
  let current = Object.assign({}, DEF);
  const silks = new Set();

  function isDark(t) {
    if (t.mode === 'auto') return !window.matchMedia || window.matchMedia('(prefers-color-scheme: dark)').matches;
    return t.mode !== 'light';
  }
  function stops(t) {
    const p = PAL[t.color] || PAL.emerald;
    return isDark(t) ? p.d : [p.l[2], p.l[1], p.l[0], '#ffffff'];
  }

  window.SiaTheme = {
    PAL, DEF, silkD, silkL,
    get: () => current,
    isDark: () => isDark(current),
    apply(t) {
      current = Object.assign({}, DEF, t || {});
      const p = PAL[current.color] || PAL.emerald, dark = isDark(current), v = vars(p, dark);
      const root = document.documentElement;
      for (const k in v) root.style.setProperty('--' + k, v[k]);
      root.style.setProperty('--gold', p.gold);
      root.classList.toggle('dark', dark); root.classList.toggle('light', !dark);
      root.classList.toggle('sharp', current.corners !== 'soft'); root.classList.toggle('soft', current.corners === 'soft');
      silks.forEach((s) => s.h.set({ stops: stops(current), light: !dark, still: current.motion === 'still' }));
      document.querySelectorAll('.gold').forEach((g) => (g.style.display = dark ? 'none' : ''));
    },
    /* put a live silk inside el (falls back to the CSS gradient if WebGL is missing) */
    silk(el, offset) {
      el.style.background = 'var(--silk)';
      if (!window.attachSilk) return;
      const h = window.attachSilk(el, { stops: stops(current), light: !isDark(current), still: current.motion === 'still', offset: offset || [0, 0] });
      el.style.background = 'none'; el.style.filter = 'none';
      const s = { h }; silks.add(s);
      return () => { silks.delete(s); h.destroy(); };
    },
  };
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (current.mode === 'auto') SiaTheme.apply(current); });
})();
