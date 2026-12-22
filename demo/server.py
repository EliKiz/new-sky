"""Single-user loopback demo. Run from the repository with python3 demo/server.py."""
import asyncio
import html
import os
import secrets
import sys
from contextlib import asynccontextmanager
from contextvars import ContextVar
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR.parent / "examples"))
from api import PRIVATE, Session, create_app, guest_request

Scenario = Literal["ok", "slow-thread", "slow-post", "500", "503"]
scenario = ContextVar("scenario", default="ok")
session_id, token = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
edges: set[tuple[int, int]] = set()


async def upstream(request):
    # Both HTTPX clients are in-process. No requests leave the laptop.
    thread = request.url.path.endswith("/comments")
    if thread:
        await asyncio.sleep(3 if scenario.get() == "slow-thread" else 0.060)
        return httpx.Response(200, json=["That morning light!", "Adding this trail to my list."])
    await asyncio.sleep(3 if scenario.get() == "slow-post" else 0.035)
    if scenario.get() in {"401", "403", "404", "410"}:
        return httpx.Response(int(scenario.get()), json={})
    return httpx.Response(200, json={"id": 42, "author": "Mina Park", "title": "First light on the ridge"})


def fixture(name):
    return httpx.AsyncClient(base_url="https://" + name, transport=httpx.MockTransport(upstream))


content, threads = fixture("content"), fixture("threads")
api = create_app(content, threads, {session_id: Session(1, token, frozenset({7}))},
                 edges, public_post_ids=frozenset({42}))


@asynccontextmanager
async def lifespan(app):
    yield
    await content.aclose()
    await threads.aclose()


app = FastAPI(lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
app.mount("/api", api)


@app.get("/demo-session")
async def demo_session():
    """Bootstrap the single local reader for the Next.js profile."""
    response = RedirectResponse("/profiles/7", 303, headers=PRIVATE)
    response.set_cookie("session", session_id, httponly=True, samesite="strict")
    return response


@app.get("/demo-profile")
async def demo_profile(request: Request):
    if request.cookies.get("session") != session_id:
        return JSONResponse({"detail": "Sign in"}, 401, headers=PRIVATE)
    return JSONResponse({"csrf": token, "following": (1, 7) in edges}, headers=PRIVATE)


@app.get("/")
async def health():
    return {"status": "ok", "web": "http://127.0.0.1:3000/"}


@app.post("/reset-follow")
async def reset(request: Request):
    csrf = (await request.form()).get("csrf")
    if request.cookies.get("session") != session_id or csrf != token:
        return JSONResponse({"ok": False}, 403, headers=PRIVATE)
    edges.clear()
    return RedirectResponse("/profiles/7", 303, headers=PRIVATE)


async def fetch_post(mode, private=False, retry=False):
    context = scenario.set(mode)
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=api),
                                     base_url="http://localhost") as client:
            path = "/posts/42?retry=1" if retry else "/posts/42"
            return await client.get(path, headers={"Cookie": "session=demo"} if private else {})
    finally:
        scenario.reset(context)


@app.get("/probe")
async def probe(mode: Scenario = "ok", private: bool = False):
    # 500 and 503 represent renderer failures before headers are sent.
    if mode in {"500", "503"}:
        return JSONResponse({"status": int(mode)}, headers=PRIVATE)
    result = await fetch_post(mode, private)
    return JSONResponse({"status": result.status_code, "kind": result.headers.get("X-Guest-Cache"),
                         "missing": result.json().get("comments_unavailable", False)}, headers=PRIVATE)


@app.get("/posts/42")
async def article(request: Request):
    """Small HTML origin for guest-cache.conf. No session data in the HTML."""
    private = not guest_request(request)
    mode = os.getenv("DEMO_ORIGIN", "ok")
    if mode in {"500", "503"}:
        return HTMLResponse("Try again", int(mode), headers=PRIVATE)
    result = await fetch_post(mode, private, retry=request.url.query == "retry=1")
    if result.status_code != 200:
        return HTMLResponse("Post unavailable", result.status_code, headers=PRIVATE)
    data = result.json()
    body = "<h1>" + html.escape(data["post"]["title"]) + "</h1>"
    body += "<p>" + html.escape(data["post"]["author"]) + "</p>"
    if data["comments_unavailable"]:
        body += '<a href="/posts/42?retry=1">Load comments</a>'
    else:
        body += "".join("<p>" + html.escape(row) + "</p>" for row in data["comments"])
    marker = result.headers.get("x-guest-cache")
    headers = PRIVATE
    if not private and marker in {"complete", "shell"}:
        headers = {"X-Guest-Cache": marker, "Cache-Control": result.headers["cache-control"]}
    return HTMLResponse(body, headers=headers)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("DEMO_PORT", "3010")))
