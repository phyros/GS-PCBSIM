"""Checks that the .exe replaces itself with a newer release, and leaves itself alone when something is wrong. A local server stands in for GitHub."""
import ctypes, hashlib, http.server, json, pathlib, shutil, subprocess, sys, threading, time

now, newer = (pathlib.Path(p).resolve() for p in sys.argv[1:3])
place = pathlib.Path("test-output/update").resolve()
shutil.rmtree(place, ignore_errors=True)
place.mkdir(parents=True)
exe = place / "GS-PCBSIM.exe"
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
user = ctypes.windll.user32
answer, asked = {}, []


class GitHub(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        asked.append(self.path)
        body = newer.read_bytes() if self.path == "/exe" else json.dumps(answer).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), GitHub)
threading.Thread(target=server.serve_forever, daemon=True).start()
root = f"http://127.0.0.1:{server.server_port}"


def release(tag, sha, assets=True):
    answer.clear()
    answer.update(tag_name=tag, assets=[dict(name="GS-PCBSIM.exe", browser_download_url=root + "/exe", digest="sha256:" + sha)] if assets else [])


def controls():
    """Every visible control of the app's windows: {text: handle}."""
    found, kind = {}, ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

    def see(w, _):
        t = ctypes.create_unicode_buffer(500)
        user.SendMessageTimeoutW(ctypes.c_void_p(w), 13, 500, t, 2, 500, None)
        if t.value and user.IsWindowVisible(ctypes.c_void_p(w)):
            found[t.value] = w
        return True

    def top(w, x):
        t = ctypes.create_unicode_buffer(100)
        user.GetWindowTextW(ctypes.c_void_p(w), t, 100)
        if t.value == "GS-PCBSIM":
            see(w, x)
            user.EnumChildWindows(ctypes.c_void_p(w), kind(see), None)
        return True

    user.EnumWindows(kind(top), None)
    return found


def until(what, test, seconds=40):
    end = time.time() + seconds
    while time.time() < end:
        got = test()
        if got:
            return got
        time.sleep(0.5)
    sys.exit(f"never happened: {what}. Asked: {asked}. On screen: {ascii(list(controls()))}")


def close():
    subprocess.run(["taskkill", "/IM", "GS-PCBSIM.exe"], check=False, capture_output=True)
    until("the window closes", lambda: "GS-PCBSIM.exe" not in subprocess.run(["tasklist", "/FI", "IMAGENAME eq GS-PCBSIM.exe"], capture_output=True, text=True).stdout)


def start(source=None):
    asked.clear()
    subprocess.Popen([str(exe), "--update-from=" + (source or root + "/latest")])


# These must change nothing: a damaged download, an old release, a release whose file isn't there yet, a file of another version, no internet.
for name, setting, requests in [("damaged download", ("v99.0.0", "0" * 64), 2), ("older release", ("v0.9.0", digest(newer)), 1),
                                ("no file yet", ("v99.0.0", "", False), 1), ("wrong version inside", ("v98.0.0", digest(newer)), 2), ("no internet", None, 0)]:
    shutil.copy(now, exe)
    if setting:
        release(*setting)
    start(None if setting else "http://127.0.0.1:9/latest")
    until("the window opens", lambda: "GS-PCBSIM" in controls())
    until("it asks for the release", lambda: len(asked) >= requests)
    time.sleep(4)
    assert digest(exe) == digest(now), name + ": the file was changed"
    assert not [t for t in controls() if "ersion" in t], name + ": it announced an update"
    assert [p.name for p in place.iterdir()] == ["GS-PCBSIM.exe"], name + ": it left files behind"
    close()
    print("nothing changed:", name)

release("v99.0.0", digest(newer))
start()
until("the new file is in place", lambda: exe.exists() and digest(exe) == digest(newer))
texts = until("the strip appears", lambda: (c := controls()) and "Restart now" in c and c)
print("announced:", [t for t in texts if t.startswith("Version")])
try:
    from PIL import ImageGrab
    ImageGrab.grab().save(place.parent / "update.png")
except Exception as e:
    print("no screen picture:", e)
user.PostMessageW(ctypes.c_void_p(texts["Restart now"]), 0xF5, 0, 0)          # a click
until("the old file is gone after the restart", lambda: [p.name for p in place.iterdir()] == ["GS-PCBSIM.exe"])
until("the new version runs", lambda: "GS-PCBSIM" in controls())
assert digest(exe) == digest(newer)
time.sleep(3)
assert "Restart now" not in controls(), "the new version offered itself again"
close()
print("all update checks passed")
