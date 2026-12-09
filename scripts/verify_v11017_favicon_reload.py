#!/usr/bin/env python3
"""Exercise the packaged inline favicon over local HTTP in Chromium.

This deliberately isolates the rendered <head> from EPICS, Gunicorn, ECharts
and WebSocket. It is not a server-concurrency or FAC6 acceptance test.
Run: PYTHONPATH=. python scripts/verify_v11017_favicon_reload.py
Requires optional Playwright and Chromium.
"""
import base64
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import re
import threading

from jinja2 import Environment, FileSystemLoader
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SVG = (ROOT / 'static/img/siriustemp-favicon.svg').read_bytes()
URI = 'data:image/svg+xml;base64,' + base64.b64encode(SVG).decode('ascii')
HTML = Environment(loader=FileSystemLoader(ROOT / 'templates')).get_template('index.html').render(
    title='SiriusTemp', version=(ROOT / 'VERSION').read_text().strip(),
    url_for=lambda endpoint, filename: '/static/' + filename,
)
# Keep the actual metadata and icon; remove unrelated scripts and styles.
HEAD = HTML.split('</head>', 1)[0]
HEAD = re.sub(r'<script\b[^>]*>.*?</script>', '', HEAD, flags=re.S)
HEAD = re.sub(r'<link\b[^>]*rel="stylesheet"[^>]*>', '', HEAD)
BODY = (HEAD + '</head><body>SiriusTemp favicon regression</body></html>').encode()
requests = Counter()
lock = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        with lock:
            requests[self.path] += 1
        if self.path == '/':
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(BODY)))
            self.end_headers()
            self.wfile.write(BODY)
        else:
            self.send_error(404)

    def log_message(self, *_):
        pass


def client(url, count):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox'])
        page = browser.new_page()
        cdp = page.context.new_cdp_session(page)
        cdp.send('Network.enable')
        cdp.send('Network.setCacheDisabled', {'cacheDisabled': True})
        assert page.goto(url).status == 200
        for _ in range(count):
            assert page.reload(wait_until='load').status == 200
            assert page.locator('link[rel="icon"]').count() == 1
            assert page.locator('link[rel="icon"]').get_attribute('href') == URI
        # Confirm the embedded image itself is decodable by the browser.
        assert page.evaluate('''async uri => {const i = new Image(); i.src = uri; await i.decode(); return i.naturalWidth > 0;}''', URI)
        browser.close()


def main():
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as http:
        server = threading.Thread(target=http.serve_forever, daemon=True)
        server.start()
        try:
            url = f'http://127.0.0.1:{http.server_port}/'
            with ThreadPoolExecutor(max_workers=2) as pool:
                jobs = [pool.submit(client, url, 50) for _ in range(2)]
                for job in jobs:
                    job.result()
        finally:
            http.shutdown()
            server.join()
    assert requests['/'] >= 102, requests
    favicon_requests = {path: n for path, n in requests.items() if 'favicon' in path.lower()}
    assert not favicon_requests, favicon_requests
    print(f'100 forced reloads across 2 Chromium instances: OK; HTTP document requests: {requests["/"]}; favicon HTTP requests: 0')


if __name__ == '__main__':
    main()
