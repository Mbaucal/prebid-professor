"""Feasibility only: genuine browser visibility through a private dummy X server.

No SDK/application script, JavaScript getter override, synthetic visibility event,
host display/device/VT control, install or network access is used. A native hidden
condition is claimed only when the unmodified getter and trusted event agree.
"""
import argparse
import ctypes
import ctypes.util
import hashlib
import json
import os
import secrets
import signal
import struct
import subprocess
import sys
import time
from pathlib import Path

from native_http import assert_private_network, network_snapshot

ROOT = Path(__file__).resolve().parents[2]
XORG_CONFIG = '''Section "ServerFlags"
 Option "AutoAddDevices" "false"
 Option "AutoEnableDevices" "false"
 Option "AutoAddGPU" "false"
 Option "AutoBindGPU" "false"
 Option "DontVTSwitch" "true"
 Option "AllowMouseOpenFail" "true"
EndSection
Section "Device"
 Identifier "PrivateDummy"
 Driver "dummy"
 VideoRam 256000
EndSection
Section "Monitor"
 Identifier "PrivateMonitor"
 HorizSync 5.0-1000.0
 VertRefresh 5.0-200.0
 Modeline "1280x900" 108.00 1280 1328 1440 1688 900 901 904 1066 +HSync +VSync
EndSection
Section "Screen"
 Identifier "PrivateScreen"
 Device "PrivateDummy"
 Monitor "PrivateMonitor"
 DefaultDepth 24
 SubSection "Display"
  Depth 24
  Modes "1280x900"
 EndSubSection
EndSection
Section "ServerLayout"
 Identifier "PrivateLayout"
 Screen "PrivateScreen"
EndSection
'''

PROTOCOL_PROBE = r'''
const pw=require(process.argv[1]);
const html='<title>native-visibility-only</title><script>window.visibilityEvents=[];document.addEventListener("visibilitychange",e=>visibilityEvents.push({state:document.visibilityState,hidden:document.hidden,trusted:e.isTrusted,at:Date.now()}))</script>';
const read=p=>p.evaluate(()=>({state:document.visibilityState,hidden:document.hidden,focused:document.hasFocus(),events:visibilityEvents.slice(),ownVisibilityGetter:Object.hasOwn(document,'visibilityState'),ownHiddenGetter:Object.hasOwn(document,'hidden'),getter:Function.prototype.toString.call(Object.getOwnPropertyDescriptor(Document.prototype,'visibilityState').get)}));
(async()=>{
for(const engine of JSON.parse(process.argv[2])){
 const row={engine,transport:'installed-native-engine-protocol-and-actual-window-open',controls:[],runtime341Qualified:false};let browser;
 try{
  const launch={headless:true};if(engine==='chromium')Object.assign(launch,{executablePath:'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage'],ignoreDefaultArgs:['--disable-backgrounding-occluded-windows']});
  browser=await pw[engine].launch(launch);row.browserVersion=browser.version();
  const context=await browser.newContext({serviceWorkers:'block'});await context.route('**/*',r=>r.abort());if(context.routeWebSocket)await context.routeWebSocket('**/*',w=>w.close());
  const page=await context.newPage();await page.setContent(html);row.before=await read(page);
  let chromiumNativeSession;
  if(engine==='chromium'){
   chromiumNativeSession=await context.newCDPSession(page);
   await chromiumNativeSession.send('Emulation.setFocusEmulationEnabled',{enabled:false});await page.waitForTimeout(250);
   row.controls.push({name:'native-Emulation.setFocusEmulationEnabled-false',hidden:await read(page)});
  }
  try{
   const created=context.waitForEvent('page',{timeout:3000});created.catch(()=>{});await page.evaluate(()=>window.open('about:blank','_blank'));
   const other=await created;await other.setContent(html);await other.bringToFront();await page.waitForTimeout(250);
   const hidden=await read(page);await page.bringToFront();await page.waitForTimeout(250);const restored=await read(page);
   row.controls.push({name:'actual-popup-tab-and-native-bringToFront',hidden,restored});await other.close();
  }catch(e){row.controls.push({name:'actual-popup-tab-and-native-bringToFront',error:String(e)});}
  if(engine==='chromium'){
   const session=await context.newCDPSession(page),info=(await session.send('Target.getTargetInfo')).targetInfo;
   const root=await browser.newBrowserCDPSession();
   for(const [name,options] of [['native-background-tab',{newWindow:false,background:false,forTab:true}],['native-hidden-target',{background:true,hidden:true}]]){
    let targetId;
    try{
     const created=context.waitForEvent('page',{timeout:3000});created.catch(()=>{});const target=await root.send('Target.createTarget',{url:'about:blank',browserContextId:info.browserContextId,...options});targetId=target.targetId;
     const other=await created;await other.setContent(html);await page.waitForTimeout(250);
     const primary=await read(page),targetState=await read(other);await page.bringToFront();await page.waitForTimeout(250);
     row.controls.push({name,options,primary,targetState,restored:await read(page)});
    }catch(e){row.controls.push({name,options,error:String(e)});}finally{if(targetId)await root.send('Target.closeTarget',{targetId}).catch(()=>{});}
   }
   await root.detach();await session.detach();
  }
  if(engine==='webkit'){
   const actual=page._connection.toImpl(page).delegate._pageProxySession;
   try{await actual.send('Emulation.setActiveAndFocused',{active:false});await page.waitForTimeout(250);const hidden=await read(page);await actual.send('Emulation.setActiveAndFocused',{active:true});await page.waitForTimeout(250);row.controls.push({name:'native-Emulation.setActiveAndFocused',hidden,restored:await read(page)});}
   catch(e){row.controls.push({name:'native-Emulation.setActiveAndFocused',error:String(e)});}
  }
  if(chromiumNativeSession){await chromiumNativeSession.send('Emulation.setFocusEmulationEnabled',{enabled:true});await page.waitForTimeout(250);row.controls.push({name:'native-Emulation.setFocusEmulationEnabled-restore',restored:await read(page)});await chromiumNativeSession.detach();}
  row.after=await read(page);
 }catch(e){row.error=String(e);}finally{if(browser)await browser.close();}
 console.log(JSON.stringify(row));
}
})().catch(e=>{console.error(String(e));process.exitCode=1});
'''


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def protocol_child(output, parent, engines):
    import playwright
    package = Path(playwright.__file__).parent / 'driver/package'
    before = network_snapshot(); assert_private_network(before, parent, loopback_up=False)
    result = {'kind':'native-visibility-feasibility','runtime341Qualified':False,'fullAcceptance':False,
        'status':'COVERAGE_PENDING','sourceSha256':sha(__file__),'scope':'Actual native headless popup/engine protocol only; no SDK/app/native DOM override',
        'networkBefore':before,'cases':[],'installedPlaywrightBundleSha256':sha(package/'lib/coreBundle.js')}
    result['selectedEngines']=engines
    try:
        completed = subprocess.run([str(package.parent/'node'), '-e', PROTOCOL_PROBE, str(package), json.dumps(engines)],
                                   capture_output=True, text=True, timeout=45)
        result['nativeProcessExitCode'] = completed.returncode
        result['stderr'] = completed.stderr
        result['cases'] = [json.loads(line) for line in completed.stdout.splitlines() if line.startswith('{')]
        for row in result['cases']:
            states=[]
            for control in row.get('controls',[]):
                states.extend(control.get(name) for name in ('hidden','primary','targetState','restored') if control.get(name))
            row['nativeHiddenObserved'] = any(state['state']=='hidden' and state['hidden'] is True and
                not state['ownVisibilityGetter'] and not state['ownHiddenGetter'] and
                any(event['state']=='hidden' and event['hidden'] is True and event['trusted'] for event in state['events']) for state in states)
        if len(result['cases']) == len(engines) and all(row['nativeHiddenObserved'] for row in result['cases']):
            result['status']='NATIVE_HIDDEN_CALIBRATION_OBSERVED'
    except Exception as error:
        result['error']=str(error)
    finally:
        result['networkAfter']=network_snapshot();assert_private_network(result['networkAfter'],parent,loopback_up=False)
    return result


class NativeX11:
    def __init__(self, display):
        self.lib = ctypes.CDLL(ctypes.util.find_library('X11'))
        self.lib.XOpenDisplay.argtypes = [ctypes.c_char_p]
        self.lib.XOpenDisplay.restype = ctypes.c_void_p
        self.lib.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
        self.lib.XDefaultRootWindow.restype = ctypes.c_ulong
        self.lib.XQueryTree.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(ctypes.c_ulong),
            ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.POINTER(ctypes.c_ulong)), ctypes.POINTER(ctypes.c_uint)]
        self.lib.XFetchName.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(ctypes.c_void_p)]
        self.lib.XFree.argtypes = [ctypes.c_void_p]
        self.lib.XUnmapWindow.argtypes = self.lib.XMapRaised.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
        self.lib.XSync.argtypes = [ctypes.c_void_p, ctypes.c_int]
        self.lib.XCloseDisplay.argtypes = [ctypes.c_void_p]
        self.display = self.lib.XOpenDisplay(display.encode())
        assert self.display, 'Private authenticated X11 display could not open'

    def windows(self):
        root = self.lib.XDefaultRootWindow(self.display)
        parent, root_out = ctypes.c_ulong(), ctypes.c_ulong()
        children, count = ctypes.POINTER(ctypes.c_ulong)(), ctypes.c_uint()
        assert self.lib.XQueryTree(self.display, root, ctypes.byref(root_out), ctypes.byref(parent),
                                  ctypes.byref(children), ctypes.byref(count))
        result = []
        try:
            for index in range(count.value):
                value, name = children[index], ctypes.c_void_p()
                self.lib.XFetchName(self.display, value, ctypes.byref(name))
                title = ctypes.string_at(name).decode(errors='replace') if name.value else ''
                if name.value:
                    self.lib.XFree(name)
                result.append({'window': value, 'title': title})
        finally:
            if children:
                self.lib.XFree(children)
        return result

    def hide(self, window):
        self.lib.XUnmapWindow(self.display, window)
        self.lib.XSync(self.display, False)

    def show(self, window):
        self.lib.XMapRaised(self.display, window)
        self.lib.XSync(self.display, False)

    def close(self):
        self.lib.XCloseDisplay(self.display)


def child(output, parent):
    from playwright.sync_api import sync_playwright
    before = network_snapshot()
    assert_private_network(before, parent, loopback_up=False)
    assert before['loopbackFlags'] == 8
    result = {'kind': 'native-visibility-feasibility', 'runtime341Qualified': False, 'fullAcceptance': False,
              'status': 'COVERAGE_PENDING', 'sourceSha256': sha(__file__), 'cases': [],
              'scope': 'Inline document and native authenticated dummy-X11 window unmap/map only',
              'networkBefore': before, 'hostDeviceOrVtAccessRequested': False}
    display_number = 1000 + secrets.randbelow(8000)
    display, socket = ':' + str(display_number), Path('/tmp/.X11-unix/X' + str(display_number))
    x11_directory_preexisting = socket.parent.exists()
    assert not socket.exists() and not Path('/tmp/.X' + str(display_number) + '-lock').exists()
    config, auth, log = output / 'dummy.conf', output / 'private.Xauthority', output / 'Xorg.log'
    config.write_text(XORG_CONFIG)
    cookie = secrets.token_bytes(16)
    fields = [b'', str(display_number).encode(), b'MIT-MAGIC-COOKIE-1', cookie]
    auth.write_bytes(struct.pack('>H', 65535) + b''.join(struct.pack('>H', len(value)) + value for value in fields))
    auth.chmod(0o600)
    command = ['/usr/bin/Xorg', display, '-config', str(config), '-auth', str(auth),
               '-logfile', str(log), '-nolisten', 'tcp', '-novtswitch', '-sharevts', '-noreset', '-quiet']
    proc, x11 = None, None
    try:
        with (output / 'Xorg.stderr').open('wb') as stream:
            proc = subprocess.Popen(command, stdout=stream, stderr=stream, start_new_session=True)
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline and proc.poll() is None and not socket.exists():
            time.sleep(.05)
        result['xorg'] = {'command': command, 'exitCodeAtReadiness': proc.poll(), 'socketReady': socket.exists(),
                          'configSha256': sha(config), 'logPath': str(log), 'authentication': 'unique-local-MIT-cookie-not-recorded'}
        if proc.poll() is not None or not socket.exists():
            result['error'] = 'Installed private dummy Xorg did not start; no permission/device/VT escalation attempted'
            return result
        os.environ.update(DISPLAY=display, XAUTHORITY=str(auth))
        x11 = NativeX11(display)
        with sync_playwright() as playwright:
            for engine in ('chromium', 'firefox', 'webkit'):
                row = {'engine': engine, 'nativeHiddenObserved': False, 'transport': 'native-XUnmapWindow-XMapRaised',
                       'getterOrTimerOverrides': False, 'syntheticVisibilityEvents': False, 'blocked': []}
                browser = None
                try:
                    launch = {'headless': False}
                    if engine == 'chromium':
                        launch.update(executable_path='/tmp/chromium', args=['--no-sandbox', '--disable-dev-shm-usage'],
                                      ignore_default_args=['--disable-backgrounding-occluded-windows'])
                    browser = getattr(playwright, engine).launch(**launch)
                    row['browserVersion'] = browser.version
                    context = browser.new_context(service_workers='block')
                    context.route('**/*', lambda route: (row['blocked'].append(route.request.url), route.abort()))
                    if hasattr(context, 'route_web_socket'):
                        context.route_web_socket('**/*', lambda connection: connection.close())
                    page = context.new_page()
                    title = 'qa-native-visibility-' + engine
                    page.set_content('<!doctype html><title>' + title + '</title><script>'
                        'window.visibilityEvents=[];document.addEventListener("visibilitychange",e=>visibilityEvents.push('
                        '{state:document.visibilityState,hidden:document.hidden,trusted:e.isTrusted,at:Date.now()}));'
                        '</script><p>Native visibility calibration only</p>')
                    def read():
                        return page.evaluate('''() => ({state:document.visibilityState,hidden:document.hidden,
                          focused:document.hasFocus(),events:visibilityEvents.slice(),
                          ownVisibilityGetter:Object.hasOwn(document,'visibilityState'),
                          ownHiddenGetter:Object.hasOwn(document,'hidden'),
                          visibilityGetter:Function.prototype.toString.call(Object.getOwnPropertyDescriptor(Document.prototype,'visibilityState').get)})''')
                    page.wait_for_timeout(250)
                    row['before'] = read()
                    windows = x11.windows(); matches = [value for value in windows if title in value['title']]
                    row['windows'] = windows
                    assert len(matches) == 1, 'Choose exactly one actual native browser window'
                    window = matches[0]['window']
                    x11.hide(window)
                    page.wait_for_timeout(500)
                    row['hidden'] = read()
                    x11.show(window)
                    page.wait_for_timeout(500)
                    row['restored'] = read()
                    row['nativeHiddenObserved'] = (row['before']['state'] == 'visible' and
                        row['hidden']['state'] == 'hidden' and row['hidden']['hidden'] is True and
                        any(value['state'] == 'hidden' and value['hidden'] and value['trusted'] for value in row['hidden']['events']) and
                        row['restored']['state'] == 'visible' and row['restored']['hidden'] is False and
                        not any(state['ownVisibilityGetter'] or state['ownHiddenGetter'] for state in (row['before'], row['hidden'], row['restored'])))
                except Exception as error:
                    row['error'] = str(error)
                finally:
                    if browser:
                        browser.close()
                result['cases'].append(row)
    except Exception as error:
        result['error'] = str(error)
    finally:
        if x11:
            x11.close()
        if proc and proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL); proc.wait(timeout=5)
        auth.unlink(missing_ok=True)
        if not x11_directory_preexisting and socket.parent.exists():
            try:
                socket.parent.rmdir()  # Only an empty directory this probe caused to be created.
            except OSError:
                pass
        result['xorgCleanup'] = {'ownChildExited': proc is None or proc.poll() is not None,
                                'uniqueSocketRemoved': not socket.exists(), 'privateCookieRemoved': not auth.exists()}
        result['networkAfter'] = network_snapshot()
        assert_private_network(result['networkAfter'], parent, loopback_up=False)
        if len(result['cases']) == 3 and all(row['nativeHiddenObserved'] for row in result['cases']):
            result['status'] = 'NATIVE_HIDDEN_CALIBRATION_OBSERVED'
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--inside', action='store_true')
    parser.add_argument('--protocol-only', action='store_true')
    parser.add_argument('--engine', choices=('chromium','firefox','webkit'), action='append')
    args = parser.parse_args(); output = args.output.resolve()
    if args.inside:
        parent = json.loads(os.environ['QA341_VISIBILITY_PARENT'])
        result = protocol_child(output, parent, args.engine or ['chromium','firefox','webkit']) if args.protocol_only else child(output, parent)
        (output/'visibility-native.json').write_text(json.dumps(result, indent=2)+'\n')
        return 0
    output.mkdir(parents=True, exist_ok=False)
    before, source_hash = network_snapshot(), sha(__file__)
    env = dict(os.environ, QA341_VISIBILITY_PARENT=json.dumps(before))
    command = ['unshare', '--user', '--map-root-user', '--net', sys.executable,
               str(Path(__file__).resolve()), '--output', str(output), '--inside']
    if args.protocol_only:command.append('--protocol-only')
    for engine in args.engine or []:command.extend(['--engine',engine])
    code = subprocess.call(command, env=env)
    after = network_snapshot(); path = output/'visibility-native.json'
    result = json.loads(path.read_text()) if path.exists() else {'kind':'native-visibility-feasibility',
        'status':'COVERAGE_PENDING', 'runtime341Qualified':False, 'error':'Private child did not complete'}
    result['parentIsolation'] = {'before':before,'after':after,'unchanged':before==after}
    result['sourceUnchanged'] = source_hash == sha(__file__)
    result['processExitCode'] = code
    path.write_text(json.dumps(result, indent=2)+'\n')
    assert before == after and result['sourceUnchanged'], 'Parent isolation/source changed'
    print(json.dumps({'receipt':str(path),'status':result['status'],'cases':len(result.get('cases',[]))}))
    return code


if __name__ == '__main__':
    raise SystemExit(main())
