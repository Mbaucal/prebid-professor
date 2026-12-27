// Pure native-protocol admission controls. No browser visibility claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {validateOwnerFacts,validateResetIdentity,RESET_ACTIVITY_SCRIPT}from'./native_firefox_activity.mjs';
const getter='function visibilityState() { [native code] }';
function fixture(){
 const owner={pageGuid:'page@owned',contextGuid:'browser-context@owned',targetId:'native-target',mainFrameId:'mainframe-9',url:'https://qa341-native-tabs.example.invalid/original/implementation.html'};
 const native={targetId:owner.targetId,url:owner.url,browsingContextId:10,browserId:9,userContextId:0,mainFrameId:owner.mainFrameId,chromeWindowBrowsingContextId:5,innerWindowId:11};
 const before={forceActiveState:true,overrideHasFocus:true,state:'visible',hidden:false,url:owner.url,browsingContextId:10,browserId:9,innerWindowId:11,topBrowsingContextId:10,ownState:false,ownHidden:false,getters:{visibilityState:getter,hidden:getter}};
 return {owner,native,proof:{before,after:{...structuredClone(before),forceActiveState:false,overrideHasFocus:false}}};
}
test('exact native true-to-false reset retains the same visible native document',()=>{const f=fixture();validateResetIdentity(f.owner,f.native,f.proof);});
for(const [name,mutate]of[
 ['missing owner field',f=>{delete f.owner.contextGuid;}],['extra owner field',f=>f.owner.foreign=true],
 ['empty owner field',f=>f.owner.pageGuid=''],['foreign target',f=>f.native.targetId='foreign'],
 ['foreign URL',f=>f.native.url='https://foreign.invalid/'],['foreign mainframe',f=>f.native.mainFrameId='mainframe-10'],
 ['different browserId',f=>f.native.browserId=10],['different browsingContext',f=>f.proof.after.browsingContextId=20],
 ['container mismatch',f=>f.native.userContextId=1],['document replacement',f=>f.proof.after.innerWindowId=12],
 ['missing native document',f=>delete f.proof.before.innerWindowId],['missing native chrome window',f=>delete f.native.chromeWindowBrowsingContextId],
 ['wrong top context',f=>f.proof.after.topBrowsingContextId=99],['forced-hidden after reset',f=>f.proof.after.hidden=true],
 ['hidden before reset',f=>f.proof.before.state='hidden'],['flag not reset',f=>f.proof.after.forceActiveState=true],
 ['already-reset before',f=>f.proof.before.overrideHasFocus=false],['null flag sentinel',f=>f.proof.after.overrideHasFocus=null],
 ['own getter patch',f=>f.proof.after.ownState=true],['empty getters',f=>{f.proof.before.getters={};f.proof.after.getters={};}],
 ['missing hidden getter',f=>{delete f.proof.before.getters.hidden;delete f.proof.after.getters.hidden;}],
 ['non-native getters',f=>{f.proof.before.getters.hidden='fake';f.proof.after.getters.hidden='fake';}],
 ['changed getter',f=>f.proof.after.getters.hidden='function hidden(){ [native code] }'],
])test('reject '+name,()=>{const f=fixture();mutate(f);assert.throws(()=>validateResetIdentity(f.owner,f.native,f.proof));});
test('non-HTTPS document is never admitted',()=>{const f=fixture();f.owner.url='file:///foreign';assert.throws(()=>validateOwnerFacts(f.owner));});
test('the actual bounded native reset body performs no writes for a wrong browser identity',()=>{
 const f=fixture();let writes=0;const shell={browsingContext:{id:10,browserId:9,parent:null},set forceActiveState(v){writes++;},set overrideHasFocus(v){writes++;}};
 const create=Function('window','location','document','Document','return function(){'+RESET_ACTIVITY_SCRIPT+'}');
 const run=create({docShell:shell},{href:f.owner.url},null,null);
 assert.throws(()=>run({...f.native,browserId:999}));assert.equal(writes,0);
});

test('source-owned post-write validation failure retires the attempt and poisons its private client',async()=>{
 const {readFileSync}=await import('node:fs');
 const actual=readFileSync(new URL('./native_firefox_activity.mjs',import.meta.url),'utf8');
 const start=actual.indexOf('  async resetOriginal(owner){'),end=actual.indexOf('  close(){socket.destroy();}',start);
 assert.ok(start>0&&end>start);const method=actual.slice(start,end);
 const f=fixture();let nativeWrites=0,scope=null,chromeSelected=false;
 const command=async(name,args)=>{
  if(name==='Marionette:SetContext'){scope=args.value;return null;}
  if(name==='WebDriver:SwitchToWindow'&&scope==='chrome'){chromeSelected=true;return null;}
  if(name==='WebDriver:GetWindowHandles')return ['owned-handle'];
  if(name==='WebDriver:ExecuteScript'){
   if(args.script===RESET_ACTIVITY_SCRIPT){nativeWrites++;return {value:{...f.proof,after:{...f.proof.after,innerWindowId:999}}};}
   assert.equal(chromeSelected,true,'Must select the sole remaining native Chrome handle before registry execution');
   return {value:f.native};
  }
  return null;
 };
 const {REGISTRY_IDENTITY_SCRIPT,validateOwnerFacts}=await import('./native_firefox_activity.mjs');
 const create=Function('command','validateOwnerFacts','validateResetIdentity','REGISTRY_IDENTITY_SCRIPT','RESET_ACTIVITY_SCRIPT',`
  let used=false,busy=false,failed=null,closed=false,poison=0;
  const profile='owned',pid=1,port=2,socket={localPort:3};const ownership=async()=>({});
  const check=(v,m)=>{if(!v)throw Error(m);};const fail=e=>{failed=e;closed=true;poison++;};
  return {${method}poisonCount(){return poison;}};`);
 const service=create(command,validateOwnerFacts,validateResetIdentity,REGISTRY_IDENTITY_SCRIPT,RESET_ACTIVITY_SCRIPT);
 await assert.rejects(service.resetOriginal(f.owner),/document\/window identity changed/);
 assert.equal(nativeWrites,1);assert.equal(service.poisonCount(),1);
 await assert.rejects(service.resetOriginal(f.owner),/one-time/);assert.equal(nativeWrites,1);
});

test('source-owned malformed protocol response poisons the private client before another write',async()=>{
 const {readFileSync}=await import('node:fs');const actual=readFileSync(new URL('./native_firefox_activity.mjs',import.meta.url),'utf8');
 const start=actual.indexOf(' async function command(method,args={}){'),end=actual.indexOf('\n try{\n  await new Promise',start);
 assert.ok(start>0&&end>start);const commandSource=actual.slice(start,end);let writes=0;
 const create=Function('write',`
  let sequence=0,failed=null,closed=false,poison=0;const socket={write};
  const check=(v,m)=>{if(!v)throw Error(m);};const receive=async()=>[1,999,null,{}];
  const fail=e=>{failed=e;closed=true;poison++;};${commandSource}
  return {command,poisonCount:()=>poison};`);
 const service=create(()=>writes++);await assert.rejects(service.command('bounded-owned-command'),/response identity differs/);
 assert.equal(writes,1);assert.equal(service.poisonCount(),1);
 await assert.rejects(service.command('bounded-owned-command'),/unavailable/);assert.equal(writes,1);
});
