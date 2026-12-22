#!/usr/bin/env python3
"""Independent fresh cache/targeting regression with exact native SDK+GPT bytes.
Only synthetic transport replies, native DOM viewport, TCF callbacks and browser clock vary.
"""
import argparse,copy,hashlib,json,sys,zipfile
from datetime import datetime,timedelta,timezone
from pathlib import Path
from urllib.parse import urlsplit
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'tests/runtime341'))
sys.path.insert(0,str(ROOT/'tests/runtime3411'))
from native_admission import admit,validate_result
from native_assets import load_gpt
from native_browser import CONSENT,OBSERVER,advance
from synthetic_responses import ortb_request,ortb_banner_response,decode_gam_request,filled_gam_response
from playwright.sync_api import sync_playwright
ORIGIN='https://cache3411.fixture.invalid'
sha=lambda b:hashlib.sha256(b).hexdigest()
def check(ok,message):
 if not ok:raise AssertionError(message)
def adids(target):return {str(v) for k,vs in target.items() if k=='hb_adid' or k.startswith('hb_adid_') for v in vs}
def main():
 ap=argparse.ArgumentParser();ap.add_argument('--engine',choices=['chromium','firefox','webkit'],default='chromium');ap.add_argument('--only');ap.add_argument('--control-empty',action='store_true');ap.add_argument('--inputs',type=Path);args=ap.parse_args()
 base=(args.inputs.parent if args.inputs else ROOT/'.generated/3411-review/cache-native');inputs=json.loads((args.inputs or base/'inputs.json').read_text());admission=admit(ROOT,inputs);gpt,gptpin=load_gpt(ROOT);rows=[]
 selected=[a for a in inputs['artifacts'] if not args.only or a['key'] in args.only.split(',')]
 output=base/('native-'+args.engine+('-control-empty' if args.control_empty else '')+'.json')
 def save():output.write_text(json.dumps({'kind':'runtime3411-independent-native-cache-review','sourceHead':inputs['sourceHead'],'runtimeSha256':inputs['runtime']['codeSha256'],'admission':admission,'admissionAfter':admit(ROOT,inputs)if len(rows)==len(selected)*2 else None,'gptPin':gptpin,'engine':args.engine,'status':('DIAGNOSTIC'if args.only or args.control_empty else'PASS') if rows and all(r['status']=='PASS' for r in rows) else 'FAIL','completed':len(rows)==len(selected)*2 and not args.only and not args.control_empty,'rows':rows,'limits':['Fresh local original ZIPs; controlled native SDK/GPT and synthetic SSP responses, actual DOM viewport and TCF callbacks; no paid traffic/hosted/revenue claim.']},indent=2)+'\n')
 with sync_playwright() as pw:
  browser=getattr(pw,args.engine).launch(headless=True)
  for artifact in selected:
   archive=Path(artifact['folder'])/'original.zip';check(sha(archive.read_bytes())==artifact['zipSha256'],'Original ZIP hash changed')
   with zipfile.ZipFile(archive) as z:
    check(z.testzip() is None,'Original ZIP CRC');members={name:z.read(name) for name in z.namelist()}
   for name,pin in artifact['files'].items():check(sha(members[name])==pin['sha256'] and len(members[name])==pin['byteSize'],'Original file changed')
   for program in ['ads.js','ads.min.js']:
    row={'key':artifact['key'],'scenario':artifact['scenario'],'program':program,'browserVersion':browser.version,'sdkVersion':artifact['sdkVersion'],'sdkSha256':artifact['sdkSha256'],'wire':[],'bidderRequests':[],'blocked':[],'pageErrors':[],'checkpoints':{}}
    stage='initial';scenario=artifact['scenario'];context=browser.new_context(viewport={'width':1280,'height':1200},service_workers='block');page=context.new_page();page.on('pageerror',lambda error:row['pageErrors'].append(str(error)))
    html=members['implementation.html'].decode().replace('./ads.min.js','./'+program).replace('</head>','<style>body{margin:0}#publisher-primary,#publisher-peer{display:block;vertical-align:top;width:300px;height:320px;min-height:320px}</style></head>')
    def route(r):
     req,url=r.request,r.request.url;parsed=urlsplit(url)
     if url==ORIGIN+'/implementation.html':r.fulfill(content_type='text/html',body=html)
     elif url in gpt:r.fulfill(content_type='application/javascript',body=gpt[url])
     elif url.startswith(ORIGIN+'/') and parsed.path.rsplit('/',1)[-1] in members:
      name=parsed.path.rsplit('/',1)[-1];r.fulfill(content_type='application/javascript' if name.endswith('.js') else 'text/css',body=members[name])
     elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
      headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true','access-control-allow-headers':'*','access-control-allow-methods':'POST'}
      if req.method=='OPTIONS':r.fulfill(status=204,headers=headers);return
      body=ortb_request(req);bidder='openx' if 'openx.net' in url else 'pubmatic'
      response=ortb_banner_response(body,bidder=bidder,price=1.5 if bidder=='openx' else 1.25)
      state=page.evaluate('__qa341.read()');native_for_request={b['bidId']:b['nativeId'] for br in state['bidRequests'] for b in br['bids']}
      logical_for_native={o['nativeId']:o['logicalId'] for o in state['runtime']['publisher']['slots'] if o['current']}
      for seat in response['seatbid']:
       original=list(seat['bid']);seat['bid']=[]
       for bid in original:
        logical=logical_for_native.get(native_for_request.get(bid['impid']))
        check(logical in ['Primary','Peer'],'Cannot independently bind ORTB imp to current L/D/N: '+str(logical))
        bid['exp']=20 if scenario=='expiry' else 360
        if stage=='initial':
         seat['bid'].append(bid)
         if bidder=='pubmatic':reserve=copy.deepcopy(bid);reserve.update(id=bid['id']+'-unused-reserve',price=1.0);seat['bid'].append(reserve)
        elif args.control_empty:pass
        elif bidder=='pubmatic':
         bid.update(price=(0 if scenario in ['zero-deal','plain-zero'] else 0.25) if scenario in ['valid-deal','zero-deal','plain-zero'] and logical=='Primary' else 9,w=300 if scenario in ['valid-deal','zero-deal','plain-zero'] and logical=='Primary' else 1,h=250 if scenario in ['valid-deal','zero-deal','plain-zero'] and logical=='Primary' else 1)
         if scenario=='invalid-deal' or scenario in ['valid-deal','zero-deal'] and logical=='Primary':bid['dealid']='qa-native-deal'
         seat['bid'].append(bid)
        elif not (scenario in ['reuse','return','invalid-deal','valid-deal','zero-deal','plain-zero'] and logical=='Primary' and (scenario in ['reuse','invalid-deal','valid-deal','zero-deal','plain-zero'] or stage=='return')):bid['price']=0.75 if logical=='Primary' else 2.0;seat['bid'].append(bid)
      row['bidderRequests'].append({'at':page.evaluate('Date.now()'),'stage':stage,'bidder':bidder,'request':body,'response':response});r.fulfill(content_type='application/json',headers=headers,body=json.dumps(response))
     elif '/gampad/ads' in parsed.path:
      wire=decode_gam_request(req);wire['at']=page.evaluate('Date.now()');wire['stage']=stage;row['wire'].append(wire)
      entries=wire['entries'];r.fulfill(content_type='text/plain; charset=utf-8',headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},body=filled_gam_response(wire['ids'],paths={e['wireId']:e['wirePath'] for e in entries},ad_ids={e['wireId']:e['targeting'].get('hb_adid',[None])[0] for e in entries}))
     else:row['blocked'].append({'host':parsed.hostname,'path':parsed.path});r.abort()
    context.route('**/*',route)
    if hasattr(context,'route_web_socket'):context.route_web_socket('**/*',lambda socket:socket.close())
    context.add_init_script(CONSENT);context.add_init_script(OBSERVER);now=datetime(2026,12,22,19,tzinfo=timezone.utc);page.clock.install(time=now);page.clock.pause_at(now+timedelta(seconds=1))
    try:
     page.goto(ORIGIN+'/implementation.html',wait_until='domcontentloaded');advance(page,5000);initial=page.evaluate('__qa341.read()');row['checkpoints']['initial']=initial
     check(initial['runtime']['cache']['status']=='active','Native cache is not active')
     check(len(initial['auctions'])==1,'Initial auction not exactly one')
     submitted={v for wire in row['wire'] for e in wire['entries'] for v in adids(e['targeting'])}
     owners={o['logicalId']:o['nativeId'] for o in initial['runtime']['publisher']['slots'] if o['current']}
     reserves={logical:next((b for b in initial['seenNativeBids'] if b['nativeId']==native and b['bidder']=='pubmatic' and b['cpm']==1.0),None) for logical,native in owners.items()}
     check(set(reserves)=={'Primary','Peer'} and all(reserves.values()),'Native SDK did not emit two real unused reserves')
     check(all(b['adId'] not in submitted and b.get('status') not in ['rendered','targetingSet'] for b in reserves.values()),'Reserve already submitted or rendered')
     row['initialReserves']=reserves;stage='refresh';page.evaluate("__qa341.phase='cache-peer-review'")
     if scenario=='zero-deal':
      page.evaluate('''nativeId=>{__qa341.nativeZeroDelivered=[];__qa341.targetingObservers.push(event=>{if(event.key!=='hb_adid_pubmatic'||event.slot.nativeId!==nativeId)return;for(const id of Array.isArray(event.value)?event.value:[event.value]){const actual=pbjs.getBidResponseByAdId(id);if(!actual||actual.cpm!==0)continue;__qa341.nativeZeroDelivered.push({adId:actual.adId,nativeId:actual.adUnitCode,bidder:actual.bidderCode,auctionId:actual.auctionId,cpm:actual.cpm,cpmType:typeof actual.cpm,dealId:actual.dealId??null,lookupAdId:actual.adId,lookupCpm:actual.cpm,lookupCpmType:typeof actual.cpm,lookupDealId:actual.dealId??null,nativeAdserverTargeting:JSON.parse(JSON.stringify(actual.adserverTargeting||{}))});}});}''',owners['Primary'])
     if scenario in ['rule','return']:page.set_viewport_size({'width':390,'height':1200})
     if scenario=='consent':
      before=(len(row['wire']),len(row['bidderRequests']));page.evaluate('__qa341SetConsent(false)');advance(page,10000);check(before==(len(row['wire']),len(row['bidderRequests'])),'Revoked consent made an ad request');row['checkpoints']['revoked']=page.evaluate('__qa341.read()');page.evaluate('__qa341SetConsent(true)')
     advance(page,37000);final=page.evaluate('__qa341.read()');row['checkpoints']['final']=final
     later=[e for wire in row['wire'] if wire['stage']=='refresh' for e in wire['entries']]
     primary=next((e for e in later if e['wirePath'].endswith('/CustomPrimary')),None);peer=next((e for e in later if e['wirePath'].endswith('/CustomPeer')),None)
     check(primary and peer,'Healthy positions did not both refresh')
     if args.control_empty:
      check(all(entry['targeting'].get('hb_adid')==[reserves[logical]['adId']] for logical,entry in [('Primary',primary),('Peer',peer)]),'Empty response control failed to reuse cached reserves')
     else:check(peer['targeting'].get('hb_bidder')==['openx'] and peer['targeting'].get('hb_pb')==['2.00'],'Healthy fresh peer winner lost')
     if scenario in ['reuse','invalid-deal','plain-zero'] and not args.control_empty:check(primary['targeting'].get('hb_adid')==[reserves['Primary']['adId']] and primary['targeting'].get('aq_bid_origin')==['cached'],'Valid unused reserve did not win against invalid-size fresh bid')
     elif scenario=='valid-deal' and not args.control_empty:
      check(primary['targeting'].get('hb_bidder')==['pubmatic'] and primary['targeting'].get('hb_pb')==['0.25'] and primary['targeting'].get('hb_deal')==['qa-native-deal'],'Valid lower-price fresh deal lost to cached reserve')
      check(primary['targeting'].get('aq_bid_origin')==['fresh'] and primary['targeting'].get('hb_adid')!=[reserves['Primary']['adId']],'Fresh deal incorrectly reused reserve')
     elif scenario=='zero-deal' and not args.control_empty:
      check(primary['targeting'].get('hb_deal_pubmatic')==['qa-native-deal'] and primary['targeting'].get('hb_adid_pubmatic') and primary['targeting'].get('hb_pb_pubmatic'),'Native zero-deal bidder-specific targeting was lost')
      check(reserves['Primary']['adId'] not in adids(primary['targeting']),'Zero deal was replaced by cached reserve')
     elif not args.control_empty:
      check(primary['targeting'].get('hb_bidder')==['openx'],'Healthy current primary winner lost after cache invalidation')
      invalid=[reserves['Primary']] if scenario in ['rule','return'] else list(reserves.values())
      check(not any(b['adId'] in adids(e['targeting']) for b in invalid for e in later),'Invalid cached ID leaked to GAM')
      check(not any(k.endswith('_pubmatic') for k in primary['targeting']),'Invalid PubMatic bidder keys survived')
     if not args.control_empty:
      fresh_ids={b['adId'] for b in final['seenNativeBids'] if b['auctionId']==final['auctions'][1]['auctionId'] and b['width']==300 and b['height']==250 and b['nativeId']==owners['Peer']}
      check(adids(peer['targeting']) <= fresh_ids|{reserves['Peer']['adId']},'Peer leaked invalid or consumed native bidder selector')
      if scenario in ['reuse','invalid-deal','plain-zero']:check(adids(primary['targeting']) <= {reserves['Primary']['adId']},'Cached primary leaked invalid fresh bidder selector')
      if scenario in ['invalid-deal','valid-deal','zero-deal','plain-zero']:
       check(not any('qa-native-deal' in values for name,values in peer['targeting'].items() if name.startswith('hb_deal')),'Peer leaked invalid deal targeting')
       if scenario in ['invalid-deal','plain-zero']:check(not any('qa-native-deal' in values for name,values in primary['targeting'].items() if name.startswith('hb_deal')),'Invalid fresh deal targeting survived beside valid cache')
     if scenario=='return':
      row['checkpoints']['mobile']=final;stage='return';page.set_viewport_size({'width':1280,'height':1200});page.evaluate("__qa341.phase='cache-desktop-return'");advance(page,37000);final=page.evaluate('__qa341.read()');row['checkpoints']['final']=final
      returned=[e for wire in row['wire'] if wire['stage']=='return' for e in wire['entries']];primary=next((e for e in returned if e['wirePath'].endswith('/CustomPrimary')),None);peer=next((e for e in returned if e['wirePath'].endswith('/CustomPeer')),None)
      check(primary and primary['targeting'].get('hb_adid')==[reserves['Primary']['adId']] and primary['targeting'].get('aq_bid_origin')==['cached'],'Temporary mobile rule permanently lost the valid desktop cached reserve')
      check(peer and peer['targeting'].get('hb_bidder')==['openx'] and peer['targeting'].get('hb_pb')==['2.00'],'Healthy fresh peer lost on desktop return')
     if scenario in ['zero-deal','plain-zero']:
      row['nativeZeroEvidence']=page.evaluate('''nativeId=>Object.values(pbjs.getBidResponses()).flatMap(x=>x.bids||[]).filter(b=>b.adUnitCode===nativeId&&b.cpm===0).map(b=>{const actual=pbjs.getBidResponseByAdId(b.adId);return {adId:b.adId,nativeId:b.adUnitCode,bidder:b.bidderCode,auctionId:b.auctionId,cpm:b.cpm,cpmType:typeof b.cpm,dealId:b.dealId??null,lookupAdId:actual?.adId??null,lookupCpm:actual?.cpm??null,lookupCpmType:typeof actual?.cpm,lookupDealId:actual?.dealId??null};})''',owners['Primary'])
      if scenario=='zero-deal':
       row['nativeZeroEvidence']=page.evaluate('__qa341.nativeZeroDelivered')
       actual=next((b for b in row['nativeZeroEvidence'] if primary['targeting'].get('hb_adid_pubmatic')==[b['adId']] and b['cpm']==b['lookupCpm']==0 and b['dealId']==b['lookupDealId']=='qa-native-deal'),None)
       check(actual,'Zero-deal was not actual native CPM0 with native dealId')
       check(actual['nativeAdserverTargeting'].get('hb_pb') in ('0.00',['0.00']),'Native zero-deal price bucket differs')
       for key in ['hb_adid','hb_pb','hb_deal']:
        expected=actual['nativeAdserverTargeting'].get(key);expected=expected if isinstance(expected,list)else[str(expected)]
        check(primary['targeting'].get(key+'_pubmatic')==expected,'SDK-created zero-deal targeting value was changed: '+key)
        if key in primary['targeting']:check(primary['targeting'][key]==expected,'Optional generic zero-deal key differs from native value')
      else:check(all(not b['dealId'] and not b['lookupDealId'] for b in row['nativeZeroEvidence']),'Plain-zero control unexpectedly had a native deal')
     check(all(b['ttl']==(20 if scenario=='expiry' else 360) for b in final['seenNativeBids']),'Native TTL was not restored after synchronous targeting')
     check(final['runtime']['cache']['status']=='active','Cache silently degraded instead of filtering')
     check(len(final['auctions'])==(3 if scenario=='return' else 2),'Cache filtering repeated natural refresh auction')
     check(not row['pageErrors'],'Page errors');row['status']='PASS'
    except Exception as error:row['status']='FAIL';row['error']=str(error);row['lastState']=page.evaluate('__qa341.read()') if not page.is_closed() else None
    finally:rows.append(row);save();context.close()
    print(artifact['key'],program,row['status'],row.get('error',''),flush=True)
  browser.close()
 check(all(r['status']=='PASS' for r in rows),'Native cache peer review failed; read '+str(output))
 if not args.only and not args.control_empty:validate_result(json.loads(output.read_text()),expected_rows=len(selected)*2,current_witness=admission)
 print(json.dumps({'status':'PASS'if not args.only and not args.control_empty else'DIAGNOSTIC','engine':args.engine,'rows':len(rows),'output':str(output)}))
if __name__=='__main__':main()
