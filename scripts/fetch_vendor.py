#!/usr/bin/env python3
"""Download pinned browser-side dependencies for offline runtime."""

import os
import shutil
import sys
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
VENDOR = os.path.join(ROOT, "static", "vendor")
ASSETS = {
    "echarts.min.js": [
        "https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js",
        "https://unpkg.com/echarts@6.1.0/dist/echarts.min.js",
    ],
}


def download(url, path):
    request = urllib.request.Request(url, headers={"User-Agent": "sirius-temperature-dashboard-installer/2.2"})
    with urllib.request.urlopen(request, timeout=30) as response, open(path + ".tmp", "wb") as stream:
        shutil.copyfileobj(response, stream)
    if os.path.getsize(path + ".tmp") < 400000:
        raise RuntimeError("downloaded asset is unexpectedly small: {}".format(url))
    os.replace(path + ".tmp", path)


def main():
    os.makedirs(VENDOR, exist_ok=True)
    for filename, urls in ASSETS.items():
        path = os.path.join(VENDOR, filename)
        if os.path.exists(path) and os.path.getsize(path) > 400000:
            print("OK   {} already present".format(filename))
            continue
        last_error = None
        for url in urls:
            print("GET  {}".format(url))
            try:
                download(url, path)
                last_error = None
                break
            except Exception as exc:
                last_error = exc
                print("WARN {}".format(exc), file=sys.stderr)
        if last_error is not None:
            print("ERROR downloading {}: {}".format(filename, last_error), file=sys.stderr)
            print("Copy the file manually to {}".format(path), file=sys.stderr)
            return 1
        print("SAVED {}".format(path))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
