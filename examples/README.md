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

The fixed seed produces 200 readers, 653 pages and 11,153 returned rows across readers. A separate case puts 21 posts at the same microsecond. The cursor passes the timestamp back as text because a JavaScript `Date` drops the last three fractional digits and can skip the final post. For a latency estimate, measure on representative production data with EXPLAIN (ANALYZE, BUFFERS).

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

[guest-cache.conf](guest-cache.conf) is an optional NGINX include for the `http` block. With both demo servers running, [the sample post](http://localhost:8080/posts/42) goes to the FastAPI HTML fixture on port 3010. Other paths, including the UI and the follow form, go to Next.js on port 3000. [Next.js rewrites](../next.config.mjs) forward `/authors/7/follow` to FastAPI at `/api/authors/7/follow`. The automated proxy tests use temporary listeners and a separate cache directory.

The demo uses only `session` for cookie authentication. A session or Authorization header bypasses both lookup and storage. A guest with `_ga` shares the anonymous page. NGINX strips incidental cookies before a shared render. If another cookie starts controlling access or personalization, add it to both the proxy and the API rules.

**Load comments** requests exactly `/posts/<id>?retry=1`. This gives each post one separate five-second entry. Readers can retry immediately without hitting the original shell or forcing one render per click. Extra parameters, previews and RSC requests bypass the cache.

The API opts in by post ID. A renderer checks the final HTML independently before passing on either marker. Never override a private header or cache an unfinished stream. A shell is a complete HTML document with a usable post, its author and a way to reload a missing thread.

| Guest HTML | X-Guest-Cache | Shared freshness |
| --- | --- | --- |
| Original post with a loaded thread, including an empty one | `complete` | `s-maxage=60` |
| Retry URL with a loaded thread | `complete` | `s-maxage=5` |
| Public post with unavailable comments | `shell` | `s-maxage=5` |
| Signed-in, unauthorized, incomplete or error response | No marker | `private, no-store` |

On a cold miss, `proxy_cache_lock` lets one request render the page. After expiry the first reader waits for the origin. [Background refresh](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_cache_background_update) would send that reader the old body before seeing a 401, 403, 404 or 410. FastAPI preserves these statuses and marks the response private. Concurrent readers can still receive the old public body during that refresh (`UPDATING`).

On 500, 502, 503, 504, timeout or network error, NGINX can reuse an expired guest entry. The explicit [proxy_cache_use_stale](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_cache_use_stale) conditions take priority over the origin’s stale-if-error window. There is no hard 30-second cap. A denial does not purge old entries.

**Withdrawal before expiry.** The integration test simulates a publisher placing a marker at `/var/lib/new-sky/withdrawn/posts/42` in an isolated directory. NGINX checks it before lookup and bypasses both the post and its retry URL, even during an outage. This costs a local file check per request. The demo has no distributed invalidation service. For immediate revocation, block both keys on every proxy before changing visibility and keep the block until purge completes. Exclude such pages if this ordering cannot be guaranteed.

### Repeat the regression check

The [FastAPI integration test](../demo/test_proxy.py) records actual origin renders and the proxy's response headers. [Run it locally](../demo/README.md#verify-the-real-proxy) or open a [CI summary](https://github.com/EliKiz/new-sky/actions/workflows/guest-cache.yml).

From this directory, run `python3 test_guest_cache.py` with NGINX on PATH. The test starts its own loopback origin and proxy, uses a temporary cache, and stops both. Check that it reports a pass rather than a skip.

- Send 50 reads of a cold guest shell within its freshness window. Expect 1 origin render, 1 MISS and 49 HITs.
- Warm a page and let it expire. Return 500 and 503 from the origin. The guest receives 200 STALE, while signed-in readers see the upstream status.
- Verify that incidental cookies never reach the shared renderer and that sessions bypass it.
- The FastAPI integration test also checks 50 comment retries, 50 requests after expiry, and access denials on both keys.
