"""Local receiver: saves the rendered images posted by render.html. Stops after 15 idle minutes."""
import base64
import re
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

OUT = Path(__file__).parent
OUT.mkdir(exist_ok=True)


class H(BaseHTTPRequestHandler):
    def do_POST(self):
        name = re.sub(r'[^a-z0-9]', '', self.path)
        body = self.rfile.read(int(self.headers['Content-Length'])).decode()
        (OUT / f'{name}.webp').write_bytes(base64.b64decode(body.split(',', 1)[1]))
        self.send_response(204)
        self.end_headers()

    def log_message(self, *a):
        pass


s = HTTPServer(('127.0.0.1', 5299), H)
s.timeout = 900
alive = [True]
s.handle_timeout = lambda: alive.__setitem__(0, False)
while alive[0]:
    s.handle_request()
