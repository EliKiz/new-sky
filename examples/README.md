# Review examples

[Back to the design](../README.md) · [PDF](../docs/New-Sky.pdf)

These small examples exercise the decisions in the written answer. Each can be reviewed independently. The API uses test doubles for storage and upstream services. There is no production deployment or login flow.

## Feed correctness

Run from this directory against a disposable PostgreSQL database. Both scripts share a session and create only temporary objects.

```sh
psql -X -v ON_ERROR_STOP=1 -d postgres -f feed.sql -f check_feed.sql
```

[The query](feed.sql) uses the same timestamp on both paths, enforced by a composite foreign key. Each source contributes at most 21 visible candidates. A post ranked 22nd in one source already has 21 distinct posts ahead of it in that source alone. Removing duplicates across sources cannot put it in the top 21.

[The fixtures](check_feed.sql) cover three matches for one post, equal timestamps, a new insert between reads, repeated follows, unfollows, hidden posts and isolation between readers. A cursor keeps its original timestamp precision. Changing subscriptions starts a fresh feed.

For a larger check with Node.js 22 and no database server, [compare the SQL results](compare_feed.mjs) with an independent full scan using in-memory PostgreSQL via PGlite.

```sh
cd ..
npm ci
npm run test:feed
```

The fixed seed produces 200 readers, 653 pages and 11,153 returned rows across readers. This checks ordering and membership. For a latency estimate, measure on representative production data with EXPLAIN (ANALYZE, BUFFERS).

## Optional comments and follow requests

Run [the API tests](test_api.py) with Python 3.11+ from this directory.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install fastapi==0.135.1 httpx==0.28.1 python-multipart==0.0.22
.venv/bin/python -m unittest -v test_api
```

[FastAPI](api.py) takes two HTTPX clients. The tests inject mock transports and use the ASGI app directly. A three-second comments delay must yield a readable post, one cancelled request and a 5-second guest shell for an explicitly public post. A private response stays uncached. A slow required request must yield 503. The timeout checks cover application deadlines. Socket and pool timing need a live upstream.

The [Next.js App Router profile](../app/profiles/7/page.tsx) renders [FollowButton.tsx](FollowButton.tsx). [Chromium tests](../demo/review.spec.ts) exercise both submission paths. The server supplies the author ID, current state and session-bound CSRF token. Keep the profile private and key the component by author ID.

| Check | Expected result |
| --- | --- |
| Disable JavaScript and submit | The native form posts to FastAPI. A 303 reloads the profile. |
| Tap twice during a slow request | The enhanced form shows a pending state. Repeating the write still creates only one edge. |
| Lose the response after a write | A link lets the user check the profile. A retry cannot undo the follow. |
| Use another session’s token | The write fails with 403. |

## Guest cache boundary

[guest-cache.conf](guest-cache.conf) is an NGINX http-context include for a local integration test. It assumes a Next.js renderer on port 3000 and FastAPI on port 8000. The example deliberately bypasses every cookie and query string. Only narrow those exclusions after auditing personalization and routing.

The API opts in by post ID. A renderer checks the final HTML independently before passing on either marker. Never override a private header or cache an unfinished stream. A shell is a complete HTML document with a usable post, its author and a way to reload a missing thread.

| Guest HTML | X-Guest-Cache | Shared freshness |
| --- | --- | --- |
| Post with a loaded thread, including an empty one | `complete` | `s-maxage=60` |
| Public post with unavailable comments | `shell` | `s-maxage=5` |
| Signed-in, unauthorized, incomplete or error response | No marker | `private, no-store` |

A fresh full response wins until expiry. A valid shell may then replace it for 5 seconds. On an upstream 500, 502, 503, 504, timeout or network error, NGINX can reuse an expired guest entry. The explicit [proxy_cache_use_stale](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_cache_use_stale) conditions take priority over the origin’s stale-if-error window. There is no hard 30-second cap at this proxy. Restrict this to revocable public content with reliable purge, or content safe to serve until refresh or eviction. A cold error, a private request or a 404 must never receive a stale guest fallback.

### Repeat the regression check

The [FastAPI integration test](../demo/test_proxy.py) records actual origin renders and the proxy's response headers. [Run it locally](../demo/README.md#verify-the-real-proxy) or open a [CI summary](https://github.com/EliKiz/new-sky/actions/workflows/guest-cache.yml).

From this directory, run `python3 test_guest_cache.py` with NGINX on PATH. The test starts its own loopback origin and proxy, uses a temporary cache, and stops both. Check that it reports a pass rather than a skip.

- Send 50 reads of a cold guest shell within its freshness window. Expect 1 origin render, 1 MISS and 49 HITs.
- Warm a page and let it expire. Return 500 and 503 from the origin. The guest receives 200 STALE, while signed-in readers see the upstream status.
- Verify that private data cannot change the cached guest body and a 404 remains a 404.
