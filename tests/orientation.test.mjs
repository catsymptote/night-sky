import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deviceToEnu, withScreenAngle, backHeading, HeadingCalibrator, OrientationSmoother,
} from '../js/orientation.js';
import { mat3Col } from '../js/vec.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const nearVec = (a, b, tol = 1e-9) => a.forEach((x, i) => near(x, b[i], tol, `[${i}]`));
const angDist = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const neg = (v) => v.map((x) => -x);

// Deterministic pseudo-random numbers.
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

// W3C DeviceOrientation spec example (heading of the back of the device).
function specCompassHeading(alpha, beta, gamma) {
  const d = Math.PI / 180;
  const x = beta * d, y = gamma * d, z = alpha * d;
  const cX = Math.cos(x), cY = Math.cos(y), cZ = Math.cos(z);
  const sX = Math.sin(x), sY = Math.sin(y), sZ = Math.sin(z);
  const Vx = -cZ * sY - sZ * sX * cY;
  const Vy = -sZ * sY + cZ * sX * cY;
  let h = Math.atan(Vx / Vy);
  if (Vy < 0) h += Math.PI;
  else if (Vx < 0) h += 2 * Math.PI;
  return h / d;
}

test('flatFaceUpNorth', () => {
  const R = deviceToEnu(0, 0, 0);
  nearVec(mat3Col(R, 1), [0, 1, 0]);
  nearVec(mat3Col(R, 2), [0, 0, 1]);
});

test('uprightFacingNorth', () => {
  const R = deviceToEnu(0, 90, 0);
  nearVec(neg(mat3Col(R, 2)), [0, 1, 0]);
  nearVec(mat3Col(R, 1), [0, 0, 1]);
});

test('alphaIsCounterClockwise', () => {
  const R = deviceToEnu(90, 90, 0);
  nearVec(neg(mat3Col(R, 2)), [-1, 0, 0]);
});

test('faceDownLooksAtZenith', () => {
  const R = deviceToEnu(37, 180, 0);
  nearVec(neg(mat3Col(R, 2)), [0, 0, 1]);
  assert.ok([...R].every(Number.isFinite));
  assert.equal(backHeading(R), null);
});

test('landscapeKeepsSkyUpright', () => {
  // Held upright in landscape, top edge to the left (home button right): gamma = -90.
  const R = withScreenAngle(deviceToEnu(0, 0, -90), 90);
  nearVec(mat3Col(R, 1), [0, 0, 1]); // screen up = sky up
  const portrait = withScreenAngle(deviceToEnu(0, 90, 0), 0);
  nearVec(mat3Col(portrait, 1), [0, 0, 1]);
});

test('backHeadingMatchesSpecFormula', () => {
  const r = rng(7);
  let checked = 0;
  for (let i = 0; i < 500; i++) {
    const a = r() * 360, b = r() * 360 - 180, g = r() * 180 - 90;
    const h = backHeading(deviceToEnu(a, b, g));
    if (h === null) continue;
    checked++;
    assert.ok(angDist(h, specCompassHeading(a, b, g)) < 1e-6, `${a},${b},${g}`);
  }
  assert.ok(checked > 300);
});

test('offsetAveragingWraps', () => {
  const cal = new HeadingCalibrator();
  // Reading pose: relative alpha 0, screen tilted up 45° → back and top both point to relative north.
  for (let i = 0; i < 300; i++) cal.update(0, 45, 0, i % 2 ? 359 : 1, 10, i * 100);
  assert.ok(cal.ready);
  assert.ok(angDist(cal.offset, 0) < 2, `offset ${cal.offset}`);
});

test('calibratorRecoversOffset', () => {
  const cal = new HeadingCalibrator();
  const r = rng(3);
  for (let i = 0; i < 400; i++) {
    const rel = (i * 0.5) % 360, beta = 30 + r() * 35, gamma = r() * 6 - 3;
    const trueHeading = backHeading(deviceToEnu(rel + 40, beta, gamma));
    cal.update(rel, beta, gamma, trueHeading, 10, i * 100);
  }
  assert.ok(cal.ready);
  assert.ok(angDist(cal.offset, 40) < 1, `offset ${cal.offset}`);
});

test('calibratorIgnoresBadAccuracy', () => {
  const cal = new HeadingCalibrator();
  cal.update(0, 45, 0, 123, -1, 0);
  cal.update(0, 45, 0, 123, 60, 100);
  assert.equal(cal.ready, false);
});

// Poses where the top-of-device and back-of-device headings disagree: iOS's compass could be
// reporting either, so these readings must not be learned from.
test('calibratorIgnoresLandscape', () => {
  const cal = new HeadingCalibrator();
  for (let i = 0; i < 20; i++) cal.update(0, 0, -90, 90, 10, i * 100);
  assert.equal(cal.ready, false);
});

test('calibratorIgnoresLookingUp', () => {
  const cal = new HeadingCalibrator();
  for (let i = 0; i < 20; i++) cal.update(0, 150, 0, 0, 10, i * 100);
  assert.equal(cal.ready, false);
});

test('calibratorSmoothsSlowly', () => {
  const cal = new HeadingCalibrator();
  for (let i = 0; i < 50; i++) cal.update(0, 45, 0, 320, 10, i * 100); // offset 40
  cal.update(0, 45, 0, 290, 10, 5000); // one reading implying offset 70, 100 ms later
  assert.ok(angDist(cal.offset, 40) < 1.5, `jumped to ${cal.offset}`);
});

test('calibratorSkipsFastTurns', () => {
  const cal = new HeadingCalibrator();
  for (let i = 0; i < 50; i++) cal.update(0, 45, 0, 320, 10, i * 100); // offset 40
  // Turning at 200°/s: the compass lags, so its readings are not used.
  for (let i = 1; i <= 20; i++) cal.update(i * 20, 45, 0, 320, 10, 5000 + i * 100);
  assert.ok(angDist(cal.offset, 40) < 1, `drifted to ${cal.offset}`);
});

test('calibratorReset', () => {
  const cal = new HeadingCalibrator();
  cal.update(0, 45, 0, 320, 10, 0);
  assert.ok(cal.ready);
  cal.reset();
  assert.equal(cal.ready, false);
});

test('smootherConverges', () => {
  const s = new OrientationSmoother(80);
  s.push(deviceToEnu(0, 90, 0), 0);
  const target = deviceToEnu(60, 70, 10);
  let out;
  for (let t = 16; t <= 1000; t += 16) out = s.push(target, t);
  for (let i = 0; i < 9; i++) near(out[i], target[i], 1e-3);
});
