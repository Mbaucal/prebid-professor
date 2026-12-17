import {mkdtemp, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {descriptor} from '../.generated/runtime-337-manifest.mjs';
import {buildArtifactCandidate} from '../worker/runtime-337/artifact-candidate.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {novostiFixture, NOVOSTI_STAMP} from '../tests/support/novosti-compatibility-fixture.mjs';

// Build the actual readable and minified package; Python serves no publisher or
// ad network. All browser requests are intercepted and GPT/CMP are local fakes.
const result=await buildArtifactCandidate({snapshot:novostiFixture(),pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
const dir=await mkdtemp(join(tmpdir(),'runtime337-novosti-'));
for(const name of ['ads.js','ads.min.js'])await writeFile(join(dir,name),result.files[name]);
const python=process.env.CODEX_PRIMARY_RUNTIME_PYTHON || 'python3';
const run=spawnSync(python,['scripts/verify-runtime337-novosti.py',dir],{stdio:'inherit',env:process.env});
if(run.error)throw run.error;
process.exitCode=run.status??1;
