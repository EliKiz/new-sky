"""Small FastAPI slice. The caller owns the HTTP clients and injects test state."""
import asyncio
import secrets
from dataclasses import dataclass

import httpx
from fastapi import FastAPI, Form, Request
from fastapi.responses import JSONResponse, RedirectResponse

THREAD_TIMEOUT = httpx.Timeout(pool=0.020, connect=0.050, write=0.040, read=0.150)
PRIVATE = {"Cache-Control": "private, no-store"}


@dataclass(frozen=True)
class Session:
    user_id: int
    csrf: str
    allowed_authors: frozenset[int]


async def load_comments(client: httpx.AsyncClient, post_id: int):
    try:
        async with asyncio.timeout(0.200):
            response = await client.get(f"/posts/{post_id}/comments", timeout=THREAD_TIMEOUT)
            response.raise_for_status()
            rows = response.json()
            return rows if isinstance(rows, list) else None
    except (TimeoutError, httpx.HTTPError, ValueError):
        return None  # [] means a healthy, empty thread.


def create_app(
    content: httpx.AsyncClient,
    threads: httpx.AsyncClient,
    sessions: dict[str, Session],
    follows: set[tuple[int, int]],
) -> FastAPI:
    app = FastAPI()

    @app.get("/posts/{post_id}")
    async def read_post(post_id: int):
        # Separate pools isolate the required data from a saturated comments service.
        try:
            async with asyncio.timeout(0.350):
                async with asyncio.TaskGroup() as group:
                    comments = group.create_task(load_comments(threads, post_id))
                    core = group.create_task(content.get(f"/posts/{post_id}?include=author"))
        except TimeoutError:
            return JSONResponse({"detail": "Try again"}, 503, headers=PRIVATE)
        except ExceptionGroup as errors:
            _, unexpected = errors.split(httpx.RequestError)
            if unexpected is not None:
                raise unexpected
            return JSONResponse({"detail": "Content unavailable"}, 503, headers=PRIVATE)

        response = core.result()
        if response.status_code == 404:
            return JSONResponse({"detail": "Not found"}, 404, headers=PRIVATE)
        try:
            response.raise_for_status()
            post = response.json()
            if not isinstance(post, dict) or not post.get("author"):
                raise ValueError("Post or author missing")
        except (ValueError, httpx.HTTPStatusError):
            return JSONResponse({"detail": "Content unavailable"}, 503, headers=PRIVATE)

        rows = comments.result()
        return JSONResponse(
            {"post": post, "comments": rows, "comments_unavailable": rows is None},
            headers=PRIVATE if rows is None else {},
        )

    @app.post("/authors/{author_id}/follow")
    async def follow(author_id: int, request: Request, csrf: str = Form()):
        session = sessions.get(request.cookies.get("session", ""))
        if not session:
            return JSONResponse({"detail": "Sign in"}, 401, headers=PRIVATE)
        if author_id not in session.allowed_authors or not secrets.compare_digest(
            csrf.encode(), session.csrf.encode()
        ):
            return JSONResponse({"detail": "Forbidden"}, 403, headers=PRIVATE)

        # Test double for INSERT ... ON CONFLICT DO NOTHING on author_follows.
        follows.add((session.user_id, author_id))
        if request.headers.get("accept") == "application/json":
            return JSONResponse({"following": True}, headers=PRIVATE)
        return RedirectResponse(f"/profiles/{author_id}", 303, headers=PRIVATE)

    return app
