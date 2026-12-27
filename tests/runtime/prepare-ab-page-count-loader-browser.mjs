/** Tiny saved built-in programs exercise real browser transport/SRI, not native auction behavior. */
import assert from 'node:assert/strict';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {syntheticDraft} from '../support/ab-synthetic-drafts.mjs';
import {pageCountingConfig} from '../support/ab-page-count-page.mjs';
import {composeAbBundle} from '../../worker/experiments/ab-bundle.mjs';
const root=resolve(import.meta.dirname,'../..'),out=resolve(process.argv[2]??resolve(root,'.generated/ab-page-count-loader-browser'));
assert(out!==root&&out!==resolve(root,'tests'));
assert.equal((await readdir(out).catch(()=>[])).length,0,'Use an empty fixture directory.');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const a=await syntheticDraft({siteId:'count-site',runtimeVersion:'3.25.1',prebid:false,script:"window.execution='A';window.executionCount=(window.executionCount||0)+1;"});
const b=await syntheticDraft({siteId:'count-site',runtimeVersion:'3.25.1',prebid:false,script:"window.execution='B';window.executionCount=(window.executionCount||0)+1;"});
await mkdir(out,{recursive:true});
const bundles={};
for(const name of ['counted','uncounted']){
 const bundle=await composeAbBundle({site:'count-site',a,b,name:'Received page counts '+name,testId:'browser_'+name,trafficBPercent:50,
   ...(name==='counted'?{pageCounting:pageCountingConfig()}: {loaderVersion:'1.2.0'})});
 await writeFile(resolve(out,name+'.zip'),bundle.zip,{flag:'wx'});
 await writeFile(resolve(out,name+'.json'),JSON.stringify(bundle.record,null,2)+'\n',{flag:'wx'});
 bundles[name]={record:bundle.record,zipSha256:sha(bundle.zip)};
}
await writeFile(resolve(out,'manifest.json'),JSON.stringify({schemaVersion:1,scope:'Synthetic saved guarded programs, no native Prebid or live ads',bundles},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({output:out,bundles:Object.keys(bundles)}));
