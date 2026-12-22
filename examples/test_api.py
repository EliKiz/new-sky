import asyncio
import unittest
from collections import Counter

import httpx

from api import Session, create_app


class PublicPageTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.calls = Counter()
        self.cancelled = set()
        self.delays = {}
        self.disconnected = set()
        self.responses = {"content": (200, {"id": 42, "author": {"id": 7}}), "threads": (200, [])}
        self.follows = set()

        async def upstream(request):
            name = request.url.host
            self.calls[name] += 1
            if name in self.disconnected:
                raise httpx.ConnectError("offline", request=request)
            try:
                await asyncio.sleep(self.delays.get(name, 0))
            except asyncio.CancelledError:
                self.cancelled.add(name)
                raise
            status, data = self.responses[name]
            return httpx.Response(status, json=data)

        def client(name):
            c = httpx.AsyncClient(transport=httpx.MockTransport(upstream), base_url=f"https://{name}")
            self.addAsyncCleanup(c.aclose)
            return c

        app = create_app(client("content"), client("threads"),
                         {"demo": Session(1, "valid", frozenset({7}))}, self.follows)
        self.api = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://demo")
        self.addAsyncCleanup(self.api.aclose)

    async def test_empty_is_not_unavailable(self):
        result = await self.api.get("/posts/42")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["comments"], [])
        self.assertFalse(result.json()["comments_unavailable"])

    async def test_slow_comments_are_cancelled_without_retry(self):
        self.delays["threads"] = 3
        result = await self.api.get("/posts/42")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["post"]["id"], 42)
        self.assertTrue(result.json()["comments_unavailable"])
        self.assertIsNone(result.json()["comments"])
        self.assertIn("no-store", result.headers["cache-control"])
        self.assertEqual(self.cancelled, {"threads"})
        self.assertEqual(self.calls["threads"], 1)

    async def test_outage_is_not_an_empty_thread(self):
        self.responses["threads"] = (503, {})
        self.assertTrue((await self.api.get("/posts/42")).json()["comments_unavailable"])

    async def test_required_data_has_its_own_deadline(self):
        self.delays["content"] = 3
        self.assertEqual((await self.api.get("/posts/42")).status_code, 503)
        self.assertEqual(self.cancelled, {"content"})

    async def test_broken_content_connection_cancels_optional_work(self):
        self.disconnected.add("content")
        self.delays["threads"] = 3
        self.assertEqual((await self.api.get("/posts/42")).status_code, 503)
        self.assertEqual(self.cancelled, {"threads"})

    async def test_missing_post_is_not_an_outage(self):
        self.responses["content"] = (404, {})
        self.assertEqual((await self.api.get("/posts/42")).status_code, 404)

    async def test_repeated_follow_uses_one_edge(self):
        self.api.cookies.set("session", "demo")
        url = "/authors/7/follow"
        native = await self.api.post(url, data={"csrf": "valid"})
        self.assertEqual(native.status_code, 303)
        self.assertEqual(native.headers["location"], "/profiles/7")
        enhanced = await self.api.post(
            url, files={"csrf": (None, "valid")}, headers={"Accept": "application/json"}
        )
        self.assertEqual(enhanced.json(), {"following": True})
        self.assertIn("no-store", enhanced.headers["cache-control"])
        self.assertEqual(self.follows, {(1, 7)})

    async def test_rejected_writes_do_not_change_state(self):
        url = "/authors/7/follow"
        self.assertEqual((await self.api.post(url, data={"csrf": "valid"})).status_code, 401)
        self.api.cookies.set("session", "demo")
        self.assertEqual((await self.api.post(url, data={"csrf": "bad"})).status_code, 403)
        self.assertEqual((await self.api.post("/authors/8/follow", data={"csrf": "valid"})).status_code, 403)
        self.assertFalse(self.follows)
