import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {OBSERVER435_UPSTREAM,OBSERVER435_BEFORE,OBSERVER435_REPORTING_SOURCE,observer435Sha as sha,observer435Modules,normalizeObserver435Banner} from '../../scripts/observer435-patch.mjs';
import {observer435BuildPin,observer435SiteModules,observer435SitePatchedSource,applyObserver435SitePatch,normalizeObserver435SiteBanner} from '../../scripts/observer435-site-pins.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const fixture=JSON.parse(await readFile(new URL('./fixtures/observer435-11.11.0.json',import.meta.url),'utf8'));
const profile={version:'11.11.0',modules:['consentManagementTcf','tcfControl','connectadBidAdapter','ixBidAdapter','schain','userId','id5IdSystem']};

test('same-version pins retain reviewed11.34 and bind11.11 to exact original source bytes',()=>{
  assert.deepEqual(observer435BuildPin('11.34.0'),{...OBSERVER435_UPSTREAM,before:OBSERVER435_BEFORE});
  const pin=observer435BuildPin('11.11.0');
  assert.equal(pin.commit,fixture.sourceCommit);
  assert.equal(pin.lockSha256,'8207a5e5551ec1d02125276b412e1cb18db5ff305c2babbb8c68fc361b109b7b');
  assert.deepEqual(Object.keys(pin.before).sort(),Object.keys(fixture.files).sort());
  for(const [name,source]of Object.entries(fixture.files))assert.equal(sha(source),pin.before[name]);
  assert.throws(()=>observer435BuildPin('11.12.0'),/Explicit observer build version/);
});

test('explicit site profiles keep every module and never relax the old11.34-only API',()=>{
  assert.deepEqual(observer435SiteModules(profile,'11.11.0'),[...profile.modules].sort());
  assert.equal(profile.version,'11.11.0');
  assert.throws(()=>observer435Modules(profile,true),/No implicit version upgrade/);
  assert.throws(()=>observer435SiteModules(profile,'11.34.0'),/No implicit upgrade/);
  for(const modules of [[],['consentManagementTcf'],['consentManagementTcf','tcfControl','contextualAuditRtdProvider'],['consentManagementTcf','tcfControl','../module']]){
    assert.throws(()=>observer435SiteModules({...profile,modules},'11.11.0'));
  }
});

test('11.11 patch keeps each renderer intact except passing its actual render document',()=>{
  assert.equal(observer435SitePatchedSource('creative/reporting.js',fixture.files['creative/reporting.js'],'11.11.0'),OBSERVER435_REPORTING_SOURCE);
  for(const name of ['creative/renderers/display/renderer.js','creative/renderers/native/renderer.js']){
    const original=fixture.files[name],patched=observer435SitePatchedSource(name,original,'11.11.0');
    assert.equal(patched.replace("  }, ['intervention'], win.document);","  }, ['intervention']);"),original);
    assert.throws(()=>observer435SitePatchedSource(name,original+'\n','11.11.0'),/Unexpected 11.11.0 upstream source/);
    assert.throws(()=>observer435SitePatchedSource(name,original,'11.34.0'),/Unexpected 11.34.0 upstream source/);
  }
  assert.throws(()=>observer435SitePatchedSource('../unknown.js','', '11.11.0'),/Unreviewed observer source path/);
});

async function sourceTree(){
  const directory=await mkdtemp(join(tmpdir(),'observer435-source-'));
  for(const [name,source]of Object.entries(fixture.files)){
    await mkdir(resolve(directory,name,'..'),{recursive:true});
    await writeFile(resolve(directory,name),source);
  }
  return directory;
}

test('patch preflight refuses an unknown renderer without writing any earlier source',async()=>{
  const directory=await sourceTree();
  try{
    const damaged='creative/renderers/native/renderer.js';
    await writeFile(resolve(directory,damaged),fixture.files[damaged]+'\n// unreviewed');
    await assert.rejects(applyObserver435SitePatch(directory,'11.11.0'),/Unexpected 11.11.0 upstream source/);
    for(const [name,source]of Object.entries(fixture.files)){
      assert.equal(await readFile(resolve(directory,name),'utf8'),source+(name===damaged?'\n// unreviewed':''));
    }
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('exact11.11 source accepts the reviewed cleanup and rejects a second patch',async()=>{
  const directory=await sourceTree();
  try{
    const receipt=await applyObserver435SitePatch(directory,'11.11.0');
    for(const row of receipt){
      const actual=await readFile(resolve(directory,row.name),'utf8');
      assert.equal(sha(actual),row.afterSha256);
      assert.equal(row.beforeSha256,observer435BuildPin('11.11.0').before[row.name]);
      assert.equal(actual,observer435SitePatchedSource(row.name,fixture.files[row.name],'11.11.0'));
    }
    await assert.rejects(applyObserver435SitePatch(directory,'11.11.0'),/Unexpected 11.11.0 upstream source/);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('versioned banner normalization cannot relabel a native version or change executable bytes',async()=>{
  const bytes=Buffer.from('/* prebid.js v11.11.0\nUpdated: 2026-12-10\nModules: schain */\nwindow.pbjs={version:"v11.11.0"};');
  const normalized=normalizeObserver435SiteBanner(bytes,'2026-11-28','11.11.0');
  assert.equal(normalized.upstreamBannerDate,'2026-12-10');
  assert.equal(normalized.executableBodySha256,sha(bytes.toString().slice(bytes.toString().indexOf('*/')+2)));
  assert.deepEqual(normalizeObserver435SiteBanner(normalized.bytes,'2026-12-10','11.11.0').bytes,bytes);
  assert.throws(()=>normalizeObserver435SiteBanner(bytes,'2026-11-28','11.34.0'),/selected version/);
  assert.throws(()=>normalizeObserver435Banner(bytes,'2026-11-28'),/Unexpected upstream build banner/);
  const old=await readFile(new URL('../../vendor/prebid/observer-lifecycle-11.34.0-tessera-1/prebid.js',import.meta.url));
  assert.deepEqual(normalizeObserver435SiteBanner(old,'2026-11-28','11.34.0'),normalizeObserver435Banner(old,'2026-11-28'));
});

test('CLI refuses wrong or implicit version/profile combinations before creating build output',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'observer435-args-'));
  try{
    const config=join(directory,'profile.json');await writeFile(config,JSON.stringify(profile));
    for(const [args,error]of [
      [['--modules',config],/No implicit version upgrade/],
      [['--version','11.34.0','--modules',config],/No implicit upgrade/],
      [['--version','11.11.0'],/same-version --modules profile/],
      [['--version','11.99.0','--modules',config],/Explicit observer build version/],
    ]){
      const output=join(directory,'not-created');
      const result=spawnSync(process.execPath,['scripts/build-prebid-observer435.mjs',...args,'--out',output],{cwd:root,encoding:'utf8'});
      assert.notEqual(result.status,0);assert.match(result.stderr,error);
      await assert.rejects(readFile(join(output,'comparison.json')),error=>error.code==='ENOENT');
      await assert.rejects(readFile(join(output,'upstream-11.11.0','.git','HEAD')),error=>error.code==='ENOENT');
    }
  }finally{await rm(directory,{recursive:true,force:true});}
});
