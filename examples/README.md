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
npm install --no-save --package-lock=false @electric-sql/pglite@0.4.3
node compare_feed.mjs
```

The fixed seed produces 200 readers, 653 pages and 11,153 returned rows across readers. This checks ordering and membership. For a latency estimate, measure on representative production data with EXPLAIN (ANALYZE, BUFFERS).

## Optional comments and follow requests

Run [the API tests](test_api.py) with Python 3.11+ from this directory.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install fastapi==0.135.1 httpx==0.28.1 python-multipart==0.0.22
.venv/bin/python -m unittest -v test_api
```

[FastAPI](api.py) takes two HTTPX clients. The tests inject mock transports and use the ASGI app directly. A three-second comments delay must yield a readable post, one cancelled request and a non-cacheable response. A slow required request must yield 503. The timeout checks cover application deadlines. Socket and pool timing need a live upstream.

[FollowButton.tsx](FollowButton.tsx) fits a signed-in Next.js App Router profile. The server supplies the author ID, current state and session-bound CSRF token. Keep the profile private and key the component by author ID.

| Check | Expected result |
| --- | --- |
| Disable JavaScript and submit | The native form posts to FastAPI. A 303 reloads the profile. |
| Tap twice during a slow request | The enhanced form shows a pending state. Repeating the write still creates only one edge. |
| Lose the response after a write | A link lets the user check the profile. A retry cannot undo the follow. |
| Use another session’s token | The write fails with 403. |

## Guest cache boundary

[guest-cache.conf](guest-cache.conf) is an NGINX http-context include for a local integration test. It assumes a Next.js renderer on port 3000 and FastAPI on port 8000. The example deliberately bypasses every cookie and query string. Only narrow those exclusions after auditing personalization and routing.

The renderer must opt in with `X-Guest-Cache: complete` and `Cache-Control: public, s-maxage=60, stale-if-error=30` on complete guest HTML. Keep private, failed and partial responses out of the cache. Do not override Next.js private headers at the proxy. If the renderer cannot decide before streaming, skip the shared cache for that response.

With both upstreams running, repeat the first request and inspect `X-Cache`. Expect MISS then HIT. The last two requests must bypass the guest entry.

```sh
curl -sS -D - -o /dev/null http://localhost:8080/profiles/7
curl -sS -D - -o /dev/null -H 'Cookie: session=demo' http://localhost:8080/profiles/7
curl -sS -D - -o /dev/null -H 'RSC: 1' http://localhost:8080/profiles/7
```
