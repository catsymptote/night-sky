// Text for the info card shown when something is tapped or found.

import { eqjToEnu, altAzFromEnu, riseSet } from './sky.js';
import { mat3Vec } from './vec.js';

const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

export function directionName(az) {
  return DIRS[Math.round((((az % 360) + 360) % 360) / 45) % 8];
}

const minus = (s) => s.replace('-', '−');

function brightness(mag) {
  const words = mag < 0 ? 'very bright' : mag < 2 ? 'bright' : mag < 4 ? 'easy to see' : mag < 5.5 ? 'faint' : 'needs a dark sky';
  return `magnitude ${minus(mag.toFixed(1))}, ${words}`;
}

function clock(d) {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function position(vec, { date, lat, lon }) {
  const { alt, az } = altAzFromEnu(mat3Vec(eqjToEnu(date, lat, lon), vec));
  const where = alt >= 0 ? 'above' : 'below';
  return `${Math.round(Math.abs(alt))}° ${where} the horizon, ${directionName(az)}`;
}

/**
 * @param hit result of search()/pick()
 * @param ctx { catalog, date, lat, lon }
 * @returns { title, subtitle, facts: Array<[label, value]> }
 */
export function describeHit(hit, ctx) {
  const facts = [];
  let subtitle = '';
  if (hit.kind === 'star') {
    const m = hit.meta;
    const conName = m.con ? ctx.catalog.conName[m.con] : null;
    subtitle = conName ? `Star in ${conName}` : 'Star';
    facts.push(['Brightness', brightness(hit.mag)]);
    if (m.dist) facts.push(['Distance', `${m.dist.toLocaleString('en-GB')} light-years`]);
    if (m.name && m.bayer) facts.push(['Designation', m.bayer]);
    facts.push(['Position', position(hit.vec, ctx)]);
  } else if (hit.kind === 'constellation') {
    subtitle = 'Constellation';
    const { meta } = ctx.catalog.stars;
    const i = meta.findIndex((m) => m.con === hit.id && (m.name || m.bayer));
    if (i >= 0) facts.push(['Brightest star', meta[i].name || meta[i].bayer]);
    facts.push(['Position', position(hit.vec, ctx)]);
  } else {
    subtitle = hit.kind === 'sun' ? 'Our star' : hit.kind === 'moon' ? 'Moon' : 'Planet';
    if (Number.isFinite(hit.mag)) facts.push(['Brightness', brightness(hit.mag)]);
    if (hit.kind === 'moon' && Number.isFinite(hit.body?.phase)) {
      facts.push(['Lit', `${Math.round(hit.body.phase * 100)}%`]);
    }
    facts.push(['Position', position(hit.vec, ctx)]);
    const { rise, set } = riseSet(hit.id, ctx.date, ctx.lat, ctx.lon);
    facts.push(['Rises', rise ? clock(rise) : 'not within a day']);
    facts.push(['Sets', set ? clock(set) : 'not within a day']);
  }
  return { title: hit.label, subtitle, facts };
}
