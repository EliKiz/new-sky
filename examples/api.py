"""Small FastAPI slice. The caller owns the HTTP clients and injects test state."""
import asyncio
import re
import secrets
from dataclasses import dataclass

import httpx
from fastapi import FastAPI, Form, Request
from fastapi.responses import JSONResponse, RedirectResponse

THREAD_TIMEOUT = httpx.Timeout(pool=0.020, connect=0.050, write=0.040, read=0.150)
PRIVATE = {"Cache-Control": "private, no-store"}
GUEST_REQUEST_EXCLUSIONS = {
    "authorization", "rsc", "next-router-prefetch", "next-router-segment-prefetch",
    "next-router-state-tree", "next-url", "purpose", "sec-purpose",
}
SESSION_COOKIE = re.compile(r"(?:^|;)\s*session\s*=", re.IGNORECASE)


def guest_request(request: Request) -> bool:
    return (
        request.method == "GET"
        and request.scope["query_string"] in (b"", b"retry=1")
        and not GUEST_REQUEST_EXCLUSIONS.intersection(request.headers)
        and not any(SESSION_COOKIE.search(value) for value in request.headers.getlist("cookie"))
    )


@dataclass(frozen=True)
class Session:
    user_id: int
    csrf: str
    allowed_authors: frozenset[int]


def shareable(response: httpx.Response) -> bool:
    """A public post ID cannot override a private upstream response."""
    directives = {
        item.split("=", 1)[0].strip().lower()
        for item in response.headers.get("cache-control", "").split(",")
    }
    return (
        not directives.intersection({"private", "no-store", "no-cache"})
        and "set-cookie" not in response.headers
        and "cookie" not in response.request.headers
        and not GUEST_REQUEST_EXCLUSIONS.intersection(response.request.headers)
        and not response.headers.get("vary")
    )


async def load_comments(client: httpx.AsyncClient, post_id: int):
    public = True
    try:
        async with asyncio.timeout(0.200):
            response = await client.get(f"/posts/{post_id}/comments", timeout=THREAD_TIMEOUT)
            public = shareable(response)
            response.raise_for_status()
            rows = response.json()
            return (rows if isinstance(rows, list) else None), public
    except (TimeoutError, httpx.HTTPError, ValueError):
        # No comment data is included in the shell. [] means a healthy empty thread.
        return None, public


def create_app(
    content: httpx.AsyncClient,
    threads: httpx.AsyncClient,
    sessions: dict[str, Session],
    follows: set[tuple[int, int]],
    *,
    public_post_ids: frozenset[int] = frozenset(),
) -> FastAPI:
    app = FastAPI()

    @app.get("/posts/{post_id}")
    async def read_post(post_id: int, request: Request):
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
        # A denial or removal must never become a 503 eligible for stale fallback.
        if 400 <= response.status_code < 500:
            return JSONResponse({"detail": "Post unavailable"}, response.status_code, headers=PRIVATE)
        try:
            response.raise_for_status()
            post = response.json()
            if not isinstance(post, dict) or not post.get("author"):
                raise ValueError("Post or author missing")
        except (ValueError, httpx.HTTPStatusError):
            return JSONResponse({"detail": "Content unavailable"}, 503, headers=PRIVATE)

        rows, public_thread = comments.result()
        headers = PRIVATE
        if (
            post_id in public_post_ids and post.get("id") == post_id
            and guest_request(request)
            and shareable(response) and public_thread
        ):
            # The renderer must independently verify that the final HTML is public.
            shell = rows is None
            headers = {
                "X-Guest-Cache": "shell" if shell else "complete",
                "Cache-Control": "public, max-age=0, " + (
                    "s-maxage=5, stale-if-error=0" if shell or request.query_params
                    else "s-maxage=60, stale-if-error=30"
                ),
            }
        return JSONResponse(
            {"post": post, "comments": rows, "comments_unavailable": rows is None},
            headers=headers,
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
