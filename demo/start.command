#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
    if command -v uv >/dev/null 2>&1; then
        uv venv --python 3.12 .venv
        uv pip install --python .venv/bin/python -r requirements.txt
    else
        python3 -c 'import sys; assert sys.version_info >= (3, 11), "Use Python 3.11 or newer"'
        python3 -m venv .venv
        .venv/bin/python -m pip install -r requirements.txt
    fi
fi
if [ "${1:-}" = "--api" ]; then
    exec .venv/bin/python -B server.py
fi

cd ..
if [ ! -x node_modules/.bin/next ] || ! node -e '
    const installed = require("./node_modules/next/package.json").version
    const locked = require("./package-lock.json").packages["node_modules/next"].version
    process.exit(installed === locked ? 0 : 1)
'; then
    npm ci
fi
demo/.venv/bin/python -B demo/server.py &
api=$!
trap 'kill "$api" 2>/dev/null || true; wait "$api" 2>/dev/null || true' EXIT
trap 'exit 0' INT TERM
for attempt in $(seq 1 60); do
    kill -0 "$api" 2>/dev/null || { echo "Cannot start FastAPI. Check port 3010."; exit 1; }
    if curl -fs --max-time 1 http://127.0.0.1:3010/ | grep -q '"status":"ok"'; then
        echo "Open http://127.0.0.1:3011 after Next.js is ready. Press Ctrl+C to stop."
        npm run web
        exit 0
    fi
    sleep 0.5
done
echo "FastAPI did not start within 30 seconds."
exit 1
