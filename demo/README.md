# Local review guide

[Four design answers](../README.md) · [Source examples](../examples/README.md) · [CI results](https://github.com/EliKiz/new-sky/actions/workflows/guest-cache.yml)

## Next.js and FastAPI

Clone the repository or [download and extract the ZIP](https://github.com/EliKiz/new-sky/archive/refs/heads/master.zip). Use Node.js 22 with npm and open a terminal in the folder containing `package.json`. The first run needs internet access. Both services bind to loopback.

### macOS and Linux

Install curl and either uv or Python 3.11+ with venv and pip. Run the following from the repository root.

```sh
npm run dev
```

The launcher installs Node dependencies on first use or when the installed Next.js version differs from the lockfile. It creates `demo/.venv` on first use and starts both services. For other dependency changes run `npm ci` before restarting. Use **Ctrl+C** to stop.

### Windows PowerShell

Use Python 3.12 and the Python launcher. In the first terminal, install the dependencies and run FastAPI. On subsequent launches, run only the last line.

```powershell
py -3.12 -m venv demo\.venv
.\demo\.venv\Scripts\python.exe -m pip install -r demo\requirements.txt
.\demo\.venv\Scripts\python.exe demo\server.py
```

In a second terminal, run `npm ci` once, then `npm run web`. Stop each process with **Ctrl+C**.

## Two-minute walkthrough

Open [127.0.0.1:3000](http://127.0.0.1:3000/) for the Next.js UI. FastAPI serves the [health check](http://127.0.0.1:3010/) and [sample post](http://127.0.0.1:3010/posts/42) on 3010. The launcher starts these two processes. NGINX runs separately in the proxy tests.

1. [My feed](http://127.0.0.1:3000/) — Turn off Mina Park. Post #42 still matches two categories. Turn off Hiking and Photography to empty the feed. Reset, then use New post to publish a photo with two categories. The SQL query returns it once.
2. [Guest cache](http://127.0.0.1:3000/cache) — Inspect the recorded NGINX results. View run links to the original test log. The displayed hit rate belongs to that fixture.
3. [Request timeouts](http://127.0.0.1:3000/timeouts) — Click Load post. FastAPI cancels the comments call after 200 ms. Restore service and retry, then delay the post to see the 350 ms deadline. The UI shows the status in the `/probe` JSON, including 503. The browser allows five seconds for the probe. The proposed 450 ms fetch and 650 ms render deadlines apply to the production design.
4. [Author profile](http://127.0.0.1:3000/profiles/7) — Click Follow and reload. Reset, disable JavaScript and reload again. The native form sends a POST and receives a 303 redirect. React requests JSON after hydration.

The feed preview and profile are independent exercises. Published photos are temporary PGlite rows and the profile uses a single in-memory FastAPI reader. Restarting clears both. All four cover images are bundled locally.

## Verify the real proxy

See [the latest test runs](https://github.com/EliKiz/new-sky/actions/workflows/guest-cache.yml) or run the checks from the repository root on macOS or Linux after FastAPI setup. The last two checks require NGINX on PATH. Each starts temporary loopback services and stops them after the test.

```sh
demo/.venv/bin/python -m unittest discover -s demo -p 'test_server.py' -v
demo/.venv/bin/python examples/test_guest_cache.py
demo/.venv/bin/python demo/test_proxy.py
```

The last check sends three bursts of 50 requests with ten concurrent clients through NGINX to a real FastAPI HTML origin. It counts renders independently for a cold page, **Load comments**, and an expired page. Each client sends a different analytics cookie. The test also covers sessions, access denials, 500 and 503 fallback, and recovery.

## Run the automated checks

For native PostgreSQL, run the [SQL checks](../examples/README.md#feed-correctness) against a disposable database. To repeat the browser checks on macOS or Linux, stop the two dev servers first. Playwright starts the production build and API on ports 3000 and 3010 and stops them after testing.

```sh
npm ci
npm run test:feed
npm run build
npx playwright install --only-shell chromium
npm run test:browser
```

The CI browser run also installs the Chromium system dependencies on Ubuntu.
