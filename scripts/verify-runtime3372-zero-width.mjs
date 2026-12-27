/** Prepare exact generated programs or verify an already downloaded package.
 * Native execution is offline with synthetic GPT/CMP. No source repair/CSS is
 * added to the generated package; the supplied reference tests run unchanged.
 */
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {descriptor} from '../.generated/runtime-3372-manifest.mjs';
import {descriptor as previous} from '../.generated/runtime-3371-manifest.mjs';
import {buildArtifactCandidate} from '../worker/runtime-3372/artifact-candidate.mjs';
import {buildArtifactCandidate as previousCandidate} from '../worker/runtime-3371/artifact-candidate.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {zeroWidthSnapshot,NOVOSTI_STAMP} from '../tests/support/novosti-zero-width3372.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const candidate3372=snapshot=>buildArtifactCandidate({snapshot:snapshot??zeroWidthSnapshot(),pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
export const candidate3371=snapshot=>previousCandidate({snapshot:snapshot??zeroWidthSnapshot(),pin:pinRuntime(previous,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
export async function writeCandidate(directory,candidate){
  await mkdir(directory,{recursive:true});
  for(const [name,bytes]of Object.entries(candidate.files))await writeFile(join(directory,name),bytes);
  return Object.fromEntries(Object.entries(candidate.files).map(([name,bytes])=>[name,hash(bytes)]));
}
function argument(name,fallback=null){const index=process.argv.indexOf(name);return index<0?fallback:process.argv[index+1];}
async function main(){
  const output=resolve(argument('--out','.generated/runtime3372-zero-width'));
  await mkdir(output,{recursive:true});
  const provided=argument('--package-dir'),directory=provided?resolve(provided):join(output,'candidate-package');
  if(!provided)await writeCandidate(directory,await candidate3372());
  const control=join(output,'control3371');await writeCandidate(control,await candidate3371());
  const variants={};
  for(const [name,snapshot]of [
    ['other-publisher',zeroWidthSnapshot({domain:'other.example.invalid'})],
    ['disabled',zeroWidthSnapshot({compatibility:false})],
    ['wrong-gam-root',(()=>{const s=zeroWidthSnapshot();s.site.gam_path='/123/other/';return s;})()],
  ]){variants[name]=join(output,name);await writeCandidate(variants[name],await candidate3372(snapshot));}
  const manifest=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
  assert.equal(manifest.runtime.runtimeId,descriptor.id);assert.equal(manifest.runtime.runtimeVersion,descriptor.version);
  const files={};for(const name of ['ads.js','ads.min.js','min-height.css','sticky.css','publisher-integration.csv']){
    const bytes=await readFile(join(directory,name));files[name]={sha256:hash(bytes),byteSize:bytes.length};
    assert.equal(files[name].sha256,manifest.files[name].sha256,name+' differs from its package manifest');
  }
  const cases={schemaVersion:1,runtime:descriptor,packageOrigin:provided?'unchanged downloaded package':'direct generated local candidate',directory,control,variants,files,
    reference:'tests/support/novosti-zero-width-reference3372',originalTemplates:'tests/support/novosti-original-templates3372'};
  await writeFile(join(output,'inputs.json'),JSON.stringify(cases,null,2)+'\n');
  if(process.argv.includes('--prepare-only')){console.log(JSON.stringify({prepared:true,output,files}));return;}
  const run=spawnSync(process.env.CODEX_PRIMARY_RUNTIME_PYTHON||'python3',['scripts/verify-runtime3372-zero-width.py',directory,'--control-dir',control,'--inputs',join(output,'inputs.json'),'--json',join(output,'report.json')],{stdio:'inherit',env:process.env});
  if(run.error)throw run.error;process.exitCode=run.status??1;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
