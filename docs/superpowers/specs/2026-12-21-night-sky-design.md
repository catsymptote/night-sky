# Night Sky — design

Date: 2026-12-21 · Status: approved by Paul (short design, "follow the initial plan")

## Intent

An ad-free, pop-up-free replacement for phone star-map apps like Night Sky, for Paul's own use.
Point the phone at the sky and see what you're looking at. Hosted as a static web app on
GitHub Pages, installable to the home screen, working offline.

## Goals (v1)

- Home-screen icon → one **Start** button that asks for motion + location access, or lets the
  user enter a place instead.
- Full-screen dark sky that follows the phone. Stars sized by brightness and tinted by colour,
  constellation lines and names, Sun, Moon (with phase) and planets, the horizon and
  N/E/S/W markers.
- **Tap to identify:** name plus a few facts (magnitude, distance where known, constellation;
  rise/set for Sun/Moon/planets).
- **Search:** type "Jupiter" or "Orion"; an arrow guides you there (in manual mode the view jumps).
- **Red night-vision mode.**
- **Manual mode:** drag/pinch (and mouse/wheel on desktop) when sensors are unavailable,
  plus a small time control to move a few hours forward or back.
- No accounts, no ads, no analytics, no network after the first load. Location stays on the device.
- Works on iPhone (Safari) and Android (Chrome-family browsers).

## Non-goals (v1)

Camera/AR overlay, satellites/ISS, notifications/events, telescope control, faint-star catalogues
beyond naked-eye, Milky Way rendering, accounts or sync.

## Anti-goals

Ads, nags, tracking, upsells; anything that needs a server or an API key.

## Constraints

- Sensors and geolocation require HTTPS (GitHub Pages provides it).
- iOS Safari requires `DeviceOrientationEvent.requestPermission()` from a tap.
- Absolute (north-referenced) heading: `deviceorientationabsolute` on Chromium/Android;
  `webkitCompassHeading` on iOS. Firefox on Android may not provide a north reference — manual
  heading correction (horizontal drag in sensor mode) covers that and compass error in general.
- Static files only; data must be open-licensed with attribution.

## Approaches considered

1. **Plain JavaScript + Canvas 2D, astronomy-engine for Sun/Moon/planets, preprocessed star data**
   — *chosen.* No build step, small, easy to read and change; Canvas 2D easily handles ~9,000 stars
   at 60 fps on a phone.
2. **three.js / WebGL scene** — smoother at very large star counts, but adds a dependency and
   complexity that naked-eye counts don't need.
3. **Embed Stellarium Web Engine** — feature-rich, but heavy, AGPL, and hard to strip down to this
   scope.

## How it's built (Claude's calls, stated in the approved design)

- Plain ES modules, no framework, no bundler; Canvas 2D rendering.
- astronomy-engine (MIT) vendored for planets, Moon phase, rise/set and the J2000→horizon rotation
  (includes precession/nutation).
- Star and constellation data preprocessed once into compact JSON in `data/`, trimmed to naked-eye
  magnitude (~6.5).
- Orientation maths via rotation matrices/quaternions (not raw Euler angles), smoothed, so pointing
  straight up doesn't glitch; screen-orientation aware.
- Service worker for offline; web app manifest for home-screen install.
- Hosted from `main`, `/ (root)` on GitHub Pages.

## Left to the builder

File layout, exact visual styling, smoothing constants, label density rules, the built-in city list
for manual location entry, data field packing.
