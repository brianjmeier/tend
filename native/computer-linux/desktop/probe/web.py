"""The web probe: a GTK window with one field of GTK's and a page of WebKit, whose fields log what is really so."""
import json, os, time

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2

NAME = os.environ["PROBE_NAME"]
LOG = open(os.environ["PROBE_LOG"], "a", buffering=1)
PAGE = """<!doctype html><title>Page</title>
<style>body { font: 14px sans-serif; margin: 8px; } p, div, iframe { margin: 8px 0; }
.on { position: absolute; left: 260px; width: 160px; height: 36px; } #banner { left: 240px; top: 20px; width: 200px; height: 80px; background: #bfdecc; }</style>
<input aria-label="Name"><input aria-label="Notes"><br><button>Plain</button>
<button class="on" style="top: 40px">Under</button><button class="on" style="top: 120px">Stays</button><div class="on" id="banner">Banner</div>
<div style="width: 20px; height: 20px"><button style="position: absolute; left: 180px">Beyond</button></div>
<label><input type="checkbox" aria-label="Agree"> I agree</label>
<p>Read the <a href="#link">Link</a> first.</p>
<p style="width: 150px">Some more words and <a href="#wrapped">Wrapped over two lines</a> here.</p>
<iframe height="50" srcdoc="<style>* { position: absolute; margin: 0 } button { top: 10px; width: 80px } div { left: 100px; width: 140px; height: 48px; background: #bfdecc }</style>
<button style='left: 8px'>Inner</button><button style='left: 120px'>Beneath</button><div>Lid</div>
<script>for (const one of document.querySelectorAll('button, div')) one.onclick = () => parent.postMessage(one.textContent, '*')</script>"></iframe>
<input type="password" aria-label="Password">
<script>
  const log = (what, facts) => webkit.messageHandlers.log.postMessage(JSON.stringify({ what, ...facts }));
  for (const one of document.querySelectorAll("input"))
    one.addEventListener("input", () => log("changed", { field: one.ariaLabel, value: one.value }));
  for (const one of document.querySelectorAll("button, a, input[type=checkbox], #banner")) one.addEventListener("click", () => log("clicked", { button: one.ariaLabel ?? one.textContent }));
  addEventListener("message", ({ data }) => log("clicked", { button: data }));
  addEventListener("keydown", (e) => log("key", { key: e.key }));
  const at = (field) => {
    document.querySelector(`[aria-label="${field}"]`).focus();
    log("cursor", { field: document.activeElement.ariaLabel });
  };
</script>"""


def log(what, **facts):
    LOG.write(json.dumps({"at": time.time(), "app": NAME, "what": what, **facts}) + "\n")


GLib.set_prgname(f"probe-{NAME}")
window = Gtk.Window(title=f"Probe {NAME}")
window.set_default_size(520, 560)
box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
address = Gtk.Entry()
address.get_accessible().set_name("Address")
address.connect("changed", lambda one: log("changed", field="Address", value=one.get_text()))
view = WebKit2.WebView()
heard = view.get_user_content_manager()
heard.connect("script-message-received::log", lambda _, told: log(**json.loads(told.get_js_value().to_string())))
heard.register_script_message_handler("log")
view.load_html(PAGE, "file:///")
box.pack_start(address, False, False, 0)
box.pack_start(view, True, True, 0)
window.add(box)
window.connect("destroy", Gtk.main_quit)

DO = os.environ["PROBE_LOG"].replace(".jsonl", ".do")
last = {"word": ""}


def does():
    try:
        word = open(DO).read().strip()
    except OSError:
        return True
    if word == last["word"] or not word.startswith("at "):
        return True
    last["word"] = word
    field = word.split()[1]
    if field == "Address":
        address.grab_focus()
        log("cursor", field=field)
    else:
        view.grab_focus()
        view.evaluate_javascript(f"at('{field}')", -1, None, None, None, None)
    return True


GLib.timeout_add(10, does)
window.show_all()
log("shown")
Gtk.main()
