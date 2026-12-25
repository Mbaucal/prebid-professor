/** Admin UI fixture only. Synthetic state/actions never qualify ad packages. */
import '../../worker/runtime-canonical/install-test-workspace.mjs';
import {createInterface} from 'node:readline';
import worker from '../../worker/test-workspace/index.mjs';
import {mainNativeQaStore} from './main-native-qa-store.mjs';
import {TEST_EMAIL,TEST_PASSWORD} from './test-workspace-store.mjs';
import {initializeTestSchema} from '../../worker/test-workspace/schema.mjs';
import {MAIN_ORIGIN,MAIN_BRANCH,MAIN_PROFILES,QA_TTL} from '../../worker/test-workspace/main-native-qa-contract.mjs';
import {mainQaState} from '../../worker/test-workspace/main-native-qa.mjs';
import {changeState as changeTestState} from '../../worker/test-workspace/native-qa-store.mjs';
const f=mainNativeQaStore();await initializeTestSchema(f.env.DB,TEST_EMAIL);
const before=JSON.stringify(f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all()),requests=[];
const control=MAIN_PROFILES.control3414,stamp=Date.now();
await changeTestState(f.env.BUILDS,0,state=>{for(const role of ['on','off','onRoundtrip'])state.inputs.push({id:crypto.randomUUID(),actor:TEST_EMAIL,
  zipSha256:control.originals[role].sha256,zipByteSize:control.originals[role].byteSize,createdAt:new Date(stamp).toISOString(),expiresAt:stamp+QA_TTL,
  mode:{effectivePrebid:role!=='off'},runtime:{runtimeVersion:control.version}});});
let generated=false,actions=0;
async function state(){const value=await mainQaState(f.env,TEST_EMAIL);value.requests=requests;
  value.generation={snapshotRevision:'c'.repeat(64),available:true};
  value.profiles.push({id:'syntheticCandidate',version:'Synthetic candidate',generation:true,
    inputs:Object.fromEntries(['on','off','onRoundtrip'].map(role=>[role,generated?{id:'synthetic-'+role}:null]))});return value;}
function prepared(body){actions++;const row={id:crypto.randomUUID(),profile:body.profile,status:'ready',results:{},dispatch:{ref:MAIN_BRANCH,
  native_qa_request_id:crypto.randomUUID(),native_qa_manifest_sha256:'b'.repeat(64),expected_sha:'a'.repeat(40)}};requests.unshift(row);return {request:row,revision:actions};}
console.log(JSON.stringify({ready:true,origin:MAIN_ORIGIN,email:TEST_EMAIL,password:TEST_PASSWORD}));
for await(const line of createInterface({input:process.stdin})){
  try{const item=JSON.parse(line);
    if(item.op==='state'){console.log(JSON.stringify(await state()));continue;}
    if(item.op==='prepare'){console.log(JSON.stringify(prepared(item.body)));continue;}
    if(item.op==='generate'){generated=true;actions++;console.log(JSON.stringify({generated:true,scope:'Synthetic UI action only'}));continue;}
    if(item.op==='metrics'){console.log(JSON.stringify({actions,publisherWrites:before!==JSON.stringify(f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all()),legacyPuts:f.log.puts.length,scope:'UI synthetic state/actions only'}));continue;}
    const request=new Request(MAIN_ORIGIN+item.path,{method:item.method||'GET',headers:item.headers||{},...(item.bodyBase64?{body:Buffer.from(item.bodyBase64,'base64')}:{})});
    const response=await worker.fetch(request,f.env);console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
  }catch{console.log(JSON.stringify({fixtureError:'Local synthetic MAIN UI request failed'}));}
}
f.close();
