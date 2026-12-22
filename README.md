# Personalized feeds and resilient public pages

New Sky Group · Fullstack Developer assignment · Ilya Knyazev

[Four-page PDF](docs/New-Sky.pdf) · [Source and tests](examples/README.md) · [Run locally](#quick-start)

## 1. How “My Feed” works

I would build the feed on read in PostgreSQL. Each post adds one row plus one link per category, even for a million followers. Many subscriptions make reads slower.

![Two subscription paths merge into one chronological page of unique posts.](docs/diagrams/feed.svg)

### Publish once

The client uploads media to object storage using a signed URL. FastAPI verifies ownership, readiness and category IDs. One transaction saves the post (including `media_key` and status) and one link per category. Each link copies the same immutable `published_at`. After commit both audiences can read the post. A CDN serves the media.

### Store two kinds of follows

Each follow table has a composite primary key on `(user_id, author_id)` or `(user_id, category_id)`. IDs reference users or categories. Insert with `ON CONFLICT DO NOTHING`. Unfollow deletes one edge. I assume a new follow includes past posts, so the next refresh needs no backfill.

### Read one page

For each followed author or category, a `LATERAL` subquery takes the newest 21 visible posts below the cursor. Use `(published_at, post_id) < (last_time, last_id)`, omitting it on page one. `UNION` the pairs to remove duplicates, order by both fields descending and take 21 globally. Return 20 with details fetched in one batch. Row 21 signals more results. Resume after row 20.

### Where the query gets expensive

Index posts by `(author_id, published_at DESC, id DESC)`. Give links a `(post_id, category_id)` key and a `(category_id, published_at DESC, post_id DESC)` index. The merge sees at most 21 candidates per subscription, but filtering can scan more. Track p95 and rows scanned by follow count. If heavy readers dominate, precompute their recent post IDs and recheck visibility on read.

> **Review case.** Follow an author and both categories of post 42. It appears once. Drop the author and it stays. Drop both categories and it disappears. Posts with equal timestamps sort by ID.

## 2. One guest page for every screen

Over 90% of traffic comes from guests. I would cache public HTML once per URL and let the browser adapt it to the screen. Warm guest requests should make zero calls to FastAPI.

![NGINX serves anonymous HTML hits locally. Misses render once. Private and RSC requests bypass the shared HTML cache.](docs/diagrams/cache.svg)

### Define the cache boundary

Cache only anonymous GETs for public posts, videos and profiles. Key by scheme, validated host, path and content-changing query parameters, with locale in the path. Set `proxy_cache_bypass` and `proxy_no_cache` for sessions, Authorization, RSC and prefetch. Keep user data out of Next.js caches. Forward Next.js headers and the full query, including `_rsc`. Respect Vary, Set-Cookie, private and `no-store`.

### Control misses and freshness

Cache complete guest HTML for 60 s. If comments fail, cache a public post with a reload button for 5 s. Use `proxy_cache_lock` on misses. On 500/502/503/504 or network failure, `proxy_cache_use_stale` allows an expired copy until refresh, eviction or purge. Purge on edits and removal. Exclude pages requiring immediate revocation unless purge is guaranteed.

### Let the browser pick the layout

A phone can rotate after the HTML arrives. CSS media and container queries adjust columns in place. Images use `srcset` and `sizes` so the browser can select a suitable asset from the CDN. Keep the initial React tree identical to the server output. Avoid a cache key for every screen width or User-Agent.

### Start with the lightweight UI

Render a short first page with static previews. Respect reduced motion and data saving. After hydration, load optional animation code on demand. Use observed long tasks and frame drops to turn off effects on slow devices. Virtualize long lists after the first screen, keeping focus and scroll position stable. Avoid a second client fetch for data already in the HTML.

> **Review case.** Warm a profile on desktop and check for a mobile HIT with a smaller image. Visit as two users with different follow states, then as a guest. No private state or CSRF token may leak.

## 3. Limit the wait for comments

Comments reach 3 s at p95. FastAPI fetches them in parallel with the post and author. Only the latter two are required. I would test these initial limits under peak load.

![Nested time limits in milliseconds. The comments call expires first, leaving time for the post and author.](docs/diagrams/budgets.svg)

### 200 ms  /  Comments

Give HTTPX 20 ms to acquire a connection, 50 ms to connect, 40 ms to write and 150 ms per read. Wrap the whole call in `asyncio.timeout(0.2)` because read limits apply between chunks. On timeout, cancel the call and return `comments_unavailable`. Show the post with a “Load comments” button. An empty thread has a different meaning. Isolate the comments pool so it cannot exhaust connections for the post.

### 350–650 ms  /  Required data and rendering

Cap each call by the remaining parent budget. FastAPI returns 503 if required data times out at 350 ms. Next.js aborts fetch and body reads at 450 ms, leaving up to 200 ms for HTML within 650 ms. On failure before headers, return 503 with a retry link. After streaming starts, show a fallback in the failed section.

### 900 ms  /  Reverse proxy

Set `proxy_connect_timeout` to 100 ms and `proxy_read_timeout` to 900 ms. The second caps silence between reads. The app enforces the total render budget. On timeout or upstream 5xx before headers, serve an eligible stale guest copy or a short error page with a retry link.

### Avoid amplifying peak load

No automatic retries on the render path. A retry during saturation competes with healthy requests. Allow a user-initiated GET later. Disable upstream retries for this route so the proxy cannot repeat the entire request. Track p95/p99 TTFB by cache status, timeout counts per layer, missing threads, pool waits and 5xx rates. Alert if fallback usage rises even when TTFB stays flat.

> **Review case.** Inject a 3 s delay on a cold post. Expect a readable post after the 200 ms comments deadline. Within 5 s, 50 identical guest reads should need one render. Retry after expiry to recover comments.

## 4. Follow before React hydrates

On budget phones the Follow button can be visible for 5–7 seconds before it responds. I would make a follow work through the browser’s native form submission, even if React has not started.

![Both a native HTML form and a hydrated submit handler use one idempotent follow operation in FastAPI.](docs/diagrams/follow.svg)

### Separate rendering from interaction

The browser paints server HTML before it finishes downloading and executing JavaScript. React still needs to hydrate the client boundary. An `onClick`-only button has no native action. A busy main thread can also delay input. Compare paint, first tap, handler start and request start in RUM, alongside long tasks and INP on slower phones.

### Why choose a form?

An isolated client component behind a Suspense boundary can hydrate earlier, but still needs JavaScript. Disabling the button until hydration signals the delay but still makes users wait. A form works as soon as the browser can process input. The cost is a page navigation for early taps, with possible loss of scroll position.

### One operation for both paths

Serve signed-in profiles privately with `no-store`, including the current state and a CSRF token. Render a same-origin form with method POST and action `/authors/42/follow`. FastAPI authenticates the session, checks CSRF and permissions, then inserts the follow once. Return 303 to the profile for HTML. Repeating the request must never toggle the state.

### Enhance after hydration

Only then intercept submit, request JSON and show a pending state. Confirm “Following” on success. On failure, show a retry action and reconcile uncertain results with the server. Defer heavy work and split long tasks because a native form cannot unblock the main thread.

> **Review case.** Turn JavaScript off and follow an author. The profile should reload as “Following”. Repeat with slow JavaScript and two quick taps. Verify one database row and no lost first request.

## Verification

[Design checks on GitHub Actions](https://github.com/EliKiz/new-sky/actions/workflows/guest-cache.yml) run on every push and pull request. Open a run summary for the measured cache results.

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

The four exercises share one Next.js App Router interface. On macOS or Linux, install Node.js 22 with npm and either uv or Python 3.11+ with venv and pip.

```sh
git clone https://github.com/EliKiz/new-sky.git
cd new-sky
npm run dev
```

Open [http://127.0.0.1:3011](http://127.0.0.1:3011) once Next.js is ready. The first run installs dependencies. The launcher starts FastAPI on 3010 and Next.js on 3011. Stop both with **Ctrl+C**.

- **Feed** runs [the SQL function](examples/feed.sql) in PGlite. Turn off Mina Park. Post #42 stays until you also turn off both matching categories. Publish a sample post to see it appear once.
- **Cache** shows measurements from a linked NGINX run. [Repeat the test locally](demo/README.md#verify-the-real-proxy) to collect a new result.
- **Timeouts** calls FastAPI with delayed upstream fixtures. Compare a slow comments request with a slow post.
- **Profile** submits the same follow operation with React or with JavaScript disabled.

[Windows, ZIP setup and test commands](demo/README.md)

## Technical references

[PostgreSQL indexes](https://www.postgresql.org/docs/current/indexes-multicolumn.html) · [NGINX proxy cache](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) · [Next.js caching](https://nextjs.org/docs/app/guides/cdn-caching) · [HTTPX timeouts](https://www.python-httpx.org/advanced/timeouts/) · [React hydration](https://react.dev/reference/react-dom/client/hydrateRoot) · [HTTP 303](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/303)
