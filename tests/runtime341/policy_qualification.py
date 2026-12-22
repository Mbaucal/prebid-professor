"""Independent offline gate for the original native policy cohort.

Only neutral original-asset readers are imported, after checking committed bytes.
Producer status/proof/passed fields and policy-driver predicates are never used.
"""
import argparse
from collections import Counter
import copy
import hashlib
import importlib
import json
import math
from pathlib import Path
import re
import subprocess
import sys

ENGINES=('chromium','firefox','webkit')
PROGRAMS=('ads.js','ads.min.js')
CASE_VARIANTS={'bidder-overrides-rules':('desktop-DE','desktop-RS','mobile-RS','desktop-unknown'),
 'price-floors-currency':('mixed-currency',),'user-id-schain':('shared-id',),'deals':('price',),'native-feedback-v1':('pixels-off',)}
ENTRY='scripts/verify-runtime341-bounded-native.py'
MODULE='tests/runtime341/policy_scenarios.py'
HASH=re.compile(r'[0-9a-f]{64}\Z')
COMMIT=re.compile(r'[0-9a-f]{40}\Z')
SDK='ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc'
RATES={'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}
FEEDBACK='https://qa341-feedback.example.invalid/v1/view/'

class PolicyQualificationError(AssertionError):pass

def need(ok,message):
    if not ok:raise PolicyQualificationError(message)

def sha(raw):return hashlib.sha256(raw).hexdigest()
def text_hash(value):return sha(str(value).encode())
def canonical(value):return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
def value_hash(value):return sha(canonical(value))
def integer(v,minimum=0):return type(v)is int and v>=minimum
def finite(v):return type(v)in(int,float)and math.isfinite(v)

def read(path,expected=None):
    p=Path(path);need(p.is_file()and not p.is_symlink(),'Ordinary evidence file required: '+str(p))
    raw=p.read_bytes();need(0<len(raw)<=32*1024*1024,'Evidence size differs: '+str(p))
    if expected is not None:need(HASH.fullmatch(str(expected))and sha(raw)==expected,'Evidence checksum differs: '+str(p))
    return raw

def parse(raw):
    def unique(items):
        out={}
        for k,v in items:need(k not in out,'Duplicate JSON member: '+k);out[k]=v
        return out
    return json.loads(raw,object_pairs_hook=unique,parse_constant=lambda _:need(False,'Nonfinite JSON'))

def git(root,*parts):
    p=subprocess.run(['git',*parts],cwd=root,capture_output=True)
    need(p.returncode==0,'Unavailable Git witness: '+str(root));return p.stdout

def helper_inventory(root):
    paths=list((root/'scripts').glob('verify-runtime341-*.py'))+[root/'scripts/check-runtime341-native-qualification.py',root/'scripts/seal-runtime341-native.py']
    paths+=list((root/'tests/runtime341').glob('*.py'))+list((root/'tests/runtime341').glob('*.js'))+list((root/'tests/runtime341').glob('*.mjs'))
    return {p.relative_to(root).as_posix():sha(read(p))for p in sorted(paths)}

def committed_inputs(helper,helper_head,driver,entry_commit,module_commit):
    need(all(COMMIT.fullmatch(str(v))for v in [helper_head,entry_commit,module_commit]),'Full committed input IDs required')
    need(git(helper,'rev-parse','HEAD').decode().strip()==helper_head,'Helper HEAD differs')
    need(git(driver,'rev-parse','HEAD').decode().strip()==module_commit,'Policy module HEAD differs')
    records={}
    for path,commit in [(ENTRY,entry_commit),(MODULE,module_commit)]:
        raw=read(driver/path);need(git(driver,'show',commit+':'+path)==raw,'Uncommitted driver bytes: '+path)
        records[path]={'root':str(driver),'path':path,'commit':commit,'sha256':sha(raw)}
    inventory=helper_inventory(helper)
    for path,digest in inventory.items():need(sha(git(helper,'show',helper_head+':'+path))==digest,'Uncommitted helper: '+path)
    return records,inventory

def provenance(receipt,directory,records,helper,head,inventory):
    need(receipt.get('completed')is True and type(receipt.get('processExitCode'))is int and receipt['processExitCode']==0,
         'Native policy execution did not complete successfully')
    expected={'entry':records[ENTRY],'module':records[MODULE],
      'helperWitness':{'root':str(helper),'head':head,'files':inventory}}
    need(receipt.get('executionInputs')==expected,'Executed entry/module/helper closure differs')
    for name,path in [('entry.py',ENTRY),('module.py',MODULE)]:read(directory/'harness-snapshot'/name,records[path]['sha256'])
    for relative,digest in inventory.items():read(directory/'harness-snapshot/helpers'/relative,digest)
    parent=receipt.get('parentIsolation',{});need(parent.get('unchanged')is True and parent.get('before')and parent.get('before')==parent.get('after'),'Parent routes/interfaces changed or missing')
    isolation=receipt.get('networkIsolation',{});before=isolation.get('before');need(before and before==isolation.get('after'),'Private namespace changed')
    for key,prefix in [('networkNamespace','net'),('userNamespace','user')]:
        need(re.fullmatch(prefix+r':\[\d+\]',str(before.get(key)))and re.fullmatch(prefix+r':\[\d+\]',str(parent['before'].get(key)))and before[key]!=parent['before'][key],'Child namespace is not private')
    need(before.get('interfaces')==['lo']and before.get('loopbackUp')is False and before.get('loopbackFlags')==8,'Native route controls require only DOWN loopback')
    routes=[line.split()for line in before.get('routes','').splitlines()if line.strip()]
    need(not routes or len(routes)==1 and routes[0][0]=='Iface','External IPv4 route')
    need(all(line.split()[-1]=='lo'and line.split()[0]in('0'*32,'0'*31+'1')for line in before.get('ipv6Routes','').splitlines()if line.strip()),'External IPv6 route')


def logical(slot,artifact,context):
    bindings=artifact['logicalBindings'];matches=[b for b in bindings.values()if b['domId']in slot.get('ancestorIds',[])]
    need(len(matches)==1 and matches[0]['gamPath']==slot.get('path')and integer(slot.get('object'),1),'Actual native slot/DOM/path lacks original ownership')
    b=matches[0];need(slot['nativeId']not in set(bindings)|{v['domId']for v in bindings.values()},'Logical/authored/native namespaces were conflated')
    owners=[o for o in context['publisher']['slots']if o.get('current')and o.get('logicalId')==b['code']and o.get('domId')==b['domId']and o.get('nativeId')==slot['nativeId']and integer(o.get('generation'),1)]
    need(len(owners)==1,'Missing actual current native generation');return b['code']

def hb(target):return tuple(sorted((k,tuple(v))for k,v in target.items()if k.startswith('hb_')))
def selected(target):return {str(v)for k,vs in target.items()if k=='hb_adid'or k.startswith('hb_adid_')for v in vs}

BID_FACT_KEYS=('object','adId','requestId','auctionId','nativeId','bidder','cpm','currency','width','height','ttl','responseTimestamp')
OWNER_KEYS=('logicalId','domId','nativeId','generation','current')
SLOT_KEYS=('object','nativeId','path','ancestorIds')


def bid_facts(bid):
    need(all(key in bid for key in BID_FACT_KEYS),'Native bid immutable facts missing')
    return tuple(bid[key]for key in BID_FACT_KEYS)


def owner_facts(owner):return tuple(owner.get(key)for key in OWNER_KEYS)
def slot_facts(slot):return tuple(slot.get(key)for key in SLOT_KEYS)


def current_authority(context,epoch,sdk_hash):
    consent=context['readiness']['consent'];lifecycle=context['readiness']['consentLifecycle']
    need(consent=={'ready':True,'phase':'decision-ready','epoch':epoch}and integer(epoch,1),
         'Native boundary consent phase/readiness/epoch differs from captured request')
    need(lifecycle.get('ready')is True and lifecycle.get('phase')=='decision-ready'and
         lifecycle.get('nativeLocked')is True and lifecycle.get('reloadRequired')is False and lifecycle.get('apiChanged')is False,
         'Native boundary lost healthy current CMP lifecycle authority')
    sdk=context['readiness']['sdk'];need(sdk.get('status')=='ready'and sdk.get('sha256')==sdk_hash,
         'Native boundary lost exact SDK readiness')


def active_deals(config,bidder,code):
    time='2026-12-21T12:00:00.000Z'
    return [d for d in config['deals']['entries']if d['enabled']and d['mode']=='price'and d['bidder']==bidder and (not d['positions']or code in d['positions'])and d['startsAt']<=time<d['endsAt']]

def permitted(config,bidder,code,device,country):
    candidates=[r for r in config['bidderRules']['rules']if r['enabled']and r['bidder']==bidder and (not r['positions']or code in r['positions'])]
    if not config['bidderRules']['enabled']or not candidates:return True
    specific=[r for r in candidates if r['positions']];rule=(specific or candidates)[0]
    if device not in rule['devices']:return False
    geo=rule['countries']
    if geo['mode']=='all':return True
    if country is None:return geo['unknown']=='allow'
    return (country in geo['values'])==(geo['mode']=='include')

def params(config,bidder,code,device):
    base=next(b['params']for b in config['core']['bidders']if b['bidder']==bidder)
    result=copy.deepcopy(base)
    result.update(config['core'].get('bidderDeviceParams',{}).get(bidder,{}).get(device,{}))
    result.update(config['core'].get('bidderAdUnitParams',{}).get(bidder,{}).get(code,{}))
    deals=active_deals(config,bidder,code)
    if deals:result['deals']=[d['dealId']for d in deals]
    return result

def chain_projection(chain):
    return {'sha256':value_hash(chain),'ver':chain['ver'],'complete':chain['complete'],
      'nodes':[{'asiHash':text_hash(n['asi']),'sidHash':text_hash(n['sid']),'hp':n['hp']}for n in chain['nodes']]}

def response_body(request,row,config):
    # Reconstruct controlled standard ORTB bytes from actual request IDs/sizes.
    adapter=request['baseAdapter'];name=row['case'];fx=name=='price-floors-currency'
    currency='EUR'if fx and adapter=='openx'else config['options']['floors']['currency']
    base_price=(1.0 if adapter=='openx'else 1.1)if fx else(1.5 if adapter=='openx'else 1.25)
    bids=[]
    for index,imp in enumerate(request['impressions']):
        unit=next(u for u in config['core']['explicitUnits']if u['id']==imp['logicalId'])
        need(unit['sizes']==[[300,250]],'Response reconstruction needs original single300x250 format')
        bid={'id':f'local-{adapter}-{index}','impid':imp['requestId'],'price':base_price,'w':300,'h':250,'mtype':1,
          'adm':'<div data-native-qa341-creative="'+adapter+'" style="width:300px;height:250px;background:#dfe">Local synthetic creative</div>',
          'crid':'local-qa341-'+adapter,'adomain':['example.invalid'],'ext':{'prebid':{'type':'banner'}},'exp':360}
        if name=='deals':
            deals=active_deals(config,imp['bidder'],imp['logicalId'])
            if deals:need(len(deals)==1,'Ambiguous active deal');bid.update(dealid=deals[0]['dealId'],price=2.5)
        if name=='native-feedback-v1':bid['ext']['eventtrackers']=[{'event':2,'method':1,'url':FEEDBACK+imp['requestId']}]
        bids.append(bid)
        if fx and adapter=='openx':
            low=copy.deepcopy(bid);low.update(id=bid['id']+'-below-floor',price=0.05);bids.append(low)
    # The controlled producer appends low bids after ALL primary bids.
    if fx and adapter=='openx':bids=[b for b in bids if b['price']!=0.05]+[b for b in bids if b['price']==0.05]
    return {'id':request['requestId'],'cur':currency,'seatbid':[{'seat':adapter,'bid':bids}]}


def validate_case(row,artifact,engine,gpt_hashes,inventory,module_hash):
    need(row.get('schemaVersion')==1 and row.get('kind')=='runtime341-native-policy-case'and row.get('engine')==engine and row.get('program')in PROGRAMS,'Invalid native policy identity')
    name,variant=row.get('case'),row.get('variant');need(name in CASE_VARIANTS and variant in CASE_VARIANTS[name],'Unknown native policy variant')
    need(re.fullmatch(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}',str(row.get('runId'))),'Unique real run ID missing')
    need(row.get('runtime341Qualified')is False and row.get('fullAcceptance')is False,'Producer falsely claims whole-version acceptance')
    need(not row.get('error')and not row.get('coveragePending')and row.get('errors')==[]and row['state']['errors']==[],'Native error/pending evidence')
    expected={k:artifact[k]for k in ['runtimeSha256','sourceKind','mode','effectiveConfigSha256','originalSnapshotSha256','sdkSha256']}
    expected.update(artifactKey=artifact['key'],program=row['program'],programSha256=artifact['programHashes'][row['program']])
    need(row.get('binding')==expected,'Original program/config/mode binding differs')
    need(row.get('harnessBinding')=={'policyModule':module_hash,'helpers':inventory},'Row observed through different native helper/module')
    resources=Counter((v['kind'],v['sha256'])for v in row['resources'])
    expected_resources=Counter([('wrapper',artifact['programHashes'][row['program']]),('sdk',artifact['sdkSha256'])]+[('gpt',h)for h in gpt_hashes])
    need(resources==expected_resources,'Actual wrapper/SDK/GPT bytes differ')
    need(row['fixturePage']['originalHtmlSha256']==artifact['files']['implementation.html']['sha256'],'Original authored HTML binding differs')
    config=artifact['config'];state=row['state'];policy=row['nativePolicy'];bindings=artifact['logicalBindings']
    need(state['instrumentation']=={'requestHook':'actual-native-before','nativeRequestPointerUnchanged':True}and state['prebidVersion']=='v'+artifact['nativeBootstrap']['version'],'Native SDK methods/version changed')
    need(row['pendingCounts']=={'calls':0,'auctions':0,'gamCalls':0},'Pending actual CMP produced demand')
    need(len(state['calls'])==len(state['auctions'])==len(state['ends'])==1,'Expected one real native initial auction')
    call=state['calls'][0];need(state['auctions'][0]['auctionId']==state['ends'][0]['auctionId']==call['auctionId'],'Actual native auction IDs differ')
    need(call['context']['readiness']['consent']['ready']is True and integer(call['context']['readiness']['consent']['epoch'],1),'Native request lacks authority')
    device='mobile'if variant=='mobile-RS'else'desktop'
    country=None if variant=='desktop-unknown'else'DE'if variant=='desktop-DE'else'RS'
    geo=row['geoObserved'];need(geo['version']==1 and geo['status']==('known'if country else'unknown')and geo['country']==country,'Actual GEO client result differs from material variant')
    need(row['geoRequests']and all(q['method']=='GET'and q['endpointSha256']==text_hash(config['countrySignal']['endpoint'])and q['response']=={'version':1,'status':'known'if country else'unknown','country':country,'source':'cloudflare'}and q['responseSha256']==value_hash(q['response'])for q in row['geoRequests']),'Actual credential-free GEO transport does not bind original endpoint/response')
    positions=state['runtime']['revenue']['positions'];need({p['id']for p in positions}==set(bindings)and all(p['device']==device and p['cycles']==1 for p in positions),'Actual device/quality request cycles differ')
    owners={o['nativeId']:o for o in call['context']['publisher']['slots']if o['current']}
    need(len(owners)==2 and {o['logicalId']for o in owners.values()}==set(bindings),'Actual current two-position ownership missing')
    for native,o in owners.items():need(native not in set(bindings)|{b['domId']for b in bindings.values()}and o['domId']==bindings[o['logicalId']]['domId']and integer(o['generation'],1),'Native generation/authored identity differs')
    epoch=call['context']['readiness']['consent']['epoch']
    current_authority(call['context'],epoch,artifact['sdkSha256'])
    current_authority(state['runtime'],epoch,artifact['sdkSha256'])
    final_owners={o['nativeId']:o for o in state['runtime']['publisher']['slots']if o['current']}
    need(len(final_owners)==len(owners)and set(final_owners)==set(owners)and all(owner_facts(final_owners[n])==owner_facts(o)for n,o in owners.items()),
         'Final native publisher owner L/D/N/generation differs from auction capture')
    definitions=state['definitions'];anchors={d['nativeId']:d for d in definitions}
    need(len(anchors)==len(definitions)==len(owners)and set(anchors)==set(owners)and len({d['object']for d in definitions})==len(definitions),
         'Actual native defineSlot identity anchors are missing/duplicated')
    for n,d in anchors.items():
        o=owners[n];need(d.get('kind')=='in-page'and integer(d.get('object'),1)and d['path']==bindings[o['logicalId']]['gamPath']and
              o['domId']in d['ancestorIds'],'Actual native definition lost saved authored identity/path')
    need(call['context']['nativeDefinitions']==definitions,'Auction did not retain actual native slot definitions')
    for event in [state['auctions'][0],state['ends'][0]]:
        need(Counter(event['nativeIds'])==Counter(u['nativeId']for u in call['units']),
             'Actual auctionInit/auctionEnd native IDs differ from requestBids input')
    accounts={b['bidder']:b for b in config['bidderAccounts']};expected_pairs={(bidder,code)for bidder in accounts for code in bindings if permitted(config,bidder,code,device,country)}
    need(len(call['units'])==2 and {u['nativeId']for u in call['units']}==set(owners),'Actual auction lost/duplicated original positions')
    for u in call['units']:need(set(u['bidders'])=={b for b,c in expected_pairs if c==owners[u['nativeId']]['logicalId']},'Native auction bidder subset violates saved device/GEO/position rules')
    captured=state['runtime']['operations']['requests'];requests={r['requestId']:r for r in captured}
    need(len(requests)==len(captured),'Ambiguous captured native request IDs')
    observed={};native_events={}
    for event in state['bidRequests']:
        need(event['auctionId']==call['auctionId'],'Foreign native bidder auction')
        for bid in event['bids']:
            bidid=bid['bidId'];need(bidid not in native_events and bid['nativeId']in owners,'Native bidder request identity reused/foreign')
            owner=owners[bid['nativeId']];pair=(event['bidder'],owner['logicalId']);native_events[bidid]=pair
            r=requests.get(bidid,{});need(r=={'requestId':bidid,'auctionId':call['auctionId'],'nativeId':bid['nativeId'],'logicalId':owner['logicalId'],'consentEpoch':call['context']['readiness']['consent']['epoch'],'generation':owner['generation'],'ambiguous':False},'Native original request context/epoch/generation differs')
    for p in policy['requests']:
        need(p['bidId']not in observed and p['bidId']in native_events,'Unknown/duplicate hashed native params request')
        pair=native_events[p['bidId']];need(p['bidder']==pair[0]and p['nativeId']==requests[p['bidId']]['nativeId']and p['auctionId']==call['auctionId'],'Native parameter event lost ownership')
        expected_params=params(config,*pair,device)
        need(p['paramHashes']=={k:value_hash(v)for k,v in expected_params.items()},'Actual native bidder/account/unit/device/deal parameter hashes differ')
        observed[p['bidId']]=pair
    need(observed==native_events and Counter(observed.values())==Counter(expected_pairs),'Material bidder inclusion/exclusion differs from real requested native payload')
    need(set(requests)==set(native_events),'Captured original request ledger contains unobserved native bid IDs')
    transports={};input_quotes={}
    currency_source={'dataAsOf':'2026-12-21','conversions':RATES}
    need(policy['adServerCurrency']=='USD'and row['currencyResponses']and all(c['quote']==RATES and c['sha256']==sha(json.dumps(currency_source).encode())for c in row['currencyResponses']),'Native currency policy or controlled quote bytes differ')
    for eid in policy['nativeEids']+[eid for q in row['bidderRequests']for eid in q['eids']]:
        need(set(eid)=={'source','uidHashes'}and isinstance(eid['source'],str)and isinstance(eid['uidHashes'],list)and eid['uidHashes']and all(HASH.fullmatch(str(v))for v in eid['uidHashes']),'Native EID proof contains raw/private or malformed identity data')
    eid_native={e['source']:set(e['uidHashes'])for e in policy['nativeEids']}
    need(eid_native and all(HASH.fullmatch(v)for ids in eid_native.values()for v in ids)and eid_native.get('pubcid.org'),'Native configured ID module produced no actual hash-only EID')
    for transport in row['bidderRequests']:
        bidder_set={i['bidder']for i in transport['impressions']};need(len(bidder_set)==1,'Adapter transport mixes account identities')
        bidder=next(iter(bidder_set));account=accounts[bidder];need(transport['baseAdapter']==account['baseAdapter'],'Wrong native base adapter')
        chain=account['schain']['config']if account['schain']['mode']=='custom'else config['options']['schain']
        need(transport['schain']==chain_projection(chain),'Actual custom-account/inherited SChain hash differs')
        wire_eids={e['source']:set(e['uidHashes'])for e in transport['eids']};need(wire_eids==eid_native,'Actual native ORTB EIDs differ from native ID module')
        for imp in transport['impressions']:
            requestid=imp['requestId'];need(requestid not in transports and requestid in observed,'Unknown/duplicate actual ORTB request')
            pair=observed[requestid];r=requests[requestid];need(imp['bidder']==pair[0]and imp['logicalId']==pair[1]and all(imp[k]==r[k]for k in ['auctionId','nativeId','generation','consentEpoch']),'ORTB impression context differs from native request')
            par=params(config,*pair,device);tag=par['adSlot'].split('@')[0]if account['baseAdapter']=='pubmatic'else str(par['unit'])
            need(imp['tagidPresent']is True and imp['tagidHash']==text_hash(tag),'Actual native ORTB placement parameter differs')
            deals=active_deals(config,*pair);need(imp['dealIdHashes']==sorted(text_hash(d['dealId'])for d in deals),'Actual native ORTB position deal scope leaked or vanished')
            floor=imp['bidfloor'];cur=imp['bidfloorcur'];need(finite(floor)and cur in RATES and floor*RATES[cur]['USD']>=config['options']['floors']['hardFloor']-1e-8,'Actual native quoted floor violates original hard minimum')
            transports[requestid]=imp
        response=response_body(transport,row,config)
        need(transport['responseCurrency']==response['cur']and transport['responseSha256']==sha(json.dumps(response).encode()),'Controlled ORTB input bytes cannot be independently reconstructed')
        for seat in response['seatbid']:
            for quote in seat['bid']:
                input_quotes.setdefault(quote['impid'],[]).append({**quote,'currency':response['cur']})
    need(set(transports)==set(observed),'Actual ORTB and native bidRequested selections differ')
    bids={b['adId']:b for b in policy['bids']};native_bids={b['adId']:b for b in state['seenNativeBids']}
    need(len(bids)==len(policy['bids'])and len(native_bids)==len(state['seenNativeBids'])and set(bids)==set(native_bids)and set(bids)=={b['adId']for b in state['responses']},'Actual native response/bid identity ledgers differ')
    responses={b['adId']:b for b in state['responses']};public_bids={b['adId']:b for b in state['nativeBids']}
    need(len(responses)==len(state['responses'])and len(public_bids)==len(state['nativeBids'])and
         set(responses)==set(public_bids)==set(native_bids)and len({b['object']for b in native_bids.values()})==len(native_bids)and all(integer(b.get('object'),1)for b in native_bids.values()),'Native bidResponse/public-response ledger is missing or duplicated')
    # This exact policy cohort supplies one known valid positive quote per
    # requested bidder/position. Only input quotes genuinely below the outgoing
    # quoted floor are intentionally unadmitted (the material0.05EUR control).
    # Rules-excluded bidders have no request/transport and enter no expectation.
    expected_admissions=Counter();actual_admissions=Counter()
    for requestid,quotes in input_quotes.items():
        imp=transports[requestid];minimum=imp['bidfloor']*RATES[imp['bidfloorcur']]['USD']
        for quote in quotes:
            need(quote['currency']in RATES,'Controlled policy quote has no declared conversion')
            if quote['price']>0 and quote['price']*RATES[quote['currency']]['USD']>=minimum-1e-8:
                expected_admissions[(requestid,quote['price'],quote['currency'],
                    text_hash(quote['dealid'])if quote.get('dealid')else None,
                    quote['w'],quote['h'],quote['exp'])]+=1
    for adid,b in bids.items():
        r=requests.get(b['requestId'],{});n=native_bids[adid]
        need(b['requestId']in native_events and b['bidder']==native_events[b['requestId']][0],
             'Admitted native bid account differs from exact native bidRequested request ID')
        need(bid_facts(responses[adid])==bid_facts(n)==bid_facts(public_bids[adid])and
             public_bids[adid].get('status')==n.get('status')and responses[adid].get('status')is None,
             'Native bidResponse/seen/public bid immutable object/identity/quote facts differ')
        quotes=[q for q in input_quotes.get(b['requestId'],[])if
            finite(b.get('originalCpm'))and b['originalCpm']==q['price']and b.get('originalCurrency')==q['currency']and
            b.get('dealIdPresent')is bool(q.get('dealid'))and b.get('dealIdHash')==(text_hash(q['dealid'])if q.get('dealid')else None)]
        need(len(quotes)==1,'Admitted native original price/currency/deal is not one exact controlled SSP input bid')
        quote=quotes[0];imp=transports[b['requestId']]
        actual_admissions[(b['requestId'],b['originalCpm'],b['originalCurrency'],b['dealIdHash'],n['width'],n['height'],n['ttl'])]+=1
        need(quote['currency']in RATES and b['currency']=='USD'and
             finite(b['cpm'])and abs(b['cpm']-quote['price']*RATES[quote['currency']]['USD'])<1e-8 and
             b['cpm']>=imp['bidfloor']*RATES[imp['bidfloorcur']]['USD']-1e-8 and
             n['width']==quote['w']and n['height']==quote['h']and n['ttl']==quote['exp'],
             'Admitted native quote/FX/floor/format/TTL differs from its exact controlled SSP bid')
        need(b['nativeId']==r.get('nativeId')and b['auctionId']==r.get('auctionId')and all(b[k]==n[k]for k in ['requestId','nativeId','auctionId','bidder','cpm','currency'])and b.get('status')==n.get('status'),'Native bid result/context/object status differs')
        need(b['currency']=='USD'and finite(b['cpm'])and b['cpm']>0,'Native admitted bid lacks comparable positive currency')
        if name=='price-floors-currency':need(b['originalCurrency']==('EUR'if b['bidder']=='openx'else'USD')and b['originalCpm']==(1 if b['bidder']=='openx'else 1.1)and abs(b['cpm']-(1.2 if b['bidder']=='openx'else 1.1))<1e-8,'Native floor/FX result admitted low bid or lost material conversion')
    need(expected_admissions and actual_admissions==expected_admissions,
         'Native admission/completion lost or duplicated a valid controlled SSP input quote')
    expected_requestids={key[0]for key in expected_admissions}
    need(not any(event.get('bidId')in expected_requestids for event in state['noBids']),
         'Native noBid contradicts a known valid positive controlled SSP request')
    handed=Counter();events=Counter();wire=Counter();native_identity={};selected_main={}
    for gam in state['gamCalls']:
        need(gam.get('returned')is True and not gam.get('error')and gam['slots'],'Actual GAM handoff failed')
        current_authority(gam['context'],epoch,artifact['sdkSha256'])
        gam_owners={o['nativeId']:o for o in gam['context']['publisher']['slots']if o['current']}
        need(len(gam_owners)==len(owners)and set(gam_owners)==set(owners)and
             all(owner_facts(gam_owners[n])==owner_facts(o)for n,o in owners.items()),
             'Pre-GAM current publisher owner L/D/N/generation differs from original request')
        need(gam['context']['nativeDefinitions']==definitions,'Pre-GAM actual native definitions changed')
        gam_requests={r['requestId']:r for r in gam['context']['operations']['requests']}
        need(len(gam_requests)==len(gam['context']['operations']['requests']),'Pre-GAM original request identity became ambiguous')
        for slot in gam['slots']:
            need(slot['nativeId']in anchors and slot_facts(slot)==slot_facts(anchors[slot['nativeId']]),
                 'Actual GAM slot object/getter/path/ancestry differs from native defineSlot anchor')
            code=logical(slot,artifact,gam['context']);identity=(slot['nativeId'],slot['path']);native_identity[identity]=code;handed[(identity,hb(slot['targeting']))]+=1
            t=slot['targeting'];need(t.get('hb_adid')and t['hb_adid'][0]in bids,'GAM did not select actual native demand')
            for key,values in t.items():
                if key!='hb_adid'and not key.startswith('hb_adid_'):continue
                need(len(values)==1 and values[0]in bids,'GAM selector lacks one real native bid')
                adid=values[0];b=bids[adid];request=requests[b['requestId']]
                need(b['nativeId']==slot['nativeId']and gam_requests.get(b['requestId'])==request and
                     request['consentEpoch']==epoch and request['generation']==gam_owners[slot['nativeId']]['generation']and
                     request['logicalId']==gam_owners[slot['nativeId']]['logicalId'],
                     'GAM selected bid lost exact current native/request/consent/generation binding')
                suffix=''if key=='hb_adid'else key[len('hb_adid'):]
                need(not suffix or suffix=='_'+b['bidder'],'Same-N secondary selector account differs from exact admitted bid')
                need(t.get('hb_bidder'+suffix)==[b['bidder']]and t.get('hb_pb'+suffix)==[f"{b['cpm']:.2f}"]and
                     t.get('hb_size'+suffix)==[str(native_bids[adid]['width'])+'x'+str(native_bids[adid]['height'])]and
                     t.get('hb_format'+suffix)==['banner'],'Native selector account/price/format is not bound to the same native adId')
                deal_values=t.get('hb_deal'+suffix,[])
                need((len(deal_values)==1 and text_hash(deal_values[0])==b['dealIdHash'])if b['dealIdPresent']else not deal_values,
                     'Native selector deal is not bound to the same exact SSP quote')
            winner=bids[t['hb_adid'][0]];need(t['hb_bidder']==[winner['bidder']]and t['hb_pb']==[f"{winner['cpm']:.2f}"],'Actual native bid/price targeting differs')
            selected_main[code]=winner
            deal_keys=[v for k,vs in t.items()if k.startswith('hb_deal')for v in vs]
            if name=='deals'and code==artifact['roles']['primaryLogicalId']:
                ds=active_deals(config,winner['bidder'],code);need(len(ds)==1 and winner['dealIdPresent']is True and winner['dealIdHash']==text_hash(ds[0]['dealId'])and ds[0]['dealId']in deal_keys,'Actual selected deal bid lost position identity/targeting')
            elif name=='deals':need(not deal_keys and winner['dealIdPresent']is False,'Native deal targeting leaked outside saved scope')
    for collection in [state['nativeSlots'],state['positions']]:
        need(len(collection)==len(anchors)and {v['nativeId']for v in collection}==set(anchors),
             'Final native slot inventory lost/duplicated an actual definition')
        for slot in collection:
            need(slot_facts(slot)==slot_facts(anchors[slot['nativeId']]),'Final actual slot object/path/getter identity changed')
            if 'policyKey'in slot:need(slot['policyKey']==owners[slot['nativeId']]['logicalId'],'Final publisher slot key lost saved logical owner')
    for entry in state['slotTargeting']:
        slot=entry['slot'];need(slot['nativeId']in anchors and slot_facts(slot)==slot_facts(anchors[slot['nativeId']]),
                               'Native targeting observation changed actual slot object/identity')
    for e in state['gptEvents']:
        need(e['slot']['nativeId']in anchors and slot_facts(e['slot'])==slot_facts(anchors[e['slot']['nativeId']]),
             'Native GPT event changed actual slot object/path/getter identity')
        if e['type']=='slotRequested':events[((e['slot']['nativeId'],e['slot']['path']),hb(e['slot']['targeting']))]+=1
    for w in row['wire']:
        need(w['idEncoding']=='gpt-dom-id-utf16-prefix-30'and w['pathEncoding']in('literal','gpt-sra-comma-to-colon'),'Actual native wire codec missing')
        for entry in w['entries']:
            found=[i for i in native_identity if i[0]==entry['wireId']and(i[1].replace(',',':')if w['pathEncoding']=='gpt-sra-comma-to-colon'else i[1])==entry['wirePath']]
            need(len(found)==1,'Serialized native ID/path does not bind actual getter');wire[(found[0],hb(entry['targeting']))]+=1
    need(handed==events==wire and sum(handed.values())==2 and set(native_identity.values())==set(bindings),'Actual handoff/event/wire quality counts or targeting differ')
    rendered={r['adId']:r for r in state['renders']};need(set(rendered)=={b['adId']for b in selected_main.values()},'Native renderer did not render exactly the chosen actual bids')
    need(len(rendered)==len(state['renders']),'Native render event/adId duplicated')
    need({adid for adid,b in native_bids.items()if b.get('status')=='rendered'}==set(rendered),
         'Native final rendered statuses include unselected/unrendered bids')
    wins={w['adId']:w for w in state['wins']}
    need(len(wins)==len(state['wins'])and set(wins)==set(rendered),'Native bidWon ledger does not match exactly the selected rendered bids')
    for adid,r in rendered.items():
        need(r['hasDocument']is True and bid_facts(r['bid'])==bid_facts(native_bids[adid])==bid_facts(wins[adid])and
             r['bid'].get('status')==wins[adid].get('status')==native_bids[adid]['status']=='rendered',
             'Native renderer/bidWon lost exact original bid object/identity/quote/lifecycle')
    if name=='price-floors-currency':need(all(b['bidder']=='openx'and b['originalCurrency']=='EUR'for b in selected_main.values()),'Native GAM selection never materialized converted winning bid')
    if name=='native-feedback-v1':
        need(artifact['sdkSha256']==SDK and config['bidViewability']=={'enabled':True,'firePixels':False},'Wrong feedback SDK or publisher intent')
        need(policy['feedbackApi']=={'protocol':'ad-viewability-1','prebidVersion':'11.34.0','frozen':True,'ownData':True,'nonwritable':True,'nonconfigurable':True},'Actual native immutable standardv1 API missing')
        native=state['runtime']['feedback']['native'];counts=native['counts']
        need(native['protocol']=='ad-viewability-1'and native['supported']is True and native['active']is True and native['firePixels']is False and counts['nativeFrames']==2,'Real native renderer/frame bridge missing')
        viewables=policy['viewables'];need(len(viewables)==2 and {v['adId']for v in viewables}==set(rendered),'Native viewability does not bind both actually rendered chosen bids')
        for v in viewables:
            b=bids[v['adId']];need(all(v[k]==b[k]for k in ['requestId','auctionId','nativeId','bidder'])and {'event':2,'method':1,'urlHash':text_hash(FEEDBACK+b['requestId'])}in b['eventtrackers'],'Real rendered-bid viewability tracker context differs')
        need(counts['localEvents']==counts['notifyAttempts']==counts['callbackDelegations']==2 and counts['trackerDelegations']==counts['deferredBillingDelegations']==0 and not row['feedbackRequests'],'Pixels-off native local feedback emitted network/billing work')
        need({e['position']for e in native['events']if e['reason']=='native-render-succeeded'}==set(owners)and {e['position']for e in native['events']if e['reason']=='local-viewability-event'and e.get('localEventEmitted')is True and e.get('trackersEnabled')is False}==set(owners),'Actual native renderer/local feedback events lack both current N positions')
    return {'engine':engine,'program':row['program'],'case':name,'variant':variant,'runId':row['runId'],'nativeRequests':len(observed),'nativeHanded':sum(handed.values()),'nativeRendered':len(rendered)}


def qualify_runtime341_policy(fixtures_path,engine_refs,expected_runtime_sha256,*,helper_root,helper_head,driver_root,entry_commit,module_commit):
    helper=Path(helper_root).resolve();driver=Path(driver_root).resolve();fixtures_path=Path(fixtures_path).resolve()
    records,inventory=committed_inputs(helper,helper_head,driver,entry_commit,module_commit)
    # Neutral byte/lineage and pinned GPT readers only, never policy_scenarios.
    sys.path.insert(0,str(helper/'tests/runtime341'))
    for name in ['artifact_attestation','native_assets']:
        cached=sys.modules.get(name)
        if cached is not None:need(Path(cached.__file__).resolve()==helper/'tests/runtime341'/(name+'.py'),'Foreign cached neutral helper: '+name)
    attestation=importlib.import_module('artifact_attestation');assets=importlib.import_module('native_assets')
    inputs=attestation.attest_fixtures(fixtures_path)
    need(inputs['source']['runtimeSha256']==expected_runtime_sha256 and HASH.fullmatch(expected_runtime_sha256),'Wrong original source pin')
    artifact=next(a for a in inputs['artifacts']if a['key']=='on-policy-restricted')
    need(artifact['sdkSha256']==SDK and artifact['mode']['effectivePrebid']is True,'Wrong native original or SDK profile')
    gpt,gpt_pin=assets.load_gpt(helper);gpt_hashes=[sha(v)for v in gpt.values()]
    verified=[];matrix=Counter();seen_runs=set();receipt_refs=[];raw_rows=[]
    for reference in engine_refs:
        path=Path(reference['path']if isinstance(reference,dict)else reference).resolve()
        expected=reference.get('sha256')if isinstance(reference,dict)else None
        raw=read(path,expected);receipt=parse(raw);engine=receipt.get('engine')
        need(engine in ENGINES and receipt.get('kind')=='runtime341-committed-bounded-native-observations'and receipt.get('mode')=='policy','Wrong native engine/receipt mode')
        need(receipt.get('runtime341Qualified')is False and receipt.get('fullAcceptance')is False,'Producer receipt incorrectly claims whole-version acceptance')
        source={'runtimeId':inputs['source']['pin']['runtimeId'],'version':inputs['source']['pin']['runtimeVersion'],
          'runtimeSha256':expected_runtime_sha256,'sourceHead':inputs['source']['sourceHead']}
        need(receipt.get('source')==source and receipt.get('fixturesSha256')==sha(read(fixtures_path)),'Receipt did not use exact original source/manifest')
        need(receipt.get('artifact')==attestation.public_artifact(artifact),'Original artifact descriptor differs')
        provenance(receipt,path.parent,records,helper,helper_head,inventory)
        for row in receipt['cases']:
            try:proof=validate_case(row,artifact,engine,gpt_hashes,inventory,records[MODULE]['sha256'])
            except Exception as error:raise PolicyQualificationError(f"{engine}/{row.get('program')}/{row.get('case')}/{row.get('variant')}: {error}")from error
            need(row.get('gptPin')==gpt_pin,'Actual native GPT pin differs')
            need(proof['runId']not in seen_runs,'Native run ID duplicated');seen_runs.add(proof['runId'])
            matrix[(engine,proof['program'],proof['case'],proof['variant'])]+=1;verified.append(proof);raw_rows.append(row)
        receipt_refs.append({'path':str(path),'sha256':sha(raw)})
    expected_matrix=Counter((engine,program,case,variant)for engine in ENGINES for program in PROGRAMS for case,variants in CASE_VARIANTS.items()for variant in variants)
    need(matrix==expected_matrix and len(verified)==48,'Native policy48 matrix missing/duplicated: '+str(matrix-expected_matrix))
    need(helper_inventory(helper)==inventory,'Helper bytes changed during qualification')
    for path,record in records.items():read(driver/path,record['sha256'])
    for reference in receipt_refs:read(reference['path'],reference['sha256'])
    return {'schemaVersion':1,'kind':'runtime341-native-policy-qualification','status':'PASS','scope':'original-native-policy48',
      'fullAcceptance':False,'runtime341Qualified':False,'qualified':len(verified),'source':source,
      'fixturesSha256':sha(read(fixtures_path)),'artifactKey':artifact['key'],'engineRefs':receipt_refs,
      'driverWitness':records,'helperWitness':{'root':str(helper),'head':helper_head,'files':inventory},'cases':verified,
      'limits':['Only the exact original native policy48 cohort is qualified. Whole release qualification is separate.',
       'Hashes bind synthetic actual native params/EIDs/SChains; no raw user IDs or TC data are created or reported.',
       'Native v1 feedback is qualified only for configured pixels-off; no managedv2, pixels-on, live SSP or revenue-uplift claim.']}


def test_rejections(fixtures_path,engine_refs,expected_runtime_sha256,**options):
    positive=qualify_runtime341_policy(fixtures_path,engine_refs,expected_runtime_sha256,**options)
    helper=Path(options['helper_root']).resolve();sys.path.insert(0,str(helper/'tests/runtime341'))
    from artifact_attestation import attest_fixtures
    from native_assets import load_gpt
    inp=attest_fixtures(fixtures_path);artifact=next(a for a in inp['artifacts']if a['key']=='on-policy-restricted')
    records,inventory=committed_inputs(helper,options['helper_head'],Path(options['driver_root']),options['entry_commit'],options['module_commit'])
    gpt,_=load_gpt(helper);hashes=[sha(v)for v in gpt.values()]
    rows=[]
    for reference in engine_refs:
        path=reference['path']if isinstance(reference,dict)else reference
        rows+=parse(read(path))['cases']
    choose=lambda case:next(r for r in rows if r['case']==case and (case!='bidder-overrides-rules'or r['variant']=='desktop-DE'))
    # Driver verdicts are deliberately replaced; semantic facts stay untouched.
    ignored=copy.deepcopy(choose('deals'));ignored['passed']=False;ignored['proof']={'status':'fabricated'};ignored['checks']=[{'passed':False}]
    validate_case(ignored,artifact,ignored['engine'],hashes,inventory,records[MODULE]['sha256'])
    def mutate(case,label,change):
        row=copy.deepcopy(choose(case));change(row)
        try:validate_case(row,artifact,row['engine'],hashes,inventory,records[MODULE]['sha256'])
        except (AssertionError,KeyError,ValueError,TypeError,StopIteration):return label
        raise PolicyQualificationError('Negative mutation accepted: '+label)
    controls=[]
    controls.append(mutate('deals','original program hash',lambda r:r['binding'].update(programSha256='0'*64)))
    controls.append(mutate('deals','foreign native getter',lambda r:r['state']['gamCalls'][0]['slots'][0].update(nativeId='Primary')))
    controls.append(mutate('deals','foreign GAM path',lambda r:r['state']['gamCalls'][0]['slots'][0].update(path='/foreign/unit')))
    controls.append(mutate('deals','missing actual serialized position',lambda r:r['wire'][0]['entries'].pop()))
    controls.append(mutate('deals','rewritten native method',lambda r:r['state']['instrumentation'].update(nativeRequestPointerUnchanged=False)))
    controls.append(mutate('deals','wrong actual parameter hash',lambda r:r['nativePolicy']['requests'][0]['paramHashes'].update(publisherId='0'*64)))
    controls.append(mutate('bidder-overrides-rules','GEO stale authority',lambda r:r['geoObserved'].update(country='RS')))
    controls.append(mutate('bidder-overrides-rules','device policy mismatch',lambda r:r['state']['runtime']['revenue']['positions'][0].update(device='mobile')))
    controls.append(mutate('bidder-overrides-rules','material bidder exclusion lost',lambda r:r['state']['calls'][0]['units'][0]['bidders'].append('pubmatic')))
    controls.append(mutate('user-id-schain','custom SChain changed',lambda r:r['bidderRequests'][0]['schain'].update(sha256='0'*64)))
    controls.append(mutate('user-id-schain','native EID absent',lambda r:r['nativePolicy'].update(nativeEids=[])))
    controls.append(mutate('user-id-schain','wire EID changed',lambda r:r['bidderRequests'][0]['eids'][0].update(uidHashes=['0'*64])))
    controls.append(mutate('price-floors-currency','quoted floor below saved minimum',lambda r:r['bidderRequests'][0]['impressions'][0].update(bidfloor=0)))
    controls.append(mutate('price-floors-currency','quote currency missing',lambda r:r['bidderRequests'][0]['impressions'][0].update(bidfloorcur=None)))
    controls.append(mutate('price-floors-currency','currency quote altered',lambda r:r['currencyResponses'][0]['quote']['EUR'].update(USD=9)))
    controls.append(mutate('price-floors-currency','native conversion result changed',lambda r:r['nativePolicy']['bids'][0].update(cpm=0.05)))
    controls.append(mutate('deals','selected deal mismatch',lambda r:next(b for b in r['nativePolicy']['bids']if b['dealIdPresent']).update(dealIdHash='0'*64)))
    controls.append(mutate('deals','wire deal scope changed',lambda r:next(i for q in r['bidderRequests']for i in q['impressions']if i['dealIdHashes']).update(dealIdHashes=[])))
    controls.append(mutate('native-feedback-v1','managedv2 feedback substitute',lambda r:r['nativePolicy']['feedbackApi'].update(protocol='ad-viewability-2')))
    controls.append(mutate('native-feedback-v1','native rendered bid lost',lambda r:r['state']['renders'].pop()))
    controls.append(mutate('native-feedback-v1','viewability bound foreign creative',lambda r:r['nativePolicy']['viewables'][0].update(adId='foreign')))
    controls.append(mutate('native-feedback-v1','pixels off leaked network',lambda r:r['feedbackRequests'].append({'method':'GET'})))
    controls.append(mutate('native-feedback-v1','native feedback tracker input changed',lambda r:next(b for b in r['nativePolicy']['bids']if b['adId']==r['nativePolicy']['viewables'][0]['adId'])['eventtrackers'][0].update(urlHash='0'*64)))
    controls.append(mutate('deals','controlled SSP response source differs',lambda r:r['bidderRequests'][0].update(responseSha256='0'*64)))
    # Regressions independently confirmed to PASS the previous373 checker.
    # Coherent rewrites keep every downstream copy/target consistent while
    # leaving the actual native request and controlled SSP input unchanged.
    def walk(value,change):
        if isinstance(value,dict):
            change(value)
            for child in list(value.values()):walk(child,change)
        elif isinstance(value,list):
            for child in value:walk(child,change)
    def wrong_parameter_native(row):
        parameter=row['nativePolicy']['requests'][0]
        parameter['nativeId']=next(u['nativeId']for u in row['state']['calls'][0]['units']if u['nativeId']!=parameter['nativeId'])
    def coherent_price(row):
        ad=row['state']['gamCalls'][0]['slots'][0]['targeting']['hb_adid'][0]
        def alter(value):
            if value.get('adId')==ad and 'cpm'in value:
                value['cpm']=2.0
                if 'originalCpm'in value:value['originalCpm']=2.0
            if value.get('hb_adid')==[ad]:value['hb_pb']=['2.00'];value['hb_pb_pubmatic']=['2.00']
        walk(row,alter)
    def coherent_forbidden_account(row):
        slot=row['state']['gamCalls'][0]['slots'][0];ad=slot['targeting']['hb_adid'][0]
        need(row['variant']=='desktop-DE'and slot['targeting']['hb_bidder']==['openx'],'Choose the exact material forbidden-account negative')
        def alter(value):
            if value.get('adId')==ad and value.get('bidder')=='openx':value['bidder']='pubmatic'
            if value.get('hb_adid')==[ad]:
                value['hb_bidder']=['pubmatic']
                for key in list(value):
                    if key.endswith('_openx'):
                        item=value.pop(key);value[key[:-len('_openx')]+'_pubmatic']=['pubmatic']if key=='hb_bidder_openx'else item
        walk(row,alter)
    def final_gam_generation(row):
        for call in row['state']['gamCalls']:
            for owner in call['context']['publisher']['slots']:owner['generation']+=100
    def final_gam_consent(row):
        for call in row['state']['gamCalls']:
            context=call['context']['readiness']
            context['consent'].update(ready=False,phase='user-decision',epoch=context['consent']['epoch']+1)
            context['consentLifecycle'].update(ready=False,phase='user-decision')
    def secondary_selector(row):
        def alter(value):
            if value.get('hb_adid_pubmatic')and value.get('hb_adid')and value.get('hb_bidder')==['openx']:
                value['hb_adid_pubmatic']=value['hb_adid'][:]
        walk(row,alter)
    controls.append(mutate('deals','coherent request parameter Peer N substitution',wrong_parameter_native))
    controls.append(mutate('bidder-overrides-rules','coherent OpenX to forbidden PubMatic relabel',coherent_forbidden_account))
    controls.append(mutate('deals','coherent2.5 to2USD rewrite against unchanged SSP input',coherent_price))
    controls.append(mutate('deals','pre-GAM current owner generation shifted coherently',final_gam_generation))
    controls.append(mutate('deals','pre-GAM CMP pending and epoch changed coherently',final_gam_consent))
    controls.append(mutate('bidder-overrides-rules','native bidResponse Peer N substitution',lambda r:r['state']['responses'][0].update(nativeId=next(u['nativeId']for u in r['state']['calls'][0]['units']if u['nativeId']!=r['state']['responses'][0]['nativeId']))))
    controls.append(mutate('bidder-overrides-rules','native render bid Peer N substitution',lambda r:r['state']['renders'][0]['bid'].update(nativeId=next(u['nativeId']for u in r['state']['calls'][0]['units']if u['nativeId']!=r['state']['renders'][0]['bid']['nativeId']))))
    controls.append(mutate('bidder-overrides-rules','native bidWon ledger removed',lambda r:r['state'].update(wins=[])))
    controls.append(mutate('bidder-overrides-rules','GAM uses foreign real slot object identity',lambda r:r['state']['gamCalls'][0]['slots'][0].update(object=99000)))
    controls.append(mutate('bidder-overrides-rules','public native response quote rewritten',lambda r:r['state']['nativeBids'][0].update(cpm=999)))
    controls.append(mutate('bidder-overrides-rules','final current native generation replaced',lambda r:r['state']['runtime']['publisher']['slots'][0].update(generation=999)))
    controls.append(mutate('user-id-schain','auctionInit native IDs replaced',lambda r:r['state']['auctions'][0].update(nativeIds=['foreign'])))
    controls.append(mutate('user-id-schain','auctionEnd native IDs replaced',lambda r:r['state']['ends'][0].update(nativeIds=['foreign'])))
    controls.append(mutate('user-id-schain','coherent same-N secondary selector account confusion',secondary_selector))
    def coherent_missing_valid_loser(row):
        peer=next(slot for call in row['state']['gamCalls']for slot in call['slots']if slot['targeting']['position']==['Peer'])
        ad=peer['targeting']['hb_adid_pubmatic'][0];bid=next(b for b in row['nativePolicy']['bids']if b['adId']==ad)
        for key in ['seenNativeBids','nativeBids','responses']:row['state'][key]=[b for b in row['state'][key]if b['adId']!=ad]
        row['nativePolicy']['bids']=[b for b in row['nativePolicy']['bids']if b['adId']!=ad]
        def clean(value):
            if value.get('hb_adid_pubmatic')in([ad],ad):
                for key in list(value):
                    if key.endswith('_pubmatic'):del value[key]
                for key in ('aq_bid_count','aq_bidder_count'):
                    if key in value:value[key]=['1']
        walk(row,clean)
        row['state']['noBids'].append({'phase':'initial','at':row['state']['ends'][0]['at'],
            'bidId':bid['requestId'],'bidder':'pubmatic','nativeId':bid['nativeId']})
    controls.append(mutate('deals','coherent valid losing SSP bid replaced with native noBid',coherent_missing_valid_loser))
    controls.append(mutate('deals','pre-GAM ready authority has foreign request epoch',lambda r:r['state']['gamCalls'][0]['context']['readiness']['consent'].update(epoch=2)))
    controls.append(mutate('deals','native response consumed before actual GAM handoff',lambda r:r['state']['responses'][0].update(status='rendered')))
    controls.append(mutate('deals','two actual native definitions collapse object identity',lambda r:r['state']['definitions'][1].update(object=r['state']['definitions'][0]['object'])))
    reference=engine_refs[0];path=Path(reference['path']if isinstance(reference,dict)else reference)
    original=parse(read(path))
    for label,change in [
      ('incomplete native producer',lambda r:r.update(completed=False)),
      ('failed native process exit',lambda r:r.update(processExitCode=1)),
      ('entry Git witness',lambda r:r['executionInputs']['entry'].update(sha256='0'*64)),
      ('helper closure witness',lambda r:r['executionInputs']['helperWitness'].update(head='0'*40)),
      ('inherited parent namespace',lambda r:r['networkIsolation']['before'].update(networkNamespace=r['parentIsolation']['before']['networkNamespace'])),
      ('parent interface mutation',lambda r:r['parentIsolation']['after'].update(interfaces=['foreign'])),
      ('unexpected external route',lambda r:r['networkIsolation']['before'].update(routes='eth0 00000000 00000000'))]:
        receipt=copy.deepcopy(original);change(receipt)
        try:provenance(receipt,path.parent,records,helper,options['helper_head'],inventory)
        except (AssertionError,KeyError,TypeError):controls.append(label)
        else:raise PolicyQualificationError('Provenance mutation accepted: '+label)
    try:qualify_runtime341_policy(fixtures_path,engine_refs[:-1],expected_runtime_sha256,**options)
    except PolicyQualificationError:controls.append('missing policy matrix counterpart')
    else:raise PolicyQualificationError('Incomplete matrix accepted')
    return {'rejectedMutations':len(controls),'controls':controls,'driverProofAndPassedIgnored':True,'positiveQualified':positive['qualified']}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--fixtures',type=Path,required=True);p.add_argument('--engine-ref',type=Path,action='append',required=True)
    p.add_argument('--expected-runtime-sha256',required=True);p.add_argument('--helper-root',type=Path,required=True);p.add_argument('--helper-head',required=True)
    p.add_argument('--driver-root',type=Path,required=True);p.add_argument('--entry-commit',required=True);p.add_argument('--module-commit',required=True)
    p.add_argument('--output',type=Path,required=True);p.add_argument('--test-rejections',action='store_true');a=p.parse_args()
    own=Path(__file__).resolve();before=sha(read(own));repo=Path(git(own.parent,'rev-parse','--show-toplevel').decode().strip());head=git(repo,'rev-parse','HEAD').decode().strip()
    need(git(repo,'show',head+':'+own.relative_to(repo).as_posix())==read(own),'Checker must be committed before qualification')
    opts={'helper_root':a.helper_root,'helper_head':a.helper_head,'driver_root':a.driver_root,'entry_commit':a.entry_commit,'module_commit':a.module_commit}
    result=qualify_runtime341_policy(a.fixtures,a.engine_ref,a.expected_runtime_sha256,**opts)
    if a.test_rejections:result['negativeControls']=test_rejections(a.fixtures,a.engine_ref,a.expected_runtime_sha256,**opts)
    need(sha(read(own))==before,'Checker source changed during qualification')
    result['checkerWitness']={'path':str(own),'head':head,'sha256':before};need(not a.output.exists(),'Choose fresh immutable output')
    a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({'status':result['status'],'qualified':result['qualified'],'negativeControls':result.get('negativeControls'),'fullAcceptance':False}))

if __name__=='__main__':main()
