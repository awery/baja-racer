#!/usr/bin/env python3
"""Serve the game on http://localhost:8080 (or the port given as first argument).

Same as `python3 -m http.server`, except that it tells the browser not to cache anything.
Without that, browsers keep old copies of some of the JavaScript modules for a while after an
update, and the game runs as a mix of old and new files.
"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    handler = partial(NoCacheHandler, directory=str(Path(__file__).resolve().parent))
    print(f'Baja Dust: http://localhost:{port}  (Ctrl+C to stop)')
    ThreadingHTTPServer(('127.0.0.1', port), handler).serve_forever()
