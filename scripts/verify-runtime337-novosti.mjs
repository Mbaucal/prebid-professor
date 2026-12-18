import {mkdtemp, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const version=process.argv[2]??'3.37.0';
if(!['3.37.0','3.37.1','3.37.2','3.37.3'].includes(version))throw Error('Select exact publisher runtime 3.37.0, 3.37.1, 3.37.2 or 3.37.3.');
const stem=version==='3.37.0'?'337':version.replaceAll('.','');
const {descriptor}=await import(`../.generated/runtime-${stem}-manifest.mjs`);
const {buildArtifactCandidate}=await import(`../worker/runtime-${stem}/artifact-candidate.mjs`);
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {novostiFixture, NOVOSTI_STAMP} from '../tests/support/novosti-compatibility-fixture.mjs';

// Build the actual readable and minified package; Python serves no publisher or
// ad network. All browser requests are intercepted and GPT/CMP are local fakes.
const result=await buildArtifactCandidate({snapshot:novostiFixture(),pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
const dir=await mkdtemp(join(tmpdir(),`runtime${stem}-novosti-`));
for(const name of ['ads.js','ads.min.js'])await writeFile(join(dir,name),result.files[name]);
const python=process.env.CODEX_PRIMARY_RUNTIME_PYTHON || 'python3';
await mkdir(resolve('.generated'),{recursive:true});
const run=spawnSync(python,['scripts/verify-runtime337-novosti.py',dir,version,resolve(`.generated/runtime${stem}-novosti-browser-report.json`)],{stdio:'inherit',env:process.env});
if(run.error)throw run.error;
process.exitCode=run.status??1;
