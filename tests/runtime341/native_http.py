"""Real loopback HTTP transport controls, separate from native341 acceptance.

Only this module's caller may enable loopback, after proving that it runs in a
fresh private user/network namespace. No route, firewall or host setting is
changed. The servers retain exact immutable response bytes in memory.
"""
import base64
import fcntl
import hashlib
import json
import os
import socket
import struct
import threading
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


CASES = ('same-origin', 'cross-origin-cors', 'cross-origin-no-cors', 'cross-origin-sri-tamper')


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def network_snapshot():
    devices = Path('/proc/net/dev').read_bytes()
    routes = Path('/proc/net/route').read_bytes()
    ipv6 = Path('/proc/net/ipv6_route').read_bytes()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        flags = struct.unpack('16sH14s', fcntl.ioctl(
            probe.fileno(), 0x8913, struct.pack('16sH14s', b'lo', 0, b'')))[1]
    return {
        'networkNamespace': os.readlink('/proc/self/ns/net'),
        'userNamespace': os.readlink('/proc/self/ns/user'),
        'interfaces': sorted(line.split(':', 1)[0].strip()
                             for line in devices.decode().splitlines()[2:]),
        'devicesSha256': sha256(devices), 'routesSha256': sha256(routes),
        'ipv6RoutesSha256': sha256(ipv6),
        'routes': routes.decode(), 'ipv6Routes': ipv6.decode(),
        'loopbackFlags': flags, 'loopbackUp': bool(flags & 1),
    }


def assert_loopback_routes(sample):
    assert sample['interfaces'] == ['lo'], 'Private transport must have only loopback'
    for line in sample['routes'].splitlines()[1:]:
        parts = line.split()
        if parts:
            assert parts[0] == 'lo' and int(parts[1], 16) & 255 == 127, 'Off-loopback IPv4 route'
    for line in sample['ipv6Routes'].splitlines():
        parts = line.split()
        if parts:
            assert len(parts) == 10 and parts[-1] == 'lo' and int(parts[4], 16) == 0, 'Off-loopback IPv6 route'
            destination, prefix, flags = int(parts[0], 16), int(parts[1], 16), int(parts[8], 16)
            # Linux exposes non-forwarding reject-default rows even when lo is
            # DOWN. They are not a route to an external interface or gateway.
            rejected_default = destination == prefix == 0 and flags & 0x200 and not flags & 1
            assert destination == 1 and prefix == 128 or rejected_default, 'Off-loopback IPv6 route'


def assert_private_network(sample, parent, *, loopback_up):
    assert sample['networkNamespace'] != parent['networkNamespace'], 'Inherited network namespace'
    assert sample['userNamespace'] != parent['userNamespace'], 'Inherited user namespace'
    assert_loopback_routes(sample)
    assert sample['loopbackFlags'] & 8 and sample['loopbackUp'] is loopback_up, 'Unexpected loopback state'


def enable_private_loopback(parent):
    """The sole network mutation: bring lo up inside a verified private namespace."""
    before = network_snapshot()
    assert_private_network(before, parent, loopback_up=False)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        fcntl.ioctl(probe.fileno(), 0x8914,
                    struct.pack('16sH14s', b'lo', before['loopbackFlags'] | 1, b''))
    after = network_snapshot()
    assert_private_network(after, parent, loopback_up=True)
    assert before['networkNamespace'] == after['networkNamespace']
    assert before['userNamespace'] == after['userNamespace']
    return before, after


@dataclass(frozen=True)
class HttpAsset:
    data: bytes = field(repr=False)
    content_type: str = 'application/javascript'
    headers: tuple = ()


class LoopbackAssetServer:
    """One literal-127.0.0.1 origin; callers may mount original packaged bytes."""
    def __init__(self):
        self.assets, self.requests, self.lock = {}, [], threading.Lock()
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                with owner.lock:
                    asset = owner.assets.get(self.path)
                    entry = {'method': 'GET', 'path': self.path, 'status': 200 if asset else 404,
                             'origin': self.headers.get('Origin'),
                             'secFetchMode': self.headers.get('Sec-Fetch-Mode')}
                    if asset:
                        entry.update(sha256=sha256(asset.data), byteSize=len(asset.data),
                                     accessControlAllowOrigin=dict(asset.headers).get('Access-Control-Allow-Origin'))
                    owner.requests.append(entry)
                self.send_response(entry['status'])
                self.send_header('Cache-Control', 'no-store')
                self.send_header('X-Content-Type-Options', 'nosniff')
                self.send_header('Content-Type', asset.content_type if asset else 'text/plain')
                self.send_header('Content-Length', str(len(asset.data) if asset else 0))
                if asset:
                    for key, value in asset.headers:
                        self.send_header(key, value)
                self.end_headers()
                if asset:
                    try:
                        self.wfile.write(asset.data)
                    except (BrokenPipeError, ConnectionResetError):
                        pass

            def log_message(self, _format, *_args):
                pass

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.server.daemon_threads = True
        self.origin = 'http://127.0.0.1:' + str(self.server.server_port)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def mount(self, path, data, *, content_type='application/javascript', headers=()):
        assert isinstance(path, str) and path.startswith('/') and '?' not in path
        assert isinstance(data, bytes), 'Mount immutable original bytes, not a mutable buffer'
        with self.lock:
            assert path not in self.assets, 'A mounted response cannot be replaced'
            self.assets[path] = HttpAsset(data, content_type, tuple(headers))

    def snapshot(self):
        with self.lock:
            return [dict(row) for row in self.requests]

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *_args):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        assert not self.thread.is_alive(), 'Loopback HTTP server did not stop'


def run_http_sdk_case(browser, sdk, name):
    """Observe browser CORS/SRI enforcement on actual TCP responses, no auction."""
    assert name in CASES
    row = {'case': name, 'kind': 'native-http-transport-calibration',
           'runtime341Qualified': False, 'sdkProfile': sdk.label, 'sdkVersion': sdk.version,
           'sdkSha256': sdk.sha256, 'sdkByteSize': len(sdk.data),
           'passed': False, 'checks': [], 'browserRequests': [], 'failedRequests': [],
           'securityMessages': [], 'blockedRequests': [], 'errors': []}
    integrity = 'sha384-' + base64.b64encode(hashlib.sha384(sdk.data).digest()).decode()
    expected_success = name in ('same-origin', 'cross-origin-cors')
    response_bytes = sdk.data + b'\n' if name == 'cross-origin-sri-tamper' else sdk.data
    row.update(expectedSdkExecution=expected_success, integrity=integrity,
               responseSha256=sha256(response_bytes), responseByteSize=len(response_bytes),
               originalSdkBytesUnchanged=True)

    def check(value, message):
        row['checks'].append({'passed': bool(value), 'message': message})
        if not value:
            raise AssertionError(message)

    with LoopbackAssetServer() as page_server, LoopbackAssetServer() as sdk_server:
        sdk_host = page_server if name == 'same-origin' else sdk_server
        sdk_url = sdk_host.origin + '/prebid.js'
        cors = () if name in ('same-origin', 'cross-origin-no-cors') else (
            ('Access-Control-Allow-Origin', page_server.origin),)
        sdk_host.mount('/prebid.js', response_bytes, headers=cors)
        html = ('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,">'
                '<script>window.__qa341Http={events:[],initialNamespace:typeof window.pbjs};'
                'var script=document.createElement("script");script.src=' + json.dumps(sdk_url) + ';'
                'script.integrity=' + json.dumps(integrity) + ';script.crossOrigin="anonymous";'
                'script.onload=function(){__qa341Http.events.push("load");};'
                'script.onerror=function(){__qa341Http.events.push("error");};'
                'document.head.appendChild(script);</script></head><body>HTTP transport control</body></html>')
        page_server.mount('/', html.encode(), content_type='text/html; charset=utf-8')
        row.update(pageOrigin=page_server.origin, sdkOrigin=sdk_host.origin)
        context = browser.new_context(service_workers='block')
        page = context.new_page()
        allowed = {page_server.origin + '/', sdk_url}

        def route(request_route):
            request = request_route.request
            parsed = urlsplit(request.url)
            if request.url in allowed and parsed.scheme == 'http' and parsed.hostname == '127.0.0.1':
                row['browserRequests'].append({'method': request.method, 'url': request.url})
                request_route.continue_()
            else:
                row['blockedRequests'].append({'host': parsed.hostname, 'path': parsed.path})
                request_route.abort()

        def console(message):
            text = message.text
            if any(word in text.lower() for word in ('cors', 'cross-origin', 'integrity', 'digest', 'access-control')):
                row['securityMessages'].append({'type': message.type, 'text': text[:1500]})

        context.route('**/*', route)
        if hasattr(context, 'route_web_socket'):
            context.route_web_socket('**/*', lambda connection: connection.close())
        page.on('console', console)
        page.on('pageerror', lambda error: row['errors'].append(str(error)[:1000]))
        page.on('requestfailed', lambda request: row['failedRequests'].append(
            {'url': request.url, 'error': request.failure}))
        try:
            page.goto(page_server.origin + '/', wait_until='domcontentloaded')
            page.wait_for_function('window.__qa341Http.events.length===1', timeout=15000)
            page.wait_for_timeout(100)
            row['observed'] = page.evaluate('''() => ({events:__qa341Http.events.slice(),
              initialNamespace:__qa341Http.initialNamespace,namespace:typeof window.pbjs,
              libLoaded:window.pbjs?.libLoaded===true,version:window.pbjs?.version??null,
              requestBids:typeof window.pbjs?.requestBids,setConfig:typeof window.pbjs?.setConfig,
              onEvent:typeof window.pbjs?.onEvent})''')
            observed = row['observed']
            row['httpRequests'] = {'pageOrigin': page_server.snapshot(), 'secondOrigin': sdk_server.snapshot()}
            sdk_requests = [value for server in row['httpRequests'].values()
                            for value in server if value['path'] == '/prebid.js']
            check(observed['initialNamespace'] == 'undefined', 'Fresh context had no SDK namespace before loading')
            check(len(sdk_requests) == 1, 'Exactly one SDK body was served by a real loopback HTTP server')
            check(sdk_requests[0]['sha256'] == row['responseSha256'], 'HTTP response hash matches the intended exact body')
            check(sum(value['url'] == sdk_url for value in row['browserRequests']) == 1,
                  'Exactly one real browser SDK request continued to TCP; no fulfilled SDK route')
            expected_error = 'Cross-origin script load denied by Cross-Origin Resource Sharing policy.'
            row['expectedLoadErrors'] = [value for value in row['errors']
                if name == 'cross-origin-no-cors' and value == expected_error]
            unexpected_errors = [value for value in row['errors'] if value not in row['expectedLoadErrors']]
            check(not unexpected_errors and not row['blockedRequests'],
                  'No unexpected script error or external request; expected policy errors stay recorded')
            if expected_success:
                check(observed['events'] == ['load'] and observed['libLoaded'], 'Actual original SDK loaded and initialized')
                check(observed['version'] in (sdk.version, 'v' + sdk.version), 'Actual SDK reports its pinned native version')
                check(all(observed[key] == 'function' for key in ('requestBids', 'setConfig', 'onEvent')),
                      'Native SDK methods exist without invoking or replacing them')
                check(not row['failedRequests'], 'No successful-case resource was blocked')
            else:
                check(observed['events'] == ['error'] and observed['namespace'] == 'undefined'
                      and not observed['libLoaded'], 'Browser rejected the HTTP script before native SDK execution')
                messages = ' '.join(value['text'].lower() for value in row['securityMessages'])
                if name == 'cross-origin-no-cors':
                    check(sdk_requests[0]['accessControlAllowOrigin'] is None
                          and sdk_requests[0]['sha256'] == sdk.sha256,
                          'Missing-CORS response retained the exact original SDK and omitted ACAO')
                    check(any(value in messages for value in ('cors', 'access-control', 'cross-origin')),
                          'Browser independently reported the actual CORS policy rejection')
                else:
                    check(sdk_requests[0]['accessControlAllowOrigin'] == page_server.origin
                          and sdk_requests[0]['sha256'] != sdk.sha256,
                          'SRI-negative response had valid CORS and intentionally different HTTP body bytes')
                    check('integrity' in messages or 'digest' in messages,
                          'Browser independently reported the actual integrity rejection')
            row['passed'] = True
        except Exception as error:
            row['error'] = str(error)
            row['httpRequests'] = {'pageOrigin': page_server.snapshot(), 'secondOrigin': sdk_server.snapshot()}
        finally:
            context.close()
    return row
