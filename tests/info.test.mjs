import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCatalog, search } from '../js/catalog.js';
import { bodies } from '../js/sky.js';
import { describeHit, directionName } from '../js/info.js';

const root = new URL('../', import.meta.url);
const load = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const catalog = buildCatalog(load('data/stars.json'), load('data/constellations.json'));
const date = new Date('2026-12-21T22:00:00Z');
const loc = { lat: 63.43, lon: 10.4 };
const B = bodies(date, loc.lat, loc.lon);
const ctx = { catalog, date, ...loc };
const fact = (d, label) => d.facts.find(([l]) => l === label)?.[1];

test('describesStar', () => {
  const d = describeHit(search(catalog, B, 'sirius')[0], ctx);
  assert.equal(d.title, 'Sirius');
  assert.equal(d.subtitle, 'Star in Canis Major');
  assert.equal(fact(d, 'Distance'), '8.6 light-years');
  assert.equal(fact(d, 'Designation'), 'α CMa');
  assert.match(fact(d, 'Brightness'), /^magnitude −1\.4/);
  assert.match(fact(d, 'Position'), /° (above|below) the horizon, (north|south|east|west)/);
});

test('describesPlanetWithRiseSet', () => {
  const d = describeHit(search(catalog, B, 'jupiter')[0], ctx);
  assert.equal(d.subtitle, 'Planet');
  assert.match(fact(d, 'Rises'), /^\d{2}:\d{2}/);
  assert.match(fact(d, 'Sets'), /^\d{2}:\d{2}/);
});

test('describesMoonPhase', () => {
  const d = describeHit(search(catalog, B, 'moon')[0], ctx);
  assert.match(fact(d, 'Lit'), /^\d{1,3}%$/);
});

test('describesConstellation', () => {
  const d = describeHit(search(catalog, B, 'orion')[0], ctx);
  assert.equal(d.subtitle, 'Constellation');
  assert.equal(fact(d, 'Brightest star'), 'Rigel');
});

test('directionNames', () => {
  assert.equal(directionName(0), 'north');
  assert.equal(directionName(44), 'north-east');
  assert.equal(directionName(181), 'south');
  assert.equal(directionName(359), 'north');
});
