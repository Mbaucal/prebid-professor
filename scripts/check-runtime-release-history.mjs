/** Release records are append-only; a new engine build needs a new version. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { parse } from 'acorn';
import { checkRuntimeReleaseHistory } from './runtime-release-history-contract.mjs';
const path='worker/runtime/runtime-releases.json';
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
// Git objects are immutable. Reuse each exact tree/blob across overlapping
// recorded closures while retaining commit-type and per-component hash checks.
const sourceTrees=new Map(),sourceBlobs=new Map();
const readGitSource=(commit,path)=>{
  if(!sourceTrees.has(commit)){
    assert.equal(execFileSync('git',['cat-file','-t',commit],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim(),'commit','Source reference must be a commit');
    const entries=execFileSync('git',['ls-tree','--full-tree','-r','-z',commit],{encoding:'utf8',maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']});
    const files=new Map();
    for(const entry of entries.split('\0')){
      const match=/^[0-7]{6} blob ([a-f0-9]{40})\t([\s\S]+)$/.exec(entry);
      if(match)files.set(match[2],match[1]);
    }
    sourceTrees.set(commit,files);
  }
  const blob=sourceTrees.get(commit).get(path);
  assert(blob,'Recorded source path must be a file in its exact commit');
  if(!sourceBlobs.has(blob))sourceBlobs.set(blob,execFileSync('git',['cat-file','blob',blob],{maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']}));
  return sourceBlobs.get(blob);
};

/** Read declarations as data, never execute code from a recorded source commit. */
export function verifyRuntimeReleaseProvenance(releases,readSource=readGitSource){
  for(const release of releases){
    assert(/^[a-f0-9]{40}$/.test(release.sourceCommit),'Exact source commit required');
    const declarations=[];
    function visit(node){
      if(!node||typeof node!=='object')return;
      if(node.type==='VariableDeclarator'&&['sourceFiles','MODULE_SHA256'].includes(node.id?.name))declarations.push(node);
      for(const value of Object.values(node))if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')visit(value);
    }
    const manifest=release.sourceManifest??'scripts/prepare-builtin-runtime.mjs';
    assert(['scripts/prepare-builtin-runtime.mjs','scripts/prepare-next-runtime.mjs','scripts/prepare-creative-runtime.mjs','scripts/prepare-demand-runtime.mjs','scripts/prepare-reporting-runtime.mjs','scripts/prepare-readiness-runtime.mjs','scripts/prepare-revenue-runtime.mjs','scripts/prepare-revenue-v2-runtime.mjs','scripts/prepare-revenue-v3-runtime.mjs','scripts/prepare-runtime316.mjs','scripts/prepare-runtime3161.mjs','scripts/prepare-runtime3162.mjs','scripts/prepare-runtime317.mjs','scripts/prepare-runtime318.mjs','scripts/prepare-runtime319.mjs','scripts/prepare-runtime3191.mjs','scripts/prepare-runtime320.mjs','scripts/prepare-runtime3201.mjs','scripts/prepare-runtime321.mjs','scripts/prepare-runtime3211.mjs','scripts/prepare-runtime3212.mjs','scripts/prepare-runtime322.mjs','scripts/prepare-runtime3221.mjs','scripts/prepare-runtime3222.mjs','scripts/prepare-runtime323.mjs','scripts/prepare-runtime324.mjs','scripts/prepare-runtime325.mjs','scripts/prepare-runtime3251.mjs','scripts/prepare-runtime326.mjs','scripts/prepare-runtime327.mjs','scripts/prepare-runtime328.mjs','scripts/prepare-runtime329.mjs','scripts/prepare-runtime330.mjs','scripts/prepare-runtime3301.mjs','scripts/prepare-runtime3302.mjs','scripts/prepare-runtime3303.mjs','scripts/prepare-runtime3304.mjs','scripts/prepare-runtime331.mjs','scripts/prepare-runtime332.mjs','scripts/prepare-runtime333.mjs','scripts/prepare-runtime334.mjs','scripts/prepare-runtime3341.mjs','scripts/prepare-runtime335.mjs','scripts/prepare-runtime3351.mjs','scripts/prepare-runtime3352.mjs','scripts/prepare-runtime3353.mjs','scripts/prepare-runtime3354.mjs','scripts/prepare-runtime337.mjs','scripts/prepare-runtime3371.mjs','scripts/prepare-runtime3372.mjs','scripts/prepare-runtime3373.mjs','scripts/prepare-runtime3374.mjs','scripts/prepare-runtime338.mjs','scripts/prepare-runtime339.mjs','scripts/prepare-runtime340.mjs','scripts/prepare-runtime3401.mjs','scripts/prepare-runtime341.mjs','scripts/prepare-runtime3411.mjs','scripts/prepare-runtime3412.mjs','scripts/prepare-runtime3413.mjs','scripts/prepare-runtime3414.mjs','scripts/prepare-runtime3414-preview2.mjs'].includes(manifest),'Known source manifest required');
    visit(parse(readSource(release.sourceCommit,manifest).toString('utf8'),{ecmaVersion:'latest',sourceType:'module'}));
    const files=declarations.filter(d=>d.id.name==='sourceFiles'),module=declarations.filter(d=>d.id.name==='MODULE_SHA256');
    assert(files.length===1&&files[0].init?.type==='ArrayExpression','Recorded source closure must declare one literal file list');
    const managed=release.id==='ad-runtime-3.34.0'&&release.version==='3.34.0'||release.id==='ad-runtime-3.34.1'&&release.version==='3.34.1';
    if(managed){
      assert.equal(manifest,release.version==='3.34.1'?'scripts/prepare-runtime3341.mjs':'scripts/prepare-runtime334.mjs','Managed display requires its explicit standalone source manifest');
      assert.equal(module.length,0,'Managed display must not claim an unused reference module');
    }else assert(module.length===1&&module[0].init?.type==='Literal'&&/^[a-f0-9]{64}$/.test(module[0].init.value),'Recorded reference module checksum required');
    const paths=files[0].init.elements.map(item=>{
      assert(item?.type==='Literal'&&typeof item.value==='string'&&/^[a-zA-Z0-9._/-]+$/.test(item.value)&&!item.value.startsWith('/')&&!item.value.split('/').includes('..'),'Recorded source paths must be repository files');
      return item.value;
    });
    // The combined engine retains both historical closures (168 files). Keep
    // the existing bound for every earlier identity rather than loosening it.
    const cmp=['3.38.0','3.38.1','3.38.2'].includes(release.version)&&release.id==='ad-runtime-'+release.version;
    if(cmp)assert.equal(manifest,'scripts/prepare-runtime338.mjs','CMP lifecycle requires its explicit standalone source manifest');
    const unified=release.id==='ad-runtime-3.39.0'&&release.version==='3.39.0';
    if(unified)assert.equal(manifest,'scripts/prepare-runtime339.mjs','Combined Preview requires its explicit standalone source manifest');
    if(release.id==='tessera-3.24.0'&&release.version==='3.24.0')assert.equal(manifest,'scripts/prepare-runtime324.mjs','Combined 3.24 requires its exact source manifest');
    const optimization=release.id==='ad-runtime-3.40.0'&&release.version==='3.40.0';
    if(optimization)assert.equal(manifest,'scripts/prepare-runtime340.mjs','Revenue Preview requires an exact source manifest');
    const stickyLifecycle=release.id==='ad-runtime-3.40.1'&&release.version==='3.40.1';
    if(stickyLifecycle)assert.equal(manifest,'scripts/prepare-runtime3401.mjs','Sticky lifecycle requires its own source manifest');
    const repairedHtml=release.id==='ad-runtime-3.41.1'&&release.version==='3.41.1';
    if(repairedHtml)assert.equal(manifest,'scripts/prepare-runtime3411.mjs','Repaired HTML requires its own exact source manifest');
    const universalHtml=release.id==='ad-runtime-3.41.0'&&release.version==='3.41.0';
    if(universalHtml)assert.equal(manifest,'scripts/prepare-runtime341.mjs','Universal HTML requires its own source manifest');
    const latestHtml=release.id==='ad-runtime-3.41.2'&&release.version==='3.41.2';
    if(latestHtml)assert.equal(manifest,'scripts/prepare-runtime3412.mjs','HTML 3.41.2 requires its own exact source manifest');
    const deferredHtml=release.id==='ad-runtime-3.41.4-preview.2'&&release.version==='3.41.4-preview.2';
    if(deferredHtml)assert.equal(manifest,'scripts/prepare-runtime3414-preview2.mjs','HTML 3.41.4 Preview2 requires its own exact source manifest');
    const lateCmpHtml=release.id==='ad-runtime-3.41.4'&&release.version==='3.41.4';
    if(lateCmpHtml)assert.equal(manifest,'scripts/prepare-runtime3414.mjs','HTML 3.41.4 requires its own exact source manifest');
    const gamRecoveryHtml=release.id==='ad-runtime-3.41.3'&&release.version==='3.41.3';
    if(gamRecoveryHtml)assert.equal(manifest,'scripts/prepare-runtime3413.mjs','HTML 3.41.3 requires its own exact source manifest');
    const sourceLimit=deferredHtml?540:lateCmpHtml?527:gamRecoveryHtml?515:latestHtml?503:repairedHtml?478:universalHtml?454:stickyLifecycle?430:optimization?426:unified?416:cmp?405:release.id==='ad-runtime-3.37.4'&&release.version==='3.37.4'?291:release.id==='ad-runtime-3.37.3'&&release.version==='3.37.3'?282:release.id==='ad-runtime-3.37.2'&&release.version==='3.37.2'?275:release.id==='ad-runtime-3.37.1'&&release.version==='3.37.1'?269:release.id==='ad-runtime-3.37.0'&&release.version==='3.37.0'?263:release.id==='ad-runtime-3.35.4'&&release.version==='3.35.4'?334:release.id==='ad-runtime-3.35.3'&&release.version==='3.35.3'?326:release.id==='ad-runtime-3.35.2'&&release.version==='3.35.2'?318:release.id==='ad-runtime-3.35.1'&&release.version==='3.35.1'?310:release.id==='ad-runtime-3.35.0'&&release.version==='3.35.0'?302:release.id==='ad-runtime-3.33.0'&&release.version==='3.33.0'?285:release.id==='ad-runtime-3.32.0'&&release.version==='3.32.0'?268:release.id==='ad-runtime-3.31.0'&&release.version==='3.31.0'?250:release.id==='ad-runtime-3.30.4'&&release.version==='3.30.4'?261:release.id==='ad-runtime-3.30.3'&&release.version==='3.30.3'?254:release.id==='ad-runtime-3.30.2'&&release.version==='3.30.2'?247:release.id==='ad-runtime-3.30.1'&&release.version==='3.30.1'?234:release.id==='ad-runtime-3.30.0'&&release.version==='3.30.0'?227:release.id==='tessera-3.29.0'&&release.version==='3.29.0'?216:release.id==='tessera-3.28.0'&&release.version==='3.28.0'?205:release.id==='tessera-3.27.0'&&release.version==='3.27.0'?197:release.id==='tessera-3.26.0'&&release.version==='3.26.0'?190:release.id==='tessera-3.25.1'&&release.version==='3.25.1'?183:release.id==='tessera-3.25.0'&&release.version==='3.25.0'?176:release.id==='tessera-3.24.0'&&release.version==='3.24.0'?168:150;
    assert(paths.length>0&&paths.length<=sourceLimit&&new Set(paths).size===paths.length,'Recorded source file list must be nonempty, bounded and unique');
    if(managed)assert(paths.length<=(release.version==='3.34.1'?24:23),'Managed display source closure exceeds its reviewed bound');
    const components=[...(!managed?[{path:'reference391.mjs',sha256:module[0].init.value}]:[]),...paths.map(path=>({path,sha256:sha256(readSource(release.sourceCommit,path))}))];
    components.sort((a,b)=>a.path.localeCompare(b.path,'en'));
    assert.equal(sha256(JSON.stringify(components)),release.codeSha256,`Recorded source commit does not match runtime ${release.version}`);
  }
}
export { checkRuntimeReleaseHistory } from './runtime-release-history-contract.mjs';

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const base=process.argv[2]||'HEAD^';
  // ls-tree failing means the comparison revision is unavailable, not empty history.
  const listed=execFileSync('git',['ls-tree','--name-only',base,'--',path],{encoding:'utf8'}).trim();
  const previous=listed?JSON.parse(execFileSync('git',['show',`${base}:${path}`],{encoding:'utf8'})):null;
  const current=JSON.parse(await readFile(path,'utf8'));
  checkRuntimeReleaseHistory(current,previous);
  verifyRuntimeReleaseProvenance(current);
  console.log(`Runtime history checked: ${current.length} records; existing entries preserved.`);
}
