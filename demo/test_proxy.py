"""Send real HTTP through an isolated NGINX to the FastAPI HTML renderer."""
import os
import shutil
import socket
import threading
import time
import unittest
from collections import Counter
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

        def burst(url):
            before = renders
            with ThreadPoolExecutor(max_workers=10) as clients:
                results = list(clients.map(lambda i: self.get(url, Cookie=f"_ga={i}"), range(50)))
            self.assertEqual(renders - before, 1)
            self.assertTrue(all(status == 200 for status, _, _ in results))
            return results, Counter(cache for _, cache, _ in results)

        with patch.dict(os.environ, DEMO_ORIGIN="slow-thread"):
            results, counts = burst(path)
            self.assertEqual(counts, {"MISS": 1, "HIT": 49})
            self.assertTrue(all(b'href="/posts/42?retry=1"' in body for _, _, body in results))
            print("Cold cache: 50 guest requests, 1 FastAPI render, 1 MISS, 49 HIT")
        with patch.dict(os.environ, DEMO_ORIGIN="ok"):
            retry = path + "?retry=1"
            results, counts = burst(retry)
            self.assertEqual(counts, {"MISS": 1, "HIT": 49})
            self.assertTrue(all(b"morning light" in body for _, _, body in results))
            self.assertEqual(self.get(retry, Cookie="_ga=1; session=x")[1], "BYPASS")
            self.assertEqual(self.get(retry + "&preview=1")[1], "BYPASS")
            self.assertIn(b"Load comments", self.get(path)[2])
            print("Load comments: 50 guest retries, 1 FastAPI render, 1 MISS, 49 HIT")
        time.sleep(6.1)
        for code in (500, 503):
            with patch.dict(os.environ, DEMO_ORIGIN=str(code)):
                status, cache, body = self.get(path)
                self.assertEqual((status, cache), (200, "STALE"))
                self.assertIn(b"Load comments", body)
                self.assertEqual(self.get(path, Cookie="session=private")[:2], (code, "BYPASS"))
                print(f"Origin {code}: guest 200 STALE, signed-in {code} BYPASS")
        for code in (401, 403, 404, 410):
            with patch.dict(os.environ, DEMO_ORIGIN=str(code)):
                for url in (path, retry):
                    status, cache, body = self.get(url)
                    self.assertEqual(status, code)
                    self.assertNotIn(cache, ("STALE", "UPDATING", "HIT"))
                    self.assertNotIn(b"First light", body)
                print(f"Origin {code}: guest {code} for both expired URLs, no cached post")
        with patch.dict(os.environ, DEMO_ORIGIN="ok"):
            results, counts = burst(path)
            self.assertEqual(counts["EXPIRED"], 1)
            self.assertGreater(counts["UPDATING"], 0)
            self.assertEqual(counts["UPDATING"] + counts["HIT"], 49)
            for _, cache, body in results:
                self.assertIn(b"Load comments" if cache == "UPDATING" else b"morning light", body)
            body = next(body for _, cache, body in results if cache == "EXPIRED")
            self.assertEqual(self.get(path), (200, "HIT", body))
            print(f"Expired cache: 50 guest requests, 1 FastAPI render, 1 EXPIRED, "
                  f"{counts['UPDATING']} UPDATING, {counts['HIT']} HIT")
            print("Recovered: the full post replaced the expired shell.")

        # Simulate a visibility change while the post is fresh and retry is stale.
        # The publisher marks the path on the proxy before withdrawing access.
        (self.withdrawn / "posts" / "42").touch()
        for code in (403, 503):
            with patch.dict(os.environ, DEMO_ORIGIN=str(code)):
                for url in (path, retry):
                    status, cache, body = self.get(url)
                    self.assertEqual((status, cache), (code, "BYPASS"))
                    self.assertNotIn(b"First light", body)
        print("Withdrawn post: fresh and expired keys bypassed on 403 and subsequent 503.")


if __name__ == "__main__":
    unittest.main(verbosity=2)
