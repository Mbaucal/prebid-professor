"""Verify and replay an ORIGINAL hosted Tessera339 Bizportal ZIP, without rebuilding or editing any file."""
import argparse,hashlib,json,os,stat,subprocess,sys,zipfile
from pathlib import Path,PurePosixPath
ROOT=Path(__file__).resolve().parents[1]
EXPECTED_PIN='24b6ed7172b87ced22d43c10c3015b3a91a85c7c3b7ca37423866b2ab075d761'
sha=lambda data:hashlib.sha256(data).hexdigest()
def require(ok,message):
 if not ok:raise ValueError(message)
def canon(sizes):return sorted('fluid'if s=='fluid'or s==['fluid']else json.dumps(s)for s in sizes)
def original_sizes(ref,dom,w):
 u=ref['units'][dom]
 if w<u.get('min',0)or u.get('max')is not None and w>u['max']:return[]
 return next(sizes for viewport,sizes in ref['maps'][u['map']]if w>=viewport[0])
def audit(config,ref):
 require(config['options']['enablePrebid']is False and config.get('enablePrebid',False)is False and config.get('demandMode','gam-adx-only')=='gam-adx-only'and config.get('prebidBuild')is None,'Select GAM/AdX only, with Prebid disabled.')
 units={u['id']:u for u in config['core']['explicitUnits']};bindings=config['publisherBindings'];maps=config['core']['sizeMapsRaw']
 require(len(units)==20 and len(maps)==6,'Hosted comparison requires the original20Bizportal units and6maps.')
 require(config['core']['gamPath']==ref['root'],'Saved GAM root differs from original Bizportal root.')
 checks=0
 for dom,u in ref['units'].items():
  require(dom in units and dom in bindings,'Missing original physical div/binding: '+dom)
  b=bindings[dom];unit=units[dom]
  require(b['domId']==dom and b['gamPath']==ref['root']+u['gam']and b['position']==dom,'Saved binding differs: '+dom)
  require(unit['type']==u['type'],'ATF/BTF type differs: '+dom)
  rows=sorted(maps[unit['sizeMapName']],key=lambda r:r['viewport'][0],reverse=True)
  for w in range(2201):
   actual=next((r['sizes']for r in rows if r['viewport'][0]<=w),[]);require(canon(actual)==canon(original_sizes(ref,dom,w)),f'Original format map differs: {dom} at{w}px');checks+=1
 p=config['publisherCompatibility'];require(p['enabled']and p['keywordSource']=='global-binding'and p['duplicateDomIds']=='visible-only'and p['sendPosition']and p['legacyRefreshBucket'],'Save enabled global-binding integration, visible-only duplicates, position and numeric legacy buckets.')
 require(p.get('articleTagsMode')=='multiple'and p.get('fallbackToTags')is True,'Save separate GAM articleTags and tags fallback.')
 require(config['containerRecovery']['enabled'],'Enable main container recovery.')
 for code in ['Branding_Left','Branding_Right']:
  policy=config['layoutPolicies'].get(code,{});require(policy.get('centering')=='publisher-css'and policy.get('recoverEmptyFixedParent')is True,'Save publisher CSS + empty fixed-parent recovery for '+code)
  require(not policy.get('availableSpace',{}).get('enabled')and not policy.get('contentAlignment',{}).get('enabled'),'Original48model comparison requires fitting/content alignment disabled: '+code)
 require(config['layoutPolicies'].get('P1',{}).get('centering')=='center','Save explicit centering for P1.')
 require(config['options']['adContainerSelector']=='.wrapperAd','Use the existing .wrapperAd selector for the historical model.')
 return dict(units=20,maps=6,mapWidthComparisons=checks,root=ref['root'],bindings=bindings,layoutPolicies=config['layoutPolicies'],containerRecovery=config['containerRecovery'],publisherCompatibility=p,maxCmpTimeout=config['core'].get('maxCmpTimeout'),globalRefresh=config['core'].get('globalRefresh'),adUnitRules=config['core'].get('adUnitRules'),lazyRules=config.get('lazyRules'),sticky=config['options'].get('sticky'))
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('zip',type=Path);p.add_argument('--out',type=Path,required=True);p.add_argument('--browser',choices=['all','chromium','firefox','webkit'],default='all');p.add_argument('--expected-sha');p.add_argument('--expected-runtime-sha',default=EXPECTED_PIN);p.add_argument('--verify-only',action='store_true');p.add_argument('--stored-index',type=Path);p.add_argument('--source-evidence',type=Path);p.add_argument('--compare-receipt',type=Path);p.add_argument('--origin-kind',choices=['hosted-test','local-test','main-complete'],default='hosted-test');a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
 zip_before=a.zip.read_bytes();digest=sha(zip_before);require(not a.expected_sha or digest==a.expected_sha,'OriginalZIP SHA differs from supplied download digest.')
 target=a.out/'original'/'biz';target.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(a.zip)as archive:
  require(archive.testzip()is None,'ZIP CRC verification failed.');entries=[i for i in archive.infolist()if not i.is_dir()];names=[i.filename for i in entries];require(len(names)==len(set(names)),'Duplicate archive member.')
  for i in entries:
   path=PurePosixPath(i.filename);require(not path.is_absolute()and'..'not in path.parts and not stat.S_ISLNK(i.external_attr>>16),'Unsafe ZIP member: '+i.filename)
  require('manifest.json'in names,'Original Tessera manifest must be at archive root.');manifest=json.loads(archive.read('manifest.json'));require(set(names)==set(manifest['files'])|{'manifest.json'},'Archive contains unrecorded or missing files.')
  for name,entry in manifest['files'].items():
   data=archive.read(name);require(sha(data)==entry['sha256'],'Manifest hash differs: '+name)
   for field in ['byteSize','size']:
    if field in entry:require(len(data)==entry[field],'Manifest byte length differs: '+name)
  require(manifest.get('completeRelease')in(True,False),'Saved archive boundary missing.')
  if manifest.get('completeRelease')is False:require(a.stored_index is not None,'TEST candidate archive requires original authenticated saved /index JSON; never retag it as a MAINcomplete release.')
  for i in entries:
   dest=target/i.filename;dest.parent.mkdir(parents=True,exist_ok=True);data=archive.read(i.filename)
   if dest.exists():require(dest.read_bytes()==data,'Existing extraction differs; choose a fresh --out directory.')
   else:dest.write_bytes(data)
 pin=manifest['runtime'];config=json.loads((target/'config.json').read_bytes());require(pin==config['runtime'],'Config/manifest runtime pins differ.');require(pin['runtimeId']=='ad-runtime-3.39.0'and pin['runtimeVersion']=='3.39.0','OriginalZIP does not select339.');require(pin['runtimeSha256']==a.expected_runtime_sha,'OriginalZIP sourcepin differs.');require({'gpt-only','publisher-compatibility','consent-lifecycle','container-recovery','fixed-parent-recovery','per-unit-centering','article-tags-values'}<=set(pin['capabilities']),'Unified339capabilities missing.')
 descriptor=None
 if manifest.get('completeRelease')is False:
  index=json.loads(a.stored_index.read_bytes());descriptor=index.get('descriptor');draft=index.get('draft');require(isinstance(descriptor,dict)and isinstance(draft,dict),'Supply the actual saved TEST index with descriptor+draft, not a generation review.')
  require(descriptor['kind']=='builtin-stored-draft'and descriptor['completeRelease']is False and descriptor['runtime']==pin,'Invalid isolated TEST stored-draft descriptor.')
  require(descriptor['siteId']==manifest['siteId']==config['siteId']and descriptor['configHash']==manifest['configHash'],'Stored TEST site/config identity differs.')
  inventory=[dict(name=n,byteSize=(target/n).stat().st_size,sha256=sha((target/n).read_bytes()))for n in sorted(names)]
  require(descriptor['files']==inventory,'Saved TEST exact file inventory differs from ZIP.')
  aggregate=sha(json.dumps(dict(siteId=descriptor['siteId'],inventory=inventory),ensure_ascii=False,separators=(',',':')).encode())
  require(descriptor['packageSha256']==aggregate and descriptor['releaseId']==descriptor['version']=='builtin-draft-'+aggregate and descriptor['byteSize']==sum(f['byteSize']for f in inventory),'TEST aggregate/release identity differs.')
  require(draft['id']==descriptor['releaseId']and draft['siteId']==descriptor['siteId']and draft['storageState']=='stored'and draft['status']=='draft'and draft['completeRelease']is False and draft['publishable']is False and draft['packageSha256']==aggregate and draft['runtime']==pin,'Actual saved TEST state differs.')
  require(manifest['kind']=='builtin-runtime-candidate'and descriptor['prebidBuild']is None and manifest['prebidBuild']is None,'Invalid nonpublishable TEST/GAM boundary.')
 else:require(manifest.get('kind')=='builtin-runtime-release','MAINcomplete release kind differs.')
 source_record=None
 if a.source_evidence:
  evidence=json.loads(a.source_evidence.read_bytes())
  if isinstance(evidence,dict)and 'selected'in evidence:
   selected=evidence['selected'];selected=selected.get('runtime',selected)if isinstance(selected,dict)else None
   require(selected==pin,'Authenticated source/runtime-selection pin differs from original ZIP.')
   require(evidence.get('site',{}).get('id')==config['siteId'],'Source/runtime-selection site differs from original ZIP.')
   available=any(r.get('pin')==pin for r in evidence.get('runtimes',[]));require(available,'Selected source pin is not offered by actual TEST catalog.')
   history=[r for r in evidence.get('releaseHistory',[])if r.get('id')==pin['runtimeId']and r.get('version')==pin['runtimeVersion']and r.get('codeSha256')==pin['runtimeSha256']]
   require(len(history)==1 and history[0].get('available')is True,'Exact source release-history evidence missing.')
   source_record=dict(kind='authenticated runtime-selection JSON supplied by operator',selectedPinVerified=True,releaseHistory=history[0],site=evidence.get('site'))
  else:source_record=dict(kind='external supporting evidence; file hash bound, no runtime-selection schema asserted',selectedPinVerified=False)
 if a.origin_kind=='hosted-test':require(source_record and source_record['selectedPinVerified'],'Hosted TEST qualification requires actual /test-api/runtime-selection JSON as --source-evidence.')
 ref=json.loads((ROOT/'tests/support/runtime339-reference/biz/inventory.json').read_text());actual=audit(config,ref)
 files={n:sha((target/n).read_bytes())for n in names};report=dict(scope=__doc__,origin=a.origin_kind,archiveBoundary='isolated authenticated TEST stored candidate'if descriptor else'MAIN complete publisher release',authenticationEvidence='Operator-supplied authenticated saved index and source evidence; the CLI verifies file identities, not browser sign-in'if descriptor else'Original complete archive',originalZip=str(a.zip.resolve()),zipSha256=digest,zipBytes=len(zip_before),runtime=pin,releaseId=descriptor['releaseId']if descriptor else manifest.get('releaseId'),storedIndexSha256=sha(a.stored_index.read_bytes())if a.stored_index else None,sourceEvidenceSha256=sha(a.source_evidence.read_bytes())if a.source_evidence else None,storedDescriptor=descriptor,sourceEvidence=source_record,manifestSha256=files['manifest.json'],files=files,actualConfiguration=actual,referenceCmpTimeout=8000,cmpTimeoutDiffers=actual['maxCmpTimeout']!=8000,runs=[])
 if a.compare_receipt:
  previous=json.loads(a.compare_receipt.read_bytes());keys=['layoutPolicies','containerRecovery','publisherCompatibility']
  current=dict(layoutPolicies=config['layoutPolicies'],containerRecovery=config['containerRecovery'],publisherCompatibility=config['publisherCompatibility']);prior=previous['actualConfiguration']
  require(all(current[k]==prior[k]for k in keys),'Regeneration changed saved centering/measurement/tag controls.')
  report['regenerationControlsRetained']=True;report['comparedReceiptSha256']=sha(a.compare_receipt.read_bytes())
 (a.out/'hosted-receipt.json').write_text(json.dumps(report,indent=2)+'\n')
 if not a.verify_only:
  for engine in (['chromium','firefox','webkit']if a.browser=='all'else[a.browser]):
   out=a.out/engine;out.mkdir(parents=True,exist_ok=True);timeout=max(31000,int(actual['maxCmpTimeout'] or 0)+1000);binding=config['publisherBindings']['P1'];py=sys.executable
   jobs=[('reference',[py,'-B',str(ROOT/'scripts/verify-runtime339-acceptance.py'),str(a.out/'original'),'--out',str(out/'reference'),'--browser',engine,'--publisher','biz']),('native-tags-cmp',[py,'-B',str(ROOT/'scripts/verify-runtime339-wire.py'),str(target),'--browser',engine,'--dom',binding['domId'],'--container-class','wrapperAd','--gam-path',binding['gamPath'],'--cmp-wait-ms',str(timeout),'--json',str(out/'native-tags-cmp.json')]),('native-branding',[py,'-B',str(ROOT/'scripts/verify-runtime339-hosted-native.py'),str(target),'--browser',engine,'--json',str(out/'native-branding.json')])]
   for name,args in jobs:
    with(out/(name+'.log')).open('w')as stream:run=subprocess.run(args,stdout=stream,stderr=subprocess.STDOUT)
    report['runs'].append(dict(browser=engine,suite=name,command=args,exitCode=run.returncode,passed=run.returncode==0));(a.out/'hosted-receipt.json').write_text(json.dumps(report,indent=2)+'\n');print(engine,name,'PASS'if run.returncode==0 else'FAIL',flush=True)
 require(a.zip.read_bytes()==zip_before,'Original downloaded archive was changed.');require(files=={n:sha((target/n).read_bytes())for n in names},'Extracted original package bytes were changed.')
 report.update(originalZipUnchanged=True,extractedBytesUnchanged=True,verifyOnly=a.verify_only,passed=a.verify_only or all(r['passed']for r in report['runs']));(a.out/'hosted-receipt.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({k:report[k]for k in ['zipSha256','releaseId','verifyOnly','passed']}));return not report['passed']
if __name__=='__main__':raise SystemExit(main())
