"""Runs the built .exe on Windows, analyses a KiCad demo board in it and saves the review as a PDF."""
import os, pathlib, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

exe, out = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path("test-output").resolve()
out.mkdir(exist_ok=True)
board = out / "StickHub.kicad_pcb"
urllib.request.urlretrieve("https://gitlab.com/kicad/code/kicad/-/raw/9.0/demos/stickhub/StickHub.kicad_pcb", board)
downloads = pathlib.Path.home() / "Downloads"


def attach(pw):
    for _ in range(60):
        try:
            browser = pw.chromium.connect_over_cdp("http://127.0.0.1:9333")
            pages = [p for c in browser.contexts for p in c.pages if "gs-pcbsim.example" in p.url]
            if pages:
                return browser, pages[0]
            browser.close()
        except Exception:
            pass
        time.sleep(1)
    sys.exit("the window never opened the app")


def start():
    return subprocess.Popen([str(exe)], env={**os.environ, "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": "--remote-debugging-port=9333"})


with sync_playwright() as pw:
    app = start()
    browser, page = attach(pw)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.wait_for_selector("#saved p")
    page.set_input_files("#file", str(board))
    page.wait_for_function("!document.getElementById('work').hidden", timeout=30000)
    page.click("#t-review")
    page.wait_for_selector("#pdf", timeout=120000)
    print("result:", page.inner_text("#sum"))
    assert "W on the board" in page.inner_text("#sum")
    before = set(downloads.glob("StickHub-review*.pdf"))
    page.click("#pdf")
    for _ in range(40):
        new = [p for p in set(downloads.glob("StickHub-review*.pdf")) - before if p.stat().st_size > 1000]
        if new:
            break
        time.sleep(0.5)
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
