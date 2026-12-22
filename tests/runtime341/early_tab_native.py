"""Original-artifact native tab races; capability failures never qualify a case.

The side channel controls only an owned native WebKit page proxy. Chromium and
Firefox use owned-window X11 unmap/map under the admitted private Xvfb display.
That control is a native window transition, not a claimed tab switch. No visibility
getter, hidden flag, timer, SDK method or visibility event is fabricated.
"""
import argparse
import copy
import ctypes
import ctypes.util
from collections import Counter
import hashlib
import importlib.metadata
import json
import os
import re
import select
import secrets
import shutil
import struct
import subprocess
import sys
import time
from datetime import datetime,timedelta,timezone
from pathlib import Path
from urllib.parse import urlsplit
from contextlib import nullcontext

from native_http import enable_private_loopback, network_snapshot, assert_private_network
from artifact_attestation import attest_fixtures,read_file,sha256,git
from artifact_browser import fixture_page
from native_assets import load_gpt
from native_browser import CONSENT,OBSERVER,advance,until
from native_qualification import case_binding,_native_ledger,harness_files,source_identity
from synthetic_responses import bind_gam_wire,decode_gam_request,filled_gam_response,ortb_banner_response,ortb_request

ORIGIN='https://qa341-native-tabs.example.invalid'
PAGE=ORIGIN+'/original/implementation.html'
INITIAL_POLICY={'kind':'reviewed-archived-ZIP-and-dispatch-source-classification',
    'reference':'runtime/.generated/initial-hidden3401-baseline/comparison.json',
    'comparisonSha256':'9414b3bc2d9f15e3fe9ec44073328bacdf71fe78c403ffc4810b7949498be337',
    'archivedOriginalZipSha256':'3a441b8b54157bc558fc20df27d7a233cb9a22dfd0cefe4ae70cde7834780a35',
    'canonicalInitialDispatchSha256':'19b8b41daa8edb273ba0dc783719291bcbff8a9f6eaefb84661aad00e91b204d',
    'native3401ExecutionClaimed':False,
    'rule':'One CMP-authorized INITIAL per current position may load hidden; automatic hidden refresh remains forbidden.'}


class PrivateXvfb:
    """Created only inside the caller's admitted offline user/network namespace."""
    def __init__(self,output):self.output=Path(output);self.process=None
    def __enter__(self):
        binary=shutil.which('Xvfb');assert binary,'Actual headed capability unavailable: installed Xvfb is required, no install/escalation fallback'
        self.number=1000+secrets.randbelow(8000);self.display=':'+str(self.number)
        self.socket=Path('/tmp/.X11-unix/X'+str(self.number));assert not self.socket.exists()
        self.directory_preexisting=self.socket.parent.exists()
        self.auth=self.output/'native-private.Xauthority';cookie=secrets.token_bytes(16)
        fields=[b'',str(self.number).encode(),b'MIT-MAGIC-COOKIE-1',cookie]
        self.auth.write_bytes(struct.pack('>H',65535)+b''.join(struct.pack('>H',len(v))+v for v in fields));self.auth.chmod(0o600)
        self.log=(self.output/'Xvfb.stderr').open('wb')
        command=[binary,self.display,'-screen','0','1280x900x24','-nolisten','tcp','-auth',str(self.auth)]
        try:
            self.process=subprocess.Popen(command,stdout=self.log,stderr=self.log,start_new_session=True)
            deadline=time.monotonic()+8
            while time.monotonic()<deadline and self.process.poll() is None and not self.socket.exists():time.sleep(.05)
            assert self.process.poll() is None and self.socket.exists(),'Private Xvfb did not start; no host/display/device/escalation fallback'
            assert os.readlink('/proc/'+str(self.process.pid)+'/ns/net')==os.readlink('/proc/self/ns/net'),'Xvfb escaped the admitted private network namespace'
            self.prior_environment={key:os.environ.get(key) for key in ('DISPLAY','XAUTHORITY','QA341_PRIVATE_XVFB_PID')}
            os.environ.update(DISPLAY=self.display,XAUTHORITY=str(self.auth),QA341_PRIVATE_XVFB_PID=str(self.process.pid))
            self.proof={'command':command,'nativeNamespace':os.readlink('/proc/self/ns/net'),
                        'userNamespace':os.readlink('/proc/self/ns/user'),'auth':'private-MIT-cookie-not-recorded','unixOnly':True}
            return self
        except Exception:self.__exit__();raise
    def __exit__(self,*_args):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:self.process.kill();self.process.wait(timeout=5)
        if hasattr(self,'log'):self.log.close()
        if hasattr(self,'auth'):self.auth.unlink(missing_ok=True)
        if hasattr(self,'prior_environment'):
            for key,value in self.prior_environment.items():
                if value is None:os.environ.pop(key,None)
                else:os.environ[key]=value
        if hasattr(self,'socket') and not self.directory_preexisting:
            try:self.socket.parent.rmdir()
            except OSError:pass


class NativeBrowserBridge:
    def __init__(self, engine, root, output, *, headful=False):
        import playwright
        assert importlib.metadata.version('playwright') == '1.62.0', 'Choose pinned Playwright1.62.0'
        self.engine, self.root, self.output = engine, Path(root), Path(output)
        self.package = Path(playwright.__file__).parent / 'driver/package'
        self.sequence, self.process = 0, None
        self.headful, self.log = headful, None

    def __enter__(self):
        args = [str(self.package.parent/'node'), str(self.root/'tests/runtime341/native_visibility_bridge.mjs'),
                '--engine',self.engine,'--playwright-package',str(self.package)]
        if self.headful:args.append('--headful')
        self.log = (self.output/'native-bridge.stderr').open('w')
        try:
            self.process = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                stderr=self.log, text=True, bufsize=1, start_new_session=True)
            self.ready = self.read(30)
            if self.ready.get('ready') is not True:
                raise AssertionError(self.ready.get('error','Native bridge did not admit its owned browser'))
            assert self.ready['engine'] == self.engine and self.ready['playwrightVersion'] == '1.62.0'
            assert self.ready['endpoint'].startswith('ws://127.0.0.1:'), 'Bridge endpoint escaped its private loopback'
        except Exception:
            self.__exit__();raise
        return self

    def read(self, timeout=10):
        assert select.select([self.process.stdout],[],[],timeout)[0], 'Owned native bridge response timed out'
        line = self.process.stdout.readline()
        assert line, 'Owned native bridge exited without a response'
        return json.loads(line)

    def call(self, command, page=None, **fields):
        self.sequence += 1
        request = {'id':self.sequence,'command':command,**fields}
        if page is not None:request.update(pageGuid=page._impl_obj._guid,url=page.url)
        self.process.stdin.write(json.dumps(request)+'\n');self.process.stdin.flush()
        result = self.read()
        assert result.get('id') == self.sequence and result.get('ok') is True, result.get('error','Native bridge request was rejected')
        return result

    def __exit__(self, *_args):
        try:
            if self.process and self.process.poll() is None:
                try:self.call('close')
                except Exception: self.process.terminate()
                try:self.process.wait(timeout=10)
                except subprocess.TimeoutExpired:self.process.kill();self.process.wait(timeout=5)
        finally:
            if self.log:self.log.close()


VISIBILITY_OBSERVER = r'''(() => {
  window.__qaNativeVisibility=[];
  document.addEventListener('visibilitychange',e=>__qaNativeVisibility.push({
    state:document.visibilityState,hidden:document.hidden,trusted:e.isTrusted,at:Date.now()}));
})();'''


def visibility(page):
    return page.evaluate('''() => ({state:document.visibilityState,hidden:document.hidden,
      ownState:Object.hasOwn(document,'visibilityState'),ownHidden:Object.hasOwn(document,'hidden'),
      getter:Function.prototype.toString.call(Object.getOwnPropertyDescriptor(Document.prototype,'visibilityState').get),
      events:__qaNativeVisibility.slice()})''')


def select_owned_x11_window(inventory,expected_title,page_geometry,root_geometry,*,retained=None,currently_hidden=False):
    """Pure admission check; it never creates a native-visibility observation."""
    def normal_owned(entry):
        return entry['pidOwned'] is True and entry['windowClass']==1 and entry['overrideRedirect'] is False
    visible=[entry for entry in inventory if normal_owned(entry) and entry['mapState']==2]
    if retained is None:
        assert not currently_hidden and len(visible)==1,'Expected exactly one visible normal PID-owned original browser window: '+json.dumps(inventory)
        selected=visible[0]
    else:
        matches=[entry for entry in inventory if entry['window']==retained['window'] and entry['pid']==retained['pid']]
        assert len(matches)==1 and normal_owned(matches[0]),'Retained original native window lost its exact PID/window identity'
        selected=matches[0]
        assert selected['mapState']==(0 if currently_hidden else 2),'Retained original native window changed its native mapped state'
        assert visible==([] if currently_hidden else [selected]),'Native window control became ambiguous after original admission'
    assert isinstance(expected_title,str) and expected_title,'The exact original page must retain its document title'
    title=selected['title']
    assert title is None or isinstance(title,str),'Native X11 title has an invalid representation'
    assert title in (None,'') or expected_title in title,'Nonempty native window title does not identify the original page'
    assert all(type(page_geometry.get(key)) is int and page_geometry[key]>0
               for key in ('innerWidth','innerHeight','outerWidth','outerHeight')),'Native original page geometry is unavailable'
    geometry=selected['geometry']
    assert all(type(geometry.get(key)) is int for key in ('x','y','width','height')),'Native X11 window geometry is unavailable'
    assert all(type(root_geometry.get(key)) is int and root_geometry[key]>0 for key in ('width','height')),'Private Xvfb root geometry is unavailable'
    assert geometry['width']==page_geometry['outerWidth'] and geometry['height']==page_geometry['outerHeight'], 'Native window outer geometry does not bind the one original page'
    assert geometry['width']>=page_geometry['innerWidth'] and geometry['height']>=page_geometry['innerHeight'], 'Native window cannot contain the original viewport'
    assert geometry['x']<root_geometry['width'] and geometry['y']<root_geometry['height'] and geometry['x']+geometry['width']>0 and geometry['y']+geometry['height']>0,'Native window does not intersect its private Xvfb display'
    reason='sole-owned-normal-window-with-empty-title' if title in (None,'') else 'sole-owned-normal-window-with-original-title'
    return selected,reason


class OwnedX11Window:
    """Only the admitted private Xvfb and a descendant of our owned browser PID."""
    class Attributes(ctypes.Structure):
        _fields_=[('x',ctypes.c_int),('y',ctypes.c_int),('width',ctypes.c_int),('height',ctypes.c_int),
            ('border_width',ctypes.c_int),('depth',ctypes.c_int),('visual',ctypes.c_void_p),('root',ctypes.c_ulong),
            ('window_class',ctypes.c_int),('bit_gravity',ctypes.c_int),('win_gravity',ctypes.c_int),('backing_store',ctypes.c_int),
            ('backing_planes',ctypes.c_ulong),('backing_pixel',ctypes.c_ulong),('save_under',ctypes.c_int),('colormap',ctypes.c_ulong),
            ('map_installed',ctypes.c_int),('map_state',ctypes.c_int),('all_event_masks',ctypes.c_long),
            ('your_event_mask',ctypes.c_long),('do_not_propagate_mask',ctypes.c_long),('override_redirect',ctypes.c_int),('screen',ctypes.c_void_p)]

    def __init__(self,bridge,page):
        assert bridge.headful,'X11 control requires the admitted private headful lane'
        xvfb=int(os.environ['QA341_PRIVATE_XVFB_PID']);display=os.environ['DISPLAY']
        assert display.startswith(':') and display[1:].isdigit() and Path(os.environ['XAUTHORITY']).is_file()
        current_ns=os.readlink('/proc/self/ns/net')
        assert os.readlink('/proc/'+str(xvfb)+'/ns/net')==current_ns
        assert Path('/proc/'+str(xvfb)+'/comm').read_text().strip()=='Xvfb'
        self.browser_pid=bridge.ready['browserPid'];assert type(self.browser_pid) is int and self.browser_pid>1
        self.bridge,self.page=bridge,page
        self.lib=ctypes.CDLL(ctypes.util.find_library('X11'))
        ptr=ctypes.c_void_p;ul=ctypes.c_ulong
        self.lib.XOpenDisplay.argtypes=[ctypes.c_char_p];self.lib.XOpenDisplay.restype=ptr
        self.lib.XDefaultRootWindow.argtypes=[ptr];self.lib.XDefaultRootWindow.restype=ul
        self.lib.XQueryTree.argtypes=[ptr,ul,ctypes.POINTER(ul),ctypes.POINTER(ul),ctypes.POINTER(ctypes.POINTER(ul)),ctypes.POINTER(ctypes.c_uint)]
        self.lib.XInternAtom.argtypes=[ptr,ctypes.c_char_p,ctypes.c_int];self.lib.XInternAtom.restype=ul
        self.lib.XGetWindowProperty.argtypes=[ptr,ul,ul,ctypes.c_long,ctypes.c_long,ctypes.c_int,ul,ctypes.POINTER(ul),ctypes.POINTER(ctypes.c_int),ctypes.POINTER(ul),ctypes.POINTER(ul),ctypes.POINTER(ptr)]
        self.lib.XGetWindowAttributes.argtypes=[ptr,ul,ctypes.POINTER(self.Attributes)]
        self.lib.XFetchName.argtypes=[ptr,ul,ctypes.POINTER(ptr)]
        self.lib.XFree.argtypes=[ptr];self.lib.XCloseDisplay.argtypes=[ptr]
        self.lib.XUnmapWindow.argtypes=self.lib.XMapRaised.argtypes=[ptr,ul]
        self.lib.XSync.argtypes=[ptr,ctypes.c_int]
        self.display=self.lib.XOpenDisplay(display.encode());assert self.display,'Private authenticated X display unavailable'
        try:
            self.atom=self.lib.XInternAtom(self.display,b'_NET_WM_PID',True);assert self.atom,'Owned browser exposes no native window PID'
            root=self.lib.XDefaultRootWindow(self.display);attrs=self.Attributes()
            assert self.lib.XGetWindowAttributes(self.display,root,ctypes.byref(attrs))
            self.root_geometry={'width':attrs.width,'height':attrs.height}
            self.expected_title=page.title()
            self.page_geometry=page.evaluate('''() => ({innerWidth,innerHeight,outerWidth,outerHeight})''')
            viewport=page.viewport_size
            assert viewport and self.page_geometry['innerWidth']==viewport['width'] and self.page_geometry['innerHeight']==viewport['height'],'The one original page no longer has its authored test viewport'
            admitted=bridge.call('prepare',page)
            assert admitted['ownedPageCount']==1,'X11 admission requires one exact owned original page GUID and URL'
            inventory=self.inventory()
            selected,reason=select_owned_x11_window(inventory,self.expected_title,self.page_geometry,self.root_geometry)
            self.window=selected['window'];self.pid=selected['pid']
            self.proof={'control':'native-owned-X11-window-unmap-map','window':self.window,'windowPid':self.pid,
                'browserPid':self.browser_pid,'xvfbPid':xvfb,'display':display,'networkNamespace':current_ns,
                'title':selected['title'],'admissionReason':reason,'originalPageTitle':self.expected_title,
                'originalPageGeometry':self.page_geometry,'rootGeometry':self.root_geometry,'windowGeometry':selected['geometry'],
                'pageGuid':admitted['pageGuid'],'pageUrl':admitted['url'],'tabSwitchClaimed':False,'inventory':inventory}
        except Exception:self.close();raise

    def inventory(self):
        ptr=ctypes.c_void_p;ul=ctypes.c_ulong
        root=self.lib.XDefaultRootWindow(self.display);root_out,parent=ul(),ul();children=ctypes.POINTER(ul)();count=ctypes.c_uint()
        assert self.lib.XQueryTree(self.display,root,ctypes.byref(root_out),ctypes.byref(parent),ctypes.byref(children),ctypes.byref(count))
        result=[]
        try:
            for index in range(count.value):
                window=children[index];actual_type,remaining,nitems=ul(),ul(),ul();actual_format=ctypes.c_int();data=ptr()
                status=self.lib.XGetWindowProperty(self.display,window,self.atom,0,1,False,6,ctypes.byref(actual_type),ctypes.byref(actual_format),ctypes.byref(nitems),ctypes.byref(remaining),ctypes.byref(data))
                pid=None
                try:
                    if status==0 and actual_type.value==6 and actual_format.value==32 and nitems.value==1 and remaining.value==0 and data.value:
                        pid=ctypes.cast(data,ctypes.POINTER(ul))[0]
                finally:
                    if data.value:self.lib.XFree(data)
                attrs=self.Attributes();assert self.lib.XGetWindowAttributes(self.display,window,ctypes.byref(attrs))
                title_ptr=ptr();self.lib.XFetchName(self.display,window,ctypes.byref(title_ptr))
                title=ctypes.string_at(title_ptr).decode(errors='replace') if title_ptr.value else None
                if title_ptr.value:self.lib.XFree(title_ptr)
                result.append({'window':window,'pid':pid,'pidOwned':bool(pid and self.owned_pid(pid)),
                    'mapState':attrs.map_state,'title':title,'windowClass':attrs.window_class,'overrideRedirect':bool(attrs.override_redirect),
                    'geometry':{'x':attrs.x,'y':attrs.y,'width':attrs.width,'height':attrs.height}})
        finally:
            if children:self.lib.XFree(children)
        return result

    def owned_pid(self,pid):
        seen=set()
        while pid>1 and pid not in seen:
            seen.add(pid)
            if os.readlink('/proc/'+str(pid)+'/ns/net')!=os.readlink('/proc/self/ns/net'):return False
            if pid==self.browser_pid:return True
            status=Path('/proc/'+str(pid)+'/status').read_text()
            pid=int(next(line.split(':',1)[1] for line in status.splitlines() if line.startswith('PPid:')).strip())
        return False

    def set_hidden(self,hidden):
        admitted=self.bridge.call('prepare',self.page)
        assert admitted['ownedPageCount']==1,'X11 control requires one exact owned native page, never an ambiguous multi-tab window'
        assert admitted['pageGuid']==self.proof['pageGuid'] and admitted['url']==self.proof['pageUrl'],'Native control no longer owns the exact original page GUID and URL'
        assert self.owned_pid(self.pid),'Native window no longer belongs to the owned browser'
        inventory=self.inventory()
        selected,reason=select_owned_x11_window(inventory,self.expected_title,self.page_geometry,self.root_geometry,
            retained={'window':self.window,'pid':self.pid},currently_hidden=not hidden)
        (self.lib.XUnmapWindow if hidden else self.lib.XMapRaised)(self.display,self.window)
        self.lib.XSync(self.display,False)
        return {**self.proof,'hidden':hidden,'title':selected['title'],'admissionReason':reason,'inventory':inventory,
                'pageGuid':admitted['pageGuid'],'pageUrl':admitted['url']}

    def close(self):
        if getattr(self,'display',None):self.lib.XCloseDisplay(self.display);self.display=None


class NativeVisibility:
    def __init__(self, bridge, page):
        self.bridge,self.page,self.popup = bridge,page,None
        self.prepared = bridge.call('prepare',page)
        if bridge.headful and bridge.engine!='webkit':
            assert self.prepared['ownedPageCount']==1,'Native X11 control requires one exact owned original page'
            self.window=OwnedX11Window(bridge,page)
        else:self.window=None
        self.baseline = visibility(page)
        assert self.baseline['state'] == 'visible' and not self.baseline['hidden'], 'Initial native page is not visible'
        self.controls=[]

    def hide(self):
        before = visibility(self.page)
        if self.bridge.engine == 'webkit':
            control=self.bridge.call('webkit-active',self.page,active=False)
        elif self.window:control=self.window.set_hidden(True)
        else:
            with self.page.expect_popup() as created:self.page.evaluate("window.open('about:blank','_blank')")
            self.popup=created.value;self.popup.bring_to_front()
            control={'control':'actual-popup-tab-and-native-bringToFront'}
        self.page.wait_for_timeout(150)
        after=visibility(self.page)
        self.controls.append({'action':'hide','nativeControl':control,'before':before,'after':after})
        assert (after['state']=='hidden' and after['hidden'] is True and after['getter']==self.baseline['getter']
                and not after['ownState'] and not after['ownHidden'] and
                any(e['state']=='hidden' and e['hidden'] is True and e['trusted'] for e in after['events'][len(before['events']):])), 'Native hidden capability unavailable; never replace it with a DOM override/event'
        return after

    def show(self):
        before=visibility(self.page)
        if self.bridge.engine=='webkit':control=self.bridge.call('webkit-active',self.page,active=True)
        elif self.window:control=self.window.set_hidden(False)
        else:
            self.page.bring_to_front();control={'control':'native-original-tab-bringToFront'}
            if self.popup:self.popup.close();self.popup=None
        self.page.wait_for_timeout(150)
        after=visibility(self.page)
        self.controls.append({'action':'show','nativeControl':control,'before':before,'after':after})
        assert (after['state']=='visible' and after['hidden'] is False and after['getter']==self.baseline['getter']
                and not after['ownState'] and not after['ownHidden'] and
                any(e['state']=='visible' and not e['hidden'] and e['trusted'] for e in after['events'][len(before['events']):])), 'Actual native visible restoration was not observed'
        return after

    def close(self):
        if self.window:self.window.close()


def inline_bridge(root, output, engine, *, headful=False):
    from playwright.sync_api import sync_playwright
    row={'kind':'native-early-tab-bridge-calibration','runtime341Qualified':False,'fullAcceptance':False,
         'engine':engine,'passed':False,'scope':'Inline native-visibility control only, no SDK/application'}
    try:
        with NativeBrowserBridge(engine,root,output,headful=headful) as bridge, sync_playwright() as playwright:
            browser=getattr(playwright,engine).connect(bridge.ready['endpoint'])
            context=browser.new_context(service_workers='block')
            context.route('**/*',lambda route:route.abort())
            page=context.new_page();page.set_content('<!doctype html><title>Native control bridge calibration</title>')
            page.evaluate(VISIBILITY_OBSERVER)
            controller=NativeVisibility(bridge,page);controller.hide();controller.show()
            row.update(passed=True,bridge=bridge.ready,controls=controller.controls)
            controller.close()
            context.close();browser.close()
    except Exception as error:row['error']=str(error)
    return row


def execution_hashes(root):
    result=harness_files(root)
    name='tests/runtime341/native_visibility_bridge.mjs'
    result[name]=sha256(read_file(Path(root)/name))
    return result


def parent_topology_proof(before,after):
    """Keep raw /proc/net/dev digests while comparing stable network facts."""
    required={'networkNamespace','userNamespace','interfaces','devicesSha256','routesSha256',
              'ipv6RoutesSha256','routes','ipv6Routes','loopbackFlags','loopbackUp'}
    assert required<=set(before) and set(before)==set(after),'Parent snapshot fields are missing or changed'
    for sample in (before,after):
        for key,prefix in (('networkNamespace','net'),('userNamespace','user')):
            assert re.fullmatch(prefix+r':\[[0-9]+\]',str(sample[key])),'Parent namespace identity is invalid'
        names=sample['interfaces']
        assert isinstance(names,list) and names and all(isinstance(name,str) and name for name in names) and names==sorted(set(names)) and 'lo' in names,'Parent interface identities are invalid'
        assert type(sample['loopbackFlags']) is int and sample['loopbackFlags']>=0 and sample['loopbackFlags']&8,'Parent loopback flags are invalid'
        assert type(sample['loopbackUp']) is bool and sample['loopbackUp']==bool(sample['loopbackFlags']&1),'Parent loopback state contradicts its flags'
        assert isinstance(sample['devicesSha256'],str) and re.fullmatch(r'[a-f0-9]{64}',sample['devicesSha256']),'Raw parent device-counter digest is invalid'
        for digest,text in (('routesSha256','routes'),('ipv6RoutesSha256','ipv6Routes')):
            assert isinstance(sample[text],str) and sample[digest]==sha256(sample[text].encode()),'Parent route text does not match its retained digest'
    project=lambda value:{key:item for key,item in value.items() if key!='devicesSha256'}
    first,last=project(before),project(after)
    digest=lambda value:sha256(json.dumps(value,sort_keys=True,separators=(',',':'),allow_nan=False).encode())
    return {'before':before,'after':after,'unchanged':before==after,
        'topologyUnchanged':first==last,'devicesDigestChanged':before['devicesSha256']!=after['devicesSha256'],
        'comparison':{'schemaVersion':1,'kind':'all-network-facts-except-proc-net-dev-full-counter-digest',
                      'excludedFields':['devicesSha256'],'beforeSha256':digest(first),'afterSha256':digest(last)}}


def checkpoint(page,row):
    return {'state':page.evaluate('__qa341.read()'),'wire':copy.deepcopy(row['wire']),
            'bidderRequests':copy.deepcopy(row['bidderRequests']),'visibility':visibility(page)}


def saved_refresh_policy(artifact):
    core=artifact['config']['core'];global_policy=core.get('globalRefresh',{})
    namespace=artifact['coreInventoryNamespace']
    dom_key=namespace=='publisher-dom' or namespace=='shared-key-set' and artifact['mode']['projection']=='gam-only'
    key=lambda code:artifact['logicalBindings'][code]['domId'] if dom_key else code
    policies={code:{**global_policy,**core.get('adUnitRules',{}).get(key(code),{}).get('refresh',{})}
              for code in artifact['logicalBindings']}
    eligible={code for code,policy in policies.items() if policy.get('enabled') is True}
    assert eligible and all(policies[code].get('minSeconds')==30 for code in eligible),'Require genuine saved natural30-second refresh targets'
    sticky=artifact['roles'].get('stickyLogicalId')
    if sticky:
        assert global_policy.get('enabled') is False and eligible=={sticky},'Sticky lane must retain global refresh OFF and only the saved Sticky override ON'
    return policies,eligible


def native_refresh_targets(state,artifact,eligible):
    result={}
    for slot in state['nativeSlots']:
        matches=[code for code,binding in artifact['logicalBindings'].items()
                 if slot['path']==binding['gamPath'] and binding['domId'] in slot['ancestorIds']]
        assert len(matches)==1,'Native refresh eligibility must bind one original authored DOM/GAM path'
        result[slot['nativeId']]=matches[0]
    assert len(result)==len(artifact['logicalBindings']) and set(result.values())==set(artifact['logicalBindings'])
    return result,{native_id for native_id,code in result.items() if code in eligible}


def run_original_case(browser,bridge,root,artifact,program,name,engine):
    assert name in ('early-load-hidden','refresh-hidden')
    files=Path(artifact['filesDir'])
    original={key:read_file(files/key,expected=value['sha256']) for key,value in artifact['files'].items()}
    html=fixture_page(original['implementation.html'],program,artifact['logicalBindings'])
    gpt,gpt_pin=load_gpt(root)
    row={'schemaVersion':1,'kind':'runtime341-native-early-tab-case','runtime341Qualified':False,'fullAcceptance':False,
         'engine':engine,'program':program,'case':name,'binding':case_binding(artifact,program),'passed':False,
         'scope':'Original wrapper native page-visibility request races only','transport':'Original exact bytes fulfilled in physically offline namespace',
         'checks':[],'resources':[],'bidderRequests':[],'wire':[],'blocked':[],'errors':[],'gptPin':gpt_pin,
         'fixturePage':{'originalHtmlSha256':sha256(original['implementation.html']),'servedHtmlSha256':sha256(html.encode()),
                        'changes':['select-original-program','synthetic-container-geometry']}}
    is_on=artifact['mode']['effectivePrebid']
    policies,eligible=saved_refresh_policy(artifact)
    row['savedRefreshPolicies']=policies;row['refreshEligibleLogicalIds']=sorted(eligible)
    held=[];phase={'value':'initial'}
    context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block')
    page=context.new_page();controller=None
    def check(value,message):
        row['checks'].append({'passed':bool(value),'message':message})
        if not value:raise AssertionError(message)
    def resource(kind,url,data):row['resources'].append({'kind':kind,'url':url,'sha256':sha256(data),'byteSize':len(data)})
    def fulfill_bid(route,body,bidder):
        route.fulfill(content_type='application/json',headers={'access-control-allow-origin':ORIGIN,
            'access-control-allow-credentials':'true','access-control-allow-headers':'*','access-control-allow-methods':'POST'},
            body=json.dumps(ortb_banner_response(body,bidder=bidder,price=1.5 if bidder=='openx' else 1.25)))
    def route(intercepted):
        request,url=intercepted.request,intercepted.request.url;parsed=urlsplit(url)
        if url==PAGE:intercepted.fulfill(content_type='text/html',body=html)
        elif url==ORIGIN+'/original/'+program:
            resource('wrapper',url,original[program]);intercepted.fulfill(content_type='application/javascript',body=original[program])
        elif url==ORIGIN+'/original/prebid.js' and is_on:
            resource('sdk',url,original['prebid.js']);intercepted.fulfill(content_type='application/javascript',body=original['prebid.js'])
        elif url in gpt:
            resource('gpt',url,gpt[url]);intercepted.fulfill(content_type='application/javascript',body=gpt[url])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.method=='OPTIONS':
                intercepted.fulfill(status=204,headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true',
                    'access-control-allow-headers':'*','access-control-allow-methods':'POST'});return
            body=ortb_request(request);bidder='openx' if 'openx.net' in url else 'pubmatic'
            row['bidderRequests'].append({'phase':phase['value'],'bidder':bidder,'requestId':body.get('id'),
                'impressionIds':[value['id'] for value in body['imp']]})
            if phase['value']=='awaiting-refresh':held.append((intercepted,body,bidder))
            else:fulfill_bid(intercepted,body,bidder)
        elif '/gampad/ads' in parsed.path:
            wire=decode_gam_request(request);row['wire'].append(wire)
            captured=page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>
              [s.getSlotElementId(),{path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            state=page.evaluate('__qa341.read()');bids={bid.get('adId'):bid for bid in state['seenNativeBids']};responses=[]
            for native_id,entry in bind_gam_wire(wire,captured):
                ad_id=entry['targeting'].get('hb_adid',[None])[0];bid=bids.get(ad_id)
                size=[bid['width'],bid['height']] if bid else next(iter(captured[native_id]['sizes']),[300,250])
                responses.append(filled_gam_response([native_id],paths={native_id:captured[native_id]['path']},ad_ids={native_id:ad_id},sizes={native_id:size}))
            intercepted.fulfill(content_type='text/plain; charset=utf-8',headers={'access-control-allow-origin':ORIGIN,
                'access-control-allow-credentials':'true'},body=''.join(responses))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file'):
            intercepted.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},
                body=json.dumps({'dataAsOf':'2026-12-21','conversions':{'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
        else:row['blocked'].append({'host':parsed.hostname,'path':parsed.path});intercepted.abort()
    context.route('**/*',route)
    if hasattr(context,'route_web_socket'):context.route_web_socket('**/*',lambda connection:connection.close())
    context.add_init_script(CONSENT+'\n__qa341SetConsent(false);');context.add_init_script(OBSERVER);context.add_init_script(VISIBILITY_OBSERVER)
    page.on('pageerror',lambda error:row['errors'].append(str(error)))
    now=datetime(2026,12,21,12,tzinfo=timezone.utc);page.clock.install(time=now);page.clock.pause_at(now+timedelta(seconds=1))
    def rendered():
        return page.evaluate('''() => {const q=__qa341.read();return q.nativeSlots.length>0&&q.nativeSlots.every(s=>
          q.gptEvents.some(e=>e.type==='slotRenderEnded'&&e.slot.nativeId===s.nativeId));}''')
    def handed_counts(state):
        return Counter(slot['nativeId'] for call in state['gamCalls'] for slot in call['slots'])
    try:
        page.goto(PAGE,wait_until='domcontentloaded');advance(page,250)
        row['pending']=checkpoint(page,row);pending=row['pending']['state']
        check(not pending['calls'] and not pending['auctions'] and not pending['gamCalls'] and not row['wire']
              and not any(value['kind']=='sdk' for value in row['resources']),
              'Actual pending CMP gates native SDK auctions and GAM before native tab control')
        controller=NativeVisibility(bridge,page)
        if name=='early-load-hidden':controller.hide()
        page.evaluate('__qa341SetConsent(true)')
        if name=='early-load-hidden':
            def initial_sent():
                state=page.evaluate('__qa341.read()');counts=handed_counts(state)
                return bool(state['nativeSlots']) and all(counts[slot['nativeId']]>=1 for slot in state['nativeSlots'])
            until(page,initial_sent,'CMP-authorized legacy initial delivery did not complete while actually hidden',limit=15000)
            advance(page,500);row['initial']=checkpoint(page,row);first=row['initial']['state']
            expected=Counter({slot['nativeId']:1 for slot in first['nativeSlots']})
            owners,refresh_native=native_refresh_targets(first,artifact,eligible)
            row['initialPolicy']=INITIAL_POLICY
            check(row['initial']['visibility']['state']=='hidden' and handed_counts(first)==expected
                  and all(call.get('returned') and not call.get('error') for call in first['gamCalls'])
                  and all(slot['targeting'].get('refresh_count')==['0'] for slot in first['nativeSlots']),
                  'Source-backed legacy policy permits exactly one authorized INITIAL per current native position while truly hidden')
            advance(page,35000);row['hidden']=checkpoint(page,row);hidden=row['hidden']['state']
            check(row['hidden']['visibility']['state']=='hidden' and handed_counts(hidden)==expected
                  and len(row['wire'])==len(row['initial']['wire']) and len(hidden['calls'])==len(first['calls'])
                  and len(hidden['auctions'])==len(first['auctions'])
                  and all(slot['targeting'].get('refresh_count')==['0'] for slot in hidden['nativeSlots']),
                  'No duplicate INITIAL, automatic auction, GAM handoff or refresh_count advance occurs during35seconds of actual hidden time')
            if is_on:
                first_counter=(first['runtime'].get('operations') or {}).get('counters',{}).get('handed')
                hidden_counter=(hidden['runtime'].get('operations') or {}).get('counters',{}).get('handed')
                check(type(first_counter) is int and type(hidden_counter) is int and first_counter==hidden_counter,
                      'Actual hidden automatic refresh never advances the native SDK-operation handed counter')
            controller.show()
            until(page,lambda:all(handed_counts(page.evaluate('__qa341.read()'))[native_id]>=2 for native_id in refresh_native),
                  'First healthy refresh did not resume after the actual native visible return',limit=40000)
            advance(page,1000);resumed=page.evaluate('__qa341.read()')
            check(handed_counts(resumed)==Counter({native_id:2 if native_id in refresh_native else 1 for native_id in expected})
                  and all(slot['targeting'].get('refresh_count')==['1' if slot['nativeId'] in refresh_native else '0'] for slot in resumed['nativeSlots']),
                  'Visible return refreshes exactly the saved eligible positions once; disabled peers retain their one INITIAL and count0')
        until(page,rendered,'Original native delivery did not complete after visible admission',limit=15000);advance(page,500)
        if 'initial' not in row:row['initial']=checkpoint(page,row)
        initial=row['initial']['state']
        owners,refresh_native=native_refresh_targets(initial,artifact,eligible)
        row['nativeRefreshOwners']=owners;row['refreshEligibleNativeIds']=sorted(refresh_native)
        row['initialLedger']=_native_ledger(initial,row['initial']['wire'],artifact)
        check(row['initialLedger']['handedSlots']>0,'Actual authorized native GPT handoff and wire bind authored positions/GAM paths')
        if name=='refresh-hidden':
            if is_on:
                phase['value']='awaiting-refresh'
                until(page,lambda:bool(held),'Original natural refresh never reached a real SSP transport request',limit=40000)
                row['auctionStarted']=checkpoint(page,row)
                check(len(row['auctionStarted']['state']['auctions'])>len(initial['auctions']),
                      'Genuine original refresh auction begins while the native page is still visible')
                fresh_calls=row['auctionStarted']['state']['calls'][len(initial['calls']):]
                check(bool(fresh_calls) and all({unit['nativeId'] for unit in call['units']}==refresh_native for call in fresh_calls),
                      'Every actual in-flight native refresh auction contains only saved refresh-eligible positions; disabled peers never enter demand')
                controller.hide();phase['value']='hidden-response'
                row['heldNativeRequests']=[{'requestId':body.get('id'),'bidder':bidder,'impressionIds':[value['id'] for value in body['imp']]} for _,body,bidder in held]
                for intercepted,body,bidder in held:
                    try:fulfill_bid(intercepted,body,bidder)
                    except Exception as error:row.setdefault('nativeTransportCancellations',[]).append(str(error))
                held.clear();advance(page,35000)
            else:
                controller.hide();advance(page,35000)
            row['hidden']=checkpoint(page,row);hidden=row['hidden']['state']
            started=row.get('auctionStarted',row['initial'])['state']
            check(row['hidden']['visibility']['state']=='hidden' and len(hidden['calls'])==len(started['calls'])
                  and len(hidden['auctions'])==len(started['auctions']),
                  'No additional native SDK auction starts during35seconds of actual hidden time after the in-flight response is released')
            check(len(hidden['gamCalls'])==len(initial['gamCalls']) and len(row['wire'])==len(row['initial']['wire']),
                  'Actual native hidden condition suppresses refresh GAM handoff and wire after eligibility changes')
            counters=lambda state:(state['runtime'].get('operations') or {}).get('counters',{})
            if is_on:
                check(type(counters(initial).get('handed')) is int and type(counters(hidden).get('handed')) is int
                      and counters(hidden)['handed']==counters(initial)['handed'],
                      'Cancelled hidden refresh does not increase the original SDK-operation handed counter')
            else:row['counterEvidence']='OFF: actual GAM wire and per-position refresh_count; no SDK-operation counter is claimed'
            first={slot['nativeId']:slot['targeting'].get('refresh_count') for slot in initial['nativeSlots']}
            check(all(slot['targeting'].get('refresh_count')==first[slot['nativeId']] for slot in hidden['nativeSlots']),
                  'Cancelled hidden refresh does not increase per-position refresh_count targeting')
            controller.show();phase['value']='visible-resume'
            until(page,lambda:len(row['wire'])>len(row['initial']['wire']),'Eligible original refresh did not resume after a real native visible event',limit=40000)
            advance(page,1000)
            resumed=page.evaluate('__qa341.read()');initial_counts=handed_counts(initial)
            check(handed_counts(resumed)==Counter({native_id:initial_counts[native_id]+(1 if native_id in refresh_native else 0) for native_id in owners})
                  and all(slot['targeting'].get('refresh_count')==['1' if slot['nativeId'] in refresh_native else '0'] for slot in resumed['nativeSlots']),
                  'Cancelled hidden auction resumes exactly once for saved eligible positions and never refreshes disabled peers')
        row['state']=page.evaluate('__qa341.read()');row['visibilityControls']=controller.controls
        row['finalLedger']=_native_ledger(row['state'],row['wire'],artifact)
        check(not row['errors'] and not row['state']['errors'],'Native original tab race produces no uncaught page error')
        check(all(read_file(files/key)==data for key,data in original.items()),'Every original package member remains unchanged')
        sdk=[value for value in row['resources'] if value['kind']=='sdk']
        if is_on:
            lease=(row['state']['runtime'].get('readiness') or {}).get('sdk')
            check(len(sdk)==1 and sdk[0]['sha256']==artifact['sdkSha256'] and lease and lease['status']=='ready'
                  and lease['requests']==1,'Actual original selected SDK initializes exactly once across native tab transitions')
            check(row['state']['instrumentation']['nativeRequestPointerUnchanged'] is True and row['state']['calls']
                  and row['state']['auctions'] and row['bidderRequests'],'Real native SDK pointer, auctions and SSP serialization remain intact')
        else:check(not sdk and not row['state']['calls'] and not row['state']['auctions'] and not row['bidderRequests'],
                   'OFF original never initializes an SDK or adds an auction around native tab transitions')
        row['passed']=True
    except Exception as error:
        row['error']=str(error)
        if controller:row['visibilityControls']=controller.controls
        try:row['failure']=checkpoint(page,row)
        except Exception as capture:row['captureError']=str(capture)
    finally:
        for intercepted,_,_ in held:
            try:intercepted.abort()
            except Exception:pass
        if controller:controller.close()
        context.close()
    return row


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--engine',choices=('chromium','firefox','webkit'),required=True)
    parser.add_argument('--inline-bridge-only',action='store_true')
    parser.add_argument('--fixtures',type=Path)
    parser.add_argument('--expected-runtime-sha256')
    parser.add_argument('--expected-source-head')
    parser.add_argument('--private-reference-zip',type=Path)
    parser.add_argument('--artifact-key',action='append')
    parser.add_argument('--headful',action='store_true')
    parser.add_argument('--inside',action='store_true')
    args=parser.parse_args();output=args.output.resolve();root=Path(__file__).resolve().parents[2]
    if not args.inline_bridge_only:assert args.fixtures and args.expected_runtime_sha256 and args.expected_source_head,'Choose exact original inputs/runtime SHA/source HEAD'
    if not args.inside:
        output.mkdir(parents=True,exist_ok=False);before=network_snapshot();hashes=execution_hashes(root)
        qa_head=git(root,'rev-parse','HEAD').decode().strip()
        for path,digest in hashes.items():
            assert sha256(git(root,'show',qa_head+':'+path))==digest,'Native visibility runner/bridge must match its committed witness: '+path
        witness={'sourceRoot':str(root),'sourceHead':qa_head,'files':hashes}
        env=dict(os.environ,QA341_EARLY_TAB_PARENT=json.dumps(before),QA341_EARLY_TAB_HARNESS=json.dumps(hashes),QA341_EARLY_TAB_WITNESS=json.dumps(witness))
        code=subprocess.call(['unshare','--user','--map-root-user','--net',sys.executable,str(Path(__file__).resolve()),*sys.argv[1:],'--inside'],env=env)
        after=network_snapshot();path=output/'early-tab-native.json'
        result=json.loads(path.read_text()) if path.exists() else {'kind':'native-early-tab-bridge-calibration','passed':False,'error':'Private child did not produce proof'}
        after_hashes=execution_hashes(root)
        try:parent_isolation=parent_topology_proof(before,after)
        except (AssertionError,TypeError,ValueError) as error:
            parent_isolation={'before':before,'after':after,'unchanged':before==after,
                              'topologyUnchanged':False,'comparisonError':str(error)}
        result.update(parentIsolation=parent_isolation,processExitCode=code,
                      harnessSha256=hashes,harnessAfterSha256=after_hashes,harnessUnchanged=hashes==after_hashes,committedHarness=witness)
        if not parent_isolation['topologyUnchanged'] or hashes!=after_hashes:
            result.update(status='FAIL',passed=False,error='Parent network topology/proof or exact QA/native bridge source changed');code=code or 1
        path.write_text(json.dumps(result,indent=2)+'\n')
        return code
    parent=json.loads(os.environ['QA341_EARLY_TAB_PARENT']);before,enabled=enable_private_loopback(parent)
    hashes=json.loads(os.environ['QA341_EARLY_TAB_HARNESS']);assert execution_hashes(root)==hashes
    witness=json.loads(os.environ['QA341_EARLY_TAB_WITNESS'])
    assert witness['files']==hashes and witness['sourceHead']==git(root,'rev-parse','HEAD').decode().strip()
    for path,digest in hashes.items():
        target=output/'harness-snapshot'/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(read_file(root/path,expected=digest))
    if args.inline_bridge_only:
        with (PrivateXvfb(output) if args.headful else nullcontext(None)) as display:
            result=inline_bridge(root,output,args.engine,headful=args.headful)
            if display:result['display']=display.proof
    else:
        from playwright.sync_api import sync_playwright
        attested=attest_fixtures(args.fixtures,private_reference_zip=args.private_reference_zip);source=source_identity(attested)
        assert source['runtimeSha256']==args.expected_runtime_sha256 and source['sourceHead']==args.expected_source_head
        requested=args.artifact_key or ['on-refresh','off-refresh','on-sticky-global-off','off-sticky-global-off'];assert len(requested)==len(set(requested))
        by_key={artifact['key']:artifact for artifact in attested['artifacts']};assert set(requested)<=set(by_key)
        artifacts=[by_key[key] for key in requested];assert artifacts and all(not artifact['inactiveOnly'] for artifact in artifacts)
        rows=[];result={'schemaVersion':1,'kind':'runtime341-native-early-tab-evidence','runtime341Qualified':False,'fullAcceptance':False,
            'status':'FAIL','engine':args.engine,'headful':args.headful,'source':source,'fixturesSha256':attested['fixturesSha256'],
            'scope':'Actual original native visibility and request races only; independent release qualification remains required'}
        display=None
        try:
            with (PrivateXvfb(output) if args.headful else nullcontext(None)) as display:
                if display:result['display']=display.proof
                with NativeBrowserBridge(args.engine,root,output,headful=args.headful) as bridge,sync_playwright() as playwright:
                    browser=getattr(playwright,args.engine).connect(bridge.ready['endpoint']);result['bridge']=bridge.ready
                    for artifact in artifacts:
                        for program in ('ads.js','ads.min.js'):
                            for name in ('early-load-hidden','refresh-hidden'):
                                row=run_original_case(browser,bridge,root,artifact,program,name,args.engine);rows.append(row)
                                print(json.dumps({'artifact':artifact['key'],'program':program,'case':name,'passed':row['passed'],'error':row.get('error')}),flush=True)
                                (output/'in-progress.json').write_text(json.dumps(rows,indent=2)+'\n')
                    browser.close()
            final=attest_fixtures(args.fixtures,private_reference_zip=args.private_reference_zip)
            assert source_identity(final)==source and final['fixturesSha256']==attested['fixturesSha256'],'Original input/source changed'
            assert execution_hashes(root)==hashes,'Native bridge/harness changed'
            result.update(passed=len(rows)==len(artifacts)*4 and all(row['passed'] for row in rows),cases=rows,total=len(rows),
                          passedCases=sum(row['passed'] for row in rows))
            result['status']='PASS' if result['passed'] else 'FAIL'
        except Exception as error:result.update(error=str(error),passed=False,cases=rows)
    after=network_snapshot();assert_private_network(after,parent,loopback_up=True)
    result['networkIsolation']={'before':before,'loopbackEnabled':enabled,'after':after}
    (output/'early-tab-native.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({'passed':result.get('passed',False),'error':result.get('error')}))
    return 0 if result['passed'] else 1


if __name__=='__main__':raise SystemExit(main())
