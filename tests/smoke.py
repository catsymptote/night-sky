"""Browser smoke tests: serve the repo locally and drive it in headless Chrome.

Run: python3 tests/smoke.py [test_name ...]
Needs: pip install playwright; a Chrome/Chromium binary (CHROME env var or /usr/bin/google-chrome).
"""
import functools
import http.server
import os
import socketserver
import sys
import threading
import traceback

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
SHOTS = os.environ.get("SHOTS", "/tmp")

T = "2026-12-21T22:00:00Z"
TRD = "lat=63.43&lon=10.4"
SIRIUS = (101.2872, -16.7161)

TESTS = []


def smoke(fn):
    TESTS.append(fn)
    return fn


REQUESTS = []  # paths the test server has been asked for


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        REQUESTS.append(self.path.split("?")[0])
        return super().do_GET()


def serve():
    handler = functools.partial(Quiet, directory=ROOT)
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/"


class Ctx:
    def __init__(self, browser, base):
        self.browser = browser
        self.base = base

    def page(self, query="", width=400, height=800, routes=None, **kw):
        context = self.browser.new_context(viewport={"width": width, "height": height}, **kw)
        for pattern, status in (routes or {}).items():
            context.route(pattern, lambda route, request, st=status: route.fulfill(status=st, body="unavailable"))
        page = context.new_page()
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(str(e)))
        page.on("console", lambda m: m.type == "error" and page.errors.append(m.text))
        page.goto(self.base + ("?" + query if query else ""))
        return page


def wait_ready(page):
    page.wait_for_selector("body[data-ready='1']", timeout=15000)


def start(page):
    """Get past the start screen (shown whenever the browser asks for motion permission)."""
    page.wait_for_selector("#start:not([hidden]), body[data-started='1']", timeout=10000)
    if page.locator("#start").is_visible():
        page.click("#startBtn")
    page.wait_for_selector("body[data-started='1']", timeout=15000)
    wait_ready(page)


def bright_pixels(page):
    return page.evaluate(
        """() => {
        const c = document.getElementById('sky');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 300) n++;
        return n;
    }"""
    )


def project_radec(page, ra, dec, t, lat, lon, az, alt, fov):
    return page.evaluate(
        """async ([ra, dec, t, lat, lon, az, alt, fov]) => {
        const sky = await import('./js/sky.js');
        const cam = await import('./js/camera.js');
        const vec = await import('./js/vec.js');
        const view = cam.makeView(cam.basisFromAzAlt(az, alt), innerWidth, innerHeight, fov,
                                  sky.eqjToEnu(new Date(t), lat, lon));
        return cam.projectEqj(view, vec.radecToVec(ra, dec));
    }""",
        [ra, dec, t, lat, lon, az, alt, fov],
    )


def canvas_hash(page):
    return page.evaluate("() => document.getElementById('sky').toDataURL('image/png').length")


# ---------------------------------------------------------------- Task 5: manual mode

@smoke
def manual_renders_sky(c):
    page = c.page(f"{TRD}&t={T}&az=150&alt=20&fov=70")
    start(page)
    n = bright_pixels(page)
    assert n > 500, f"only {n} bright pixels"
    page.screenshot(path=f"{SHOTS}/smoke-manual.png")
    assert not page.errors, page.errors


@smoke
def drag_changes_view(c):
    page = c.page(f"{TRD}&t={T}&az=150&alt=20&fov=70")
    start(page)
    before = page.evaluate("() => document.getElementById('sky').toDataURL()")
    page.mouse.move(200, 400)
    page.mouse.down()
    page.mouse.move(260, 430, steps=6)
    page.mouse.up()
    page.wait_for_timeout(200)
    after = page.evaluate("() => document.getElementById('sky').toDataURL()")
    assert before != after, "canvas did not change after drag"
    assert page.locator("#info").is_hidden(), "drag must not open the info card"


@smoke
def tap_identifies_sirius(c):
    page = c.page(f"{TRD}&t={T}&az=150&alt=10&fov=70")
    start(page)
    p = project_radec(page, *SIRIUS, T, 63.43, 10.4, 150, 10, 70)
    assert p and 0 < p["x"] < 400 and 0 < p["y"] < 800, f"Sirius off screen: {p}"
    page.mouse.click(p["x"], p["y"])
    page.wait_for_selector("#info:not([hidden])", timeout=3000)
    assert "Sirius" in page.inner_text("#info")
    page.screenshot(path=f"{SHOTS}/smoke-info.png")


# ---------------------------------------------------------------- Task 6: start flow, sensors, controls

GILT = (227, 194, 122)


def gilt_pixels_near_center(page, half=60):
    return page.evaluate(
        """([half, g]) => {
        const c = document.getElementById('sky');
        const dpr = c.width / innerWidth;
        const x0 = Math.round((innerWidth / 2 - half) * dpr), y0 = Math.round((innerHeight / 2 - half) * dpr);
        const w = Math.round(2 * half * dpr);
        const d = c.getContext('2d').getImageData(x0, y0, w, w).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
            if (Math.abs(d[i] - g[0]) < 40 && Math.abs(d[i + 1] - g[1]) < 40 && Math.abs(d[i + 2] - g[2]) < 50) n++;
        }
        return n;
    }""",
        [half, list(GILT)],
    )


def open_settings(page):
    page.click("#settingsBtn")
    page.wait_for_selector("#settings:not([hidden])")


@smoke
def denied_permissions_fall_back(c):
    page = c.page("", permissions=[])
    page.wait_for_selector("#start:not([hidden])", timeout=5000)
    page.screenshot(path=f"{SHOTS}/smoke-start.png")
    page.click("#startBtn")
    page.wait_for_selector("body[data-mode='manual'][data-started='1']", timeout=15000)
    assert page.locator("#start").is_hidden()
    assert "Drag" in page.inner_text("#notice"), page.inner_text("#notice")
    wait_ready(page)
    assert bright_pixels(page) > 500
    assert not page.errors, page.errors


@smoke
def manual_location_persists(c):
    page = c.page(f"t={T}")
    page.wait_for_selector("#start:not([hidden])", timeout=5000)
    page.click("#manualLink")
    page.wait_for_selector("#settings:not([hidden])")
    page.select_option("#citySelect", label="Sydney")
    page.wait_for_timeout(100)
    assert "Sydney" in page.inner_text("#locationLabel")
    page.reload()
    start(page)
    open_settings(page)
    assert "Sydney" in page.inner_text("#locationLabel")
    page.screenshot(path=f"{SHOTS}/smoke-settings.png")


@smoke
def red_mode_toggles(c):
    page = c.page(f"{TRD}&t={T}")
    start(page)
    open_settings(page)
    page.click("#redToggle")
    assert page.locator("#redFilter").is_visible()
    page.click("#settingsClose")
    page.screenshot(path=f"{SHOTS}/smoke-red.png")
    open_settings(page)
    page.click("#redToggle")
    assert page.locator("#redFilter").is_hidden()


@smoke
def time_scrub_across_midnight(c):
    page = c.page(f"{TRD}&t=2026-12-21T22:50:00Z", timezone_id="Europe/Oslo")
    start(page)
    assert "23:50" in page.inner_text("#timeBtn")
    page.click("#timeBtn")
    page.evaluate(
        "() => { const s = document.getElementById('timeSlider'); s.value = 20; s.dispatchEvent(new Event('input', {bubbles: true})); }"
    )
    label = page.inner_text("#timeBtn")
    assert "22 Dec" in label and "00:10" in label, label
    page.click("#nowBtn")
    assert "23:50" in page.inner_text("#timeBtn")


@smoke
def search_guides(c):
    page = c.page(f"{TRD}&t={T}&az=0&alt=20")
    start(page)
    page.fill("#q", "Jupiter")
    page.wait_for_selector("#results li button")
    page.click("#results li button >> nth=0")
    page.wait_for_selector("#info:not([hidden])")
    assert "Jupiter" in page.inner_text("#info")
    assert "Jupiter" in page.inner_text("#targetChip")
    page.wait_for_timeout(200)
    n = gilt_pixels_near_center(page)
    assert n > 20, f"no target ring near centre ({n})"
    page.screenshot(path=f"{SHOTS}/smoke-search.png")


@smoke
def sensor_mode_follows_events(c):
    page = c.page(f"{TRD}&t={T}", permissions=["accelerometer", "gyroscope", "magnetometer"])
    page.evaluate(
        """() => { window.__fake = setInterval(() => {
            window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute',
              { alpha: 180, beta: 90, gamma: 0, absolute: true }));
        }, 30); }"""
    )
    start(page)
    page.wait_for_selector("body[data-mode='sensor']", timeout=15000)
    page.wait_for_timeout(800)
    status = page.inner_text("#status")
    assert "south" in status and "0° up" in status, status
    page.screenshot(path=f"{SHOTS}/smoke-sensor.png")
    assert not page.errors, page.errors


IOS_EVENTS = """([phases, relOffset]) => new Promise((done) => {
    // Fake iOS: relative alpha (true alpha − relOffset) plus webkitCompassHeading that follows the
    // device's top edge ("portrait-top" model), which is wrong for the back when looking up.
    let i = 0, t = 0;
    const step = () => {
        const [ms, alpha, beta, gamma, compass] = phases[i];
        const e = new Event('deviceorientation');
        Object.assign(e, { alpha: (alpha - relOffset + 360) % 360, beta, gamma, absolute: false,
                           webkitCompassHeading: compass, webkitCompassAccuracy: 10 });
        window.dispatchEvent(e);
        t += 30;
        if (t >= ms) { i++; t = 0; }
        if (i < phases.length) setTimeout(step, 30); else done();
    };
    step();
})"""


@smoke
def ios_compass_ignores_misleading_heading(c):
    page = c.page(f"{TRD}&t={T}", permissions=["accelerometer", "gyroscope", "magnetometer"])
    page.click("#startBtn")
    # Reading pose facing south (back and top agree: compass 180), then look 30° up at the
    # southern sky while the compass reports the top edge's heading (north).
    page.evaluate(IOS_EVENTS, [[[1500, 180, 45, 0, 180], [2500, 180, 120, 0, 0]], 100])
    status = page.inner_text("#status")
    assert "Facing south, 30° up" in status, status


@smoke
def ios_compass_asks_for_reading_pose(c):
    page = c.page(f"{TRD}&t={T}", permissions=["accelerometer", "gyroscope", "magnetometer"])
    page.click("#startBtn")
    page.evaluate(IOS_EVENTS, [[[3000, 180, 120, 0, 0]], 100])  # only ever looking up
    status = page.inner_text("#status")
    assert "hold the phone in front of you" in status, status


# ---------------------------------------------------------------- Task 7: offline install

@smoke
def manifest_valid(c):
    page = c.page(f"{TRD}&t={T}")
    href = page.get_attribute("link[rel=manifest]", "href")
    assert href, "no manifest link"
    m = page.evaluate("async (h) => (await fetch(h)).json()", href)
    assert m["name"] == "Night Sky" and m["start_url"] == "./" and m["display"] == "fullscreen", m
    sizes = {i["sizes"] for i in m["icons"]}
    assert {"192x192", "512x512"} <= sizes, sizes
    for icon in m["icons"]:
        status = page.evaluate("async (s) => (await fetch(s)).status", icon["src"])
        assert status == 200, icon
    assert page.evaluate("async () => (await fetch(document.querySelector('link[rel=apple-touch-icon]').href)).status") == 200


@smoke
def works_offline(c):
    page = c.page(f"{TRD}&t={T}")
    start(page)
    ok = page.evaluate(
        "() => Promise.race([navigator.serviceWorker.ready.then(() => true),"
        " new Promise((r) => setTimeout(() => r(false), 8000))])"
    )
    assert ok, "no service worker became ready"
    page.reload()  # let the service worker take control and fill its cache
    start(page)
    page.wait_for_function("() => navigator.serviceWorker.controller !== null", timeout=10000)
    page.wait_for_timeout(500)
    page.context.set_offline(True)
    page.reload()
    start(page)
    assert bright_pixels(page) > 500
    page.context.set_offline(False)


@smoke
def no_network_after_install(c):
    """Once installed, the app runs from its own complete copy: no per-file refreshes that could
    mix versions, and no network use (spec: no network after the first load)."""
    page = c.page(f"{TRD}&t={T}")
    start(page)
    page.wait_for_function("() => navigator.serviceWorker.controller !== null || (location.reload(), false)",
                           timeout=15000, polling=1000)
    start(page)
    page.wait_for_timeout(1500)
    REQUESTS.clear()
    page.reload()
    start(page)
    page.wait_for_timeout(1500)
    # The browser's own update check fetches the service worker script and its import
    # (version.js) now and then; that's how updates arrive, so it doesn't count.
    app_files = [r for r in REQUESTS if r.split("/")[-1] not in ("sw.js", "version.js")]
    assert not app_files, f"fetched from network after install: {app_files}"


@smoke
def data_failure_shows_message(c):
    page = c.page(f"{TRD}&t={T}", routes={"**/data/stars.json": 500})
    page.wait_for_selector("#bootError:not([hidden]), #notice:not([hidden])", timeout=15000)
    text = page.inner_text("body")
    assert "Couldn't load the star data" in text, text[:300]


@smoke
def module_failure_shows_message(c):
    page = c.page(f"{TRD}&t={T}", routes={"**/js/vec.js": 404})
    page.wait_for_selector("#bootError:not([hidden])", timeout=20000)
    assert "reload" in page.inner_text("#bootError").lower()


@smoke
def bad_time_param_still_renders(c):
    page = c.page(f"{TRD}&t=not-a-date")
    start(page)
    assert bright_pixels(page) > 500
    assert not page.errors, page.errors


@smoke
def coordinates_accept_decimal_comma(c):
    page = c.page(f"t={T}")
    page.wait_for_selector("#start:not([hidden])", timeout=5000)
    page.click("#manualLink")
    page.fill("#latInput", "63,4305")
    page.fill("#lonInput", "10,3951")
    page.click("#coordForm button[type=submit]")
    label = page.inner_text("#locationLabel")
    assert "63.43" in label and "10.40" in label, label


# ---------------------------------------------------------------- Update 1.1

def pixel_sum(page, x, y, r=2):
    """Brightest R+G+B within r CSS pixels of (x, y)."""
    return page.evaluate(
        """([x, y, r]) => {
        const c = document.getElementById('sky');
        const dpr = c.width / innerWidth;
        const d = c.getContext('2d').getImageData(Math.round((x - r) * dpr), Math.round((y - r) * dpr),
                                                  Math.round(2 * r * dpr) + 1, Math.round(2 * r * dpr) + 1).data;
        let best = 0;
        for (let i = 0; i < d.length; i += 4) best = Math.max(best, d[i] + d[i + 1] + d[i + 2]);
        return best;
    }""",
        [x, y, r],
    )


def mean_rgb(page, x0, y0, x1, y1):
    return page.evaluate(
        """([x0, y0, x1, y1]) => {
        const c = document.getElementById('sky');
        const k = c.width / innerWidth;
        const d = c.getContext('2d').getImageData(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k).data;
        const s = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; }
        const n = d.length / 4;
        return s.map((v) => v / n);
    }""",
        [x0, y0, x1, y1],
    )


@smoke
def below_horizon_stays_visible(c):
    # 19:00 local: Sirius (the brightest star) is just below the south-eastern horizon.
    t = "2026-12-21T18:00:00Z"
    page = c.page(f"{TRD}&t={t}")
    pos = page.evaluate(
        """async ([t]) => {
        const sky = await import('./js/sky.js');
        const vec = await import('./js/vec.js');
        return sky.altAzFromEnu(vec.mat3Vec(sky.eqjToEnu(new Date(t), 63.43, 10.4),
                                            vec.radecToVec(101.2872, -16.7161)));
    }""",
        [t],
    )
    assert pos["alt"] < -1, f"Sirius should be below the horizon, alt {pos['alt']}"
    az = round(pos["az"], 2)
    page.goto(c.base + f"?{TRD}&t={t}&az={az}&alt=0&fov=70")
    start(page)
    p = project_radec(page, *SIRIUS, t, 63.43, 10.4, az, 0, 70)
    sirius = pixel_sum(page, p["x"], p["y"])
    assert sirius > 300, f"Sirius below the horizon is too dark to see ({sirius})"
    # The ground still reads as ground: different from an empty patch of sky.
    sky = mean_rgb(page, 20, 120, 60, 160)
    ground = mean_rgb(page, 20, 700, 60, 740)
    assert sum(abs(a - b) for a, b in zip(sky, ground)) > 15, (sky, ground)
    page.screenshot(path=f"{SHOTS}/smoke-ground.png")


@smoke
def version_shown_in_about(c):
    page = c.page(f"{TRD}&t={T}")
    start(page)
    version = page.evaluate("() => self.NIGHT_SKY_VERSION")
    assert version and version[0].isdigit(), version
    open_settings(page)
    assert f"Version {version}" in page.inner_text("#settings")
    ok = page.evaluate(
        "() => Promise.race([navigator.serviceWorker.ready.then(() => true),"
        " new Promise((r) => setTimeout(() => r(false), 8000))])"
    )
    assert ok, "no service worker became ready"
    page.wait_for_function("(v) => caches.has('night-sky-' + v)", arg=version, timeout=10000)


def main(names):
    httpd, base = serve()
    failed = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        c = Ctx(browser, base)
        for fn in TESTS:
            if names and fn.__name__ not in names:
                continue
            try:
                fn(c)
                print(f"ok - {fn.__name__}")
            except Exception:
                failed += 1
                print(f"not ok - {fn.__name__}")
                traceback.print_exc(limit=3)
        browser.close()
    httpd.shutdown()
    print(f"# fail {failed}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main(sys.argv[1:])
