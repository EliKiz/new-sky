# Local review guide

[Four design answers](../README.md) · [Source examples](../examples/README.md) · [CI results](https://github.com/EliKiz/new-sky/actions/workflows/guest-cache.yml)

## Next.js and FastAPI

Use Node.js 22 and npm. Open two terminals in the repository root, which contains `package.json`. The first setup needs internet access. All running services bind to the loopback interface.

### Terminal 1 · API

On macOS or Linux, install uv or Python 3.11+ with venv and pip. The launcher creates `demo/.venv` on first use.

```sh
DEMO_PORT=3010 sh demo/start.command
```

On Windows PowerShell with Python 3.12, run the following. On subsequent launches run only the last two lines.

```powershell
py -3.12 -m venv demo\.venv
.\demo\.venv\Scripts\python.exe -m pip install -r demo\requirements.txt
$env:DEMO_PORT = "3010"
.\demo\.venv\Scripts\python.exe demo\server.py
```

### Terminal 2 · Web

Wait for Uvicorn to start. On the first run or when the lockfile changes, run `npm ci`. Start Next.js with `npm run dev`.

```sh
npm ci
npm run dev
```

Open [127.0.0.1:3011](http://127.0.0.1:3011/). Press **Ctrl+C** in both terminals to stop. Port 3000 can stay occupied. If the profile fails, check that FastAPI is running on port 3010 and open the Next.js URL using the same host.

| Page | What to try | What runs |
| --- | --- | --- |
| [My feed](http://127.0.0.1:3011/) | Uncheck Mina Park, then both categories. Apply after each change. Post #42 stays once, then disappears. | The Next.js server executes [feed.sql](../examples/feed.sql) in PGlite. Each request sets sample subscriptions in a transaction. |
| [Profile](http://127.0.0.1:3011/profiles/7) | Click Follow, reload and reset. Disable JavaScript, reload and repeat. Inspect the POST in the network panel. | [FollowButton](../examples/FollowButton.tsx) submits to FastAPI through a same-origin rewrite. Expect 200 JSON with React and a 303 redirect without JavaScript. |
| [Timeouts](http://127.0.0.1:3010/) | Choose Timeouts, then Load post. Change the delay from comments to the post. | FastAPI enforces deadlines against local HTTPX fixtures. The status changes from 200 to 503. |

The feed filter preview and the profile exercise are independent. The profile uses one disposable reader with in-memory follows. There is no external login or persistent database.

## Verify the real proxy

See [the latest test runs](https://github.com/EliKiz/new-sky/actions/workflows/guest-cache.yml) or run the checks from the repository root on macOS or Linux after FastAPI setup. The last two checks require NGINX on PATH. Each starts temporary loopback services and stops them after the test.

```sh
demo/.venv/bin/python -m unittest discover -s demo -p 'test_server.py' -v
demo/.venv/bin/python examples/test_guest_cache.py
demo/.venv/bin/python demo/test_proxy.py
```

The last check sends 50 reads in batches of ten through NGINX to a real FastAPI HTML origin, waits for the 5-second shell to expire, tests 500 and 503, then verifies recovery. It measures cache behavior on a fixture.

## Run the automated checks

For native PostgreSQL, run the [SQL checks](../examples/README.md#feed-correctness) against a disposable database. To repeat the browser checks on macOS or Linux, stop the two dev servers first. Playwright starts the production build and API on ports 3011 and 3010 and stops them after testing.

```sh
npm ci
npm run test:feed
npm run build
npx playwright install --only-shell chromium
npm run test:browser
```

The CI browser run also installs the Chromium system dependencies on Ubuntu.

## Open offline

[Download the ZIP](https://github.com/EliKiz/new-sky/archive/refs/heads/master.zip) and extract it. In the extracted folder, open `demo/index.html` in a browser with JavaScript enabled. GitHub's file view shows the source code. The local page shows **Offline model** and needs no internet connection. Click **Reset** to restore the sample data.

The standalone HTML keeps the design decisions explorable without Node.js or Python. Its feed and proxy are JavaScript models. The [FastAPI version](http://127.0.0.1:3010/) of this page connects timeouts and form submissions to the server. For SQL and React, use the Next.js pages above. For cache measurements, use the real proxy test.

## Two-minute walkthrough

Start with **Reset** if you have already tried the demo.

1. **My feed** — Post #42 appears once with three matches. Uncheck **Mina Park**. The post stays because two categories still match. Uncheck **Hiking** and **Photography** to remove it.
2. **Guest cache** — Keep the defaults and click **Simulate 50 requests**. The model predicts one render and 49 hits. Select **503 · Unavailable**, click **Expire copy** if enabled, then **Send one**. Expect `200 · STALE`. Change **Viewer** to **Signed in** and repeat **Send one** for `503 · BYPASS`.
3. **Timeouts** — Click **Load post** with delayed comments. The post loads with a retry button. Click **Restore service and load comments**, then choose **Post · 3 seconds** and click **Load post** again. The required post misses its deadline and returns `503`.
4. **Early follow** — Click **Follow** within five seconds. In FastAPI mode the browser submits the form and follows a 303 redirect. Click **Restart 5 s delay**, wait for **Handler attached** and click **Follow** again for an in-place update. To test without JavaScript, open [the profile route](http://127.0.0.1:3010/profiles/7) while FastAPI is running.
