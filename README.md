# Personalized feeds and resilient public pages

New Sky Group · Fullstack Developer assignment · Ilya Knyazev

[Four-page PDF](docs/New-Sky.pdf) · [Source and tests](examples/README.md) · [Run locally](#quick-start)

## 1. How “My Feed” works

I would build the feed on read with Python, FastAPI and PostgreSQL. Writes scale with category count. The Next.js demo runs the same query in PGlite.

![Proposed FastAPI endpoints and the Next.js demo use the same database operations to publish and read posts.](docs/diagrams/feed.svg)

### Publish once

In production, the client uploads media to object storage with a signed URL. FastAPI checks ownership, readiness and category IDs. A transaction saves the post, its `media_key` and status, and one link per category with the same immutable `published_at`. After commit both audiences can read it. A CDN serves the media. No write depends on the number of followers.

### Store two kinds of follows

Each follow table has a composite primary key on `(user_id, author_id)` or `(user_id, category_id)`. IDs reference users or categories. Insert with `ON CONFLICT DO NOTHING`. Unfollow deletes one edge. I assume a new follow includes past posts, so the next refresh needs no backfill.

### Read one page

For each followed author or category, a `LATERAL` subquery takes the newest 21 visible posts below the cursor. Use `(published_at, post_id) < (last_time, last_id)`, omitting it on page one. `UNION` the pairs to remove duplicates, order by both fields descending and take 21 globally. Return 20 with details fetched in one batch. Row 21 signals more results. Resume after row 20.

### Where the query gets expensive

Index posts by `(author_id, published_at DESC, id DESC)`. Give links a `(post_id, category_id)` key and a `(category_id, published_at DESC, post_id DESC)` index. The merge sees at most 21 candidates per subscription, but filtering can scan more. Track p95 and rows scanned by follow count. If heavy readers dominate, precompute their recent post IDs and recheck visibility on read.

> **Review case.** Post 42 matches author 7 and two categories. Turn off the author and the post stays. Turn off both categories and it disappears. Reset, publish to both categories and verify the new post appears once.

## 2. One guest page for every screen

Over 90% of traffic comes from guests. I would cache public HTML once per URL and let the browser adapt it to the screen. Warm guest requests should make zero calls to FastAPI.

![Proposed guest HTML cache and the separate NGINX test using the FastAPI HTML fixture for post 42.](docs/diagrams/cache.svg)

### Define the cache boundary

Cache only public guest GETs. Key by scheme, validated host, path, locale and relevant query parameters. Set `proxy_cache_bypass` and `proxy_no_cache` for sessions, Authorization, RSC and prefetch. Forward Next.js headers and the full query, including `_rsc`. Honor Vary, Set-Cookie, private and `no-store`. Keep personal data out of shared Next.js caches.

### Control misses and freshness

Cache full pages for 60 s. Cache a post missing comments for 5 s and give `?retry=1` its own 5 s key. Use `proxy_cache_lock` on cold misses. During refresh, network errors or 500/502/503/504, `proxy_cache_use_stale` may reuse public HTML. Block both keys before withdrawal. Purge on edits and removal. Exclude revocable pages if invalidation is unreliable.

### Let the browser pick the layout

A phone can rotate after the HTML arrives. CSS media and container queries adjust columns in place. Images use `srcset` and `sizes` so the browser can select a suitable asset from the CDN. Keep the initial React tree identical to the server output. Avoid a cache key for every screen width or User-Agent.

### Start with the lightweight UI

Render static previews first. Respect reduced motion and data saving. Load animations on demand after hydration. Disable effects on long tasks or frame drops. Virtualize long lists while preserving focus and scroll position. Reuse the server data during hydration.

> **Review case.** The Cache page shows recorded NGINX results. In the proxy test, 50 guest requests to /posts/42 need one render. A session bypasses the cache. After withdrawal both keys bypass it even on a 503.

## 3. Limit the wait for comments

At p95, comments take 3 s. FastAPI loads them in parallel with the post and author. The demo enforces both FastAPI limits. The Next.js deadlines are proposed for production.

![The demo enforces 200 and 350 ms. Next.js fetch and render budgets are proposals. NGINX limits the gap between reads.](docs/diagrams/budgets.svg)

### 200 ms  /  Comments

Give HTTPX 20 ms for the pool, 50 ms to connect, 40 ms to write and 150 ms per read. Wrap the call in `asyncio.timeout(0.2)` because read limits apply between chunks. On timeout, cancel and return `comments_unavailable`. Show the post with a “Load comments” link. An empty thread is valid. Use separate pools for comments and required data.

### 350–650 ms  /  Required data and rendering

FastAPI returns 503 when required data exceeds 350 ms. For production I would cap Next.js fetch and body reads at 450 ms and enforce a separate 650 ms deadline for the whole render. Each call gets at most the remaining budget. Before headers, return 503 with a retry link. After streaming starts, show a fallback in the failed section.

### 900 ms  /  Reverse proxy

Set `proxy_connect_timeout` to 100 ms and `proxy_read_timeout` to 900 ms. The latter caps silence between reads. I would enforce the total deadline in the application. On timeout or 500/502/503/504 before headers, serve an eligible stale guest copy or a short error page with a retry link.

### Avoid amplifying peak load

No automatic retries on the render path. A retry during saturation competes with healthy requests. Allow a user-initiated GET later. Disable upstream retries for this route so the proxy cannot repeat the entire request. Track p95/p99 TTFB by cache status, timeout counts per layer, missing threads, pool waits and 5xx rates. Alert if fallback usage rises even when TTFB stays flat.

> **Review case.** On the Timeouts page, delay comments to see the post without its thread. Restore service, then delay the post. The /probe response reports the inner 503 in JSON. The timer includes the browser round trip.

## 4. Follow before React hydrates

On budget phones, React can take 5–7 seconds to handle the first tap. A native form lets the browser submit a follow as soon as it can process input.

![Before and after hydration, the browser posts to /authors/7/follow. Next.js forwards the request to FastAPI.](docs/diagrams/follow.svg)

### Separate rendering from interaction

The browser paints server HTML before it finishes downloading and executing JavaScript. React still needs to hydrate the client boundary. An `onClick`-only button has no native action. A busy main thread can also delay input. Compare paint, first tap, handler start and request start in RUM, alongside long tasks and INP on slower phones.

### Why choose a form?

An isolated client component behind a Suspense boundary can hydrate earlier, but still needs JavaScript. Disabling the button until hydration signals the delay but still makes users wait. A form works as soon as the browser can process input. The cost is a page navigation for early taps, with possible loss of scroll position.

### One operation for both paths

Serve the signed-in profile privately with `no-store`, the current state and a CSRF token. Both paths POST to `/authors/7/follow`. Next.js forwards the request to `/api/authors/7/follow`. FastAPI checks the session, CSRF token and permissions. It inserts the follow once and returns 303 to `/profiles/7` for HTML. The demo stores the follow in memory. In PostgreSQL use `ON CONFLICT DO NOTHING`.

### Enhance after hydration

After hydration, intercept submit, request JSON and show a pending state. Confirm “Following” on success. On failure, show a retry action and reconcile uncertain results with the server. Defer heavy work and split long tasks because a native form cannot unblock the main thread.

> **Review case.** Open profile 7, disable JavaScript and reload. Follow Mina Park and check the 303 redirect. Reset the follow, enable JavaScript and reload. Two quick taps should leave a single follow without a page reload.

## Verification

[Design checks on GitHub Actions](https://github.com/EliKiz/new-sky/actions/workflows/guest-cache.yml) run on every push and pull request. CI starts a clean checkout with `npm run dev`, checks the feed and favicon, then verifies the actual Next.js and FastAPI ports through NGINX. A separate job tests the production build in Chromium.

| Question | What the tests exercise |
| --- | --- |
| Feed | [PostgreSQL fixtures](examples/check_feed.sql) check ties, duplicates, hidden posts, unfollows and inserts between pages. A [second check](examples/compare_feed.mjs) compares every result with a full scan for 200 readers. |
| Guest cache | [The proxy test](demo/test_proxy.py) sends three bursts of 50 HTTP requests through [NGINX](examples/guest-cache.conf) to a FastAPI HTML origin and counts renders for each burst. |
| Timeouts | [FastAPI tests](examples/test_api.py) inject delays into the upstream calls and verify cancellation, partial responses and required-data failures. |
| Follow | [Chromium tests](demo/review.spec.ts) open a Next.js profile with JavaScript disabled and enabled. They check the 303 redirect, pending state, failed request, retry and persisted follow. |

### Measured guest cache behavior

In [this recorded run](https://github.com/EliKiz/new-sky/actions/runs/50975772406/job/157371776414), each burst used ten concurrent clients and 50 different analytics cookies. The cold request hit a three-second comments delay and returned a readable post with a retry link.

| 50 guest requests | FastAPI renders | NGINX results |
| --- | ---: | --- |
| Cold post | 1 | 1 MISS, 49 HIT |
| Load comments | 1 | 1 MISS, 49 HIT on a separate five-second key |
| Expired post, origin healthy again | 1 | 1 EXPIRED, 49 UPDATING while the first request refreshed the page |

The 98% hit rate describes the cold burst. Concurrent readers during refresh can receive the previous public copy. The first reader waits for the origin so an access denial can reach that reader.

| Origin | Guest | Signed in |
| --- | --- | --- |
| 500 | 200 STALE | 500 BYPASS |
| 503 | 200 STALE | 503 BYPASS |
| 401, 403, 404 or 410 on refresh | Original status, no cached body | — |

For immediate withdrawal the test marks the path on the proxy before changing visibility. This bypasses both entries, even on a subsequent 503. See the [cache rules and invalidation limits](examples/README.md#guest-cache-boundary). The test measures HTML reuse with FastAPI as the origin. It does not measure Next.js throughput.

## Quick start

Use Node.js 22 with npm, curl, and either uv or Python 3.11+ with venv and pip on macOS or Linux. Keep ports 3000 and 3010 free. The four exercises run without a separate PostgreSQL or NGINX installation.

```sh
git clone https://github.com/EliKiz/new-sky.git
cd new-sky
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) once Next.js is ready. The first run installs dependencies. The launcher starts FastAPI on 3010 and Next.js on 3000. Stop both with **Ctrl+C**.

- **Feed** at `/` runs [the SQL function](examples/feed.sql) in PGlite. A [Next.js Server Action](app/actions.ts) publishes a sample post. `POST /posts` and `GET /feed` in the design are proposed FastAPI endpoints. The demo needs neither endpoint.
- **Cache** shows measurements from a linked NGINX run. [Repeat the test locally](demo/README.md#verify-the-real-proxy) to collect a new result.
- **Timeouts** at `/timeouts` calls FastAPI through `/probe`. Compare a slow comments request (200 ms limit) with a slow post (350 ms limit).
- **Profile** at `/profiles/7` submits the same follow operation with React or with JavaScript disabled.

[Windows, ZIP setup and test commands](demo/README.md)

## Technical references

[PostgreSQL indexes](https://www.postgresql.org/docs/current/indexes-multicolumn.html) · [NGINX proxy cache](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) · [Next.js caching](https://nextjs.org/docs/app/guides/cdn-caching) · [HTTPX timeouts](https://www.python-httpx.org/advanced/timeouts/) · [React hydration](https://react.dev/reference/react-dom/client/hydrateRoot) · [HTTP 303](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/303)
