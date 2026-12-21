// Device orientation → rotation matrices.
//
// Device frame (W3C): x = screen right, y = screen top, z = out of the screen towards the user.
// Earth frame: ENU (x = east, y = north, z = up). With absolute alpha, deviceToEnu(...) maps
// device-frame vectors into ENU; its columns are the device axes expressed in ENU.

import { mat3Mul, mat3Col, quatFromMat3, mat3FromQuat, quatSlerp } from './vec.js';

const DEG = Math.PI / 180;

function rotZ(deg) {
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
  return Float64Array.of(c, -s, 0, s, c, 0, 0, 0, 1);
}
function rotX(deg) {
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
  return Float64Array.of(1, 0, 0, 0, c, -s, 0, s, c);
}
function rotY(deg) {
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
  return Float64Array.of(c, 0, s, 0, 1, 0, -s, 0, c);
}

/** W3C intrinsic Z-X'-Y'' rotation: R = Rz(alpha) · Rx(beta) · Ry(gamma). */
export function deviceToEnu(alpha, beta, gamma) {
  return mat3Mul(mat3Mul(rotZ(alpha || 0), rotX(beta || 0)), rotY(gamma || 0));
}

/**
 * Re-express the device frame in screen axes: x = screen right, y = screen up as the user
 * sees the content. `angleDeg` is screen.orientation.angle (90 = rotated counter-clockwise).
 */
export function withScreenAngle(R, angleDeg) {
  return angleDeg ? mat3Mul(R, rotZ(-angleDeg)) : R;
}

/** Compass heading (deg clockwise from north) of the back of the device, or null if ~vertical. */
export function backHeading(R) {
  const z = mat3Col(R, 2);
  const e = -z[0], n = -z[1];
  if (Math.hypot(e, n) < 0.2) return null;
  let h = Math.atan2(e, n) / DEG;
  if (h < 0) h += 360;
  return h;
}

/**
 * Learns the offset between a relative alpha (e.g. iOS, arbitrary zero) and true north from
 * compass readings (iOS webkitCompassHeading, assumed to be the heading of the back of the
 * device). Absolute alpha = relative alpha + offset.
 */
export class HeadingCalibrator {
  constructor(factor = 0.1) {
    this.k = factor;
    this.s = 0;
    this.c = 0;
    this.n = 0;
  }

  update(relAlpha, beta, gamma, compassHeading, accuracy) {
    if (!Number.isFinite(compassHeading)) return;
    if (Number.isFinite(accuracy) && (accuracy < 0 || accuracy > 25)) return;
    const h = backHeading(deviceToEnu(relAlpha, beta, gamma));
    if (h === null) return;
    const d = (h - compassHeading) * DEG;
    if (this.n === 0) {
      this.s = Math.sin(d);
      this.c = Math.cos(d);
    } else {
      this.s += this.k * (Math.sin(d) - this.s);
      this.c += this.k * (Math.cos(d) - this.c);
    }
    this.n++;
  }

  get ready() {
    return this.n > 0;
  }

  get offset() {
    let o = Math.atan2(this.s, this.c) / DEG;
    if (o < 0) o += 360;
    return o;
  }
}

/** Low-pass filter for orientation using quaternion slerp. */
export class OrientationSmoother {
  constructor(timeConstantMs = 80) {
    this.tau = timeConstantMs;
    this.q = null;
    this.t = 0;
  }

  push(R, tMs) {
    const target = quatFromMat3(R);
    if (!this.q) {
      this.q = target;
    } else {
      const dt = Math.max(0, tMs - this.t);
      const k = 1 - Math.exp(-dt / this.tau);
      this.q = quatSlerp(this.q, target, k);
    }
    this.t = tMs;
    return mat3FromQuat(this.q);
  }

  reset() {
    this.q = null;
  }
}
