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


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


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

    def page(self, query="", width=400, height=800, **kw):
        context = self.browser.new_context(viewport={"width": width, "height": height}, **kw)
        page = context.new_page()
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(str(e)))
        page.on("console", lambda m: m.type == "error" and page.errors.append(m.text))
        page.goto(self.base + ("?" + query if query else ""))
        return page


def wait_ready(page):
    page.wait_for_selector("body[data-ready='1']", timeout=15000)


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
    wait_ready(page)
    n = bright_pixels(page)
    assert n > 500, f"only {n} bright pixels"
    page.screenshot(path=f"{SHOTS}/smoke-manual.png")
    assert not page.errors, page.errors


@smoke
def drag_changes_view(c):
    page = c.page(f"{TRD}&t={T}&az=150&alt=20&fov=70")
    wait_ready(page)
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
    wait_ready(page)
    p = project_radec(page, *SIRIUS, T, 63.43, 10.4, 150, 10, 70)
    assert p and 0 < p["x"] < 400 and 0 < p["y"] < 800, f"Sirius off screen: {p}"
    page.mouse.click(p["x"], p["y"])
    page.wait_for_selector("#info:not([hidden])", timeout=3000)
    assert "Sirius" in page.inner_text("#info")
    page.screenshot(path=f"{SHOTS}/smoke-info.png")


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
