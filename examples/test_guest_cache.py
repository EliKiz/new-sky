"""Run with python3 examples/test_guest_cache.py and nginx on PATH."""
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


class Renderer(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.server.calls[self.path] += 1
        status = self.server.status.get(self.path, 200)
        private = self.headers.get("Cookie") or self.headers.get("Authorization")
        shell = self.path == "/posts/1"
        kind = "shell" if shell else "complete"
        # Shorten complete freshness for the expiry test.
        policy = "public, max-age=0, s-maxage=5, stale-if-error=0" if shell else (
            "public, max-age=0, s-maxage=1, stale-if-error=30"
        )
        if private or status != 200:
            policy = "private, no-store"
        body = (private or kind).encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", policy)
        self.send_header("X-Guest-Cache", kind)
        self.end_headers()
        self.wfile.write(body)


class LocalProxy(unittest.TestCase):
    def start_proxy(self, origin_port=None):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.withdrawn = root / "withdrawn"
        (self.withdrawn / "posts").mkdir(parents=True)
        (root / "logs").mkdir()
        config = Path(__file__).with_name("guest-cache.conf").read_text()
        if origin_port is not None:
            for port in (3000, 3010):
                config = config.replace(f"127.0.0.1:{port}", f"127.0.0.1:{origin_port}")
        config = config.replace("127.0.0.1:8080", f"127.0.0.1:{self.port}")
        config = config.replace("/tmp/new-sky-cache", "cache")
        config = config.replace("/var/lib/new-sky/withdrawn", str(self.withdrawn))
        (root / "nginx.conf").write_text("""
            daemon off;
            master_process off;
            error_log stderr warn;
            pid nginx.pid;
            events {}
            http {
                access_log off;
                client_body_temp_path body;
                proxy_temp_path proxy;
                fastcgi_temp_path fastcgi;
                uwsgi_temp_path uwsgi;
                scgi_temp_path scgi;
        """ + config + "\n}\n")
        command = ["nginx", "-p", str(root) + "/", "-c", "nginx.conf"]
        subprocess.run(command + ["-t"], check=True)
        nginx = subprocess.Popen(command)
        self.addCleanup(nginx.wait, timeout=5)
        self.addCleanup(nginx.terminate)
        for _ in range(60):
            if nginx.poll() is not None:
                self.fail("NGINX exited during startup")
            try:
                self.get("/favicon.ico")
                return
            except ConnectionRefusedError:
                time.sleep(0.05)
        self.fail("NGINX failed to start")

    def get(self, path, **headers):
        connection = HTTPConnection("127.0.0.1", self.port, timeout=4)
        try:
            connection.request("GET", path, headers={"Host": "localhost", **headers})
            response = connection.getresponse()
            return response.status, response.getheader("X-Cache"), response.read()
        finally:
            connection.close()


@unittest.skipUnless(shutil.which("nginx"), "Install nginx and put it on PATH")
class GuestCache(LocalProxy):
    def setUp(self):
        origin = self.origin = HTTPServer(("127.0.0.1", 0), Renderer)
        origin.calls, origin.status = Counter(), {}
        threading.Thread(target=origin.serve_forever, daemon=True).start()
        self.addCleanup(origin.server_close)
        self.addCleanup(origin.shutdown)

        self.start_proxy(origin.server_port)

    def test_guest_cache(self):
        path = "/posts/1"
        with ThreadPoolExecutor(max_workers=10) as pool:
            replies = list(pool.map(self.get, [path] * 50))
        self.assertEqual(self.origin.calls[path], 1)
        self.assertEqual(replies.count((200, "MISS", b"shell")), 1)
        self.assertEqual(replies.count((200, "HIT", b"shell")), 49)
        self.assertEqual(self.get(path, Cookie="_ga=123"), (200, "HIT", b"shell"))
        for key, value in [("Cookie", "session=one"), ("Cookie", "_ga=123; session=one"),
                           ("Cookie", "session="), ("Authorization", "Bearer two")]:
            self.assertEqual(self.get(path, **{key: value}), (200, "BYPASS", value.encode()))
        self.assertEqual(self.get(path), (200, "HIT", b"shell"))
        # The fixture echoes any forwarded cookie. A shared miss must strip it.
        self.assertEqual(self.get("/posts/2", Cookie="_ga=123"), (200, "MISS", b"complete"))
        self.assertEqual(self.get("/posts/2", Cookie="_ga=456"), (200, "HIT", b"complete"))
        for url in [path + "?preview=1", path + "?retry=1&preview=1", "/profiles/1?retry=1"]:
            self.assertEqual(self.get(url)[1], "BYPASS")

        for status in (500, 503, 404):
            path = f"/posts/{status}"
            self.assertEqual(self.get(path), (200, "MISS", b"complete"))
            self.origin.status[path] = status
        time.sleep(2.1)  # Origin TTL is 1s, NGINX uses whole seconds.
        for status in (500, 503):
            path = f"/posts/{status}"
            self.assertEqual(self.get(path), (200, "STALE", b"complete"))
            self.assertEqual(self.get(path, Cookie="session=one")[:2], (status, "BYPASS"))
        self.assertEqual(self.get("/posts/404")[0], 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)
