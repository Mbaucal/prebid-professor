"""Compare downloaded ZIP with the independently parsed source and verify all file hashes."""
if not __debug__: raise RuntimeError("Assertions must be enabled.")
import csv,io,sys,hashlib,json,zipfile,re
from pathlib import Path
here=Path(__file__).resolve().parent
def sha(b):return hashlib.sha256(b).hexdigest()
s=json.loads((here/'source.json').read_text())
class ReleaseFolder:
 def __init__(self,base):self.base=base
 def read(self,path):
  assert Path(path).name==path
  return (self.base/path).read_bytes()
 def namelist(self):return [p.name for p in self.base.iterdir() if p.is_file()]
base=Path(sys.argv[1]) if len(sys.argv)>1 else here.parent/'biz/release'
if base.is_dir():
 z=ReleaseFolder(base)
else:
 z=zipfile.ZipFile(base)
 assert z.testzip() is None
m=json.loads(z.read('manifest.json'))
c=json.loads(z.read('config.json'))
a=c['core']
assert len(z.namelist())==len(set(z.namelist()))==11 and set(z.namelist())==set(m['files'])|{'manifest.json'}
for file,details in m['files'].items():
 data=z.read(file)
 assert sha(data)==details['sha256'] and len(data)==details['size']==details['byteSize']
assert m['completeRelease'] and m['status']=='draft' and m['releaseId']==m['version']==c['version'] and re.fullmatch(r'builtin-release-[a-f0-9]{64}',m['releaseId'])
assert m['runtime']['runtimeVersion']==c['runtime']['runtimeVersion']==(sys.argv[3] if len(sys.argv)>3 else '3.37.4')
assert m['siteId']==c['siteId']==a['siteId']==(sys.argv[2] if len(sys.argv)>2 else 'bizportal-rs')
assert c['demandMode']==m['demandMode']=='gam-adx-only'
assert m['prebidEnabled'] is c['enablePrebid'] is c['options']['enablePrebid'] is False
assert not any([m['prebidBuild'],c['prebidBuild'],c['bidderAccounts'],a['bidders'],a['bidderSlotParams'],a['bidderAdUnitParams'],a['bidderDeviceParams'],a['userSync']['syncEnabled'],a['userSync']['userIds']])
assert c['containerRecovery']['enabled'] and a['maxCmpTimeout']==s['cmpTimeout']==8000
assert c['publisherCompatibility']=={'schemaVersion':1,'enabled':True,'keywordSource':'global-binding','duplicateDomIds':'visible-only','sendPosition':True,'legacyRefreshBucket':True,'units':{'Sticky':{'domId':'Adhesion','gamCode':'Sticky','position':'Adhesion'}}}
assert c['options']['sticky']=={'bottomAdUnitId':'Adhesion','topAdUnitId':'','refreshSeconds':30}
assert c['options']['adContainerSelector']=='.wrapperAd'
assert a['gamPath']==s['root']=='/21952471017/Bizportal.rs/' and a['sizeMapsRaw']==s['maps']
assert c['lazyRules']=={'__BTF__':{'enabled':True,'fetchMarginPx':350,'renderMarginPx':350}} and s['lazyPx']==350
off=set(s['refreshDisabled'])
assert off=={'Branding_Left','Branding_Right'}
assert set(a['adUnitRules'])=={'__BTF__','__DEFAULT__'}|off and not a['adUnitRules']['__BTF__'], a['adUnitRules'].keys()
for k in off:
 assert a['adUnitRules'][k]['refresh']['enabled'] is False, (k,a['adUnitRules'][k])
policies=c.get('layoutPolicies',{})
narrowed=[k for k,v in policies.items() if v.get('availableSpace',{}).get('enabled')]
js=z.read('ads.js').decode()
assert 'legacyRefreshBucket: true' in js and 'legacyRefreshBucket ? _adPublisher.bucket(s.sent)' in js
assert 'count === 0 ? "initial" : count <= 3 ? String(count) : count <= 5 ? "4_5" : count <= 10 ? "6_10" : count <= 20 ? "11_20" : "21_plus"' in js
assert '__cmpWatchdog' not in js and '__bizportalAdsRecoveryRefresh' not in js
assert 'success === true && data && (data.gdprApplies === false || data.gdprApplies === true' in js
assert 'window.__tcfapi = function' not in js and 'gdprApplies: false' not in js
assert 'articleTags' in js and 'articleId' in js
tag_join='key === "articleTags") ? values.join(",")' in js

r=a['globalRefresh']
assert r==a['adUnitRules']['__DEFAULT__']['refresh'] and r['enabled'] and r['minSeconds']==r['minGapSeconds']==30==s['refreshSeconds'] and r['minViewPct']==70==s['minViewPct'] and r['schedule']['mode']=='fixed' and r['schedule']['fixedSeconds']==30 and r['maxRefreshes']==20 and not r['accumulateViewTime']
assert r['exitViewPct']==69 and r['checkEveryMs']==1000 and not r['requirePreviousViewable']
assert a['adUnitRules']['__DEFAULT__']['cmpTimeout']==8000
assert a['adUnitRules']['__DEFAULT__']['timeout']==1500
u={x['id']:x for x in a['explicitUnits']}
rows=list(csv.DictReader(io.StringIO(z.read('publisher-integration.csv').decode('utf-8-sig'))))
assert len(u)==len(a['explicitUnits'])==len(c['publisherBindings'])==len(s['slots'])==len(rows)==20
fallback_different=[]
count=0
def sizes(rows,w):
 return next(r['sizes']for r in reversed(rows) if r['viewport'][0]<=w)
for x in s['slots']:
 k=x['dom_id']
 assert c['publisherBindings'][k]==dict(code=x['code'],domId=k,gamPath=x['gam_path'],position=x['position'])
 assert dict(ad_unit=x['code'],div_id=k,gam_path=x['gam_path'],position=x['position']) in rows
 assert x['type']==u[k]['type'] and x['map']==u[k]['sizeMapName'] and u[k]['formats']==['banner']
 local=a['adUnitRules'].get(x['code'],{}).get('refresh',{})
 assert local.get('enabled',r['enabled']) is x['refresh'],(k,local,x['refresh'])
 assert x['refreshSeconds']==(None if k in off else r['minSeconds'])
 if u[k]['sizes']!=x['fallback_sizes']:fallback_different.append(k)
 assert [1,1] not in u[k]['sizes']
 for w in range(2201):
  active=w>=x['minWidth'] and (x['maxWidthExclusive'] is None or w<x['maxWidthExclusive'])
  original=sizes(s['sourceGptMaps'][x['gptMap']],w) if active else []
  assert original==sizes(a['sizeMapsRaw'][u[k]['sizeMapName']],w)
  count+=1
assert count==44020
res=dict(fallbackSizeDifferences=fallback_different,release=m['releaseId'],status=m['status'],runtime=m['runtime']['runtimeVersion'],demandMode=c['demandMode'],prebidEnabled=c['enablePrebid'],manifestFilesVerified=len(m['files']),zipSha256=sha(base.read_bytes()) if base.is_file() else None,jsSha256={script:m['files'][script]['sha256'] for script in ['ads.js','ads.min.js']},siteId=m['siteId'],gamPath=a['gamPath'],units=len(u),atf=[k for k,v in u.items()if v['type']=='ATF'],btf=[k for k,v in u.items()if v['type']=='BTF'],maps=len(a['sizeMapsRaw']),matches0to2200=count,refresh=r,lazyRules=c['lazyRules'],sticky=c['options']['sticky'],cmpTimeout=a['maxCmpTimeout'],publisherCompatibility=c['publisherCompatibility'],warnings=m['warnings'])
assert len(res['atf'])==6 and len(res['btf'])==14
res.update(refreshDisabled=sorted(off),layoutPolicies=policies,containerRecovery=c['containerRecovery'],layoutSizeFilters=narrowed,refreshBuckets=['initial','1','2','3','4_5','6_10','11_20','21_plus'],originalRefreshBucket=s['refreshBucket'],originalRefreshCap=s['refreshCap'],originalTags=s['articleTags'],nativeTagsCommaJoined=tag_join,sourceWatchdogMaySimulateNonGdpr=s['sourceWatchdogMaySimulateNonGdpr'],sourceWatchdogCopied=False,sourceSha256=s['sourceSha256'])
if narrowed: print("Review container width filters on",narrowed)
if tag_join: print("Native articleTags are joined. Check publisher compatibility adapter.")
print("Layout policies",json.dumps(policies,ensure_ascii=False))
print("Refresh OFF",sorted(off))
(here/'release.json').write_text(json.dumps(res,indent=2)+'\n')
print('OK',len(m['files']),len(u),count)
