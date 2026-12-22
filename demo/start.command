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
echo "Open http://127.0.0.1:${DEMO_PORT:-3000} once the server starts. Press Ctrl+C to stop."
exec .venv/bin/python -B server.py
