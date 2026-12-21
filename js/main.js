// App wiring: state, render loop and touch/mouse input.

import { loadCatalog, pick } from './catalog.js';
import { eqjToEnu, bodies as computeBodies, altAzFromEnu } from './sky.js';
import { basisFromAzAlt, basisFromDevice, makeView } from './camera.js';
import { mat3Vec } from './vec.js';
import { drawFrame } from './render.js';
import { describeHit } from './info.js';
import { initUi } from './ui.js';

const DEFAULT_LOCATION = { lat: 63.43, lon: 10.4, name: 'Trondheim' };
const FOV_MIN = 20;
const FOV_MAX = 120;

const params = new URLSearchParams(location.search);
const num = (k) => (params.has(k) && Number.isFinite(+params.get(k)) ? +params.get(k) : null);

function validDate(s) {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function savedLocation() {
  try {
    const s = JSON.parse(localStorage.getItem('nightsky.location'));
    if (s && Number.isFinite(s.lat) && Number.isFinite(s.lon)) return s;
  } catch { /* ignore */ }
  return null;
}

const initialLoc =
  num('lat') !== null && num('lon') !== null
    ? { lat: num('lat'), lon: num('lon'), name: params.get('place') || 'Custom place', fromUrl: true }
    : savedLocation() || { ...DEFAULT_LOCATION, isDefault: true };

export const app = {
  state: {
    mode: 'manual', // 'manual' | 'sensor'
    az: num('az') ?? 180,
    alt: num('alt') ?? 25,
    fov: num('fov') ?? 70,
    location: initialLoc,
    fixedTime: validDate(params.get('t')),
    timeOffsetMin: 0,
    headingCorrection: 0, // degrees added to the sensor heading (drag sideways in sensor mode)
    deviceR: null, // device→ENU rotation with screen axes (sensor mode)
    target: null,
    selection: null,
  },
  catalog: null,
  bodies: [],
  sunAlt: -30,
  view: null,
  dirty: true,
  listeners: { change: [] },

  now() {
    const base = this.state.fixedTime ? new Date(this.state.fixedTime) : new Date();
    return new Date(base.getTime() + this.state.timeOffsetMin * 60000);
  },
  on(evt, fn) { this.listeners[evt].push(fn); },
  emit(evt) { for (const fn of this.listeners[evt]) fn(this); },
  invalidate({ sky = false } = {}) {
    if (sky) skyCache.t = -Infinity;
    this.dirty = true;
  },
  setLocation(loc, { save = true } = {}) {
    this.state.location = loc;
    if (save) {
      try { localStorage.setItem('nightsky.location', JSON.stringify(loc)); } catch { /* ignore */ }
    }
    this.invalidate({ sky: true });
    this.emit('change');
  },
  setTimeOffset(min) {
    this.state.timeOffsetMin = min;
    this.invalidate({ sky: true });
    this.emit('change');
  },
  setMode(mode) {
    this.state.mode = mode;
    document.body.dataset.mode = mode;
    if (mode === 'manual' && this.view) {
      // Continue from where the phone was pointing.
      const { alt, az } = altAzFromEnu(this.view.basis.fwd);
      this.state.alt = alt;
      this.state.az = az;
    }
    this.invalidate();
    this.emit('change');
  },
  select(hit) {
    this.state.selection = hit;
    showInfo(hit);
    this.invalidate();
  },
  setTarget(hit) {
    this.state.target = hit;
    if (hit && this.state.mode === 'manual') {
      const v = mat3Vec(skyCache.M, hit.vec);
      const { alt, az } = altAzFromEnu(v);
      this.state.az = az;
      this.state.alt = Math.max(-85, Math.min(85, alt));
    }
    this.invalidate();
    this.emit('change');
  },
  /** Current direction info for status display. */
  pointing() {
    if (!this.view) return null;
    return altAzFromEnu(this.view.basis.fwd);
  },
};

// ---------- sky cache ----------
const skyCache = { t: -Infinity, bodiesT: -Infinity, M: null };

function updateSky(force = false) {
  const date = app.now();
  const t = date.getTime();
  const { lat, lon } = app.state.location;
  if (force || Math.abs(t - skyCache.t) > 1000) {
    skyCache.M = eqjToEnu(date, lat, lon);
    skyCache.t = t;
    app.dirty = true;
  }
  if (force || Math.abs(t - skyCache.bodiesT) > 5000) {
    app.bodies = computeBodies(date, lat, lon);
    const sun = app.bodies.find((b) => b.id === 'sun');
    app.sunAlt = altAzFromEnu(mat3Vec(skyCache.M, sun.vec)).alt;
    skyCache.bodiesT = t;
    app.dirty = true;
  }
}

// ---------- canvas ----------
const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
let cssW = 0, cssH = 0, dpr = 1;

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  cssW = window.innerWidth;
  cssH = window.innerHeight;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  app.dirty = true;
}
window.addEventListener('resize', resize);
resize();

function currentBasis() {
  const s = app.state;
  if (s.mode === 'sensor' && s.deviceR) {
    const b = basisFromDevice(s.deviceR);
    if (s.headingCorrection) return rotateBasisAboutUp(b, s.headingCorrection);
    return b;
  }
  return basisFromAzAlt(s.az, s.alt);
}

/** Rotate a basis about the vertical by `deg` (positive = turn the view clockwise / towards east). */
function rotateBasisAboutUp(b, deg) {
  const a = (-deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const rot = (v) => [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
  return { right: rot(b.right), up: rot(b.up), fwd: rot(b.fwd) };
}

let lastFrame = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  if (!app.catalog) return;
  updateSky();
  const realtime = !app.state.fixedTime;
  if (!app.dirty && app.state.mode !== 'sensor' && !(realtime && ts - lastFrame > 1000)) return;
  lastFrame = ts;
  app.dirty = false;
  app.view = makeView(currentBasis(), cssW, cssH, app.state.fov, skyCache.M);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawFrame(ctx, app.view, {
    catalog: app.catalog,
    bodies: app.bodies,
    sunAlt: app.sunAlt,
    target: app.state.target,
    selection: app.state.selection,
  });
  if (!document.body.dataset.ready) {
    document.body.dataset.ready = '1';
    document.getElementById('bootError').hidden = true;
  }
}

// ---------- info card ----------
const infoEl = document.getElementById('info');
function showInfo(hit) {
  if (!hit) {
    infoEl.hidden = true;
    return;
  }
  const { lat, lon } = app.state.location;
  const d = describeHit(hit, { catalog: app.catalog, date: app.now(), lat, lon });
  document.getElementById('infoTitle').textContent = d.title;
  document.getElementById('infoSubtitle').textContent = d.subtitle;
  const dl = document.getElementById('infoFacts');
  dl.replaceChildren();
  for (const [k, v] of d.facts) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    dl.append(dt, dd);
  }
  infoEl.hidden = false;
}
document.getElementById('infoClose').addEventListener('click', () => app.select(null));
document.getElementById('guideBtn').addEventListener('click', () => {
  app.setTarget(app.state.selection);
  app.select(null);
});

// ---------- input ----------
const pointers = new Map();
let gesture = null;

function degPerPx() {
  return app.state.fov / cssH;
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    gesture = { type: 'tap', x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    gesture = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), fov0: app.state.fov };
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId) || !gesture) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture.type === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    app.state.fov = Math.max(FOV_MIN, Math.min(FOV_MAX, (gesture.fov0 * gesture.d0) / Math.max(d, 1)));
    app.invalidate();
    return;
  }
  if (gesture.type === 'tap' && Math.hypot(e.clientX - gesture.x0, e.clientY - gesture.y0) > 8) {
    gesture.type = 'drag';
  }
  if (gesture.type === 'drag') {
    const dx = e.clientX - gesture.x;
    const dy = e.clientY - gesture.y;
    gesture.x = e.clientX;
    gesture.y = e.clientY;
    const k = degPerPx();
    if (app.state.mode === 'sensor') {
      app.state.headingCorrection -= dx * k;
    } else {
      app.state.az = (((app.state.az - dx * k) % 360) + 360) % 360;
      app.state.alt = Math.max(-89.9, Math.min(89.9, app.state.alt + dy * k));
    }
    app.invalidate();
  }
});

function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture?.type === 'tap' && pointers.size === 0 && app.view) {
    app.select(pick(app.view, app.catalog, app.bodies, e.clientX, e.clientY));
  }
  if (pointers.size === 0) gesture = null;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size === 0) gesture = null;
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  app.state.fov = Math.max(FOV_MIN, Math.min(FOV_MAX, app.state.fov * Math.exp(e.deltaY * 0.001)));
  app.invalidate();
}, { passive: false });

// ---------- start ----------
initUi(app);
loadCatalog('./')
  .then((catalog) => {
    app.catalog = catalog;
    updateSky(true);
    app.emit('change');
    requestAnimationFrame(frame);
  })
  .catch(() => {
    document.getElementById('bootErrorText').textContent =
      "Couldn't load the star data. Check your connection, then reload.";
    document.getElementById('bootError').hidden = false;
  });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline support unavailable */ });
}
