// Astronomy for the app: J2000 → local horizon rotation, Sun/Moon/planets, rise and set.
// ENU frame: x = east, y = north, z = up. Azimuth is measured from north through east.

import * as A from '../vendor/astronomy.js';

const DEG = Math.PI / 180;

const BODIES = [
  ['sun', 'Sun', A.Body.Sun, 'sun'],
  ['moon', 'Moon', A.Body.Moon, 'moon'],
  ['mercury', 'Mercury', A.Body.Mercury, 'planet'],
  ['venus', 'Venus', A.Body.Venus, 'planet'],
  ['mars', 'Mars', A.Body.Mars, 'planet'],
  ['jupiter', 'Jupiter', A.Body.Jupiter, 'planet'],
  ['saturn', 'Saturn', A.Body.Saturn, 'planet'],
  ['uranus', 'Uranus', A.Body.Uranus, 'planet'],
  ['neptune', 'Neptune', A.Body.Neptune, 'planet'],
];

/** Rotation taking a J2000 equatorial unit vector to the local ENU frame. */
export function eqjToEnu(date, lat, lon) {
  const time = A.MakeTime(date);
  const rot = A.Rotation_EQJ_HOR(time, new A.Observer(lat, lon, 0));
  const m = new Float64Array(9);
  const basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let c = 0; c < 3; c++) {
    // astronomy-engine's HOR frame: x = north, y = west, z = zenith.
    const h = A.RotateVector(rot, new A.Vector(...basis[c], time));
    m[c] = -h.y; // east
    m[3 + c] = h.x; // north
    m[6 + c] = h.z; // up
  }
  return m;
}

export function altAzFromEnu(v) {
  const n = Math.hypot(v[0], v[1], v[2]);
  const alt = Math.asin(Math.max(-1, Math.min(1, v[2] / n))) / DEG;
  let az = Math.atan2(v[0], v[1]) / DEG;
  if (az < 0) az += 360;
  return { alt, az };
}

export function enuFromAltAz(altDeg, azDeg) {
  const alt = altDeg * DEG;
  const az = azDeg * DEG;
  return [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)];
}

/** Sun, Moon and planets as seen from the observer, as J2000 unit vectors. */
export function bodies(date, lat, lon) {
  const time = A.MakeTime(date);
  const obs = new A.Observer(lat, lon, 0);
  return BODIES.map(([id, name, body, kind]) => {
    const eq = A.Equator(body, time, obs, false, true);
    const n = Math.hypot(eq.vec.x, eq.vec.y, eq.vec.z);
    const out = { id, name, kind, vec: [eq.vec.x / n, eq.vec.y / n, eq.vec.z / n], mag: null };
    try {
      const ill = A.Illumination(body, time);
      out.mag = ill.mag;
      if (id === 'moon') {
        out.phase = ill.phase_fraction;
        out.phaseAngle = ill.phase_angle;
      }
    } catch {
      /* magnitude unavailable */
    }
    return out;
  });
}

/** Next rise and set within a day of `date`. */
export function riseSet(bodyId, date, lat, lon) {
  const entry = BODIES.find((b) => b[0] === bodyId);
  if (!entry) return { rise: null, set: null };
  const obs = new A.Observer(lat, lon, 0);
  const find = (dir) => {
    const t = A.SearchRiseSet(entry[2], obs, dir, A.MakeTime(date), 1);
    return t ? t.date : null;
  };
  return { rise: find(+1), set: find(-1) };
}
