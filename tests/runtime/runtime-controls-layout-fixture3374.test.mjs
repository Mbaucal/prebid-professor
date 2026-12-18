import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
for(const [name,script,site]of[
  ['dynamic floors','scripts/dynamic399-controls-fixture.mjs','a'],
  ['viewability','scripts/viewability401-controls-fixture.mjs','b'],
  ['keyword rule','scripts/keyword-gate-controls-ui-fixture.mjs','audit-site'],
])test(`${name} full controls fixture serves only the exact read-only layout endpoint`,{timeout:60000},async t=>{
  const child=spawn(process.execPath,[script],{cwd:root,stdio:['pipe','pipe','pipe']});
  t.after(()=>child.kill());
  let errors='';child.stderr.on('data',bytes=>{errors+=bytes;});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const next=async()=>{const line=await lines.next();assert(!line.done,errors||'Fixture exited before a response');return JSON.parse(line.value);};
  assert.equal((await next()).ready,true);
  async function send(path,method='GET'){
    child.stdin.write(JSON.stringify({path,method,body:null})+'\n');return next();
  }
  try{
    const path=`/api/publishers/${site}/container-layout`,first=await send(path);
    assert.equal(first.status,200);
    const payload=JSON.parse(Buffer.from(first.body,'base64').toString());
    assert.deepEqual(payload.settings,{containerRecovery:{enabled:true},layoutPolicies:{}});
    assert.equal(payload.saved,null);assert.equal(payload.changed,false);assert.equal(payload.validationIssue,null);
    assert.equal(payload.requiredScriptVersion,'3.37.4');assert.match(payload.revision,/^[a-f0-9]{64}$/);
    assert(Array.isArray(payload.adUnits));
    const again=JSON.parse(Buffer.from((await send(path)).body,'base64').toString());
    assert.equal(again.revision,payload.revision,'Read-only card loading must not change site configuration');
    for(const [url,method]of[[path,'PUT'],[path,'DELETE'],['/api/publishers/not-a-fixture-site/container-layout','GET'],[path+'-unexpected','GET']]){
      assert.match((await send(url,method)).error,/read-only|Unexpected fixture endpoint|Unknown fixture route/);
    }
  }finally{
    const closed=once(child,'close');child.stdin.end();const [code]=await closed;assert.equal(code,0,errors);
  }
});
