import {spawnSync} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {verifyIsolation,selectedProfile} from './verify-toolchain-isolation.mjs';
import {verifyActiveCompiler} from './verify-active-compiler.mjs';
import {verifyActiveCompilerBuild} from './active-compiler-build.mjs';
import {classifyActiveRootAudit} from './active-compiler-audit-policy.mjs';
import {fetchCompilerAdvisory,takeCompilerAdvisoryToken} from './fetch-compiler-advisory.mjs';
const advisoryToken=takeCompilerAdvisoryToken(process.env);
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');await verifyIsolation(root,{profile:selectedProfile()});
const out=resolve(root,'.generated/toolchain-evidence');await mkdir(out,{recursive:true});const summary={},payloads={};
// Keep all unmodified registry results, including every historical finding, even on failure.
for(const [name,cwd,args] of [['historical-full-lock',root,[]],['active-root-production',root,['--omit=dev']],['active-tools',resolve(root,'tools'),[]]]){
 const result=spawnSync('npm',['audit','--json',...args],{cwd,encoding:'utf8',timeout:60000,maxBuffer:16*1024*1024});
 await writeFile(resolve(out,name+'.stdout.txt'),result.stdout??'');await writeFile(resolve(out,name+'.stderr.txt'),result.stderr??'');
 assert(!result.error&&[0,1].includes(result.status),`Audit process failed for ${name}: ${result.error?.message??result.signal??result.status}`);
 const payload=JSON.parse(result.stdout);assert(payload.metadata?.vulnerabilities && !payload.error,`Audit unavailable for ${name}`);
 await writeFile(resolve(out,name+'.json'),JSON.stringify(payload,null,2)+'\n');summary[name]=payload.metadata.vulnerabilities;payloads[name]=payload;
}
const upstreamAdvisory=await fetchCompilerAdvisory({token:advisoryToken,writeDiagnostics:diagnostics=>writeFile(resolve(out,'active-compiler-advisory-transport.json'),JSON.stringify(diagnostics,null,2)+'\n')});
await writeFile(resolve(out,'active-compiler-upstream-advisory.json'),JSON.stringify(upstreamAdvisory,null,2)+'\n');
const compiler=await verifyActiveCompiler(root),build=await verifyActiveCompilerBuild(root);
assert(build.requireCompiler,'Active application audit needs a compiler-bearing production Worker');
const fixture=path=>readFile(resolve(root,'vendor/terser-compatible-security',path),'utf8').then(JSON.parse);
summary['active-compiler']=classifyActiveRootAudit(payloads['active-root-production'],{npmAdvisory:await fixture('npm-advisory.json'),reviewedAdvisory:await fixture('advisory.json'),upstreamAdvisory,proof:{sourceVerified:true,bundleVerified:true,patchVerified:true,...compiler}});
assert.equal(payloads['active-tools'].metadata.vulnerabilities.total,0,'Active tools dependency findings');
// All embedded fork dependency identities are reproduced from, and queried by, the full production root audit above.
summary['active-compiler'].workerOutputs=build.outputs;
await writeFile(resolve(out,'audit-summary.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary,null,2));
