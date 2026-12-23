"""Bounded real TLS transport: timely headers, independently released JSON body.

The native SDK sees its ordinary fetch/Response.text lifecycle. No SDK method,
timer, response object or Promise is supplied by this server.
"""
import hashlib
import ssl
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class LateBodyServer:
    def __init__(self, certificate, private_key, allowed_origin):
        self.body = None
        self.release = threading.Event()
        self.lock = threading.Lock()
        self.journal = []
        self.allowed_origin = allowed_origin
        owner = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def do_POST(self):
                size = int(self.headers.get('Content-Length', '0'))
                request_body = self.rfile.read(size)
                with owner.lock:
                    body = owner.body
                if self.path != '/pubmatic-body' or body is None:
                    self.send_error(404)
                    return
                owner.note('request', method=self.command, path=self.path,
                           requestSha256=hashlib.sha256(request_body).hexdigest(),
                           origin=self.headers.get('Origin'), contentType=self.headers.get('Content-Type'),
                           byteSize=len(request_body))
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body) + 1))
                self.send_header('Access-Control-Allow-Origin', owner.allowed_origin)
                self.send_header('Access-Control-Allow-Credentials', 'true')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Connection', 'close')
                self.end_headers()
                try:
                    # Leading JSON whitespace is valid transport data; it makes
                    # the actual HTTP headers observable before body completion.
                    self.wfile.write(b' ')
                    self.wfile.flush()
                    owner.note('headers-written')
                    if not owner.release.wait(20):
                        owner.note('release-timeout')
                        return
                    self.wfile.write(body)
                    self.wfile.flush()
                    owner.note('body-written', bodySha256=hashlib.sha256(body).hexdigest(), byteSize=len(body))
                except (BrokenPipeError, ConnectionResetError, ssl.SSLError) as error:
                    owner.note('transport-error', error=type(error).__name__)

            def log_message(self, _format, *_args):
                pass

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.server.daemon_threads = True
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(str(certificate), str(private_key))
        self.server.socket = context.wrap_socket(self.server.socket, server_side=True)
        self.origin = 'https://127.0.0.1:' + str(self.server.server_port)
        self.certificate_sha256 = hashlib.sha256(Path(certificate).read_bytes()).hexdigest()
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def note(self, kind, **fields):
        with self.lock:
            self.journal.append({'seq': len(self.journal) + 1, 'kind': kind,
                                 'monotonicNs': time.monotonic_ns(), **fields})

    def mount(self, body):
        assert isinstance(body, bytes) and self.body is None, 'Mount one immutable synthetic response'
        with self.lock:
            self.body = body

    def snapshot(self):
        with self.lock:
            return [dict(event) for event in self.journal]

    def release_body(self):
        self.note('body-release')
        self.release.set()

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *_args):
        self.release.set()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        assert not self.thread.is_alive(), 'Private TLS body server did not stop'
