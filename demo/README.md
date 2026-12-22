# Local interview demo

[Design notes](../README.md) · [Source examples](../examples/README.md) · [Proxy regression](../.github/workflows/guest-cache.yml)

## Open offline

[Download the ZIP](https://github.com/EliKiz/new-sky/archive/refs/heads/master.zip) and extract it. In the extracted folder, open `demo/index.html` in a browser with JavaScript enabled. GitHub's file view shows the source code. The local page shows **Offline model** and needs no internet connection. Click **Reset** to restore the sample data.

## Use FastAPI

Open a terminal in the folder that contains `demo/`, `docs/` and `examples/`. This is `new-sky-master` if you extracted the ZIP or `new-sky` if you cloned the repository. The first run needs internet access. No API keys, Docker, database or proxy are required.

**macOS or Linux** — install uv or Python 3.11+ with venv and pip. Run the same command on each launch. It creates `demo/.venv` on the first run.

```sh
sh demo/start.command
```

**Windows PowerShell** — with Python 3.12 and the Python launcher installed, run these commands. On later launches, run only the last line.

```powershell
py -3.12 -m venv demo\.venv
.\demo\.venv\Scripts\python.exe -m pip install -r demo\requirements.txt
.\demo\.venv\Scripts\python.exe demo\server.py
```

**Check the server.** Wait for Uvicorn to start, then open [http://127.0.0.1:3000](http://127.0.0.1:3000). The header should say **Local FastAPI**. Keep the terminal open during the demo. Press **Ctrl+C** there to stop. Restarting clears the in-memory follow state.

If port 3000 is busy, close the other server if it is yours or use the [offline version](#open-offline). If installation was interrupted, rename `demo/.venv` and repeat the setup.

The server uses [the FastAPI handlers](../examples/api.py) with local HTTPX fixtures. Timeouts and form submissions pass through FastAPI. The feed and guest-cache visualization remain browser models. The delayed handler illustrates the hydration window using plain JavaScript. The [React component](../examples/FollowButton.tsx) and [PostgreSQL query](../examples/feed.sql) are separate examples.

## Two-minute walkthrough

Start with **Reset** if you have already tried the demo.

1. **My feed** — Post #42 appears once with three matches. Uncheck **Mina Park**. The post stays because two categories still match. Uncheck **Hiking** and **Photography** to remove it.
2. **Guest cache** — Keep the defaults and click **Run 50 requests**. Expect one render and 49 hits. Select **503 · Unavailable**, click **Expire copy** if enabled, then **Send one**. Expect `200 · STALE`. Change **Viewer** to **Signed in** and repeat **Send one** for `503 · BYPASS`.
3. **Timeouts** — Click **Load post** with delayed comments. The post loads with a retry button. Click **Restore service and load comments**, then choose **Post · 3 seconds** and click **Load post** again. The required post misses its deadline and returns `503`.
4. **Early follow** — Click **Follow** within five seconds. In FastAPI mode the browser submits the form and follows a 303 redirect. Click **Restart 5 s delay**, wait for **Handler attached** and click **Follow** again for an in-place update. To test without JavaScript, open [the profile route](http://127.0.0.1:3000/profiles/7) while FastAPI is running.

## Verify the real proxy

See [the latest test runs](https://github.com/EliKiz/new-sky/actions/workflows/guest-cache.yml) or run the checks from the repository root on macOS or Linux after FastAPI setup. The last two checks require NGINX on PATH. Each starts temporary loopback services and stops them after the test.

```sh
demo/.venv/bin/python -m unittest discover -s demo -p 'test_server.py' -v
demo/.venv/bin/python examples/test_guest_cache.py
demo/.venv/bin/python demo/test_proxy.py
```

The last check sends 50 reads in batches of ten through NGINX to a real FastAPI HTML origin, waits for the 5-second shell to expire, tests 500 and 503, then verifies recovery. It measures cache behavior on a fixture.
