// Camera: view basis, perspective projection, ground half-plane and clipping.
// Camera space: x = screen right, y = screen up, z = viewing direction (forward).

import { mat3Mul, mat3Vec, mat3Col, mat3FromRows, cross, normalize } from './vec.js';
import { enuFromAltAz } from './sky.js';

const DEG = Math.PI / 180;
const NEAR = 1e-3;

/** Basis from a device→ENU matrix whose x/y are screen right/up (see withScreenAngle). */
export function basisFromDevice(R) {
  const z = mat3Col(R, 2);
  return { right: mat3Col(R, 0), up: mat3Col(R, 1), fwd: [-z[0], -z[1], -z[2]] };
}

/** Basis looking at (az, alt) with no roll. */
export function basisFromAzAlt(azDeg, altDeg) {
  const fwd = enuFromAltAz(altDeg, azDeg);
  let right = cross(fwd, [0, 0, 1]);
  if (Math.hypot(...right) < 1e-6) {
    const az = azDeg * DEG;
    right = [Math.cos(az), -Math.sin(az), 0];
  }
  right = normalize(right);
  const up = cross(right, fwd);
  return { right, up, fwd };
}

/**
 * @param basis {right, up, fwd} in ENU
 * @param fovDeg vertical field of view
 * @param eqjToEnu rotation from J2000 to ENU (Float64Array(9))
 */
export function makeView(basis, w, h, fovDeg, eqjToEnu) {
  const Menu = mat3FromRows(basis.right, basis.up, basis.fwd);
  return {
    M: mat3Mul(Menu, eqjToEnu),
    Menu,
    basis,
    f: h / 2 / Math.tan((fovDeg * DEG) / 2),
    cx: w / 2,
    cy: h / 2,
    w,
    h,
    fov: fovDeg,
  };
}

export function projectCam(view, c) {
  if (c[2] < NEAR) return null;
  return { x: view.cx + (view.f * c[0]) / c[2], y: view.cy - (view.f * c[1]) / c[2] };
}

export const projectEnu = (view, v) => projectCam(view, mat3Vec(view.Menu, v));
export const projectEqj = (view, v) => projectCam(view, mat3Vec(view.M, v));

/** Unit ENU direction of the ray through screen pixel (x, y). */
export function screenToEnu(view, x, y) {
  const { right, up, fwd } = view.basis;
  const a = (x - view.cx) / view.f;
  const b = -(y - view.cy) / view.f;
  return normalize([
    right[0] * a + up[0] * b + fwd[0],
    right[1] * a + up[1] * b + fwd[1],
    right[2] * a + up[2] * b + fwd[2],
  ]);
}

/**
 * Screen polygon covering pixels whose rays point below the horizon. The horizon is a plane
 * through the eye, so it projects to a straight line and the ground is a half-plane.
 */
export function groundPolygon(view) {
  const { right, up, fwd } = view.basis;
  const ga = right[2] / view.f;
  const gb = -up[2] / view.f;
  const gc = fwd[2] - ga * view.cx - gb * view.cy;
  const g = (p) => ga * p.x + gb * p.y + gc; // ENU up-component of the (unnormalised) ray
  const rect = [
    { x: 0, y: 0 }, { x: view.w, y: 0 }, { x: view.w, y: view.h }, { x: 0, y: view.h },
  ];
  const out = [];
  for (let i = 0; i < 4; i++) {
    const a = rect[i], b = rect[(i + 1) % 4];
    const ga_ = g(a), gb_ = g(b);
    if (ga_ < 0) out.push(a);
    if ((ga_ < 0) !== (gb_ < 0)) {
      const t = ga_ / (ga_ - gb_);
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    }
  }
  return out.length >= 3 ? out : [];
}

/** Clip a camera-space segment to the part in front of the camera, or null. */
export function clipSegmentCam(a, b) {
  const ina = a[2] >= NEAR, inb = b[2] >= NEAR;
  if (ina && inb) return [a, b];
  if (!ina && !inb) return null;
  const t = (NEAR - a[2]) / (b[2] - a[2]);
  const p = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), NEAR];
  return ina ? [a, p] : [p, b];
}
