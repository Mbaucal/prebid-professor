// Local IPC transport to the unmodified authenticated TEST Worker. No network,
// authentication bypass, native SDK execution, external storage or production data.
import {createInterface} from 'node:readline';
import worker from '../worker/test-workspace/index.mjs';
import {descriptor} from '../.generated/runtime-341-manifest.mjs';
import assert from 'node:assert/strict';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD} from '../tests/support/test-workspace-store.mjs';
const fixture=workspaceStore({prebidFiles:true});
globalThis.fetch=url=>{
  if(url==='https://js-download.prebid.org/versions')return Promise.resolve(Response.json({versions:['11.34.0','11.11.0']}));
  throw Error('External requests are forbidden.');
};
const login=await worker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),fixture.env);
assert.equal(login.status,303);
// Ephemeral local-fixture cookie is transported only to the browser process;
// it is never written to a receipt, log, screenshot or repository.
console.log(JSON.stringify({ready:true,origin:ORIGIN,runtime:descriptor,cookie:login.headers.get('set-cookie').split(';')[0]}));
try{
  for await(const line of createInterface({input:process.stdin})){
    try{
      const input=JSON.parse(line);
      // Explicit local failure fixture over IPC only. No HTTP endpoint, worker
      // flag, arbitrary query, storage prefix change or production module edit.
      if(input.kind==='drop-current-sdk'&&Object.keys(input).length===1){
        fixture.sqlite.prepare("DELETE FROM prebid_builds WHERE publisher_id='test-site' AND status='current'").run();
        console.log(JSON.stringify({fixture:true,droppedCurrentSdk:true}));continue;
      }
      const request=new Request(ORIGIN+input.path,{method:input.method,headers:input.headers,
        body:['GET','HEAD'].includes(input.method)?undefined:Buffer.from(input.bodyBase64??'','base64')});
      const response=await worker.fetch(request,fixture.env);
      console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
    }catch(error){console.log(JSON.stringify({error:error.message}));}
  }
}finally{fixture.close();}
