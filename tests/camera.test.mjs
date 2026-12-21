import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  basisFromAzAlt, basisFromDevice, makeView, projectCam, projectEnu, projectEqj,
  groundPolygon, clipSegmentCam, screenToEnu,
} from '../js/camera.js';
import { enuFromAltAz } from '../js/sky.js';
import { deviceToEnu } from '../js/orientation.js';

const I = Float64Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

function area(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

test('centerProjectsToCenter', () => {
  const view = makeView(basisFromAzAlt(30, 40), 400, 800, 70, I);
  const p = projectEnu(view, enuFromAltAz(40, 30));
  near(p.x, 200, 1e-6);
  near(p.y, 400, 1e-6);
  // a point slightly higher in the sky appears above the centre
  assert.ok(projectEnu(view, enuFromAltAz(45, 30)).y < 400);
  // a point slightly east (to the right when facing az 30) appears right of centre
  assert.ok(projectEnu(view, enuFromAltAz(40, 35)).x > 200);
});

test('behindIsNull', () => {
  const view = makeView(basisFromAzAlt(0, 0), 400, 800, 70, I);
  assert.equal(projectEnu(view, enuFromAltAz(0, 180)), null);
  assert.equal(projectCam(view, [0, 0, -1]), null);
});

test('deviceBasisMatchesAzAlt', () => {
  // upright portrait facing north == looking at az 0, alt 0
  const b = basisFromDevice(deviceToEnu(0, 90, 0));
  const ref = basisFromAzAlt(0, 0);
  for (const k of ['right', 'up', 'fwd']) b[k].forEach((x, i) => near(x, ref[k][i], 1e-9, k));
});

test('projectEqjUsesSkyMatrix', () => {
  // with an identity sky matrix, J2000 vectors are treated as ENU
  const view = makeView(basisFromAzAlt(90, 10), 400, 800, 70, I);
  const a = projectEqj(view, enuFromAltAz(10, 90));
  near(a.x, 200, 1e-6);
});

test('groundBottomHalfAtHorizon', () => {
  const view = makeView(basisFromAzAlt(0, 0), 400, 800, 70, I);
  const poly = groundPolygon(view);
  near(area(poly), 400 * 400, 400 * 800 * 0.01);
  for (const p of poly) assert.ok(p.y >= 400 - 1e-6);
});

test('noGroundAtZenith', () => {
  const view = makeView(basisFromAzAlt(0, 90), 400, 800, 70, I);
  assert.equal(groundPolygon(view).length, 0);
});

test('fullGroundAtNadir', () => {
  const view = makeView(basisFromAzAlt(0, -90), 400, 800, 70, I);
  near(area(groundPolygon(view)), 400 * 800, 1e-6);
});

test('clipKeepsFrontPart', () => {
  const seg = clipSegmentCam([0, 0, 1], [0, 0, -1]);
  assert.ok(seg);
  near(seg[0][2], 1, 1e-12);
  near(seg[1][2], 1e-3, 1e-9);
  assert.equal(clipSegmentCam([0, 0, -1], [1, 0, -2]), null);
  const both = clipSegmentCam([0, 0, 1], [1, 0, 2]);
  assert.deepEqual(both, [[0, 0, 1], [1, 0, 2]]);
});

test('screenToEnuRoundTrip', () => {
  const view = makeView(basisFromAzAlt(123, 25), 390, 844, 60, I);
  for (const [x, y] of [[0, 0], [390, 844], [100, 700], [195, 422]]) {
    const p = projectEnu(view, screenToEnu(view, x, y));
    near(p.x, x, 1e-6);
    near(p.y, y, 1e-6);
  }
});
