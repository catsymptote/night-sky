import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const load = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));

const stars = load('data/stars.json');
const cons = load('data/constellations.json');
const col = Object.fromEntries(stars.fields.map((f, i) => [f, i]));

test('starsCountInRange', () => {
  assert.ok(stars.rows.length >= 8000 && stars.rows.length <= 10000, `got ${stars.rows.length}`);
});

test('allStarsWithinMagLimit', () => {
  for (const r of stars.rows) assert.ok(r[col.mag] <= 6.5, `mag ${r[col.mag]}`);
});

test('sortedByMag', () => {
  for (let i = 1; i < stars.rows.length; i++) {
    assert.ok(stars.rows[i - 1][col.mag] <= stars.rows[i][col.mag]);
  }
});

test('siriusNamed', () => {
  const s = stars.rows.find((r) => r[col.name] === 'Sirius');
  assert.ok(s, 'Sirius missing');
  assert.ok(s[col.mag] < -1.3);
  assert.equal(s[col.con], 'CMa');
  assert.ok(Math.abs(s[col.dist] - 8.6) <= 0.2, `dist ${s[col.dist]}`);
  assert.equal(s[col.bayer], 'α CMa');
});

test('excludesSun', () => {
  assert.ok(!stars.rows.some((r) => r[col.name] === 'Sol' || r[col.mag] < -2));
});

test('constellationsComplete', () => {
  assert.equal(cons.length, 88);
  const ori = cons.find((c) => c.id === 'Ori');
  assert.equal(ori.name, 'Orion');
  assert.ok(ori.lines.length >= 1);
  assert.equal(ori.label.length, 2);
});

test('raNormalised', () => {
  for (const r of stars.rows) assert.ok(r[col.ra] >= 0 && r[col.ra] < 360);
  for (const c of cons) {
    assert.ok(c.label[0] >= 0 && c.label[0] < 360);
    for (const line of c.lines) for (const [ra] of line) assert.ok(ra >= 0 && ra < 360);
  }
});
