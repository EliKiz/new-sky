# Local interview demo

[Design notes](../README.md) · [Source examples](../examples/README.md) · [Proxy regression](../.github/workflows/guest-cache.yml)

## Open offline

Double-click [index.html](index.html) in a local copy of the repository. The file includes its styles, artwork and scripts. It needs no internet connection and sends no requests. All four scenarios run in memory. Reset restores the original fixtures.

## Use FastAPI

From the repository root on macOS or Linux, run the following command. The first launch needs uv or Python 3.11+ and downloads dependencies into an isolated environment.

```sh
sh demo/start.command
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). Stop the server with Ctrl+C. This is a single-user loopback demo with disposable data.

The server uses [the FastAPI handlers](../examples/api.py) with local HTTPX fixtures. Timeouts and form submissions pass through FastAPI. The feed and guest-cache visualization remain browser models. The delayed handler illustrates the hydration window using plain JavaScript. The [React component](../examples/FollowButton.tsx) and [PostgreSQL query](../examples/feed.sql) are separate examples.

## Two-minute walkthrough

1. **My feed.** Post 42 matches Mina Park and two categories. Uncheck Mina. The post stays. Uncheck Hiking and Photography. The post disappears. Use New post to test another combination.
2. **Guest cache.** Keep the delayed comments preset and run 50 requests. Expect one render and 49 hits. Pick 503, expire the copy if still fresh, and send one request. Expect 200 STALE. Switch to Signed in and repeat for 503 BYPASS. Clear the cache to test a cold error.
3. **Timeouts.** Choose delayed comments to keep reading the post. Restore the service, then delay the required post to see 503. The elapsed time includes local processing.
4. **Early follow.** Click Follow before the five-second delay ends. In FastAPI mode the native form posts and follows a 303 redirect. Restart, wait for the handler, then click again for an in-place update. With JavaScript disabled, use [the profile route](http://127.0.0.1:3000/profiles/7).

## Verify the real proxy

Run after the environment is installed. The last two checks require NGINX on PATH. Each starts temporary loopback services and stops them after the test.

```sh
demo/.venv/bin/python -m unittest discover -s demo -p 'test_server.py' -v
demo/.venv/bin/python examples/test_guest_cache.py
demo/.venv/bin/python demo/test_proxy.py
```

The last check sends 50 concurrent reads in batches of ten through NGINX to a real FastAPI HTML origin, waits for the 5-second shell to expire, tests 500 and 503, then verifies recovery. It measures cache behavior on a fixture, not production capacity.
