"""Serve only the Tendy preview and public sprite assets on an owned loopback port."""
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, unquote
import argparse
import mimetypes

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
ASSETS = REPO / "backlog/tendy-companion/animation-sprites/bundle"
PREFIX = "/backlog/tendy-companion/animation-sprites/preview.html"
CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"


def allowed_file(path):
    decoded = unquote(urlsplit(path).path)
    if "\x00" in decoded or "\\" in decoded or ".." in decoded.split("/"):
        return None
    if decoded in ("/", "/preview.html", PREFIX):
        target = ROOT / "preview.html"
        return None if target.is_symlink() else target
    if decoded.startswith("/backlog/tendy-companion/animation-sprites/bundle/"):
        relative = decoded.removeprefix("/backlog/tendy-companion/animation-sprites/bundle/")
        folder = ASSETS
        permitted = {".png", ".json"}
    else:
        return None
    if not relative:
        return None
    target = folder / relative
    if target.suffix.lower() not in permitted:
        return None
    try:
        target.resolve().relative_to(folder.resolve())
        for part in [target, *target.parents]:
            if part == REPO:
                break
            if part.is_symlink():
                return None
    except (OSError, ValueError):
        return None
    return target


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.respond(False)

    def do_HEAD(self):
        self.respond(True)

    def respond(self, head):
        path = allowed_file(self.path)
        if path is None or not path.is_file():
            self.send_error(404, "Only the Tendy preview and its assets are served.")
            return
        body = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(path.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def log_message(self, format, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Preview: http://127.0.0.1:{server.server_address[1]}{PREFIX}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
