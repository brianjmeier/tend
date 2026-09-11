import re, subprocess, sys, pathlib
HERE = pathlib.Path(__file__).parent
OUT = HERE / "shots"; OUT.mkdir(exist_ok=True)
CHROME = "/opt/pw-browsers/chromium-1194/chrome-linux/chrome"
SIZES = {"Phone.dc.html": (390, 844)}
def plain(src):
    helmet = re.search(r"<helmet>(.*?)</helmet>", src, re.S)
    head = helmet.group(1) if helmet else ""
    body = re.sub(r"<helmet>.*?</helmet>", "", src, flags=re.S).split("<x-dc>",1)[1].split("</x-dc>",1)[0]
    return f"<!doctype html><html><head><meta charset='utf-8'>{head}<style>html,body{{margin:0}}</style></head><body>{body}</body></html>"
for name in sys.argv[1:]:
    w, h = SIZES.get(name, (1440, 900))
    tmp = OUT / name.replace(".dc.html", ".html"); tmp.write_text(plain((HERE/name).read_text()))
    png = OUT / name.replace(".dc.html", ".png")
    subprocess.run([CHROME, "--headless", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                    f"--window-size={w},{h}", f"--screenshot={png}", "--virtual-time-budget=3000", f"file://{tmp}"],
                   check=True, capture_output=True)
    print(png)
