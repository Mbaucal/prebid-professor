"""Original-wrapper SDK ownership controls for the reviewed actual HTTP driver.

Only the surrounding page's script order/global namespace is changed. Both SDK
loads use unchanged original packaged bytes; no SDK method, ready flag, response,
callback, bid status, wrapper or descriptor is fabricated or rewritten. This is
partial startup/ownership evidence, never whole-version qualification.
"""
import copy
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

from artifact_attestation import read_file
from native_browser import advance, until

CASES = ('foreign-loaded-sdk', 'replaced-owned-sdk')


def checkpoint(page, row):
    return {'state': page.evaluate('__qa341.read()'),
            'wire': copy.deepcopy(row['wire']),
            'bidderRequests': copy.deepcopy(row['bidderRequests']),
            'resources': copy.deepcopy(row['resources'])}


def lease(state):
    return (state.get('runtime', {}).get('readiness') or {}).get('sdk')


def no_hb(check, state, wire, label, static_metadata=None):
    expected = static_metadata or {}
    def safe(targeting):
        values = {key: value for key, value in targeting.items() if key.startswith('hb_')}
        return values == expected
    handoffs = [slot for call in state['gamCalls'] for slot in call['slots']]
    check(bool(handoffs) and bool(wire), label + ' includes actual native GAM handoffs and serialized wire')
    check(all(safe(slot['targeting']) for slot in handoffs),
          label + ' native GAM targeting has only the exact reviewed static metadata, no bid-selection hb_* values')
    check(all(safe(entry['targeting']) for request in wire for entry in request['entries']),
          label + ' independently decoded GAM wire has only the exact static metadata, no bid-selection hb_* values')


class SdkOwnershipHttpScenario:
    def __init__(self, name):
        if name not in CASES:
            raise AssertionError('Select an exact SDK ownership control')
        self.name = name
        self.alias_url = None
        self.original_sha256 = None
        self.integrity = None

    def prepare_page(self, html, context):
        """Called before navigation; mount original bytes on a real HTTP alias."""
        original = context['original']
        manifest = json.loads(original['manifest.json'])
        self.integrity = manifest['nativeBootstrap']['integrity']
        self.original_sha256 = manifest['nativeBootstrap']['sha256']
        self.alias_url = context['mount_alias'](
            '/ownership/' + self.name + '/prebid.js', original['prebid.js'],
            kind='foreign-sdk' if self.name == CASES[0] else 'replacement-sdk')
        page = urlsplit(context['page_origin'])
        alias = urlsplit(self.alias_url)
        if not (page.hostname == alias.hostname == '127.0.0.1' and
                page.scheme == alias.scheme == 'http' and page.port != alias.port):
            raise AssertionError('SDK ownership alias must use actual cross-origin loopback HTTP')
        if self.name != CASES[0]:
            return html
        marker = 'src=' + json.dumps(context['wrapper_url'])
        if html.count(marker) != 1:
            raise AssertionError('Select one unchanged wrapper tag for the foreign SDK control')
        start = html.rfind('<script', 0, html.index(marker))
        if start < 0:
            raise AssertionError('Original wrapper tag is missing')
        # A blocking real SDK script precedes the deferred original wrapper.
        # Record actual native references after execution without changing them.
        preload = ('<script src=' + json.dumps(self.alias_url) + ' integrity=' +
                   json.dumps(self.integrity) + ' crossorigin="anonymous"></script>' + r'''<script>
        window.__qa341SdkOwnership=(function(){
          const foreign=window.pbjs,request=foreign&&foreign.requestBids,
            configure=foreign&&foreign.setConfig,event=foreign&&foreign.onEvent;
          const beforeWrapper={libLoaded:foreign&&foreign.libLoaded===true,
            version:foreign&&foreign.version,requestBids:typeof request,
            setConfig:typeof configure,onEvent:typeof event};
          return {read:()=>({beforeWrapper,namespaceStillForeign:window.pbjs===foreign,
            foreignStillLoaded:foreign&&foreign.libLoaded===true,
            nativeMethodsUnchanged:!!foreign&&foreign.requestBids===request&&
              foreign.setConfig===configure&&foreign.onEvent===event})};
        })();</script>''')
        return html[:start] + preload + html[start:]

    def after_pending(self, page, row, artifact, check):
        row['scope'] = 'partial-startup-ownership'
        row['sdkOwnership'] = {'case': self.name, 'scope': 'partial-startup-ownership',
                               'runtime341Qualified': False, 'fullAcceptance': False,
                               'aliasUrl': self.alias_url, 'aliasSdkSha256': self.original_sha256,
                               'aliasIntegrity': self.integrity, 'checkpoints': {}}
        if self.name == CASES[0]:
            row['fixturePage']['changes'].append('negative-foreign-actual-sdk-before-original-wrapper')
            row['sdkOwnership']['inputs'] = ['load-original-sdk-before-wrapper-through-actual-http-alias']
        else:
            row['sdkOwnership']['inputs'] = ['initial-genuine-owned-native-render',
                'pending-cmp-decision', 'delete-only-global-pbjs-pointer',
                'load-original-sdk-again-as-distinct-actual-instance',
                'observe-native-before-hook-without-method-replacement', 'resume-cmp-and-natural-refresh']
        state = row['pending']['state']
        check(not state['calls'] and not state['auctions'] and not state['gamCalls'] and not row['pending']['wire'],
              'Actual pending CMP keeps wrapper demand and GAM paused')
        pending_lease = lease(state)
        check(pending_lease and pending_lease['status'] == 'idle' and pending_lease['requests'] == 0,
              'Pending CMP never calls ensure on the original wrapper SDK lease')
        if self.name == CASES[0]:
            control = page.evaluate('__qa341SdkOwnership.read()')
            row['sdkOwnership']['pendingForeign'] = control
            native = control['beforeWrapper']
            check(native['libLoaded'] and native['version'] in (artifact['sdk'].version, 'v' + artifact['sdk'].version)
                  and all(native[key] == 'function' for key in ('requestBids', 'setConfig', 'onEvent')),
                  'Unchanged actual SDK initialized before the unchanged wrapper, independent of lease readiness')
            check(control['namespaceStillForeign'] and control['nativeMethodsUnchanged'],
                  'Foreign native instance and method pointers remain untouched')

    def after_initial(self, page, row, artifact, check):
        control = row['sdkOwnership']
        initial = checkpoint(page, row)
        control['checkpoints']['initial'] = initial
        if self.name == CASES[0]:
            control['finalForeign'] = page.evaluate('__qa341SdkOwnership.read()')
            return
        state = initial['state']
        current_lease = lease(state)
        check(current_lease and current_lease['status'] == 'ready' and state['calls'] and state['auctions']
              and state['renders'] and any(bid.get('status') == 'rendered' for bid in state['seenNativeBids']),
              'Original wrapper first owns the real SDK and completes actual native bid rendering')
        check(state['instrumentation']['nativeRequestPointerUnchanged'] is True,
              'The initial observer has not replaced the native SDK request method')
        # The selected immutable on-refresh fixture must have saved natural
        # 30-second demand; never call requestBids, refresh or targeting here.
        core = artifact['config']['core']
        rules = core.get('adUnitRules', {})
        for logical in (artifact['roles']['primaryLogicalId'], artifact['roles']['peerLogicalId']):
            refresh = rules.get(logical, rules.get('__DEFAULT__', {})).get('refresh', core.get('globalRefresh', {}))
            check(refresh.get('enabled') is True and refresh.get('minSeconds') == 30,
                  'Original primary/peer policy enables the saved natural30-second refresh')
        page.evaluate('__qa341SetConsent(false)')
        observed = page.evaluate(r'''input=>new Promise((resolve,reject)=>{
          const old=window.pbjs,oldRequest=old.requestBids,oldConfigure=old.setConfig,oldEvent=old.onEvent;
          const oldVersion=old.version;
          const log={replacementCalls:[],replacementAuctions:[]};
          if(!delete window.pbjs){reject(Error('Cannot apply the foreign namespace input'));return;}
          const script=document.createElement('script');script.src=input.url;
          script.integrity=input.integrity;script.crossOrigin='anonymous';
          script.onerror=()=>reject(Error('Actual replacement SDK did not load'));
          script.onload=()=>{
            const replacement=window.pbjs,request=replacement&&replacement.requestBids,
              configure=replacement&&replacement.setConfig,event=replacement&&replacement.onEvent;
            if(!replacement||replacement===old||replacement.libLoaded!==true||
              typeof request!=='function'||typeof configure!=='function'||typeof event!=='function'||
              typeof request.before!=='function'){
              reject(Error('Replacement is not a distinct initialized actual native SDK'));return;
            }
            request.before(function(next,input){
              log.replacementCalls.push({auctionId:input.auctionId,
                nativeIds:(input.adUnits||[]).map(unit=>unit.code)});
              return next.apply(this,Array.prototype.slice.call(arguments,1));
            });
            replacement.onEvent('auctionInit',value=>log.replacementAuctions.push({
              auctionId:value.auctionId,nativeIds:value.adUnitCodes}));
            window.__qa341SdkOwnership={read:()=>({
              oldVersion,replacementVersion:replacement.version,
              distinctNativeNamespace:replacement!==old,namespaceIsReplacement:window.pbjs===replacement,
              oldNativeStillLoaded:old.libLoaded===true,replacementNativeLoaded:replacement.libLoaded===true,
              oldMethodsUnchanged:old.requestBids===oldRequest&&old.setConfig===oldConfigure&&old.onEvent===oldEvent,
              replacementMethodsUnchanged:replacement.requestBids===request&&replacement.setConfig===configure&&replacement.onEvent===event,
              replacementCalls:log.replacementCalls.slice(),replacementAuctions:log.replacementAuctions.slice()})};
            resolve(window.__qa341SdkOwnership.read());
          };
          document.head.appendChild(script);
        })''', {'url': self.alias_url, 'integrity': self.integrity})
        control['replacementInput'] = observed
        check(observed['distinctNativeNamespace'] and observed['replacementNativeLoaded'] and
              observed['oldNativeStillLoaded'] and observed['oldMethodsUnchanged'] and
              observed['replacementMethodsUnchanged'] and
              observed['oldVersion'] in (artifact['sdk'].version, 'v' + artifact['sdk'].version) and
              observed['replacementVersion'] in (artifact['sdk'].version, 'v' + artifact['sdk'].version),
              'Only the global pointer changed; actual old/replacement SDK objects and native methods remain genuine')
        advance(page, 37000)
        control['checkpoints']['replacementPending'] = checkpoint(page, row)
        pending = control['checkpoints']['replacementPending']
        check(len(pending['state']['gamCalls']) == len(state['gamCalls']) and len(pending['wire']) == len(initial['wire']),
              'Replacement plus pending CMP cannot cause another GAM handoff or wire request')
        check(len(pending['state']['calls']) == len(state['calls']),
              'Pending replacement cannot cause an old owned SDK auction')
        page.evaluate('__qa341SetConsent(true)')
        until(page, lambda: len(page.evaluate('__qa341.read().gamCalls')) > len(state['gamCalls']),
              'Natural refresh did not resume its CMP-permitted GAM fallback', limit=8000)
        advance(page, 1000)
        control['checkpoints']['final'] = checkpoint(page, row)
        control['replacementFinal'] = page.evaluate('__qa341SdkOwnership.read()')

    def validate(self, row, artifact, check):
        control = row['sdkOwnership']
        initial = control['checkpoints']['initial']
        final = control['checkpoints'].get('final', initial)
        state = final['state']
        current_lease = lease(state)
        expected = 'foreign-sdk' if self.name == CASES[0] else 'ownership-lost'
        check(current_lease and current_lease['status'] == 'unavailable' and current_lease['reason'] == expected,
              'Actual original wrapper lease reports ' + expected + ' without claiming a foreign native instance')
        control['actualLease'] = copy.deepcopy(current_lease)
        check(current_lease['sha256'] == artifact['sdkSha256'] and
              current_lease['integrity'] == artifact['nativeBootstrap']['integrity'],
              'Lease still binds the unchanged selected descriptor and original SDK bytes')
        if self.name == CASES[0]:
            check(not state['calls'] and not state['auctions'] and not state['responses'] and not row['bidderRequests'],
                  'Foreign preloaded native SDK never became wrapper-owned demand')
            check(control['finalForeign']['namespaceStillForeign'] and control['finalForeign']['nativeMethodsUnchanged'],
                  'GAM fallback preserves the actual foreign instance and native method pointers')
            check(not any(resource['kind'] == 'sdk' for resource in row['resources']),
                  'Foreign SDK refusal did not inject an adjacent duplicate SDK')
            no_hb(check, state, final['wire'], 'Foreign-native fallback')
        else:
            observed = control['replacementFinal']
            check(observed['oldMethodsUnchanged'] and observed['replacementMethodsUnchanged'] and
                  observed['namespaceIsReplacement'] and not observed['replacementCalls'] and not observed['replacementAuctions'],
                  'Natural refresh never invokes or auctions on the actual replacement SDK')
            check(len(state['calls']) == len(initial['state']['calls']) and
                  len(final['bidderRequests']) == len(initial['bidderRequests']),
                  'Ownership loss never replays an old SDK auction or SSP request')
            calls = state['gamCalls'][len(initial['state']['gamCalls']):]
            wire = final['wire'][len(initial['wire']):]
            # Static measurement versions are not bid-selection evidence. Bind
            # them to the attested original PUC literal, selected native SDK and
            # actual initial handoff; no other hb_* key is permitted.
            readable = read_file(Path(artifact['filesDir']) / 'ads.js',
                                 expected=artifact['programHashes']['ads.js']).decode()
            literals = re.findall(r'\bvar PUC_VERSION\s*=\s*("[^"\r\n]+")\s*;', readable)
            check(len(literals) == 1, 'Attested readable wrapper has one explicit native creative version literal')
            puc = json.loads(literals[0])
            static = {'hb_ver': [puc], 'hb_version': ['v' + artifact['nativeBootstrap']['version']]}
            check(puc == '1.17.2' and all(re.fullmatch(r'v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?', value[0])
                  for value in static.values()),
                  'Only reviewed nonempty PUC/selected-native semantic versions can remain as static metadata')
            check(all({key: slot['targeting'].get(key) for key in static} == static
                      for call in initial['state']['gamCalls'] for slot in call['slots']),
                  'Whitelisted static values exactly match actual initial native GAM targeting')
            control['staticMetadata'] = {'values': static, 'sourceProgramSha256': artifact['programHashes']['ads.js'],
                'nativeVersion': artifact['nativeBootstrap']['version'],
                'policy': 'Exact reviewed measurement versions only; every other hb_* selector is forbidden'}
            no_hb(check, {'gamCalls': calls}, wire, 'Replacement-native fallback', static)
            old = {bid['object']: (bid['adId'], bid['status']) for bid in initial['state']['seenNativeBids']
                   if bid.get('status') == 'rendered'}
            latest = {bid['object']: (bid['adId'], bid['status']) for bid in state['seenNativeBids']}
            check(old and all(latest.get(identity) == value for identity, value in old.items()),
                  'Actual old rendered bid objects keep their original native identity and rendered status')
            check(sum(resource['kind'] == 'sdk' for resource in row['resources']) == 1,
                  'Owned SDK was loaded once; ownership loss never reinjected its adjacent bytes')
        # The reviewed driver records actual TCP response hashes and native
        # script load events independently from this scenario's own assertions.
        aliases = [resource for resource in row['resources'] if resource['url'] == self.alias_url]
        check(len(aliases) == 1 and aliases[0]['sha256'] == artifact['sdkSha256'],
              'Exactly one actual HTTP alias delivered unchanged original SDK bytes')
        served = [request for requests in row['httpRequests'].values() for request in requests
                  if request['path'] == urlsplit(self.alias_url).path]
        check(len(served) == 1 and served[0]['sha256'] == artifact['sdkSha256'] and
              served[0]['accessControlAllowOrigin'] == row['pageOrigin'] and
              served[0]['origin'] == row['pageOrigin'] and served[0]['secFetchMode'] == 'cors',
              'Independent HTTP server observed the exact SDK body and genuine anonymous cross-origin CORS request')
        check(any(event['src'] == self.alias_url and event['integrity'] == self.integrity and
                  event['crossOrigin'] == 'anonymous' for event in row['httpEvents']['loads']),
              'The actual original alias script loaded with its unchanged SRI and anonymous CORS attributes')
        return {'scope': 'partial-startup-ownership', 'case': self.name,
                'runtime341Qualified': False, 'fullAcceptance': False,
                'wrapperSha256': artifact['programHashes'][row['program']],
                'sdkSha256': artifact['sdkSha256'], 'leaseReason': expected}
