"""Checks the button for KiCad on Windows: adds it, presses it as KiCad does, and saves the board again. KiCad itself is played by its own API library."""
import json, os, pathlib, subprocess, sys, tempfile, threading, time, urllib.request
import pynng
from jsonschema import validate
from kipy.proto.common import envelope_pb2
from kipy.proto.common.commands import editor_commands_pb2
from kipy.proto.common.types import base_types_pb2
from playwright.sync_api import sync_playwright

exe = pathlib.Path(sys.argv[1]).resolve()
root = pathlib.Path("test-output/kicad").resolve()
project = root / "Placa ñandú #1"                              # names that need care on the way
project.mkdir(parents=True, exist_ok=True)
board = project / "Stick Hub.kicad_pcb"
urllib.request.urlretrieve("https://gitlab.com/kicad/code/kicad/-/raw/9.0/demos/stickhub/StickHub.kicad_pcb", board)
documents = root / "documents"
(documents / "KiCad/9.0").mkdir(parents=True, exist_ok=True)
settings = pathlib.Path(os.environ["APPDATA"]) / "kicad/9.0"
settings.mkdir(parents=True, exist_ok=True)
(settings / "kicad_common.json").write_text(json.dumps({"api": {"enable_server": True}}))
plugin = documents / "KiCad/9.0/plugins/gs-pcbsim"
env = {**os.environ, "KICAD_DOCUMENTS_HOME": str(documents)}
address = "ipc://" + str(pathlib.Path(tempfile.gettempdir()) / "kicad" / "api-test.sock")
asked = []


def kicad():
    """Answers as KiCad does, after being busy once."""
    with pynng.Rep0(listen=address) as pipe:
        while True:
            request = envelope_pb2.ApiRequest.FromString(pipe.recv())
            question = editor_commands_pb2.GetOpenDocuments()
            known = request.message.Unpack(question)
            asked.append((request.header.kicad_token, known, question.type))
            answer = envelope_pb2.ApiResponse()
            if len(asked) == 1:
                answer.status.status = envelope_pb2.AS_BUSY
            else:
                answer.status.status = envelope_pb2.AS_OK
                found = editor_commands_pb2.GetOpenDocumentsResponse()
                document = found.documents.add(type=base_types_pb2.DOCTYPE_PCB, board_filename=board.name)
                document.project.name, document.project.path = "Stick Hub", str(project) + os.sep
                answer.message.Pack(found)
            pipe.send(answer.SerializeToString())


threading.Thread(target=kicad, daemon=True).start()


def attach(pw):
    for _ in range(40):
        time.sleep(1)
        try:
            pages = json.load(urllib.request.urlopen("http://127.0.0.1:9333/json/list", timeout=2))
        except OSError:
            continue
        if any("gs-pcbsim.example" in p["url"] for p in pages):
            browser = pw.chromium.connect_over_cdp("http://127.0.0.1:9333")
            page = browser.contexts[0].pages[0]
            page.wait_for_url("**/index.html", timeout=15000)
            return browser, page
    sys.exit("the window never opened the app")


def press():
    """Starts what plugin.json says, in the way KiCad does."""
    action = json.loads((plugin / "plugin.json").read_text("utf-8"))["actions"][0]
    p = subprocess.run([str(plugin / action["entrypoint"]), *action["args"]], cwd=plugin, timeout=30, env={**env, "KICAD_API_SOCKET": address, "KICAD_API_TOKEN": "token-1"})
    assert p.returncode == 0


def close(browser, app):
    browser.close()
    subprocess.run(["taskkill", "/PID", str(app.pid)], check=False)
    app.wait(20)


def running():
    return subprocess.run(["tasklist", "/FI", "IMAGENAME eq " + exe.name, "/NH"], capture_output=True, text=True).stdout.count(exe.name)


with sync_playwright() as pw:
    app = subprocess.Popen([str(exe), "--test-port=9333"], env=env)
    browser, page = attach(pw)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.select_option("#home .lang", "en")
    page.click("#k-add")
    page.wait_for_selector("#k-cut", timeout=10000)
    print("page:", page.inner_text("#k-say"))
    assert not page.is_visible("#k-api"), "the API is on, but the page asks for it"
    schema = json.load(urllib.request.urlopen("https://gitlab.com/kicad/code/kicad/-/raw/9.0/api/schemas/api.v1.schema.json"))
    described = json.loads((plugin / "plugin.json").read_text("utf-8"))
    validate(described, schema)
    for f in described["actions"][0]["icons-light"] + [described["actions"][0]["entrypoint"]]:
        assert (plugin / f).stat().st_size > 200, f
    print("the plugin fits KiCad's schema")

    press()
    page.wait_for_function("/W on the board/.test(document.getElementById('sum').textContent)", timeout=90000)
    assert asked[0] == ("token-1", True, base_types_pb2.DOCTYPE_PCB) and len(asked) == 2, asked
    assert page.inner_text("#name") == "Stick Hub" and "Linked to KiCad" in page.inner_text("#live"), page.inner_text("#top")
    assert running() == 1, "a second window opened"
    print("the button opened the board in the open window:", page.inner_text("#sum"))

    page.click("#t-loads")
    page.fill("#i-ambient", "51")
    page.press("#i-ambient", "Tab")
    page.click("#t-parts")
    text = board.read_text("utf-8")
    value = "TUSB4041IPAPR" if "TUSB4041IPAPR" in text else page.locator("#p-parts .row span").first.inner_text().split(" ", 1)[1]
    fresh = board.with_suffix(".new")                         # KiCad writes beside the board and then takes its place
    fresh.write_text(text.replace(f'"{value}"', '"SAVED-AGAIN"'), "utf-8")
    os.replace(fresh, board)
    page.wait_for_function("/SAVED-AGAIN/.test(document.getElementById('p-parts').textContent)", timeout=60000)
    assert page.input_value("#i-ambient") == "51", "the settings were lost"
    print("a save in KiCad is read again, and the settings stay")
    page.screenshot(path=root.parent / "kicad.png")

    page.click("#back")
    page.wait_for_selector("#k-cut")
    page.click("[data-open]")
    page.wait_for_function("/Linked to KiCad/.test(document.getElementById('live').textContent) && !document.getElementById('top').hidden", timeout=60000)
    print("a kept project is linked again")
    assert not errors, errors
    close(browser, app)

    app = subprocess.Popen([str(exe), "--test-port=9333", str(board)], env=env)
    browser, page = attach(pw)
    page.wait_for_function("/W on the board/.test(document.getElementById('sum').textContent)", timeout=90000)
    print("a board given on the command line opens")
    page.click("#back")
    page.click("#k-cut")
    page.wait_for_selector("#k-add", timeout=10000)
    assert not plugin.exists(), "the plugin was left behind"
    page.click("#k-add")
    page.wait_for_selector("#k-cut", timeout=10000)
    print("the button can be removed and added again")
    close(browser, app)

    assert running() == 0
    press()
    for _ in range(20):
        if running():
            break
        time.sleep(0.5)
    assert running() == 1, "the button did not start the app"
    print("the button starts the app when it is closed")
    subprocess.run(["taskkill", "/F", "/IM", exe.name], check=False)
print("all checks passed")
