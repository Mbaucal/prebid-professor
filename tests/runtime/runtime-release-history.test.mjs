import test from 'node:test';
import assert from 'node:assert/strict';
import { runtimeReleaseHistory, assertRuntimeReleaseSource } from '../../worker/runtime/runtime-release-history.mjs';
import { checkRuntimeReleaseHistory, verifyRuntimeReleaseProvenance } from '../../scripts/check-runtime-release-history.mjs';
import { createHash } from 'node:crypto';
const history=()=>structuredClone(runtimeReleaseHistory);
const next=()=>({...history()[0],sourceManifest:'scripts/prepare-builtin-runtime.mjs',id:'tessera-reference391-preview-3',version:'3.9.1-tessera.preview.3',codeSha256:'a'.repeat(64),title:'A documented upgrade'});
test('the eight pre-3.16 source records retain every pin, source commit and release note',()=>{
 const known=new Set(['tessera-revenue-preview-3','tessera-revenue-preview-2','tessera-revenue-preview-1','tessera-readiness-v1','tessera-reporting-v1','tessera-positions-preview-1','tessera-reference391-preview-2']);
 const retained=history().filter(item=>known.has(item.id));assert.equal(retained.length,8);
 assert.equal(createHash('sha256').update(JSON.stringify(retained)).digest('hex'),'9a4342a6edd49fd3de3514a924f82fc47385e9611a943e9d435b9ade68527a1e');
});
test('historical register can be initialized and retained unchanged',()=>{
  assert.doesNotThrow(()=>checkRuntimeReleaseHistory(history().slice(-2),null));
  assert.doesNotThrow(()=>checkRuntimeReleaseHistory(history(),history()));
});
test('a new version can be prepended without rewriting history',()=>assert.doesNotThrow(()=>checkRuntimeReleaseHistory([next(),...history()],history())));
test('removing, editing or reordering an old release fails the build check',()=>{
  for(const records of [history().slice(0,1),history().reverse(),history().map((r,i)=>i?{...r,title:'Rewritten history'}:r)]){
    assert.throws(()=>checkRuntimeReleaseHistory(records,history()));
  }
});
test('new code cannot reuse an existing version number',()=>{
  assert.throws(()=>checkRuntimeReleaseHistory([{...next(),version:history()[0].version},...history()],history()));
  const previous=[next(),...history()];
  assert.throws(()=>checkRuntimeReleaseHistory([{...next(),codeSha256:'b'.repeat(64)},...previous],previous));
});
test('new releases require notes, exact identity and newest-first order',()=>{
  for(const invalid of [{changes:[]},{version:'latest'},{sourceCommit:'unknown'},{codeSha256:'unknown'},{title:''}]){
    assert.throws(()=>checkRuntimeReleaseHistory([{...next(),...invalid},...history()],history()));
  }
  assert.throws(()=>checkRuntimeReleaseHistory([...history(),next()],history()));
  assert.throws(()=>checkRuntimeReleaseHistory([next(),next(),...history()],history()));
});
test('an undocumented source change blocks runtime preparation',()=>{
  assert.doesNotThrow(()=>assertRuntimeReleaseSource(history()[0].codeSha256));
  assert.throws(()=>assertRuntimeReleaseSource('f'.repeat(64)),/Register a new exact runtime version/);
});
test('recorded commit must exist and reproduce its declared source checksum',()=>{
  const moduleHash='d'.repeat(64),source='export const value=42;',hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const components=[{path:'reference391.mjs',sha256:moduleHash},{path:'worker/engine.mjs',sha256:hash(source)}];
  const release={...next(),codeSha256:hash(JSON.stringify(components))};
  const readSource=(commit,path)=>{
    assert.equal(commit,release.sourceCommit);
    if(path==='scripts/prepare-builtin-runtime.mjs')return `export const MODULE_SHA256='${moduleHash}';function prepare(){const sourceFiles=['worker/engine.mjs'];}`;
    assert.equal(path,'worker/engine.mjs');return source;
  };
  assert.doesNotThrow(()=>verifyRuntimeReleaseProvenance([release],readSource));
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,codeSha256:'e'.repeat(64)}],readSource),/does not match runtime/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],()=>{throw Error('Unknown source commit');}),/Unknown source commit/);
});

test('publisher patch provenance has its own exact closure bound without expanding the frozen profile',()=>{
  const moduleHash='d'.repeat(64),source='export const value=42;',hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  for(const [version,count,allowed] of [['3.37.0',263,true],['3.37.0',264,false],['3.37.1',269,true],['3.37.1',270,false],['3.37.2',275,true],['3.37.2',276,false],['3.37.3',282,true],['3.37.3',283,false],['3.37.4',291,true],['3.37.4',292,false],['3.37.5',282,false]]){
    const sourceManifest=version==='3.37.0'?'scripts/prepare-runtime337.mjs':version==='3.37.1'?'scripts/prepare-runtime3371.mjs':version==='3.37.2'?'scripts/prepare-runtime3372.mjs':version==='3.37.4'?'scripts/prepare-runtime3374.mjs':'scripts/prepare-runtime3373.mjs';
    const paths=Array.from({length:count},(_,index)=>`worker/source-${index}.mjs`);
    const components=[{path:'reference391.mjs',sha256:moduleHash},...paths.map(path=>({path,sha256:hash(source)}))]
      .sort((a,b)=>a.path.localeCompare(b.path,'en'));
    const release={...next(),id:`ad-runtime-${version}`,version,sourceManifest,codeSha256:hash(JSON.stringify(components))};
    const readSource=(_commit,path)=>path===sourceManifest
      ?`export const MODULE_SHA256='${moduleHash}';export const sourceFiles=${JSON.stringify(paths)};`:source;
    if(allowed)assert.doesNotThrow(()=>verifyRuntimeReleaseProvenance([release],readSource),version);
    else assert.throws(()=>verifyRuntimeReleaseProvenance([release],readSource),/bounded and unique/,version);
  }
});

test('CMP lifecycle provenance keeps literal recorded sources and bounds only the three exact profiles',()=>{
  const sourceManifest='scripts/prepare-runtime338.mjs',moduleHash='d'.repeat(64),source='export const value=42;';
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const paths=Array.from({length:405},(_,i)=>`worker/source-${i}.mjs`);
  const components=[{path:'reference391.mjs',sha256:moduleHash},...paths.map(path=>({path,sha256:hash(source)}))]
    .sort((a,b)=>a.path.localeCompare(b.path,'en'));
  const codeSha256=hash(JSON.stringify(components));
  const literal=(files=paths,module=`'${moduleHash}'`)=>`export const MODULE_SHA256=${module};export const sourceFiles=${JSON.stringify(files)};`;
  const readManifest=text=>(_commit,path)=>path===sourceManifest?text:source;
  for(const version of ['3.38.0','3.38.1','3.38.2']){
    const release={...next(),id:`ad-runtime-${version}`,version,sourceManifest,codeSha256};
    assert.doesNotThrow(()=>verifyRuntimeReleaseProvenance([release],readManifest(literal())),version);
    assert.throws(()=>verifyRuntimeReleaseProvenance([release],readManifest(literal([...paths,'worker/extra.mjs']))),/bounded and unique/);
    assert.throws(()=>verifyRuntimeReleaseProvenance([release],readManifest(literal([...paths.slice(1),paths[1]]))),/bounded and unique/);
    assert.throws(()=>verifyRuntimeReleaseProvenance([release],readManifest(literal(['../outside.mjs']))),/repository files/);
    assert.throws(()=>verifyRuntimeReleaseProvenance([release],readManifest(literal(paths,"'unknown'"))),/reference module checksum/);
    assert.throws(()=>verifyRuntimeReleaseProvenance([release],readManifest(`export const sourceFiles=${JSON.stringify(paths)};`)),/reference module checksum/);
    assert.throws(()=>verifyRuntimeReleaseProvenance([release],readManifest(`export const MODULE_SHA256='${moduleHash}';export const sourceFiles=(()=>{throw Error('must never execute');})();`)),/literal file list/);
    assert.throws(()=>verifyRuntimeReleaseProvenance([release],(_commit,path)=>path===sourceManifest?literal():source+' changed'),/does not match runtime/);
    assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,sourceManifest:'scripts/prepare-runtime3374.mjs'}],()=>literal()),/explicit standalone source manifest/);
  }
  for(const [id,version] of [['ad-runtime-3.38.3','3.38.3'],['other-3.38.1','3.38.1'],['ad-runtime-3.38.1','3.38.0']]){
    assert.throws(()=>verifyRuntimeReleaseProvenance([{...next(),id,version,sourceManifest,codeSha256}],readManifest(literal())),/bounded and unique/);
  }
});

test('combined Preview provenance has a distinct bounded literal closure without loosening CMP history',()=>{
  const sourceManifest='scripts/prepare-runtime339.mjs',moduleHash='d'.repeat(64),source='export const value=42;';
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const paths=Array.from({length:416},(_,index)=>`worker/source-${index}.mjs`);
  const components=[{path:'reference391.mjs',sha256:moduleHash},...paths.map(path=>({path,sha256:hash(source)}))].sort((a,b)=>a.path.localeCompare(b.path,'en'));
  const release={...next(),id:'ad-runtime-3.39.0',version:'3.39.0',sourceManifest,codeSha256:hash(JSON.stringify(components))};
  const manifest=files=>`export const MODULE_SHA256='${moduleHash}';export const sourceFiles=${JSON.stringify(files)};`;
  const read=text=>(_commit,path)=>path===sourceManifest?text:source;
  assert.doesNotThrow(()=>verifyRuntimeReleaseProvenance([release],read(manifest(paths))));
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],read(manifest([...paths,'worker/extra.mjs']))),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,id:'other-3.39.0'}],read(manifest(paths))),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,id:'ad-runtime-3.39.1',version:'3.39.1'}],read(manifest(paths))),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,sourceManifest:'scripts/prepare-runtime338.mjs'}],()=>manifest(paths)),/explicit standalone source manifest/);
});


test('universal HTML provenance owns a literal bounded closure without expanding earlier profiles',()=>{
  const sourceManifest='scripts/prepare-runtime341.mjs',moduleHash='d'.repeat(64),source='export const value=42;';
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const paths=Array.from({length:454},(_,index)=>'worker/html341-'+index+'.mjs');
  const components=[{path:'reference391.mjs',sha256:moduleHash},...paths.map(path=>({path,sha256:hash(source)}))].sort((a,b)=>a.path.localeCompare(b.path,'en'));
  const release={...next(),id:'ad-runtime-3.41.0',version:'3.41.0',sourceManifest,codeSha256:hash(JSON.stringify(components))};
  const manifest=files=>`export const MODULE_SHA256='${moduleHash}';export const sourceFiles=${JSON.stringify(files)};`;
  const read=text=>(_commit,path)=>path.startsWith('scripts/')?text:source;
  assert.doesNotThrow(()=>verifyRuntimeReleaseProvenance([release],read(manifest(paths))));
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],read(manifest([...paths,'worker/extra.mjs']))),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],read(`export const MODULE_SHA256='${moduleHash}';export const sourceFiles=[...new Set(${JSON.stringify(paths)})];`)),/repository files/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,id:'other-3.41.0'}],read(manifest(paths))),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,version:'3.41.1'}],read(manifest(paths))),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,sourceManifest:'scripts/prepare-runtime3401.mjs'}],read(manifest(paths))),/own exact source manifest/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,id:'ad-runtime-3.40.1',version:'3.40.1',sourceManifest:'scripts/prepare-runtime3401.mjs'}],read(manifest(paths))),/bounded and unique/);
});

test('the exact pre-audit TEST 3.22.0 record may be imported only at its historical position',()=>{
  const current=history(), imported=current.find(r=>r.version==='3.22.0'), previous=current.filter(r=>r!==imported);
  assert.doesNotThrow(()=>checkRuntimeReleaseHistory(current,previous));
  assert.throws(()=>checkRuntimeReleaseHistory([imported,...previous],previous),/pre-audit position/);
  assert.throws(()=>checkRuntimeReleaseHistory(current.map(r=>r===imported?{...r,title:r.title+' changed'}:r),previous),/must remain exact/);
  const newer={...imported,id:'tessera-3.22.9',version:'3.22.9'};
  assert.throws(()=>checkRuntimeReleaseHistory([...previous,newer],previous),/New releases go before/);
});

test('Sticky lifecycle has a separate manifest and leaves the previous revenue source bound intact',()=>{
  const sourceManifest='scripts/prepare-runtime3401.mjs',moduleHash='d'.repeat(64),source='export const value=42;';
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const paths=Array.from({length:430},(_,index)=>'worker/lifecycle-'+index+'.mjs');
  const components=[{path:'reference391.mjs',sha256:moduleHash},...paths.map(path=>({path,sha256:hash(source)}))].sort((a,b)=>a.path.localeCompare(b.path,'en'));
  const release={...next(),id:'ad-runtime-3.40.1',version:'3.40.1',sourceManifest,codeSha256:hash(JSON.stringify(components))};
  const read=files=>(_commit,path)=>path.startsWith('scripts/')?"export const MODULE_SHA256='"+moduleHash+"';export const sourceFiles="+JSON.stringify(files)+";":source;
  assert.doesNotThrow(()=>verifyRuntimeReleaseProvenance([release],read(paths)));
  assert.throws(()=>verifyRuntimeReleaseProvenance([release],read([...paths,'worker/extra.mjs'])),/bounded and unique/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...release,id:'other-3.40.1'}],read(paths)),/bounded and unique/);
  const inherited={...release,sourceManifest:'scripts/prepare-runtime340.mjs'};
  assert.throws(()=>verifyRuntimeReleaseProvenance([inherited],read(paths)),/own source manifest/);
  assert.throws(()=>verifyRuntimeReleaseProvenance([{...inherited,id:'ad-runtime-3.40.0',version:'3.40.0'}],read(paths)),/bounded and unique/);
});
