# Night Sky

An ad-free star map for your phone. Hold it up to the sky and it shows the stars, constellations,
planets, Sun and Moon in that direction. It's a static web app: no accounts, no tracking, and it
works offline once loaded.

**Live:** https://catsymptote.github.io/night-sky/

## Using it

- **Start** asks for motion and location access. If either isn't available, drag to look around
  and pick a place under Settings.
- **Tap** a star, planet or constellation to see what it is.
- **Search** for something ("Jupiter", "Orion", "Vega"), and a gold arrow will guide you to it.
- **Compass button** switches between following the phone and dragging by hand.
- **Time** (bottom left) lets you move up to 12 hours forwards or backwards.
- **Settings** has the red night-vision light and the location.
- To install it, use *Add to Home Screen* (iOS Safari) or *Install app* (Android Chrome).

### Browser notes

- iPhone/iPad (Safari): motion access is asked for on every launch, which is why the app opens on
  a Start screen. The compass heading comes from `webkitCompassHeading` and is refined over the
  first few seconds.
- Android (Chrome-family browsers): uses the absolute (north-referenced) orientation event.
- Firefox for Android may not provide a compass heading. The app then says so, and you can
  drag sideways to line the sky up.
- Phone compasses are easily thrown off by nearby metal and magnets. If the sky looks rotated,
  wave the phone in a figure-eight or drag sideways to correct it.

## Development

No build step. Serve the folder over HTTP (sensors need HTTPS or `localhost`):

```bash
python3 -m http.server 8000   # then open http://localhost:8000/
```

URL parameters set up a fixed view, handy for testing:
`?lat=63.43&lon=10.4&t=2026-12-21T22:00:00Z&az=150&alt=20&fov=70`.

### Tests

```bash
node --test tests/*.test.mjs   # maths, data, search, info text (Node 22)
python3 tests/smoke.py         # headless Chrome (needs: pip install playwright; CHROME=/path/to/chrome)
```

### Layout

| Path | What |
|------|------|
| `index.html`, `style.css` | Page and styles |
| `js/main.js` | App state, render loop, touch input |
| `js/ui.js` | Start screen, search, settings, time, status |
| `js/sensors.js` | Orientation/compass, location, wake lock |
| `js/orientation.js` | Device angles → rotation matrices, compass calibration, smoothing |
| `js/camera.js` | View basis, projection, horizon |
| `js/sky.js` | Sky rotation for time and place, Sun/Moon/planets, rise and set |
| `js/render.js` | Canvas drawing |
| `js/catalog.js`, `js/info.js` | Star data, search, tap picking, info card text |
| `data/` | Generated star and constellation data |
| `vendor/astronomy.js` | Astronomy Engine (MIT) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and home-screen install |

### Rebuilding the data

```bash
node tools/build-data.mjs hygdata_v41.csv node_modules/d3-celestial/data node_modules/astronomy-engine
```

Download `hygdata_v41.csv` from the [HYG Database](https://github.com/astronexus/HYG-Database).
`npm pack d3-celestial@0.7.35 astronomy-engine@2.1.19` gets the other two.

### Releasing a change

Installed copies run entirely from their offline copy, so **bump the version in `version.js`
whenever any app file changes** (and add new files to the `FILES` list in `sw.js`). Phones then
download the whole new version in the background and switch to it on the next launch. The
running version is shown at the bottom of Settings.

## Credits

See [CREDITS.md](CREDITS.md). Star data © David Nash / HYG Database (CC BY-SA 4.0),
constellation lines from d3-celestial by Olaf Frohn (BSD 3-Clause), planet positions by
Astronomy Engine by Don Cross (MIT).
