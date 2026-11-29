"""Loopback-only static showcase. Never serve the whole repository/account DB."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent


class StaticOnly(SimpleHTTPRequestHandler):
    def allowed(self):
        path = unquote(urlsplit(self.path).path)
        if path == "/":
            self.path = "/index.html"
            return True
        if path == "/index.html":
            return True
        candidate = (ROOT / path.lstrip("/")).resolve()
        return path.startswith("/assets/") and candidate.is_relative_to(ROOT / "assets") and candidate.is_file()

    def do_GET(self):
        if self.allowed():
            return super().do_GET()
        self.send_error(404)

    def do_HEAD(self):
        if self.allowed():
            return super().do_HEAD()
        self.send_error(404)


if __name__ == "__main__":
    print("Public MOCK showcase: http://127.0.0.1:8080 (set authRequired: false first)")
    server = ThreadingHTTPServer(("127.0.0.1", 8080), partial(StaticOnly, directory=str(ROOT)))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
