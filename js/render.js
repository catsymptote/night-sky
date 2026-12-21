// Canvas 2D renderer for the sky. All coordinates are CSS pixels; the caller sets the DPR transform.

import { mat3Vec, normalize } from './vec.js';
import { projectCam, groundPolygon, clipSegmentCam } from './camera.js';
import { enuFromAltAz } from './sky.js';

export const COLORS = {
  gilt: '#e3c27a',
  line: 'rgba(104, 136, 190, 0.42)',
  conLabel: 'rgba(150, 172, 212, 0.72)',
  starLabel: 'rgba(226, 218, 196, 0.82)',
  horizon: 'rgba(190, 178, 140, 0.7)',
  ground: 'rgba(30, 27, 20, 0.5)', // half-transparent: things below the horizon stay visible, dimmed
};

const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Noto Serif", Georgia, serif';

const BODY_STYLE = {
  sun: { color: '#ffe9a8', r: 9 },
  moon: { color: '#eceadf', r: 9 },
  mercury: { color: '#cdbfa8' },
  venus: { color: '#fff4d6' },
  mars: { color: '#ff9468' },
  jupiter: { color: '#f2dcb4' },
  saturn: { color: '#e9d59e' },
  uranus: { color: '#b2e4e2' },
  neptune: { color: '#8eaefc' },
};

// B−V colour index → RGB (approximate blackbody tints).
const BV_STOPS = [
  [-0.4, [155, 176, 255]], [0.0, [202, 215, 255]], [0.3, [248, 247, 255]], [0.6, [255, 244, 234]],
  [1.0, [255, 214, 165]], [1.5, [255, 184, 110]], [2.2, [255, 156, 74]],
];
export function bvToRgb(bv) {
  if (!(bv > BV_STOPS[0][0])) return BV_STOPS[0][1];
  for (let i = 1; i < BV_STOPS.length; i++) {
    const [b1, c1] = BV_STOPS[i];
    if (bv <= b1) {
      const [b0, c0] = BV_STOPS[i - 1];
      const t = (bv - b0) / (b1 - b0);
      return c0.map((c, k) => Math.round(c + t * (c1[k] - c)));
    }
  }
  return BV_STOPS[BV_STOPS.length - 1][1];
}

const SKY_STOPS = [
  [-18, [5, 10, 24]], [-12, [9, 19, 44]], [-6, [24, 42, 82]], [0, [58, 92, 145]], [10, [104, 150, 205]],
];
export function skyRgb(sunAlt) {
  if (sunAlt <= SKY_STOPS[0][0]) return SKY_STOPS[0][1];
  for (let i = 1; i < SKY_STOPS.length; i++) {
    const [a1, c1] = SKY_STOPS[i];
    if (sunAlt <= a1) {
      const [a0, c0] = SKY_STOPS[i - 1];
      const t = (sunAlt - a0) / (a1 - a0);
      return c0.map((c, k) => Math.round(c + t * (c1[k] - c)));
    }
  }
  return SKY_STOPS[SKY_STOPS.length - 1][1];
}

/** How visible stars are given the Sun's altitude (1 = full night). */
export function starVisibility(sunAlt) {
  if (sunAlt <= -12) return 1;
  if (sunAlt >= 0) return 0.25;
  return 0.25 + (0.75 * -sunAlt) / 12;
}

// Per-catalogue cache of star colour buckets.
const COLOR_BUCKETS = 7;
const MAG_CLASSES = [1, 2, 3, 4, 5, 6.6];
const cache = new WeakMap();
function starPrep(catalog) {
  let p = cache.get(catalog);
  if (p) return p;
  const { n, bv, mag } = catalog.stars;
  const colorIdx = new Uint8Array(n);
  const magIdx = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, Math.max(0, (bv[i] + 0.3) / 2.0));
    colorIdx[i] = Math.min(COLOR_BUCKETS - 1, Math.floor(t * COLOR_BUCKETS));
    let m = 0;
    while (m < MAG_CLASSES.length - 1 && mag[i] > MAG_CLASSES[m]) m++;
    magIdx[i] = m;
  }
  const bucketRgb = [];
  for (let c = 0; c < COLOR_BUCKETS; c++) bucketRgb.push(bvToRgb(-0.3 + ((c + 0.5) / COLOR_BUCKETS) * 2.0));
  p = { colorIdx, magIdx, bucketRgb };
  cache.set(catalog, p);
  return p;
}

export function starRadius(mag, fov) {
  const zoom = Math.sqrt(70 / fov);
  return Math.max(0.55, (0.5 + (6.6 - mag) * 0.5) * zoom);
}

/** Track screen areas already used by labels so labels don't pile up. */
class LabelGrid {
  constructor() { this.boxes = []; }
  take(x, y, w, h) {
    for (const b of this.boxes) {
      if (x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y) return false;
    }
    this.boxes.push({ x, y, w, h });
    return true;
  }
}

function onScreen(view, p, m = 0) {
  return p && p.x >= -m && p.y >= -m && p.x <= view.w + m && p.y <= view.h + m;
}

function drawHorizon(ctx, view) {
  ctx.strokeStyle = COLORS.horizon;
  ctx.lineWidth = 1;
  ctx.beginPath();
  let prev = null;
  for (let az = 0; az <= 360; az += 3) {
    const c = mat3Vec(view.Menu, enuFromAltAz(0, az));
    if (prev) {
      const seg = clipSegmentCam(prev, c);
      if (seg) {
        const a = projectCam(view, seg[0]);
        const b = projectCam(view, seg[1]);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    prev = c;
  }
  ctx.stroke();
}

const CARDINALS = [
  ['N', 0, true], ['NE', 45], ['E', 90, true], ['SE', 135], ['S', 180, true], ['SW', 225], ['W', 270, true], ['NW', 315],
];
function drawCardinals(ctx, view) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (const [label, az, major] of CARDINALS) {
    const p = projectCam(view, mat3Vec(view.Menu, enuFromAltAz(0, az)));
    if (!onScreen(view, p, 20)) continue;
    ctx.font = major ? `600 17px ${SERIF}` : `13px ${SERIF}`;
    ctx.fillStyle = label === 'N' ? COLORS.gilt : 'rgba(210, 200, 170, 0.75)';
    ctx.fillText(label, p.x, p.y - 6);
  }
}

function drawConstellationLines(ctx, view, catalog) {
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const c of catalog.constellations) {
    for (const line of c.lines) {
      let prev = mat3Vec(view.M, line[0]);
      for (let i = 1; i < line.length; i++) {
        const cur = mat3Vec(view.M, line[i]);
        const seg = clipSegmentCam(prev, cur);
        if (seg) {
          const a = projectCam(view, seg[0]);
          const b = projectCam(view, seg[1]);
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        prev = cur;
      }
    }
  }
  ctx.stroke();
}

function drawStars(ctx, view, catalog, vis, labels, grid) {
  const { n, vec, mag, meta } = catalog.stars;
  const { colorIdx, magIdx, bucketRgb } = starPrep(catalog);
  const M = view.M;
  const buckets = new Map();
  const bright = [];
  for (let i = 0; i < n; i++) {
    const vx = vec[i * 3], vy = vec[i * 3 + 1], vz = vec[i * 3 + 2];
    const cz = M[6] * vx + M[7] * vy + M[8] * vz;
    if (cz < 1e-3) continue;
    const x = view.cx + (view.f * (M[0] * vx + M[1] * vy + M[2] * vz)) / cz;
    const y = view.cy - (view.f * (M[3] * vx + M[4] * vy + M[5] * vz)) / cz;
    if (x < -8 || y < -8 || x > view.w + 8 || y > view.h + 8) continue;
    const r = starRadius(mag[i], view.fov);
    const key = magIdx[i] * COLOR_BUCKETS + colorIdx[i];
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = []));
    b.push(x, y, r);
    if (mag[i] < 1.6) bright.push(i, x, y, r);
  }
  // Soft glow behind the brightest stars.
  for (let k = 0; k < bright.length; k += 4) {
    const [i, x, y, r] = bright.slice(k, k + 4);
    const [cr, cg, cb] = bucketRgb[colorIdx[i]];
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
    g.addColorStop(0, `rgba(${cr},${cg},${cb},${0.35 * vis})`);
    g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  }
  for (const [key, pts] of buckets) {
    const m = Math.floor(key / COLOR_BUCKETS);
    const [cr, cg, cb] = bucketRgb[key % COLOR_BUCKETS];
    const alpha = Math.min(1, 0.45 + (MAG_CLASSES.length - m) * 0.11) * vis;
    ctx.fillStyle = `rgba(${cr},${cg},${cb},${alpha})`;
    ctx.beginPath();
    for (let j = 0; j < pts.length; j += 3) {
      const [x, y, r] = [pts[j], pts[j + 1], pts[j + 2]];
      if (r < 1.1) {
        ctx.rect(x - r, y - r, r * 2, r * 2);
      } else {
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }
  if (!labels) return;
  ctx.font = `13px ${SERIF}`;
  ctx.fillStyle = COLORS.starLabel;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const limit = view.fov < 40 ? 3.2 : view.fov < 60 ? 2.3 : 1.9;
  for (let i = 0; i < n && mag[i] <= limit; i++) {
    const name = meta[i].name;
    if (!name) continue;
    const c = mat3Vec(M, [vec[i * 3], vec[i * 3 + 1], vec[i * 3 + 2]]);
    const p = projectCam(view, c);
    if (!onScreen(view, p)) continue;
    const r = starRadius(mag[i], view.fov);
    const w = ctx.measureText(name).width;
    // Put the label on the left when it would run off the right edge.
    const lx = p.x + r + 4 + w > view.w - 4 ? p.x - r - 4 - w : p.x + r + 4;
    if (grid.take(lx, p.y - 8, w, 16)) ctx.fillText(name, lx, p.y);
  }
}

function drawConstellationLabels(ctx, view, catalog, grid) {
  ctx.font = `italic 14px ${SERIF}`;
  ctx.fillStyle = COLORS.conLabel;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const c of catalog.constellations) {
    const p = projectCam(view, mat3Vec(view.M, c.labelVec));
    if (!onScreen(view, p)) continue;
    const w = ctx.measureText(c.name).width;
    if (grid.take(p.x - w / 2, p.y - 9, w, 18)) ctx.fillText(c.name, p.x, p.y);
  }
}

function bodyRadius(b) {
  const s = BODY_STYLE[b.id];
  if (s.r) return s.r;
  const m = b.mag ?? 5;
  return Math.max(2.2, Math.min(5.5, 3.6 - m * 0.6));
}

function drawMoon(ctx, view, moon, sun, p, r) {
  // Direction on screen from the Moon towards the Sun, along the great circle between them.
  const mv = moon.vec, sv = sun.vec;
  const towards = normalize([mv[0] + 0.02 * (sv[0] - mv[0]), mv[1] + 0.02 * (sv[1] - mv[1]), mv[2] + 0.02 * (sv[2] - mv[2])]);
  const cm = mat3Vec(view.M, mv), ct = mat3Vec(view.M, towards);
  const theta = Math.atan2(-(ct[1] / ct[2] - cm[1] / cm[2]), ct[0] / ct[2] - cm[0] / cm[2]);
  const k = moon.phase ?? 0.5;
  const s = 1 - 2 * k;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(theta);
  ctx.fillStyle = 'rgba(60, 64, 74, 0.9)';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = BODY_STYLE.moon.color;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  ctx.ellipse(0, 0, Math.max(0.01, Math.abs(s) * r), r, 0, Math.PI / 2, -Math.PI / 2, s > 0);
  ctx.fill();
  ctx.restore();
}

function drawBodies(ctx, view, bodies, grid, ringed) {
  const sun = bodies.find((b) => b.id === 'sun');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  // Draw faint ones first so the Sun and Moon end up on top.
  for (const b of [...bodies].reverse()) {
    const p = projectCam(view, mat3Vec(view.M, b.vec));
    if (!onScreen(view, p, 20)) continue;
    const r = bodyRadius(b);
    const style = BODY_STYLE[b.id];
    if (b.id === 'sun') {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4);
      g.addColorStop(0, 'rgba(255, 233, 168, 0.6)');
      g.addColorStop(1, 'rgba(255, 233, 168, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x - r * 4, p.y - r * 4, r * 8, r * 8);
    }
    if (b.id === 'moon' && sun) {
      drawMoon(ctx, view, b, sun, p, r);
    } else {
      ctx.fillStyle = style.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (b.id === 'saturn') {
      ctx.strokeStyle = style.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 2.1, r * 0.7, -0.35, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.font = `15px ${SERIF}`;
    ctx.fillStyle = 'rgba(236, 226, 198, 0.92)';
    const w = ctx.measureText(b.name).width;
    const gap = ringed.has(b.id) ? 28 : r + 6; // clear the selection/target rings
    const lx = p.x + gap + w > view.w - 4 ? p.x - gap - w : p.x + gap;
    grid.take(lx, p.y - 9, w, 18);
    ctx.fillText(b.name, lx, p.y);
  }
}

function drawSelection(ctx, view, hit) {
  const p = projectCam(view, mat3Vec(view.M, hit.vec));
  if (!onScreen(view, p, 30)) return;
  ctx.strokeStyle = COLORS.gilt;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 15, 0, Math.PI * 2);
  ctx.stroke();
}

/** Where to put the "this way" arrow for an off-screen target, or null when it's visible. */
export function targetArrow(view, vec, inset = 44) {
  const c = mat3Vec(view.M, vec);
  const p = projectCam(view, c);
  if (p && onScreen(view, p, -inset / 2)) return null;
  let dx = c[0], dy = -c[1];
  if (Math.hypot(dx, dy) < 1e-9) dy = 1;
  const ang = Math.atan2(dy, dx);
  const hw = view.w / 2 - inset, hh = view.h / 2 - inset;
  const t = Math.min(hw / Math.abs(Math.cos(ang) || 1e-9), hh / Math.abs(Math.sin(ang) || 1e-9));
  return { x: view.cx + Math.cos(ang) * t, y: view.cy + Math.sin(ang) * t, angle: ang };
}

function drawTarget(ctx, view, target) {
  const a = targetArrow(view, target.vec);
  if (!a) {
    const p = projectCam(view, mat3Vec(view.M, target.vec));
    ctx.strokeStyle = COLORS.gilt;
    ctx.lineWidth = 1.5;
    for (const rr of [18, 24]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    return;
  }
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(a.angle);
  ctx.fillStyle = COLORS.gilt;
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(-8, -11);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-8, 11);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.font = `15px ${SERIF}`;
  ctx.fillStyle = COLORS.gilt;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const ly = a.y + (a.y > view.cy ? -26 : 26);
  ctx.fillText(target.label, Math.min(view.w - 50, Math.max(50, a.x)), ly);
}

/**
 * @param scene { catalog, bodies, sunAlt, target, selection }
 */
export function drawFrame(ctx, view, scene, opts = {}) {
  const { catalog, bodies, sunAlt = -30, target, selection } = scene;
  const vis = starVisibility(sunAlt);
  const [sr, sg, sb] = skyRgb(sunAlt);
  ctx.fillStyle = `rgb(${sr},${sg},${sb})`;
  ctx.fillRect(0, 0, view.w, view.h);

  const grid = new LabelGrid();
  if (catalog) {
    drawConstellationLines(ctx, view, catalog);
    drawStars(ctx, view, catalog, vis, opts.labels !== false, grid);
  }
  const ringed = new Set([target?.id, selection?.id].filter((id) => typeof id === 'string'));
  if (bodies) drawBodies(ctx, view, bodies, grid, ringed);
  if (catalog && opts.labels !== false) drawConstellationLabels(ctx, view, catalog, grid);

  const ground = groundPolygon(view);
  if (ground.length) {
    ctx.fillStyle = COLORS.ground;
    ctx.beginPath();
    ctx.moveTo(ground[0].x, ground[0].y);
    for (const p of ground.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.fill();
  }
  drawHorizon(ctx, view);
  drawCardinals(ctx, view);
  if (selection) drawSelection(ctx, view, selection);
  if (target) drawTarget(ctx, view, target);
}

