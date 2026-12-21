import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../vendor/astronomy.js';
import { eqjToEnu, altAzFromEnu, enuFromAltAz, bodies, riseSet } from '../js/sky.js';
import { mat3Vec, radecToVec, quatFromMat3, mat3FromQuat, quatSlerp } from '../js/vec.js';

const TRD = { lat: 63.43, lon: 10.4 };
const SYD = { lat: -33.87, lon: 151.21 };
const T = new Date('2026-12-21T22:00:00Z');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (±${tol})`);
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

function altAzOf(raDeg, decDeg, date, { lat, lon }) {
  return altAzFromEnu(mat3Vec(eqjToEnu(date, lat, lon), radecToVec(raDeg, decDeg)));
}

test('polarisAltitudeEqualsLatitude', () => {
  const { alt } = altAzOf(37.954, 89.264, T, TRD);
  near(alt, TRD.lat, 1, 'Polaris alt');
});

test('polarisBelowHorizonInSydney', () => {
  const { alt } = altAzOf(37.954, 89.264, T, SYD);
  assert.ok(alt < 0, `alt ${alt}`);
});

test('siriusMatchesAstronomyHorizon', () => {
  const ra = 101.2872, dec = -16.7161;
  const ours = altAzOf(ra, dec, T, TRD);
  const time = A.MakeTime(T);
  const v = radecToVec(ra, dec);
  const eqd = A.RotateVector(A.Rotation_EQJ_EQD(time), new A.Vector(v[0], v[1], v[2], time));
  const eq = A.EquatorFromVector(eqd);
  const ref = A.Horizon(time, new A.Observer(TRD.lat, TRD.lon, 0), eq.ra, eq.dec);
  near(ours.alt, ref.altitude, 0.05, 'alt');
  assert.ok(angDiff(ours.az, ref.azimuth) <= 0.05, `az ${ours.az} vs ${ref.azimuth}`);
});

test('altAzRoundTrip', () => {
  const v = enuFromAltAz(30, 120);
  const { alt, az } = altAzFromEnu(v);
  near(alt, 30, 1e-9);
  near(az, 120, 1e-9);
  // ENU: east is az 90
  const e = enuFromAltAz(0, 90);
  near(e[0], 1, 1e-12);
});

test('bodiesListComplete', () => {
  const b = bodies(T, TRD.lat, TRD.lon);
  assert.deepEqual(
    b.map((x) => x.id),
    ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'],
  );
  const moon = b.find((x) => x.id === 'moon');
  assert.ok(moon.phase >= 0 && moon.phase <= 1);
  assert.ok(b.find((x) => x.id === 'venus').mag < -3);
  for (const x of b) near(Math.hypot(...x.vec), 1, 1e-9, x.id);
});

test('riseSetReturnsDates', () => {
  const { rise, set } = riseSet('sun', new Date('2026-12-21T00:00:00Z'), TRD.lat, TRD.lon);
  assert.ok(rise instanceof Date && set instanceof Date);
  assert.ok(set > rise);
});

test('quatRoundTrip', () => {
  const m = eqjToEnu(T, TRD.lat, TRD.lon);
  const back = mat3FromQuat(quatFromMat3(m));
  for (let i = 0; i < 9; i++) near(back[i], m[i], 1e-9);
});

test('slerpHalfway', () => {
  const a = [1, 0, 0, 0];
  const b = [Math.cos(Math.PI / 4), 0, 0, Math.sin(Math.PI / 4)]; // 90° about z
  const h = quatSlerp(a, b, 0.5);
  near(h[0], Math.cos(Math.PI / 8), 1e-12);
  near(h[3], Math.sin(Math.PI / 8), 1e-12);
});
