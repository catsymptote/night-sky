// Builds the app's compact data files from the original sources.
//
// Usage: node tools/build-data.mjs <hygdata_v41.csv> <d3-celestial data dir> [astronomy-engine package dir]
//
// Sources (see CREDITS.md):
//   HYG database v4.1 (CC BY-SA 4.0)  https://github.com/astronexus/HYG-Database
//   d3-celestial 0.7.35 data (BSD-3)  https://github.com/ofrohn/d3-celestial
//   astronomy-engine 2.1.19 (MIT)     https://github.com/cosinekitty/astronomy

import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const MAG_LIMIT = 6.5;
const PC_TO_LY = 3.26156;
const GREEK = {
  Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η', The: 'θ',
  Iot: 'ι', Kap: 'κ', Lam: 'λ', Mu: 'μ', Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π',
  Rho: 'ρ', Sig: 'σ', Tau: 'τ', Ups: 'υ', Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω',
};
const SUPER = { 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
const normRa = (deg) => {
  const r = ((deg % 360) + 360) % 360;
  return r >= 360 ? 0 : r;
};

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function bayerLabel(bayer, flam, con) {
  if (!con) return null;
  if (bayer) {
    const [letter, idx] = bayer.split('-');
    const g = GREEK[letter];
    if (g) return `${g}${idx ? SUPER[idx] ?? idx : ''} ${con}`;
  }
  if (flam) return `${flam} ${con}`;
  return null;
}

export function buildStars(csvText) {
  const lines = csvText.split(/\r?\n/).filter(Boolean);
  const head = parseCsvLine(lines[0]);
  const ix = Object.fromEntries(head.map((h, i) => [h, i]));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const f = parseCsvLine(lines[i]);
    if (f[ix.id] === '0') continue; // Sol
    const mag = parseFloat(f[ix.mag]);
    if (!(mag <= MAG_LIMIT)) continue;
    const distPc = parseFloat(f[ix.dist]);
    const ci = parseFloat(f[ix.ci]);
    const con = f[ix.con] || null;
    rows.push([
      round(normRa(parseFloat(f[ix.ra]) * 15), 4),
      round(parseFloat(f[ix.dec]), 4),
      round(mag, 2),
      Number.isFinite(ci) ? round(ci, 2) : null,
      f[ix.hip] ? parseInt(f[ix.hip], 10) : null,
      f[ix.proper] || null,
      bayerLabel(f[ix.bayer], f[ix.flam], con),
      con,
      Number.isFinite(distPc) && distPc > 0 && distPc < 100000 ? round(distPc * PC_TO_LY, 1) : null,
    ]);
  }
  rows.sort((a, b) => a[2] - b[2]);
  return { fields: ['ra', 'dec', 'mag', 'bv', 'hip', 'name', 'bayer', 'con', 'dist'], rows };
}

export function buildConstellations(consJson, linesJson) {
  // Serpens appears twice in d3-celestial (Caput and Cauda) under the same id: merge its
  // line sets and keep the first label position, so there is one entry per constellation.
  const lines = new Map();
  for (const f of linesJson.features) {
    lines.set(f.id, [...(lines.get(f.id) || []), ...f.geometry.coordinates]);
  }
  const pt = ([lon, lat]) => [round(normRa(lon), 4), round(lat, 4)];
  const seen = new Set();
  const out = [];
  for (const f of consJson.features) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    out.push({
      id: f.id,
      name: f.properties.name || f.properties.la,
      label: pt(f.geometry.coordinates),
      lines: (lines.get(f.id) || []).map((line) => line.map(pt)),
    });
  }
  return out;
}

function main([csvPath, d3Dir, aePkgDir]) {
  if (!csvPath || !d3Dir) {
    console.error('usage: node tools/build-data.mjs <hygdata_v41.csv> <d3-celestial data dir> [astronomy-engine pkg dir]');
    process.exit(2);
  }
  const root = new URL('../', import.meta.url).pathname;
  mkdirSync(join(root, 'data'), { recursive: true });
  const stars = buildStars(readFileSync(csvPath, 'utf8'));
  writeFileSync(join(root, 'data/stars.json'), JSON.stringify(stars));
  const cons = buildConstellations(
    JSON.parse(readFileSync(join(d3Dir, 'constellations.json'), 'utf8')),
    JSON.parse(readFileSync(join(d3Dir, 'constellations.lines.json'), 'utf8')),
  );
  writeFileSync(join(root, 'data/constellations.json'), JSON.stringify(cons));
  if (aePkgDir) {
    mkdirSync(join(root, 'vendor'), { recursive: true });
    copyFileSync(join(aePkgDir, 'esm/astronomy.js'), join(root, 'vendor/astronomy.js'));
  }
  console.log(`stars: ${stars.rows.length}, constellations: ${cons.length}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
