"""Send real HTTP through an isolated NGINX to the FastAPI HTML renderer."""
import os
import shutil
import socket
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import uvicorn

import server
from test_guest_cache import LocalProxy  # server imports the sibling examples directory


@unittest.skipUnless(shutil.which("nginx"), "Install nginx and put it on PATH")
class PostPage(LocalProxy):
    def test_cached_shell_and_recovery(self):
        path = "/posts/42"
        renders = 0

        async def count_origin(scope, receive, send):
            nonlocal renders
            if scope["type"] == "http" and scope["path"] == path:
                renders += 1
            await server.app(scope, receive, send)

        listener = socket.socket()
        self.addCleanup(listener.close)
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        api = uvicorn.Server(uvicorn.Config(count_origin, log_level="error", lifespan="off"))
        thread = threading.Thread(target=api.run, kwargs={"sockets": [listener]}, daemon=True)
        thread.start()
        self.addCleanup(thread.join, timeout=5)
        self.addCleanup(setattr, api, "should_exit", True)
        for _ in range(100):
            if api.started:
                break
            time.sleep(0.05)
        self.assertTrue(api.started)
        self.start_proxy(port)
        with patch.dict(os.environ, DEMO_ORIGIN="slow-thread"):
            with ThreadPoolExecutor(max_workers=10) as clients:
                results = list(clients.map(self.get, [path] * 50))
            self.assertEqual(renders, 1)
            self.assertEqual(sum(cache == "MISS" for _, cache, _ in results), 1)
            self.assertEqual(sum(cache == "HIT" for _, cache, _ in results), 49)
            self.assertTrue(all(status == 200 and b"Load comments" in body for status, _, body in results))
            print(f"50 guest requests, {renders} FastAPI render, 1 MISS, 49 HIT")
        time.sleep(6.1)
        for code in (500, 503):
            with patch.dict(os.environ, DEMO_ORIGIN=str(code)):
                status, cache, body = self.get(path)
                self.assertEqual((status, cache), (200, "STALE"))
                self.assertIn(b"Load comments", body)
                self.assertEqual(self.get(path, Cookie="session=private")[:2], (code, "BYPASS"))
                print(f"Origin {code}: guest 200 STALE, signed-in {code} BYPASS")
        with patch.dict(os.environ, DEMO_ORIGIN="ok"):
            status, cache, body = self.get(path)
            self.assertEqual((status, cache), (200, "EXPIRED"))
            self.assertIn(b"morning light", body)
            self.assertEqual(self.get(path), (200, "HIT", body))
            print("Recovered: the full post replaced the expired shell.")


if __name__ == "__main__":
    unittest.main(verbosity=2)
