"""Run only on the temporary Docker bridge with a per-run TLS cert and bearer."""
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import ssl
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

CONFIG = Path("/capture")
KEY = (CONFIG / "key").read_text().strip()
MESSAGES = {}
FAILED_ONCE = set()


class Capture(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def authorized(self):
        return hmac.compare_digest(self.headers.get("Authorization", "").encode(), f"Bearer {KEY}".encode())

    def reply(self, status, payload=None):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if payload is not None:
            self.wfile.write(json.dumps(payload).encode())

    def do_GET(self):
        if not self.authorized():
            return self.reply(401)
        if self.path == "/health":
            return self.reply(200, {"ready": True})
        url = urlsplit(self.path)
        email = parse_qs(url.query).get("email", [""])[0]
        if url.path == "/capture" and email in MESSAGES:
            return self.reply(200, {"url": MESSAGES[email]})
        return self.reply(404)

    def do_POST(self):
        if not self.authorized():
            return self.reply(401)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.path != "/deliver" or not 0 < size <= 4096:
                return self.reply(400)
            body = json.loads(self.rfile.read(size))
            email, link = body["email"], body["url"]
            url = urlsplit(link)
            if (not email.endswith("@example.test") or body["template"] != "employee-invite"
                    or f"{url.scheme}://{url.netloc}{url.path}" != "http://127.0.0.1:4173/auth/invite"
                    or url.query or not url.fragment):
                return self.reply(400)
        except (KeyError, ValueError, TypeError, AttributeError):
            return self.reply(400)
        if email.startswith("delivery-failure-") and email not in FAILED_ONCE:
            FAILED_ONCE.add(email)
            return self.reply(503)
        MESSAGES[email] = link
        return self.reply(204)


class Server(ThreadingHTTPServer):
    def handle_error(self, *_args):
        # No request path, email, proof, or TLS credential reaches logs.
        pass


tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
tls.load_cert_chain(CONFIG / "cert.pem", CONFIG / "private.pem")
server = Server(("0.0.0.0", 8443), Capture)
server.socket = tls.wrap_socket(server.socket, server_side=True)
server.serve_forever()
