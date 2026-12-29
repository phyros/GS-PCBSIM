"""Runs the built .exe on Windows, analyses a KiCad demo board in it and saves the review as a PDF."""
import ctypes, json, os, pathlib, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

exe, out = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path("test-output").resolve()
out.mkdir(exist_ok=True)
board = out / "StickHub.kicad_pcb"
urllib.request.urlretrieve("https://gitlab.com/kicad/code/kicad/-/raw/9.0/demos/stickhub/StickHub.kicad_pcb", board)
downloads = pathlib.Path.home() / "Downloads"
kicad = pathlib.Path(os.environ["LOCALAPPDATA"]) / "Programs/KiCad/9.0/share/kicad/3dmodels/Test.3dshapes"      # stands in for an installed KiCad
kicad.mkdir(parents=True, exist_ok=True)
(kicad / "a b.wrl").write_text("#VRML V2.0 utf8")


def attach(pw):
    pages = None
    for _ in range(40):
        time.sleep(1)
        try:
            pages = json.load(urllib.request.urlopen("http://127.0.0.1:9333/json/list", timeout=2))
        except OSError as e:
            pages = str(e)
            continue
        if any("gs-pcbsim.example" in p["url"] for p in pages):
            browser = pw.chromium.connect_over_cdp("http://127.0.0.1:9333")
            page = browser.contexts[0].pages[0]              # the window holds one page
            page.wait_for_url("**/index.html", timeout=15000)
            return browser, page
    print("last seen:", pages)
    describe()
    sys.exit("the window never opened the app")


def describe():
    """Prints the text of every visible window, to show what went wrong."""
    user, kind = ctypes.windll.user32, ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

    def show(w, _):
        t = ctypes.create_unicode_buffer(2000)
        user.SendMessageTimeoutW(ctypes.c_void_p(w), 13, 2000, t, 2, 500, None)
        if t.value and user.IsWindowVisible(ctypes.c_void_p(w)):
            print("window:", ascii(t.value))
        return True

    def top(w, x):
        show(w, x)
        user.EnumChildWindows(ctypes.c_void_p(w), kind(show), None)
        return True

    user.EnumWindows(kind(top), None)


def start():
    return subprocess.Popen([str(exe), "--test-port=9333"])


with sync_playwright() as pw:
    app = start()
    browser, page = attach(pw)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.wait_for_selector("#saved p")
    page.select_option("#home .lang", "en")
    page.set_input_files("#file", str(board))
    page.wait_for_function("!document.getElementById('work').hidden", timeout=30000)
    page.click("#t-review")
    page.wait_for_selector("#pdf", timeout=120000)
    print("result:", page.inner_text("#sum"))
    assert "W on the board" in page.inner_text("#sum")
    for select, title, tab in [("es", "W en la placa", "Revisión"), ("en", "W on the board", "Review")]:        # both languages, without a new calculation
        page.select_option("#top .lang", select)
        page.wait_for_selector("#pdf", timeout=5000)
        assert title in page.inner_text("#sum") and page.inner_text("#t-review") == tab, page.inner_text("#sum")
    print("both languages work")
    page.click("#t-time")
    page.click("[data-add=idle]")
    page.wait_for_function("document.querySelectorAll('.mode').length == 2 && /hottest/.test(document.querySelectorAll('.mode small')[1].innerText)", timeout=60000)
    page.click("#q-go")
    page.wait_for_selector("#chart svg", timeout=120000)
    print("heat over time:", page.inner_text("#t-list .say"))
    page.locator("#chart svg").click()
    page.screenshot(path=out / "time.png")
    page.click("#w-off")
    page.select_option("#mode", "m1")
    page.click("#t-review")
    page.wait_for_selector("#pdf", timeout=120000)
    page.click("#m-both")
    page.wait_for_selector("#dia .block")
    page.locator("#dia .block").first.press("Enter")
    page.wait_for_selector("#dia .block.on")
    print("diagram:", page.locator("#dia .block").count(), "blocks, 3D", "missing" if page.is_visible("#s-none") else "shown")
    assert page.evaluate("fetch(kicadModels.KICAD9_3DMODEL_DIR + '/Test.3dshapes/a%20b.wrl').then(r => r.text())") == "#VRML V2.0 utf8", "the models of the installed KiCad can't be read"
    page.wait_for_function("/have their real model/.test(document.getElementById('m-say').textContent)", timeout=120000)
    print("3D models:", page.evaluate("document.getElementById('m-say').textContent"))
    assert not page.evaluate("document.getElementById('m-say').textContent").startswith("0 "), page.evaluate("document.getElementById('m-missing').textContent")
    page.screenshot(path=out / "diagram.png")
    page.click("#d-group")
    for i in range(2):
        page.locator("#dia .block:not(.no):not(.on)").first.press("Enter")
    page.fill("#g-name", "My group")
    page.click("#a-group .btn.main")
    page.wait_for_selector("#dia .block.group", timeout=5000)
    print("blocks grouped, currents shown:", page.locator("#dia .amps").count())
    browser.new_browser_cdp_session().send("Browser.setDownloadBehavior", {"behavior": "default"})
    for kind, start in [("svg", b"<?xml"), ("pdf", b"%PDF-")]:
        before = set(downloads.glob("StickHub-diagram*." + kind))
        page.click("#d-save summary")
        page.click("#d-" + kind)
        new = []
        for _ in range(40):
            new = [p for p in set(downloads.glob("StickHub-diagram*." + kind)) - before if p.stat().st_size > 1000]
            if new:
                break
            time.sleep(0.5)
        assert new and new[0].read_bytes()[:5] == start, "the diagram was not saved as " + kind
    print("diagram saved as SVG and PDF")
    page.click("#m-heat")
    browser.new_browser_cdp_session().send("Browser.setDownloadBehavior", {"behavior": "default"})      # Playwright redirects downloads; undo that
    before = set(downloads.glob("StickHub-review*.pdf"))
    page.click("#pdf")
    for _ in range(40):
        new = [p for p in set(downloads.glob("StickHub-review*.pdf")) - before if p.stat().st_size > 1000]
        if new:
            break
        time.sleep(0.5)
    if not new:
        print("error on the page:", page.inner_text("#pdf-err"), "| newest downloads:", sorted(downloads.glob("*"), key=lambda p: -p.stat().st_mtime)[:5])
        describe()
    assert new and new[0].read_bytes()[:5] == b"%PDF-", "the PDF was not saved"
    print("PDF saved:", new[0], new[0].stat().st_size, "bytes")
    try:
        from PIL import ImageGrab
        ImageGrab.grab().save(out / "screen.png")
    except Exception as e:
        print("no screen picture:", e)
    time.sleep(1)
    browser.close()
    subprocess.run(["taskkill", "/PID", str(app.pid)], check=False)      # asks the window to close, as a person would
    app.wait(20)
    app = start()
    browser, page = attach(pw)
    page.wait_for_selector(".proj")
    assert "StickHub" in page.inner_text("#saved"), "the project was not kept after a restart"
    print("the project is still there after a restart")
    browser.close()
    subprocess.run(["taskkill", "/PID", str(app.pid)], check=False)
    app.wait(20)
    assert not errors, errors
print("all checks passed")
