// Star and constellation catalogue: loading, search and tap picking.

import { radecToVec, mat3Vec } from './vec.js';
import { projectCam } from './camera.js';

const MAX_RESULTS = 8;

export function buildCatalog(starsJson, consJson) {
  const ix = Object.fromEntries(starsJson.fields.map((f, i) => [f, i]));
  const n = starsJson.rows.length;
  const stars = {
    n,
    mag: new Float32Array(n),
    bv: new Float32Array(n),
    vec: new Float32Array(n * 3),
    meta: new Array(n),
  };
  starsJson.rows.forEach((r, i) => {
    const v = radecToVec(r[ix.ra], r[ix.dec]);
    stars.vec.set(v, i * 3);
    stars.mag[i] = r[ix.mag];
    stars.bv[i] = r[ix.bv] ?? 0.6;
    stars.meta[i] = {
      name: r[ix.name], bayer: r[ix.bayer], con: r[ix.con], hip: r[ix.hip], dist: r[ix.dist],
      ra: r[ix.ra], dec: r[ix.dec],
    };
  });
  const constellations = consJson.map((c) => ({
    id: c.id,
    name: c.name,
    labelVec: radecToVec(c.label[0], c.label[1]),
    lines: c.lines.map((line) => line.map(([ra, dec]) => radecToVec(ra, dec))),
  }));
  const conName = Object.fromEntries(constellations.map((c) => [c.id, c.name]));
  return { stars, constellations, conName };
}

export async function loadCatalog(baseUrl = './') {
  const [s, c] = await Promise.all([
    fetch(`${baseUrl}data/stars.json`).then((r) => r.json()),
    fetch(`${baseUrl}data/constellations.json`).then((r) => r.json()),
  ]);
  return buildCatalog(s, c);
}

export function starLabel(meta) {
  return meta.name || meta.bayer || (meta.hip ? `HIP ${meta.hip}` : 'Star');
}

export function starHit(catalog, i) {
  const m = catalog.stars.meta[i];
  const v = catalog.stars.vec;
  return {
    kind: 'star', id: i, label: starLabel(m), vec: [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]],
    mag: catalog.stars.mag[i], meta: m,
  };
}

export function bodyHit(b) {
  return { kind: b.kind, id: b.id, label: b.name, vec: b.vec, mag: b.mag, body: b };
}

export function constellationHit(c) {
  return { kind: 'constellation', id: c.id, label: c.name, vec: c.labelVec };
}

export const fold = (s) =>
  (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const matches = (text, q) => text && fold(text).includes(q);

export function search(catalog, bodies, query) {
  const q = fold(query);
  if (!q) return [];
  const out = [];
  const rank = (label) => (fold(label).startsWith(q) ? 0 : 1);
  const push = (items) => {
    items.sort((a, b) => a._r - b._r);
    for (const it of items) {
      if (out.length >= MAX_RESULTS) return;
      if (!out.some((o) => o.kind === it.kind && o.id === it.id)) out.push(it);
    }
  };

  push(bodies.filter((b) => matches(b.name, q)).map((b) => ({ ...bodyHit(b), _r: rank(b.name) })));

  const cons = catalog.constellations.filter((c) => matches(c.name, q) || fold(c.id) === q);
  push(cons.map((c) => ({ ...constellationHit(c), _r: rank(c.name) })));

  // Stars are stored brightest first, so a stable sort keeps brightness order within a rank.
  const { meta } = catalog.stars;
  const direct = [];
  for (let i = 0; i < meta.length && direct.length < 50; i++) {
    const m = meta[i];
    if (matches(m.name, q) || matches(m.bayer, q)) {
      direct.push({ ...starHit(catalog, i), _r: rank(m.name || m.bayer) });
    }
  }
  push(direct);

  const conIds = new Set(cons.map((c) => c.id));
  if (conIds.size) {
    const members = [];
    for (let i = 0; i < meta.length; i++) {
      if (meta[i].name && conIds.has(meta[i].con)) members.push({ ...starHit(catalog, i), _r: 0 });
    }
    push(members);
  }
  return out.map(({ _r, ...hit }) => hit);
}

/** The object nearest to a tap at (x, y), preferring Sun/Moon/planets and bright stars. */
export function pick(view, catalog, bodies, x, y, radiusPx = 28) {
  const r2 = radiusPx * radiusPx;
  let best = null;
  let bestScore = Infinity;
  for (const b of bodies) {
    const p = projectCam(view, mat3Vec(view.M, b.vec));
    if (!p) continue;
    const d2 = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d2 <= r2 && d2 < bestScore) {
      bestScore = d2;
      best = bodyHit(b);
    }
  }
  if (best) return best;

  const { vec, mag, n } = catalog.stars;
  const M = view.M;
  let bestI = -1;
  for (let i = 0; i < n; i++) {
    const vx = vec[i * 3], vy = vec[i * 3 + 1], vz = vec[i * 3 + 2];
    const cz = M[6] * vx + M[7] * vy + M[8] * vz;
    if (cz < 1e-3) continue;
    const px = view.cx + (view.f * (M[0] * vx + M[1] * vy + M[2] * vz)) / cz;
    const py = view.cy - (view.f * (M[3] * vx + M[4] * vy + M[5] * vz)) / cz;
    const d2 = (px - x) ** 2 + (py - y) ** 2;
    if (d2 > r2) continue;
    const score = d2 - 120 * (6.5 - mag[i]);
    if (score < bestScore) {
      bestScore = score;
      bestI = i;
    }
  }
  return bestI >= 0 ? starHit(catalog, bestI) : null;
}
