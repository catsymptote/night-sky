// Browser sensor plumbing: device orientation (with compass), location and screen wake lock.

import { deviceToEnu, withScreenAngle, HeadingCalibrator, OrientationSmoother } from './orientation.js';

let active = null;

function screenAngle() {
  const a = screen.orientation?.angle ?? window.orientation ?? 0;
  return ((a % 360) + 360) % 360;
}

/** True when the browser needs a tap before it will share motion data (iOS Safari). */
export function needsMotionPermission() {
  return typeof window.DeviceOrientationEvent?.requestPermission === 'function';
}

/**
 * Start listening to orientation. Call it straight from a click/tap handler: on iOS the
 * permission request must happen inside the user gesture.
 * @param onMatrix (R, source) => void, R = smoothed device→ENU matrix in screen axes
 */
export async function startSensors(onMatrix, { waitMs = 2500 } = {}) {
  stopSensors();
  const DOE = window.DeviceOrientationEvent;
  if (!DOE) return { ok: false, source: 'none' };
  if (needsMotionPermission()) {
    let perm = 'denied';
    try {
      perm = await DOE.requestPermission();
    } catch {
      /* treated as denied */
    }
    if (perm !== 'granted') return { ok: false, source: 'none', denied: true };
  }

  const cal = new HeadingCalibrator();
  const smoother = new OrientationSmoother(80);
  const state = { source: null };
  const emit = (alpha, beta, gamma) => {
    const R = withScreenAngle(deviceToEnu(alpha, beta, gamma), screenAngle());
    onMatrix(smoother.push(R, performance.now()), state.source);
  };
  const onAbsolute = (e) => {
    if (e.alpha == null) return;
    state.source = 'absolute';
    emit(e.alpha, e.beta, e.gamma);
  };
  const onOrientation = (e) => {
    if (e.alpha == null || state.source === 'absolute') return;
    if (typeof e.webkitCompassHeading === 'number') {
      cal.update(e.alpha, e.beta, e.gamma, e.webkitCompassHeading, e.webkitCompassAccuracy);
      state.source = cal.ready ? 'ios-compass' : 'ios-calibrating';
      emit(e.alpha + (cal.ready ? cal.offset : 0), e.beta, e.gamma);
    } else {
      state.source = e.absolute ? 'absolute' : 'relative';
      emit(e.alpha, e.beta, e.gamma);
    }
  };
  // iOS may restart its arbitrary alpha zero when the app comes back, so relearn north then.
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    cal.reset();
    smoother.reset();
    if (state.source !== 'absolute') state.source = 'ios-calibrating';
  };
  const hasAbsolute = 'ondeviceorientationabsolute' in window;
  if (hasAbsolute) window.addEventListener('deviceorientationabsolute', onAbsolute);
  window.addEventListener('deviceorientation', onOrientation);
  document.addEventListener('visibilitychange', onVisible);
  active = () => {
    if (hasAbsolute) window.removeEventListener('deviceorientationabsolute', onAbsolute);
    window.removeEventListener('deviceorientation', onOrientation);
    document.removeEventListener('visibilitychange', onVisible);
  };

  const t0 = performance.now();
  while (!state.source && performance.now() - t0 < waitMs) {
    await new Promise((r) => setTimeout(r, 50));
  }
  if (!state.source) {
    stopSensors();
    return { ok: false, source: 'none' };
  }
  return {
    ok: true,
    get source() {
      return state.source;
    },
  };
}

export function stopSensors() {
  if (active) active();
  active = null;
}

/** Coarse location (rounded to ~1 km), or null if unavailable or declined. */
export function requestLocation(timeoutMs = 10000) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({
        lat: Math.round(p.coords.latitude * 100) / 100,
        lon: Math.round(p.coords.longitude * 100) / 100,
      }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 3600 * 1000 },
    );
  });
}

/** Whether location access is already granted (so it can be refreshed without a prompt). */
export async function locationGranted() {
  try {
    const s = await navigator.permissions?.query({ name: 'geolocation' });
    return s?.state === 'granted';
  } catch {
    return false;
  }
}

let wakeLock = null;
/** Keep the screen on while the app is open (where supported). */
export async function keepAwake() {
  if (!('wakeLock' in navigator)) return;
  const acquire = async () => {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
    } catch {
      /* not allowed right now */
    }
  };
  await acquire();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') acquire();
  });
}
