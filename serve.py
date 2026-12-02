#!/usr/bin/env python3
"""Serve the game on http://localhost:8080 (or the port given as first argument).

With `lan` as a second argument (`python3 serve.py 8080 lan`) it also answers other devices on
the local network, to try the game on a phone or tablet: open the address it prints there.
(Over plain http from another device a browser withholds what it keeps for secure pages, audio
worklets among them: the engine's sound is then computed on the page's main thread instead. It
is the same sound, but it can crackle when the page is busy; the published game, on https, and
this machine on localhost use the worklet.)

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
    lan = len(sys.argv) > 2 and sys.argv[2] == 'lan'
    handler = partial(NoCacheHandler, directory=str(Path(__file__).resolve().parent))
    print(f'Baja Dust: http://localhost:{port}  (Ctrl+C to stop)')
    if lan:
        # this machine's address on the network (no packet is sent: a UDP socket is only aimed)
        import socket
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            try:
                probe.connect(('10.255.255.255', 1))
                print(f'On a phone or tablet on the same network: http://{probe.getsockname()[0]}:{port}')
            except OSError:
                print('No network address found: is this machine on a network?')
    ThreadingHTTPServer(('' if lan else '127.0.0.1', port), handler).serve_forever()
