/** Local packages and native Chromium checks. GPT/CMP are synthetic; all routes are blocked. */
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {descriptor} from '../.generated/runtime-3371-manifest.mjs';
import {descriptor as frozen} from '../.generated/runtime-337-manifest.mjs';
import {buildArtifactCandidate} from '../worker/runtime-3371/artifact-candidate.mjs';
import {buildArtifactCandidate as frozenCandidate} from '../worker/runtime-337/artifact-candidate.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {normalizePublisherCompatibility} from '../shared/publisher-compatibility/settings.mjs';
import {novostiFixture,NOVOSTI_STAMP} from '../tests/support/novosti-compatibility-fixture.mjs';

export const ID_CASES=['ad[header]','a'.repeat(101),'b'.repeat(128),'ad["header"]&<slot>'];
export const UNIT={code:'P1',domId:'P1',gamPath:'/34670701/novosti.rs/Native_Custom',position:'publisher-P1',type:'ATF',map:'P',refreshSeconds:30};
export function regressionSnapshot(domId='P1'){
  const snapshot=novostiFixture({units:[UNIT]}),config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.publisherCompatibility.units={P1:{domId,gamPath:UNIT.gamPath,position:UNIT.position}};
  snapshot.config.config_json=JSON.stringify(config);return snapshot;
}
export const makeCandidate=(snapshot=regressionSnapshot())=>buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});

async function main(){
  const directory=resolve('.generated/runtime3371-publisher-evidence');await mkdir(directory,{recursive:true});
  const cases=[],controls=[];
  for(const [index,domId]of ['P1',...ID_CASES].entries()){
    const snapshot=regressionSnapshot(domId),config=JSON.parse(snapshot.config.config_json);
    normalizePublisherCompatibility(config.runtimeControls.publisherCompatibility,snapshot.units);
    const candidate=await makeCandidate(snapshot),subdir=join(directory,'case-'+index);await mkdir(subdir,{recursive:true});
    for(const name of ['ads.js','ads.min.js','implementation.html'])await writeFile(join(subdir,name),candidate.files[name]);
    cases.push({id:index,domId,path:UNIT.gamPath,position:UNIT.position});
    if(domId!=='P1'){
      let error=null;try{await frozenCandidate({snapshot,pin:pinRuntime(frozen,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});}catch(thrown){error=thrown.message;}
      if(!error)throw Error('Frozen3.37 control unexpectedly accepted '+domId);
      controls.push({domId,schemaAccepted:true,error});
    }
  }
  const previous=await frozenCandidate({snapshot:regressionSnapshot(),pin:pinRuntime(frozen,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
  for(const name of ['ads.js','ads.min.js'])await writeFile(join(directory,'control-'+name),previous.files[name]);
  await writeFile(join(directory,'cases.json'),JSON.stringify({runtime:descriptor,cases,controls},null,2));
  if(process.argv.includes('--prepare-only')){console.log('Prepared 3371 native fixtures; Chromium was not run.');return;}
  const run=spawnSync(process.env.CODEX_PRIMARY_RUNTIME_PYTHON||'python3',['scripts/verify-runtime3371-publisher-regressions.py',directory],{stdio:'inherit',env:process.env});
  if(run.error)throw run.error;process.exitCode=run.status??1;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
