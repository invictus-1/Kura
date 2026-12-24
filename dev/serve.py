"""Serves Kura's page with made-up games, for design work: http://localhost:4180/ui/index.html"""
import http.server
import pathlib
import re
import urllib.parse

ROOT = pathlib.Path(__file__).parent.parent
ART = sorted((ROOT / 'dev' / 'art').glob('*.jpg'))
TYPES = {'.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.png': 'image/png'}


class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path == '/img/cover':
            file = ROOT / 'dev' / 'covers' / (re.sub(r'\W', '', urllib.parse.parse_qs(url.query)['p'][0]) + '.jpg')
        elif url.path.startswith(('/img/thumb/', '/img/full/')):
            file = ART[int(url.path.split('/')[4]) % len(ART)]
        elif re.fullmatch(r'/(ui|dev|lang)/[\w/.-]+', url.path) and '..' not in url.path:
            file = ROOT / url.path[1:]
        else:
            return self.send_error(404)
        if not file.is_file():
            return self.send_error(404)
        body = file.read_bytes()
        if url.path in ('/ui/index.html', '/ui/setup.html'):
            body = body.replace(b'<script src="', b'<script src="../dev/mock.js"></script><script src="', 1)
        self.send_response(200)
        self.send_header('Content-Type', TYPES.get(file.suffix, 'application/octet-stream'))
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


http.server.ThreadingHTTPServer.request_queue_size = 64  # with 5, a busy PC loses a script now and then
http.server.ThreadingHTTPServer(('127.0.0.1', 4180), Page).serve_forever()
