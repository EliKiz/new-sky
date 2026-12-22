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
        self.upstream_headers = {}
        self.clients = {}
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
            return httpx.Response(status, json=data, headers=self.upstream_headers.get(name))

        def client(name):
            c = httpx.AsyncClient(transport=httpx.MockTransport(upstream), base_url=f"https://{name}")
            self.clients[name] = c
            self.addAsyncCleanup(c.aclose)
            return c

        app = create_app(client("content"), client("threads"),
                         {"demo": Session(1, "valid", frozenset({7}))}, self.follows,
                         public_post_ids=frozenset({42}))
        self.api = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://demo")
        self.addAsyncCleanup(self.api.aclose)

    async def test_empty_is_not_unavailable(self):
        result = await self.api.get("/posts/42")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["comments"], [])
        self.assertFalse(result.json()["comments_unavailable"])
        self.assertEqual(result.headers["x-guest-cache"], "complete")
        self.assertIn("s-maxage=60", result.headers["cache-control"])

    async def test_slow_comments_are_cancelled_without_retry(self):
        self.delays["threads"] = 3
        result = await self.api.get("/posts/42", headers={"X-Demo-Scenario": "slow-thread"})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["post"]["id"], 42)
        self.assertTrue(result.json()["comments_unavailable"])
        self.assertIsNone(result.json()["comments"])
        self.assertEqual(result.headers["x-guest-cache"], "shell")
        self.assertEqual(result.headers["cache-control"],
                         "public, max-age=0, s-maxage=5, stale-if-error=0")
        self.assertEqual(self.cancelled, {"threads"})
        self.assertEqual(self.calls["threads"], 1)

    async def test_outage_is_not_an_empty_thread(self):
        self.responses["threads"] = (503, {})
        response = await self.api.get("/posts/42")
        self.assertTrue(response.json()["comments_unavailable"])
        self.assertEqual(response.headers["x-guest-cache"], "shell")

    async def test_guest_cache_requires_public_opt_in_and_plain_request(self):
        for thread in [(200, []), (503, {})]:
            self.responses["threads"] = thread
            for headers in [{"Cookie": "session=demo"}, {"Authorization": "Bearer example"},
                            {"RSC": "1"}, {"Next-Router-Prefetch": "1"}, {"Sec-Purpose": "prefetch"}]:
                with self.subTest(thread=thread, headers=headers):
                    self.assert_private(await self.api.get("/posts/42", headers=headers))
            self.assert_private(await self.api.get("/posts/42?preview=1"))
        self.responses["content"] = (200, {"id": 43, "author": {"id": 7}})
        self.assert_private(await self.api.get("/posts/43"))
        self.assert_private(await self.api.get("/posts/42"))  # Wrong upstream ID.

    async def test_upstream_privacy_survives_rendering(self):
        for name, thread in [("content", (200, [])), ("threads", (200, [])), ("threads", (503, {}))]:
            self.responses["threads"] = thread
            for headers in [{"Cache-Control": "private"}, {"Cache-Control": "no-store"},
                            {"Set-Cookie": "demo=1"}, {"Vary": "Cookie"}]:
                with self.subTest(name=name, headers=headers, thread=thread):
                    for client in self.clients.values():
                        client.cookies.clear()
                    self.upstream_headers = {name: headers}
                    self.assert_private(await self.api.get("/posts/42"))

    def assert_private(self, response):
        self.assertNotIn("x-guest-cache", response.headers)
        self.assertEqual(response.headers["cache-control"], "private, no-store")

    async def test_required_data_has_its_own_deadline(self):
        self.delays["content"] = 3
        self.assertEqual((await self.api.get("/posts/42")).status_code, 503)
        self.assertEqual(self.cancelled, {"content"})

    async def test_broken_content_connection_cancels_optional_work(self):
        self.disconnected.add("content")
        self.delays["threads"] = 3
        self.assertEqual((await self.api.get("/posts/42")).status_code, 503)
        self.assertEqual(self.cancelled, {"threads"})

    async def test_access_denials_and_removals_are_not_outages(self):
        for status in (401, 403, 404, 410):
            with self.subTest(status=status):
                self.responses["content"] = (status, {})
                response = await self.api.get("/posts/42")
                self.assertEqual(response.status_code, status)
                self.assertNotIn("post", response.json())
                self.assert_private(response)

    async def test_guest_cookie_and_retry_boundaries(self):
        for cookie in ("_ga=123", "other_session=123; preferences=blue"):
            response = await self.api.get("/posts/42", headers={"Cookie": cookie})
            self.assertEqual(response.headers["x-guest-cache"], "complete")
        retry = "/posts/42?retry=1"
        response = await self.api.get(retry, headers={"Cookie": "_ga=123"})
        self.assertIn("s-maxage=5,", response.headers["cache-control"])
        for cookie in ("_ga=123; session=demo", "session=", "Session = demo"):
            self.assert_private(await self.api.get(retry, headers={"Cookie": cookie}))
        self.assert_private(await self.api.get(retry + "&preview=1"))
        self.clients["content"].cookies.set("session", "internal")
        self.assert_private(await self.api.get("/posts/42"))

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
