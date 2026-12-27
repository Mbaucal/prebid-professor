/** Qualify unmodified downloaded bytes; direct candidates are debug controls. */
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {descriptor} from '../.generated/runtime-3373-manifest.mjs';
import {descriptor as previous} from '../.generated/runtime-3372-manifest.mjs';
import {buildArtifactCandidate} from '../worker/runtime-3373/artifact-candidate.mjs';
import {buildArtifactCandidate as previousCandidate} from '../worker/runtime-3372/artifact-candidate.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {brandingSnapshot,NOVOSTI_STAMP} from '../tests/support/novosti-branding3373.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const candidate3373=snapshot=>buildArtifactCandidate({snapshot:snapshot??brandingSnapshot(),pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
export const candidate3372=snapshot=>previousCandidate({snapshot:snapshot??brandingSnapshot(),pin:pinRuntime(previous,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
async function writeCandidate(directory,candidate){
  await mkdir(directory,{recursive:true});
  for(const [name,bytes]of Object.entries(candidate.files))await writeFile(join(directory,name),bytes);
}
function argument(name,fallback=null){const index=process.argv.indexOf(name);return index<0?fallback:process.argv[index+1];}
async function main(){
  const output=resolve(argument('--out','.generated/runtime3373-branding'));await mkdir(output,{recursive:true});
  const snapshotPath=argument('--snapshot'),snapshot=snapshotPath?brandingSnapshot(resolve(snapshotPath)):brandingSnapshot();
  assert.equal(snapshot.site.id,'novosti-rs','The qualification target must retain its actual saved site ID');
  const provided=argument('--package-dir'),directory=provided?resolve(provided):join(output,'candidate-package');
  if(!provided)await writeCandidate(directory,await candidate3373(snapshot));
  const givenControl=argument('--control-dir'),control=givenControl?resolve(givenControl):join(output,'control3372');
  if(!givenControl)await writeCandidate(control,await candidate3372(snapshot));
  const variants={};
  for(const [name,change]of [
    ['other-publisher',s=>{s.site.domain='other.example.invalid';}],
    ['disabled',s=>{const c=JSON.parse(s.config.config_json);c.runtimeControls.publisherCompatibility.enabled=false;s.config.config_json=JSON.stringify(c);}],
    ['wrong-gam-root',s=>{s.site.gam_path='/123/other/';}],
  ]){const variant=structuredClone(snapshot);change(variant);variants[name]=join(output,name);await writeCandidate(variants[name],await candidate3373(variant));}
  const aliasSnapshot=structuredClone(snapshot),aliasConfig=JSON.parse(aliasSnapshot.config.config_json);
  aliasConfig.runtimeControls.publisherCompatibility.units.Billboard={domId:'P1'};
  aliasConfig.runtimeControls.publisherCompatibility.units.P1={domId:'slot:box'};
  aliasSnapshot.config.config_json=JSON.stringify(aliasConfig);
  const aliasCollision=join(output,'alias-collision');await writeCandidate(aliasCollision,await candidate3373(aliasSnapshot));
  const manifest=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
  assert.equal(manifest.runtime.runtimeId,descriptor.id);assert.equal(manifest.runtime.runtimeVersion,descriptor.version);
  assert.equal(manifest.runtime.runtimeSha256,descriptor.codeSha256,'Downloaded bytes must attest the currently qualified source');
  assert.equal(manifest.runtime.configSchemaVersion,descriptor.configSchemaVersion);
  const config=JSON.parse(await readFile(join(directory,'config.json'),'utf8'));
  assert.equal(config.siteId,'novosti-rs');assert.equal(config.novostiLayout.enabled,true);
  assert.equal(config.options.enablePrebid,false);assert.deepEqual(config.core.bidders,[]);assert.equal(config.prebidBuild,null);
  if(Object.hasOwn(config,'demandMode'))assert.equal(config.demandMode,'gam-adx-only');
  const files={};for(const [name,entry]of Object.entries(manifest.files)){
    const bytes=await readFile(join(directory,name));files[name]={sha256:hash(bytes),byteSize:bytes.length};
    assert.equal(files[name].sha256,entry.sha256,name+' differs from its downloaded package manifest');
  }
  const cases={schemaVersion:1,runtime:descriptor,packageOrigin:provided?'unchanged downloaded real-site package':'direct generated target fixture; not actual saved hosted configuration',
    siteId:config.siteId,snapshotSha256:hash(JSON.stringify(snapshot)),directory,control,variants,aliasCollision,files,
    originalTemplates:'tests/support/novosti-original-templates3372',reference:'tests/support/novosti-branding-reference3373'};
  await writeFile(join(output,'inputs.json'),JSON.stringify(cases,null,2)+'\n');
  if(process.argv.includes('--prepare-only')){console.log(JSON.stringify({prepared:true,output,files}));return;}
  const run=spawnSync(process.env.CODEX_PRIMARY_RUNTIME_PYTHON||'python3',['scripts/verify-runtime3373-branding.py',directory,'--control-dir',control,'--inputs',join(output,'inputs.json'),'--json',join(output,'report.json')],{stdio:'inherit',env:process.env});
  if(run.error)throw run.error;process.exitCode=run.status??1;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
