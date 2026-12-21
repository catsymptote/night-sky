import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCatalog, search, pick } from '../js/catalog.js';
import { bodies } from '../js/sky.js';
import { basisFromAzAlt, makeView, screenToEnu } from '../js/camera.js';

const root = new URL('../', import.meta.url);
const load = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const catalog = buildCatalog(load('data/stars.json'), load('data/constellations.json'));
const B = bodies(new Date('2026-12-21T22:00:00Z'), 63.43, 10.4);
const I = Float64Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1);

test('catalogShape', () => {
  assert.equal(catalog.stars.vec.length, catalog.stars.n * 3);
  assert.equal(catalog.constellations.length, 88);
});

test('searchJupiterFirst', () => {
  const r = search(catalog, B, 'jup');
  assert.equal(r[0].kind, 'planet');
  assert.equal(r[0].label, 'Jupiter');
  assert.equal(r[0].vec.length, 3);
});

test('searchOrion', () => {
  const r = search(catalog, B, 'orion');
  assert.equal(r[0].kind, 'constellation');
  assert.equal(r[0].id, 'Ori');
  const labels = r.map((x) => x.label);
  assert.ok(labels.includes('Rigel') && labels.includes('Betelgeuse'), labels.join(','));
  assert.ok(r.length <= 8);
});

test('searchDiacriticsAndCase', () => {
  for (const q of ['betelgeuse', 'BETELGEUSE', ' Betelgeuse ']) {
    assert.equal(search(catalog, B, q)[0]?.label, 'Betelgeuse', q);
  }
  // diacritics in the query are ignored
  assert.equal(search(catalog, B, 'vénus')[0]?.label, 'Venus');
});

test('searchNoMatch', () => {
  assert.deepEqual(search(catalog, B, 'zzzqqq'), []);
  assert.deepEqual(search(catalog, B, ''), []);
});

function tinyCatalog(stars) {
  return buildCatalog(
    {
      fields: ['ra', 'dec', 'mag', 'bv', 'hip', 'name', 'bayer', 'con', 'dist'],
      rows: stars.map(([ra, dec, mag, name]) => [ra, dec, mag, 0.5, null, name, null, null, null]),
    },
    [],
  );
}

test('pickPrefersPlanet', () => {
  const view = makeView(basisFromAzAlt(0, 0), 400, 800, 70, I);
  const v = screenToEnu(view, 200, 400); // identity sky matrix: J2000 == ENU
  const ra = (Math.atan2(v[1], v[0]) * 180) / Math.PI;
  const dec = (Math.asin(v[2]) * 180) / Math.PI;
  const cat = tinyCatalog([[(ra + 360) % 360, dec, 0, 'Bright']]);
  const hit = pick(view, cat, [{ id: 'mars', name: 'Mars', kind: 'planet', vec: v, mag: 1 }], 201, 401);
  assert.equal(hit.kind, 'planet');
  assert.equal(hit.label, 'Mars');
});

test('pickBrightStarOverFaintNeighbour', () => {
  const view = makeView(basisFromAzAlt(0, 0), 400, 800, 70, I);
  const toRaDec = (x, y) => {
    const v = screenToEnu(view, x, y);
    return [((Math.atan2(v[1], v[0]) * 180) / Math.PI + 360) % 360, (Math.asin(v[2]) * 180) / Math.PI];
  };
  const cat = tinyCatalog([[...toRaDec(210, 400), 0.1, 'Bright'], [...toRaDec(202, 400), 6.0, 'Faint']]);
  assert.equal(pick(view, cat, [], 200, 400).label, 'Bright');
  assert.equal(pick(view, cat, [], 100, 100), null);
});
