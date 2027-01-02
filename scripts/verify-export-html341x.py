"""MBA-514 actual React Export UI. Original ZIP members, no ad-library execution."""
import argparse, base64, hashlib, io, json, os, subprocess, sys, threading, time, traceback, zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright, expect
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
from native_http import network_snapshot, assert_private_network, enable_private_loopback
from network_topology import compare_parent_topology

def sha(data): return hashlib.sha256(data).hexdigest()
def wait_for(page, expression, arg=None):
    # Playwright's wait_for_function uses page-side eval, refused by this
    # fixture's script-src 'self'. Poll through the ordinary automation API.
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if page.evaluate(expression, arg): return
        page.wait_for_timeout(50)
    raise AssertionError('Timed out waiting for the controlled fixture state: ' + expression)
def inventory(archive):
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        assert len(z.namelist()) == len(set(z.namelist()))
        return {n: {'sha256': sha(z.read(n)), 'byteSize': len(z.read(n))} for n in z.namelist()}

def admit(folder):
    raw = (folder / 'inputs.json').read_bytes(); index = json.loads(raw)
    assert index['kind'] == 'mba514-actual-main-release-export-fixtures' and index['schemaVersion'] == 1
    expected = {v + '-' + mode for v in ['3.41.0', '3.41.1', '3.41.2', '3.41.3', '3.41.4', '3.41.4-preview.2', '3.41.4-preview.3', '3.41.4-preview.4'] for mode in ['off', 'on']} | {'3.41.2-off-extended'}
    rows = index['artifacts']; assert len({r['key'] for r in rows}) == len(rows)
    assert {r['key'] for r in rows if r['sourceKind'] == 'release'} == expected
    registered = json.loads((ROOT / 'worker/runtime/runtime-releases.json').read_text())
    base_files = {'README.txt', 'ads.js', 'ads.min.js', 'config.json', 'div-export.csv', 'implementation.html', 'manifest.json', 'min-height.css', 'sticky.css', 'gam-reporting.json', 'publisher-integration.csv'}
    assets = {}; originals = {}
    for a in index['generated']:
        assert a['name'] in ['bundle.js', 'bundle.css', 'index.html']
        body = (folder / a['name']).read_bytes(); assert sha(body) == a['sha256']; assets['/' + a['name']] = body
    assert len(assets) == 3
    for row in rows:
        body = Path(row['archive']['path']).read_bytes(); assert sha(body) == row['archive']['sha256']
        members = inventory(body); assert members == {m['name']: {k: m[k] for k in ['sha256', 'byteSize']} for m in row['members']}
        with zipfile.ZipFile(io.BytesIO(body)) as z:
            m = json.loads(z.read('manifest.json')); c = json.loads(z.read('config.json'))
            assert m['runtime']['runtimeVersion'] == row['runtimeVersion'] and c['options']['enablePrebid'] is row['prebidEnabled']
            assert m['runtime'] == c['runtime'] == row['descriptor']['runtime']
            release = next(r for r in registered if r['id'] == m['runtime']['runtimeId'] and r['version'] == row['runtimeVersion'])
            assert m['runtime'] == {'schemaVersion': 1, 'configSchemaVersion': release['configSchemaVersion'], 'runtimeId': release['id'], 'runtimeVersion': release['version'], 'runtimeSha256': release['codeSha256'], 'capabilities': sorted(release['capabilities'])}
            assert row['profile'] == {'cmp': True, 'selfOwnedSdk': True, 'runtimeVersion': row['runtimeVersion'], 'prebidEnabled': row['prebidEnabled']}
            expected_files = base_files | ({'prebid.js', 'deals-plan.json'} if row['prebidEnabled'] else set())
            assert set(members) == expected_files and set(m['files']) == expected_files - {'manifest.json'}
            assert m['prebidBuild'] == c['prebidBuild'] == row['descriptor']['prebidBuild']
            assert m['nativeBootstrap'] == c['nativeBootstrap']
            if row['prebidEnabled']:
                sdk = z.read('prebid.js'); build = m['prebidBuild']; bootstrap = m['nativeBootstrap']
                assert build['sha256'] == bootstrap['sha256'] == sha(sdk) and build['byteSize'] == bootstrap['byteSize'] == len(sdk)
                assert bootstrap['version'] == build['version'] and bootstrap['asset'] == 'prebid.js'
                assert bootstrap['integrity'] == 'sha384-' + base64.b64encode(hashlib.sha384(sdk).digest()).decode()
            else: assert m['prebidBuild'] is None and m['nativeBootstrap'] is None
            assert m['siteId'] == c['siteId'] == row['descriptor']['siteId']
            assert m['mode']['projection'] == row['projection']
            if row['sourceKind'] == 'release':
                assert m['kind'] == 'builtin-runtime-release' and m['completeRelease'] is True
                assert m['releaseId'] == m['version'] == row['descriptor']['releaseId']
            else:
                assert row['key'] in ['test58f-off', 'test58f-on'] and m['kind'] == 'builtin-runtime-candidate' and m['completeRelease'] is False
            for name, value in m['files'].items():
                assert {k: value[k] for k in ['sha256', 'byteSize']} == members[name], name
                if row['sourceKind'] == 'release':
                    assert set(value) == {'key', 'size', 'byteSize', 'sha256'}, name
                    assert value['key'] == f"publishers/{m['siteId']}/releases/{m['releaseId']}/{name}", name
                    assert value['size'] == value['byteSize'], name
                else: assert set(value) == {'byteSize', 'sha256'}, name
        originals[row['key']] = body
    return index, assets, originals, sha(raw)

def validate_result(result, index, input_sha):
    assert result['kind'] == 'mba514-original-export-ui' and result['status'] == 'PASS' and result['complete'] is True
    assert result['sourceHead'] == index['sourceHead'] and result['inputsSha256'] == result['inputsSha256After'] == input_sha
    assert result['engine'] in ['chromium', 'firefox', 'webkit']
    expected = {(r['key'], w) for r in index['artifacts'] if r['sourceKind'] == 'release' for w in [1440, 390]}
    assert len(result['rows']) == len(expected) == 34 and {(r['key'], r['width']) for r in result['rows']} == expected
    for row in result['rows']:
        artifact = next(r for r in index['artifacts'] if r['key'] == row['key'])
        assert row['engine'] == result['engine'] and row['status'] == 'PASS' and row['originalZipSha256'] == artifact['archive']['sha256']
        assert row['exactHandoff'] and row['exactCopiedHandoff'] and row['exactDownloadedHandoff'] and row['allOriginalZipMembersPreserved']
        assert row['savedRuntimeVersion'] and row['savedRuntimeSha256'] == artifact['descriptor']['runtime']['runtimeSha256']
        assert row['zipMembers'] == sorted(m['name'] for m in artifact['members'])
        assert row['savedDemandMode'] and row['savedSdkFacts'] and row['gptCmpOrderPreserved'] and row['noSeparatePrebidTag']
        assert row['pageErrors'] == row['blockedRequests'] == row['adLibraryRequests'] == [] and row['noViewportOverflow']
    required = {'loading-blocks-stale-actions', 'config-and-html-error-refresh-recovery', 'corrupt-original-member-refused-and-retry', 'stale-selected-setup-ignored', 'current-channel-bound-to-immutable-release', 'staging-channel-bound-to-immutable-release'}
    for row in result['rows']:
        if row['key'] in ['3.41.2-on', '3.41.3-off', '3.41.3-on', '3.41.4-off', '3.41.4-on', '3.41.4-preview.2-off', '3.41.4-preview.2-on', '3.41.4-preview.3-off', '3.41.4-preview.3-on', '3.41.4-preview.4-off', '3.41.4-preview.4-on']: assert set(row['checks']) == required and row['staleResponseBodyObserved'] and row['staleHandoffNeverReappeared']
    assert result['adLibraryExecutions'] == 0
    assert_private_network(result['isolationBefore'], result['parentNetwork'], loopback_up=True)
    assert_private_network(result['isolationAfter'], result['parentNetwork'], loopback_up=True)
    assert result['privateTopologyComparison'] == compare_parent_topology(result['isolationBefore'], result['isolationAfter'])
    assert result['privateTopologyComparison']['topologyUnchanged']
    expected_candidates = {r['key'] for r in index['artifacts'] if r['sourceKind'] == 'candidate'}
    assert {r['key'] for r in result['candidateDownloads']} == expected_candidates
    for row in result['candidateDownloads']:
        a = next(r for r in index['artifacts'] if r['key'] == row['key'])
        assert row['engine'] == result['engine'] and row['originalZipSha256'] == a['archive']['sha256'] and row['allOriginalZipMembersPreserved']


def main():
    parser = argparse.ArgumentParser(); parser.add_argument('--browser', '--engine', dest='engine', choices=['chromium', 'firefox', 'webkit', 'all'], default='all')
    parser.add_argument('--fixture', type=Path, default=ROOT / '.generated/export-html341x'); parser.add_argument('--out', type=Path)
    parser.add_argument('--inside', action='store_true', help=argparse.SUPPRESS); args = parser.parse_args()
    args.fixture = args.fixture.resolve()
    if args.engine == 'all':
        assert not args.inside
        for engine in ['chromium', 'firefox', 'webkit']:
            target = (args.out / engine) if args.out else args.fixture / engine
            code = subprocess.call([sys.executable, str(Path(__file__).resolve()), '--browser', engine, '--fixture', str(args.fixture), '--out', str(target)], close_fds=True)
            if code: return code
        return 0
    args.out = (args.out or args.fixture / args.engine).resolve()
    def witness():
        names = ['scripts/qa-export-html341x.mjs', 'scripts/verify-export-html341x.py', 'src/components/ExportPanel.tsx', 'src/export/saved-setup.mjs', 'src/download/saved-package.mjs', 'tests/runtime341/native_http.py', 'tests/runtime341/network_topology.py']
        return {name: sha((ROOT / name).read_bytes()) for name in names}
    if not args.inside:
        args.out.mkdir(parents=True, exist_ok=False)
        parent = network_snapshot(); hashes = witness(); env = dict(os.environ)
        for key in list(env):
            if key.upper().endswith('_PROXY') or key.upper() in ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS', 'SSH_AUTH_SOCK']: env.pop(key)
        env.update(TESSERA_EXPORT341X_PARENT_NETWORK=json.dumps(parent), TESSERA_EXPORT341X_HARNESS=json.dumps(hashes))
        command = ['unshare', '--user', '--map-root-user', '--net', sys.executable, str(Path(__file__).resolve()), '--browser', args.engine, '--fixture', str(args.fixture), '--out', str(args.out), '--inside']
        code = subprocess.call(command, env=env, close_fds=True)
        after = network_snapshot(); comparison = compare_parent_topology(parent, after)
        proof = {'kind': 'mba514-export-private-child-wrapper', 'status': 'FAIL', 'browser': args.engine, 'command': command, 'processExitCode': code, 'closeFds': True, 'fallbackUsed': False, 'harnessBefore': hashes, 'harnessAfter': witness(), 'parentTopologyComparison': comparison}
        if code == 0 and comparison['topologyUnchanged'] and proof['harnessBefore'] == proof['harnessAfter']: proof['status'] = 'PASS'
        (args.out / 'wrapper-proof.json').write_text(json.dumps(proof, indent=2) + '\n')
        assert proof['status'] == 'PASS', 'Private Export child failed; original failure preserved, no fallback'
        return 0
    parent = json.loads(os.environ['TESSERA_EXPORT341X_PARENT_NETWORK'])
    assert witness() == json.loads(os.environ['TESSERA_EXPORT341X_HARNESS'])
    fresh_down, before = enable_private_loopback(parent)
    index, assets, originals, input_sha = admit(args.fixture)
    result = {'kind': 'mba514-original-export-ui', 'status': 'FAIL', 'complete': False, 'engine': args.engine, 'sourceHead': index['sourceHead'], 'inputsSha256': input_sha, 'parentNetwork': parent, 'privateFreshDown': fresh_down, 'isolationBefore': before, 'harnessWitness': witness(), 'rows': [], 'candidateDownloads': [], 'adLibraryExecutions': 0, 'scope': 'Actual React Export with true synthetic MAIN complete-release originals and optional unchanged actual TEST candidate originals; no ad libraries, hosted actions or paid traffic.'}
    def save(): (args.out / 'result.json').write_text(json.dumps(result, indent=2) + '\n')
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_): pass
        def do_GET(self):
            path = unquote(urlsplit(self.path).path); body = assets.get('/index.html' if path == '/' else path)
            if path.startswith('/fixture/'):
                parts = path.split('/', 3)
                if len(parts) == 4 and parts[2] in originals:
                    with zipfile.ZipFile(io.BytesIO(originals[parts[2]])) as z:
                        if parts[3] in z.namelist(): body = z.read(parts[3])
            if body is None: self.send_error(404); return
            self.send_response(200); self.send_header('Content-Length', str(len(body)))
            self.send_header('Content-Type', 'text/html' if path == '/' else 'application/javascript' if path == '/bundle.js' else 'text/css' if path == '/bundle.css' else 'application/octet-stream')
            self.send_header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'")
            self.end_headers(); self.wfile.write(body)
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler); threading.Thread(target=server.serve_forever, daemon=True).start(); origin = 'http://127.0.0.1:' + str(server.server_port)
    def compare_zip(path, key):
        actual = Path(path).read_bytes(); expected = originals[key]
        assert inventory(actual) == inventory(expected), 'Original ZIP member set/bytes changed'
        return {'originalZipSha256': sha(expected), 'downloadZipSha256': sha(actual), 'allOriginalZipMembersPreserved': True, 'zipMembers': sorted(inventory(actual))}
    try:
        with sync_playwright() as pw:
            launch = {'headless': True}
            if args.engine == 'chromium':
                launch['args'] = ['--no-sandbox']
                if os.environ.get('CHROMIUM_PATH'): launch['executable_path'] = os.environ['CHROMIUM_PATH']
            browser = getattr(pw, args.engine).launch(**launch); result['browserVersion'] = browser.version
            try:
                for artifact in [r for r in index['artifacts'] if r['sourceKind'] == 'release']:
                    for width in [1440, 390]:
                        context = browser.new_context(viewport={'width': width, 'height': 1000}, accept_downloads=True, service_workers='block')
                        page = context.new_page(); errors = []; blocked = []; ad_scripts = []
                        page.on('pageerror', lambda e: errors.append({'message': str(e), 'stack': e.stack}))
                        def route(request_route):
                            request = request_route.request
                            if not request.url.startswith(origin + '/') or request.resource_type == 'script' and urlsplit(request.url).path != '/bundle.js':
                                (ad_scripts if request.resource_type == 'script' else blocked).append(request.url); request_route.abort(); return
                            request_route.continue_()
                        context.route('**/*', route)
                        context.route_web_socket('**/*', lambda ws: (blocked.append(ws.url), ws.close()))
                        key = artifact['key']; row = {'engine': args.engine, 'key': key, 'width': width, 'status': 'FAIL', 'pageErrors': errors, 'blockedRequests': blocked, 'adLibraryRequests': ad_scripts}; result['rows'].append(row); save()
                        try:
                            page.goto(origin + '/?case=' + key)
                            full = page.get_by_role('button', name='Download full ZIP', exact=True); select = page.get_by_role('combobox', name='Release version')
                            handoff = page.locator('.export-card-wide').filter(has=page.get_by_role('heading', name='Full HTML handoff'))
                            expect(full).to_be_enabled()
                            with zipfile.ZipFile(io.BytesIO(originals[key])) as z:
                                html = z.read('implementation.html').decode(); manifest = json.loads(z.read('manifest.json'))
                            expect(handoff).to_contain_text('Saved CMP startup instructions for script ' + artifact['runtimeVersion'])
                            expect(handoff.locator('pre')).to_have_text(html); assert handoff.locator('pre').text_content() == html
                            assert 'CurrentOnly' not in html
                            handoff.get_by_role('button', name='Copy', exact=True).click(); assert page.evaluate('__copied') == html
                            with page.expect_download() as capture: handoff.get_by_role('button', name='Download', exact=True).click()
                            hpath = args.out / f'{key}-{width}-implementation.html'; capture.value.save_as(hpath); assert hpath.read_bytes() == html.encode()
                            with page.expect_download() as capture: full.click()
                            zpath = args.out / f'{key}-{width}.zip'; capture.value.save_as(zpath); row.update(compare_zip(zpath, key))
                            expect(handoff).to_contain_text('Do not add a separate Prebid script tag.')
                            build = page.locator('.export-card').filter(has=page.get_by_role('heading', name='Build configuration', exact=True))
                            if artifact['prebidEnabled']:
                                expect(build.locator('pre')).to_contain_text(manifest['prebidBuild']['version']); assert '99.99.0' not in build.locator('pre').inner_text()
                                assert json.loads(build.locator('pre').inner_text()) == {'version': manifest['prebidBuild']['version'], 'modules': manifest['prebidBuild']['modules']}
                            else: expect(build.locator('pre')).to_contain_text('Prebid is disabled in this saved package')
                            demand = 'GAM + Prebid' if artifact['prebidEnabled'] else 'GAM / AdX only'
                            assert demand in page.locator('.export-source-panel').inner_text()
                            row.update(savedRuntimeVersion=True, savedRuntimeSha256=manifest['runtime']['runtimeSha256'], exactHandoff=True, exactCopiedHandoff=True, exactDownloadedHandoff=True, allOriginalZipMembersPreserved=True, savedDemandMode=True, savedSdkFacts=True, gptCmpOrderPreserved=True, noSeparatePrebidTag=True)
                            checks = []
                            if key in ['3.41.2-on', '3.41.3-off', '3.41.3-on', '3.41.4-off', '3.41.4-on', '3.41.4-preview.2-off', '3.41.4-preview.2-on', '3.41.4-preview.3-off', '3.41.4-preview.3-on', '3.41.4-preview.4-off', '3.41.4-preview.4-on']:
                                page.evaluate('key=>__exportFixture.hold(key)', key); page.get_by_role('button', name='Refresh', exact=True).click(); wait_for(page, '__exportHold.started')
                                expect(full).to_be_disabled(); expect(handoff.get_by_role('button', name='Copy', exact=True)).to_be_disabled(); assert handoff.locator('pre').text_content() != html
                                page.evaluate('__exportHold.release()'); expect(full).to_be_enabled(); expect(handoff.locator('pre')).to_have_text(html); checks.append('loading-blocks-stale-actions')
                                for member in ['config.json', 'implementation.html']:
                                    page.evaluate('v=>__exportFixture.fail(v.key,v.name)', {'key': key, 'name': member}); page.get_by_role('button', name='Refresh', exact=True).click(); expect(page.get_by_role('alert')).to_be_visible(); expect(full).to_be_disabled()
                                    page.get_by_role('button', name='Refresh', exact=True).click(); expect(full).to_be_enabled(); expect(handoff.locator('pre')).to_have_text(html)
                                checks.append('config-and-html-error-refresh-recovery')
                                page.evaluate('v=>__exportFixture.corrupt(v.key,v.name)', {'key': key, 'name': 'implementation.html'}); full.click(); expect(page.locator('.config-error')).to_contain_text('Saved file checksum differs: implementation.html')
                                with page.expect_download() as capture: full.click()
                                retry = args.out / f'{key}-{width}-retry.zip'; capture.value.save_as(retry); compare_zip(retry, key); checks.append('corrupt-original-member-refused-and-retry')
                                old = next(r for r in index['artifacts'] if r['key'] == '3.41.0-off'); new = next(r for r in index['artifacts'] if r['key'] == ('3.41.2-off' if key == '3.41.2-on' else artifact['runtimeVersion'] + '-off'))
                                page.evaluate('key=>__exportFixture.hold(key,"implementation.html")', old['key']); select.select_option(old['descriptor']['releaseId']); wait_for(page, '__exportHold.started')
                                select.select_option(new['descriptor']['releaseId']); expect(full).to_be_enabled()
                                with zipfile.ZipFile(io.BytesIO(originals[new['key']])) as z: new_html = z.read('implementation.html').decode()
                                expect(handoff.locator('pre')).to_have_text(new_html)
                                page.evaluate('''() => {window.__staleTexts=[];window.__staleObserver=new MutationObserver(()=>window.__staleTexts.push(document.querySelector('.export-card-wide pre').textContent));window.__staleObserver.observe(document.querySelector('.export-card-wide pre'),{subtree:true,childList:true,characterData:true});}''')
                                count = page.evaluate('key=>__exportFixture.completed.filter(r=>r.key===key&&r.name==="implementation.html").length', old['key'])
                                page.evaluate('__exportHold.release()')
                                wait_for(page, 'v=>__exportFixture.completed.filter(r=>r.key===v.key&&r.name==="implementation.html").length>v.count', {'key': old['key'], 'count': count})
                                # The stale body is fully read before the application receives it. Wait
                                # a real WebCrypto digest and bounded React frames, then retain a stable
                                # observation window so a late stale overwrite cannot pass immediately.
                                page.evaluate('''async()=>{await crypto.subtle.digest('SHA-256',new Uint8Array(1));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));await new Promise(r=>setTimeout(r,500));}''')
                                row['staleResponseBodyObserved'] = True
                                row['staleHandoffNeverReappeared'] = page.evaluate('expected=>__staleTexts.every(text=>text===expected)', new_html)
                                assert row['staleHandoffNeverReappeared']; expect(handoff.locator('pre')).to_have_text(new_html); page.evaluate('__staleObserver.disconnect()'); checks.append('stale-selected-setup-ignored')
                                page.evaluate('key=>__exportFixture.promote(key)', key); page.get_by_role('button', name='Refresh', exact=True).click(); expect(full).to_be_enabled(); expect(handoff.locator('pre')).to_have_text(html)
                                assert not page.evaluate(r'__exportFixture.calls.some(p=>/\/current\/(config.json|manifest.json|implementation.html)$/.test(p))'); checks.append('current-channel-bound-to-immutable-release')
                                stage = next(r for r in index['artifacts'] if r['key'] == ('3.41.1-off' if key == '3.41.2-on' else artifact['runtimeVersion'] + ('-on' if key.endswith('-off') else '-off')))
                                page.evaluate('key=>__exportFixture.stage(key)', stage['key']); page.get_by_role('button', name='Refresh', exact=True).click()
                                staging = page.get_by_role('radiogroup', name='Export source', exact=True).locator('label').filter(has=page.get_by_text('Staging', exact=True)).get_by_role('radio'); expect(staging).to_be_enabled(); staging.check(); expect(full).to_be_enabled()
                                with zipfile.ZipFile(io.BytesIO(originals[stage['key']])) as z: stage_html = z.read('implementation.html').decode()
                                expect(handoff.locator('pre')).to_have_text(stage_html)
                                with page.expect_download() as capture: full.click()
                                stage_path = args.out / f'{key}-{width}-staging.zip'; capture.value.save_as(stage_path); compare_zip(stage_path, stage['key'])
                                assert not page.evaluate(r'__exportFixture.calls.some(p=>/\/staging\/(config.json|manifest.json|implementation.html)$/.test(p))'); checks.append('staging-channel-bound-to-immutable-release')
                                if width == 1440 and key == '3.41.2-on':
                                    for candidate in [r for r in index['artifacts'] if r['sourceKind'] == 'candidate']:
                                        with page.expect_download() as capture: page.evaluate('key=>__exportFixture.candidate(key)', candidate['key'])
                                        path = args.out / (candidate['key'] + '.zip'); capture.value.save_as(path); result['candidateDownloads'].append({'key': candidate['key'], 'engine': args.engine, **compare_zip(path, candidate['key'])})
                            row['checks'] = checks; row['noViewportOverflow'] = page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'); assert row['noViewportOverflow']
                            assert not errors and not blocked and not ad_scripts
                            page.screenshot(path=str(args.out / f'{key}-{width}.png'), full_page=True); row['status'] = 'PASS'; save()
                        except BaseException:
                            row['failure'] = traceback.format_exc(); save(); raise
                        finally: context.close()
            finally: browser.close()
        index_after, _, _, sha_after = admit(args.fixture); assert index_after == index
        result.update(inputsSha256After=sha_after, isolationAfter=network_snapshot(), status='PASS', complete=True)
        result['privateTopologyComparison'] = compare_parent_topology(before, result['isolationAfter'])
        assert witness() == result['harnessWitness']
        validate_result(result, index, input_sha); save(); print(json.dumps({'status': 'PASS', 'engine': args.engine, 'contexts': len(result['rows']), 'candidateDownloads': len(result['candidateDownloads']), 'adLibraryExecutions': 0}), flush=True)
    except BaseException:
        result['failure'] = traceback.format_exc(); result['isolationAfter'] = network_snapshot(); save(); raise
    finally: server.shutdown(); server.server_close()

if __name__ == '__main__': raise SystemExit(main())
