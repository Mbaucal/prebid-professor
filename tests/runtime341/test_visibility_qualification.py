"""Independent native-visibility proof boundary controls; no browser claim."""
import copy
import json
import unittest
from artifact_attestation import AttestationError,sha256
from visibility_qualification import (_native_transition,_parent_network,_route_projection_v2,_keyboard_control,
    _firefox_activity_reset,FIREFOX_ACTIVITY_SHA,FIREFOX_SOURCES,FIREFOX_SCRIPTS)


def firefox_reset_fixture():
    original={'pageGuid':'page@original','contextGuid':'context@owned','url':'https://qa341-native-tabs.example.invalid/original/implementation.html'}
    owner={**original,'targetId':'target-owned','mainFrameId':'mainframe-11'}
    identity={'targetId':'target-owned','url':original['url'],'browsingContextId':13,'browserId':11,'userContextId':0,
              'mainFrameId':'mainframe-11','chromeWindowBrowsingContextId':17,'innerWindowId':25}
    facts={'state':'visible','hidden':False,'url':original['url'],'browsingContextId':13,'browserId':11,'innerWindowId':25,
           'topBrowsingContextId':13,'ownState':False,'ownHidden':False,
           'getters':{'visibilityState':'function visibilityState() { [native code] }','hidden':'function hidden() { [native code] }'}}
    proof={'kind':'owned-native-Firefox-Juggler-override-reset','owner':owner,'nativeIdentity':identity,'afterNativeIdentity':copy.deepcopy(identity),
           'before':{**copy.deepcopy(facts),'forceActiveState':True,'overrideHasFocus':True},
           'after':{**copy.deepcopy(facts),'forceActiveState':False,'overrideHasFocus':False},
           'ownership':{'profilePath':'/tmp/qa341-native-firefox-fixture','browserPid':100,'networkNamespace':'net:[3]',
                        'listener':'127.0.0.1','port':40441,'listenerInode':'12345','exactPIDOwnsListener':True,'oneOwnedClient':True,'clientPort':42206},
           'sources':{'files':copy.deepcopy(FIREFOX_SOURCES),'helperSha256':FIREFOX_ACTIVITY_SHA,'omniSha256':'a'*64,'executableSha256':'b'*64},
           'boundedScripts':copy.deepcopy(FIREFOX_SCRIPTS),'mode':'restore-native-activity-before-actual-key-input','syntheticVisibility':False,'SDKOrDOMPatched':False}
    return proof,original


class FirefoxActivityBoundaries(unittest.TestCase):
    def test_exact_reset_admits_only_native_visible_original(self):
        proof,original=firefox_reset_fixture()
        self.assertEqual(_firefox_activity_reset(proof,original,'net:[3]',{'browserPid':100},FIREFOX_ACTIVITY_SHA),proof['ownership'])

    def test_material_reset_identity_source_listener_and_visibility_mutations_refuse(self):
        changes=[lambda p:p['owner'].update(pageGuid='page@foreign'),lambda p:p['owner'].update(contextGuid='context@foreign'),
                 lambda p:p['owner'].update(url='https://foreign.invalid'),lambda p:p['nativeIdentity'].update(browserId=12),
                 lambda p:p['nativeIdentity'].update(browsingContextId=True),lambda p:p['nativeIdentity'].update(userContextId=False),
                 lambda p:p['nativeIdentity'].update(chromeWindowBrowsingContextId=0),lambda p:p['afterNativeIdentity'].update(innerWindowId=26),
                 lambda p:p['after'].update(forceActiveState=None),lambda p:p['before'].update(overrideHasFocus=False),
                 lambda p:p['after'].update(hidden=True,state='hidden'),lambda p:p['after'].update(ownHidden=True),
                 lambda p:p['after'].update(innerWindowId=26),lambda p:p['after'].update(topBrowsingContextId=11),
                 lambda p:p['before'].update(getters={}),lambda p:p['after']['getters'].update(hidden='custom getter'),
                 lambda p:p['ownership'].update(browserPid=101),lambda p:p['ownership'].update(networkNamespace='net:[4]'),
                 lambda p:p['ownership'].update(listener='0.0.0.0'),lambda p:p['ownership'].update(port=True),
                 lambda p:p['ownership'].update(profilePath='/home/real-profile'),lambda p:p['ownership'].update(oneOwnedClient=False),
                 lambda p:p['ownership'].update(listenerInode='0'),lambda p:p['sources']['files'].update({'chrome/juggler/content/content/main.js':'c'*64}),
                 lambda p:p['sources'].update(helperSha256='d'*64),lambda p:p['boundedScripts'].update(resetSha256='e'*64),
                 lambda p:p.update(SDKOrDOMPatched=True)]
        for index,change in enumerate(changes):
            proof,original=firefox_reset_fixture();change(proof)
            with self.subTest(index=index),self.assertRaises(AttestationError):
                _firefox_activity_reset(proof,original,'net:[3]',{'browserPid':100},FIREFOX_ACTIVITY_SHA)
        proof,original=firefox_reset_fixture()
        with self.assertRaises(AttestationError):_firefox_activity_reset(proof,original,'net:[3]',{'browserPid':100},'f'*64)


def sample():
    return {'networkNamespace':'net:[10]','userNamespace':'user:[11]','interfaces':['eth0','lo'],
            'devicesSha256':'a'*64,'routes':'opaque retained parent IPv4 bytes','ipv6Routes':'opaque retained parent IPv6 bytes',
            'routesSha256':sha256(b'opaque retained parent IPv4 bytes'),'ipv6RoutesSha256':sha256(b'opaque retained parent IPv6 bytes'),
            'loopbackFlags':73,'loopbackUp':True}

def projected(before,after):
    digest=lambda s:sha256(json.dumps({k:v for k,v in s.items()if k!='devicesSha256'},sort_keys=True,separators=(',',':')).encode())
    return {'before':before,'after':after,'unchanged':before==after,'topologyUnchanged':True,
            'devicesDigestChanged':before['devicesSha256']!=after['devicesSha256'],
            'comparison':{'schemaVersion':1,'kind':'all-network-facts-except-proc-net-dev-full-counter-digest','excludedFields':['devicesSha256'],
                          'beforeSha256':digest(before),'afterSha256':digest(after)}}

class VisibilityProofBoundaries(unittest.TestCase):
    def test_raw_counter_change_is_preserved_but_topology_can_be_proven(self):
        first=sample();last=copy.deepcopy(first);last['devicesSha256']='b'*64;value=projected(first,last)
        self.assertEqual(_parent_network(value),{'rawUnchanged':False,'topologyUnchanged':True,'excludedFields':['devicesSha256']})
        _parent_network({'before':first,'after':first,'unchanged':True})
    def test_parent_namespace_interface_flags_routes_and_unknown_fields_are_never_excluded(self):
        for key,value in [('networkNamespace','net:[20]'),('userNamespace','user:[21]'),('interfaces',['lo']),
                          ('loopbackFlags',8),('routes','changed route'),('ipv6Routes','changed IPv6'),('newField','anything')]:
            first=sample();last=copy.deepcopy(first);last[key]=value
            if key=='routes':last['routesSha256']=sha256(value.encode())
            if key=='ipv6Routes':last['ipv6RoutesSha256']=sha256(value.encode())
            with self.subTest(key=key),self.assertRaises(AttestationError):_parent_network(projected(first,last))
    def test_projection_contract_and_raw_equality_cannot_lie(self):
        first=sample();last=copy.deepcopy(first);last['devicesSha256']='b'*64
        for change in [lambda p:p.update(unchanged=True),lambda p:p['comparison'].update(excludedFields=['devicesSha256','routes']),
                       lambda p:p['comparison'].update(beforeSha256='f'*64),lambda p:p.update(topologyUnchanged=False),
                       lambda p:p['before'].update(routesSha256='c'*64)]:
            value=projected(copy.deepcopy(first),copy.deepcopy(last));change(value)
            with self.assertRaises(AttestationError):_parent_network(value)
        with self.assertRaises(AttestationError):_parent_network({'before':first,'after':last,'unchanged':False})
    def v2_sample(self):
        value=sample();value['routes']='Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\neth0\t00000000\t0100000A\t0003\t0\t0\t100\t00000000\t0\t0\t0\n'
        value['ipv6Routes']='20010db8000000000000000000000000 40 00000000000000000000000000000000 00 fe800000000000000000000000000001 00000064 00000004 00000000 00000003     eth0\n'
        for text,digest in [('routes','routesSha256'),('ipv6Routes','ipv6RoutesSha256')]:value[digest]=sha256(value[text].encode())
        return value
    def test_v2_only_ipv6_reference_token_is_projected(self):
        first=self.v2_sample();last=copy.deepcopy(first);last['ipv6Routes']=last['ipv6Routes'].replace('00000004','00000005');last['ipv6RoutesSha256']=sha256(last['ipv6Routes'].encode())
        a,old=_route_projection_v2(first);b,new=_route_projection_v2(last)
        self.assertEqual(a,b);self.assertEqual(old,['00000004']);self.assertEqual(new,['00000005'])
        self.assertIn('<ipv6-fib6-ref>',a['ipv6Routes']);self.assertEqual(a['routes'],first['routes'])
    def test_v2_keeps_ipv4_counters_all_ipv6_routing_fields_and_spacing_strict(self):
        first=self.v2_sample();baseline=_route_projection_v2(first)[0]
        for field,old,new in [('routes','\t0\t0\t100','\t1\t0\t100'),('routes','0003','0001'),
                             ('ipv6Routes','20010db8','20010db9'),('ipv6Routes',' 40 ',' 41 '),
                             ('ipv6Routes','00000064','00000065'),('ipv6Routes','00000003','00000001'),
                             ('ipv6Routes','     eth0','    eth0')]:
            changed=copy.deepcopy(first);changed[field]=changed[field].replace(old,new);changed[field+'Sha256'if field=='routes'else'ipv6RoutesSha256']=sha256(changed[field].encode())
            self.assertNotEqual(_route_projection_v2(changed)[0],baseline)
    def test_v2_unsupported_columns_headers_hashes_and_unknown_snapshot_members_refuse(self):
        first=self.v2_sample()
        for change in [lambda s:s.update(routesSha256='f'*64),lambda s:s.update(extra=True),
                       lambda s:s.update(ipv6Routes=s['ipv6Routes'].replace('00000004 00000000','00000004 00000001')),
                       lambda s:s.update(routes=s['routes'].replace('Iface','Device')),
                       lambda s:s.update(ipv6Routes=s['ipv6Routes'].replace(' 40 ',' 81 '))]:
            changed=copy.deepcopy(first);change(changed)
            if changed['routesSha256']!='f'*64:changed['routesSha256']=sha256(changed['routes'].encode())
            changed['ipv6RoutesSha256']=sha256(changed['ipv6Routes'].encode())
            with self.assertRaises(AttestationError):_route_projection_v2(changed)
    def keyboard(self,engine,hide):
        original={'pageGuid':'page@original','url':'https://qa341-native-tabs.example.invalid/original/implementation.html','contextGuid':'context@owned'}
        blank={'pageGuid':'page@blank','url':'about:blank','contextGuid':'context@owned'}
        def pair(count,ready=False):
            return {'ok':True,'control':'native-owned-keyboard-tab-pair','engine':engine,'lease':'11111111-1111-1111-1111-111111111111',
                    'original':original,'contextGuid':'context@owned','state':'owned-blank-pair'if count==2 else'original-only','initializedPageCount':count,
                    'blank':blank if count==2 else None,'retiredBlankNativeClosed':count==1,'firefoxTabWindowIdClaimed':False,'chromiumPrimaryFocusEmulationDisabled':engine=='chromium','closeReady':ready,
                    'chromiumNativeWindows':[{'pageGuid':p['pageGuid'],'windowId':2,'targetId':p['pageGuid']}for p in ([original,blank]if count==2 else[original])]if engine=='chromium'else[]}
        native={'pageGuid':'page@original','pageUrl':original['url'],'originalContextGuid':'context@owned','usedMapUnmap':False,
                'tabSwitchClaimed':not hide,'action':'hide-via-new-native-tab'if hide else'return-via-owned-native-blank-close','window':9,
                'windowGeometry':{'width':1280,'height':900},'pair':pair(2 if hide else 1),'xtestVersion':{'major':2,'minor':2},
                'before':{'state':'visible'if hide else'hidden','hidden':not hide,'getter':'function visibilityState() { [native code] }','ownState':False,'ownHidden':False},
                'after':{'state':'hidden'if hide else'visible','hidden':hide,'getter':'function visibilityState() { [native code] }','ownState':False,'ownHidden':False},
                'nativeControl':{'control':'actual-XTest-Ctrl+T'if hide else'actual-XTest-Ctrl+W','keysReleased':True,'usedMapUnmap':False,
                    'events':[{'keycode':37,'pressed':True},{'keycode':28,'pressed':True},{'keycode':28,'pressed':False},{'keycode':37,'pressed':False}],
                    'focus':{'window':9,'focusWindow':10,'focusAncestry':[10,9]},'preInputProof':None}}
        if hide:native['blank']={'visibilityState':'visible','hidden':False,'ownState':False,'ownHidden':False,'outerWidth':1280,'outerHeight':900}
        else:
            native['blankClosed']=True
            native['nativeControl']['preInputProof']={'checkedAfterNativeFocus':True,'pair':pair(2,True),'blank':{'state':'visible','hidden':False},
                'original':{'state':'hidden','hidden':True,'ownState':False,'ownHidden':False,'getter':'function visibilityState() { [native code] }'}}
        return native
    def test_native_keyboard_source_contract_requires_balanced_owned_input_and_exact_blank(self):
        for engine in ['chromium','firefox']:
            for hide in [True,False]:_keyboard_control(self.keyboard(engine,hide),hide,engine)
        for change in [lambda n:n['nativeControl'].update(keysReleased=False),lambda n:n.update(usedMapUnmap=True),
                       lambda n:n['nativeControl']['events'][2].update(pressed=True),lambda n:n['nativeControl']['focus'].update(focusAncestry=[10]),
                       lambda n:n['pair']['blank'].update(url='https://foreign.invalid'),lambda n:n['pair']['blank'].update(contextGuid='context@foreign'),
                       lambda n:n['pair']['chromiumNativeWindows'][1].update(windowId=3),
                       lambda n:n['pair']['chromiumNativeWindows'][1].update(targetId=n['pair']['chromiumNativeWindows'][0]['targetId']),
                       lambda n:n['nativeControl']['focus']['focusAncestry'].append(42)]:
            native=self.keyboard('chromium',True);change(native)
            with self.assertRaises(AttestationError):_keyboard_control(native,True,'chromium')
    def test_keyboard_geometry_matches_retained_native_window_and_original_viewport(self):
        native=self.keyboard('chromium',True);geometry={'x':0,'y':0,'width':1280,'height':900}
        native.update(control='native-owned-X11-XTest-CtrlT-CtrlW',networkNamespace='net:[3]',browserPid=100,windowPid=101,xvfbPid=99,display=':123',
                      pageGuid='page@original',pageUrl='https://qa341-native-tabs.example.invalid/original/implementation.html',title='Original',originalPageTitle='Original',
                      admissionReason='sole-owned-normal-window-with-original-title',windowGeometry=copy.deepcopy(geometry),rootGeometry={'width':1280,'height':900},
                      originalPageGeometry={'innerWidth':1280,'innerHeight':900,'outerWidth':1280,'outerHeight':900},
                      inventory=[{'window':9,'pid':101,'pidOwned':True,'mapState':2,'title':'Original','windowClass':1,'overrideRedirect':False,'geometry':copy.deepcopy(geometry)}])
        before={**native['before'],'events':[]};after={**native['after'],'events':[{'state':'hidden','hidden':True,'trusted':True,'at':123}]}
        control={'action':'hide','before':before,'after':after,'nativeControl':native};display={'nativeNamespace':'net:[3]','unixOnly':True,'command':['Xvfb',':123','-nolisten','tcp']}
        _native_transition(control,'hide','chromium','net:[3]',{'browserPid':100},display)
        changed=copy.deepcopy(control);changed['nativeControl']['windowGeometry']['width']=999;changed['nativeControl']['blank']['outerWidth']=999
        with self.assertRaisesRegex(AttestationError,'actual retained admitted window'):
            _native_transition(changed,'hide','chromium','net:[3]',{'browserPid':100},display)
    def test_native_keyboard_blank_close_requires_final_check_after_focus(self):
        for change in [lambda n:n.update(blankClosed=False),lambda n:n.update(tabSwitchClaimed=False),
                       lambda n:n['nativeControl']['preInputProof'].update(checkedAfterNativeFocus=False),
                       lambda n:n['nativeControl']['preInputProof']['pair'].update(closeReady=False),
                       lambda n:n['nativeControl']['preInputProof']['original'].update(hidden=False),
                       lambda n:n['nativeControl']['preInputProof']['pair'].update(lease='22222222-2222-2222-2222-222222222222')]:
            native=self.keyboard('firefox',False);change(native)
            with self.assertRaises(AttestationError):_keyboard_control(native,False,'firefox')
    def test_trusted_native_getter_transition_is_mandatory(self):
        before={'state':'visible','hidden':False,'ownState':False,'ownHidden':False,'getter':'function visibilityState() { [native code] }','events':[]}
        after={**before,'state':'hidden','hidden':True,'events':[{'state':'hidden','hidden':True,'trusted':True,'at':123}]}
        value={'action':'hide','before':before,'after':after,'nativeControl':{'pageGuid':'page@owned','url':'https://qa341-native-tabs.example.invalid/original/implementation.html',
            'control':'native-Emulation.setActiveAndFocused','engine':'webkit','active':False,'ok':True}}
        self.assertEqual(_native_transition(value,'hide','webkit','net:[3]',{},None),(123,'page@owned'))
        for mutation in [lambda v:v['after'].update(ownHidden=True),lambda v:v['after']['events'][0].update(trusted=False),
                         lambda v:v['after'].update(hidden=False),lambda v:v['after'].update(getter='function fake(){}'),
                         lambda v:v['nativeControl'].update(url='https://foreign.invalid'),lambda v:v['nativeControl'].update(active=True)]:
            changed=copy.deepcopy(value);mutation(changed)
            with self.assertRaises(AttestationError):_native_transition(changed,'hide','webkit','net:[3]',{},None)

if __name__=='__main__':unittest.main()
