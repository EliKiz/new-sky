import unittest
from unittest.mock import patch

from httpx import ASGITransport, AsyncClient
import server


class LocalDemo(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        server.edges.clear()
        self.client = AsyncClient(transport=ASGITransport(app=server.app), base_url="http://localhost")
        self.addAsyncCleanup(self.client.aclose)

    async def test_private_next_profile_and_form_reset(self):
        self.assertEqual((await self.client.get("/demo-profile")).status_code, 401)
        login = await self.client.get("/demo-session")
        self.assertEqual((login.status_code, login.headers["location"]), (303, "/profiles/7"))
        profile = await self.client.get("/demo-profile")
        self.assertIn("no-store", profile.headers["cache-control"])
        self.assertFalse(profile.json()["following"])
        form = {"csrf": profile.json()["csrf"]}
        await self.client.post("/api/authors/7/follow", data=form)
        denied = await self.client.post("/reset-follow", data={"csrf": "wrong"})
        self.assertEqual(denied.status_code, 403)
        self.assertTrue((await self.client.get("/demo-profile")).json()["following"])
        reset = await self.client.post("/reset-follow", data=form)
        self.assertEqual((reset.status_code, reset.headers["location"]), (303, "/profiles/7"))
        self.assertFalse((await self.client.get("/demo-profile")).json()["following"])

    async def test_real_html_origin(self):
        with patch.dict("os.environ", DEMO_ORIGIN="slow-thread"):
            r = await self.client.get("/posts/42")
            self.assertEqual(r.headers["x-guest-cache"], "shell")
            self.assertIn("s-maxage=5,", r.headers["cache-control"])
            self.assertIn("Load comments", r.text)
            self.assertNotIn(server.token, r.text)
        with patch.dict("os.environ", DEMO_ORIGIN="ok"):
            r = await self.client.get("/posts/42")
            self.assertEqual(r.headers["x-guest-cache"], "complete")
            self.assertIn("s-maxage=60,", r.headers["cache-control"])
            r = await self.client.get("/posts/42", headers={"Cookie": "session=somebody"})
            self.assertNotIn("x-guest-cache", r.headers)
            self.assertIn("no-store", r.headers["cache-control"])

    async def test_early_follow_and_reload(self):
        page = await self.client.get("/profiles/7")
        self.assertIn('<section id="follow">', page.text)
        self.assertIn('data-api="on"', page.text)
        self.assertIn('value="' + server.token + '"', page.text)
        submit = await self.client.post("/api/authors/7/follow", data={"csrf": server.token})
        self.assertEqual(submit.status_code, 303)
        rerender = await self.client.get(submit.headers["location"])
        self.assertIn('id="followBtn" disabled>Following', rerender.text)
        self.assertEqual((await self.client.post("/reset-follow")).status_code, 403)
        reset = await self.client.post("/reset-follow", headers={"X-CSRF": server.token})
        self.assertEqual(reset.status_code, 200)
        self.assertFalse(server.edges)

    async def test_scenarios(self):
        for mode, status, kind in [("slow-thread", 200, "shell"), ("ok", 200, "complete"),
                                   ("slow-post", 503, None), ("500", 500, None), ("503", 503, None)]:
            result = await self.client.get("/probe", params={"mode": mode})
            self.assertEqual(result.json()["status"], status)
            self.assertEqual(result.json().get("kind"), kind)
            self.assertIn("no-store", result.headers["cache-control"])
