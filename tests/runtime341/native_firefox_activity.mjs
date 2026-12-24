// Owned native Firefox automation only. No DOM getter, SDK, timer or event patches.
import {createConnection,createServer} from 'node:net';
import {readFile,readdir,readlink} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const sha=value=>createHash('sha256').update(value).digest('hex');
function check(value,message){if(!value)throw Error(message);}
export const SHIPPED_SOURCES=Object.freeze({
 'chrome/juggler/content/content/main.js':'274efc3b6f8b97f05b4c554fc69672f7f9969e0e607d53a5e091afd3d5b5ee44',
 'chrome/juggler/content/Helper.js':'4875ec793cf2bda6f084fe4c0722eb3ddf948c1de1b19a5f0b0c91ceda196948',
 'chrome/remote/content/marionette/evaluate.sys.mjs':'60c1fb04ee7513b80312e2a7100ccc86eb84980a10e78b0a17199d6efc0290e6',
 'chrome/remote/content/marionette/driver.sys.mjs':'8b60184b0ee76db755b5853e91816baacab2e0d4f26301045842678931b33426',
});
export const REGISTRY_IDENTITY_SCRIPT=String.raw`
const expected=arguments[0];
const {TargetRegistry}=ChromeUtils.importESModule('chrome://juggler/content/TargetRegistry.js');
const targets=TargetRegistry.instance().targets();
if(targets.length!==1)throw Error('Expected exactly one owned native Firefox target');
const t=targets[0],bc=t._linkedBrowser.browsingContext;
if(t.id()!==expected.targetId||t._url!==expected.url||t._linkedBrowser!==t._gBrowser.selectedBrowser||
   'mainframe-'+bc.browserId!==expected.mainFrameId||t.browserContext().userContextId!==0)
 throw Error('Native Juggler target/URL/mainframe/selection/context identity differs');
return {targetId:t.id(),url:t._url,browsingContextId:bc.id,browserId:bc.browserId,
 userContextId:0,mainFrameId:'mainframe-'+bc.browserId,chromeWindowBrowsingContextId:t._window.browsingContext.id,innerWindowId:bc.currentWindowGlobal.innerWindowId};`;
export const RESET_ACTIVITY_SCRIPT=String.raw`
const expected=arguments[0],s=window.docShell,bc=s.browsingContext;
if(bc.parent!==null||bc.id!==expected.browsingContextId||bc.browserId!==expected.browserId||
   'mainframe-'+bc.browserId!==expected.mainFrameId||location.href!==expected.url)
 throw Error('Exact owned native docShell identity differs');
const getters=()=>({visibilityState:Function.prototype.toString.call(Object.getOwnPropertyDescriptor(Document.prototype,'visibilityState').get),
 hidden:Function.prototype.toString.call(Object.getOwnPropertyDescriptor(Document.prototype,'hidden').get)});
const facts=()=>({forceActiveState:s.forceActiveState,overrideHasFocus:s.overrideHasFocus,
 state:document.visibilityState,hidden:document.hidden,url:location.href,browsingContextId:bc.id,browserId:bc.browserId,
 innerWindowId:window.windowGlobalChild.innerWindowId,topBrowsingContextId:bc.top.id,
 ownState:Object.hasOwn(document,'visibilityState'),ownHidden:Object.hasOwn(document,'hidden'),getters:getters()});
const before=facts();
if(before.forceActiveState!==true||before.overrideHasFocus!==true||before.state!=='visible'||before.hidden!==false||
 before.ownState||before.ownHidden||!before.getters.visibilityState.includes('[native code]')||!before.getters.hidden.includes('[native code]'))
 throw Error('Expected native Juggler flags and visible unchanged original before reset');
// These booleans disable Juggler's forced-active/focus override; they do not set document.hidden.
s.overrideHasFocus=false;
s.forceActiveState=false;
const after=facts();
if(after.forceActiveState!==false||after.overrideHasFocus!==false||after.state!=='visible'||after.hidden!==false||
 after.url!==before.url||after.browsingContextId!==before.browsingContextId||after.browserId!==before.browserId||
 after.innerWindowId!==before.innerWindowId||after.topBrowsingContextId!==before.topBrowsingContextId||after.ownState||after.ownHidden||
 after.getters.visibilityState!==before.getters.visibilityState||after.getters.hidden!==before.getters.hidden)
 throw Error('Natural original identity/visibility/getters changed during native override reset');
return {before,after};`;
export async function reserveNativeLoopbackPort(){
 const server=createServer();
 return await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{
  const port=server.address().port;server.close(error=>error?reject(error):resolve(port));
 });});
}
export function validateOwnerFacts(owner){
 check(owner&&Object.keys(owner).sort().join(',')==='contextGuid,mainFrameId,pageGuid,targetId,url','Invalid exact original owner facts');
 check(['contextGuid','mainFrameId','pageGuid','targetId','url'].every(k=>typeof owner[k]==='string'&&owner[k]),'Missing original ownership facts');
 check(/^mainframe-[1-9][0-9]*$/.test(owner.mainFrameId),'Invalid original native frame identity');
 check(owner.url==='about:blank'||new URL(owner.url).protocol==='https:','Only the owned neutral/HTTPS QA document may be reset');
}
export function validateResetIdentity(owner,native,proof){
 validateOwnerFacts(owner);
 check(native.targetId===owner.targetId&&native.url===owner.url&&native.mainFrameId===owner.mainFrameId&&native.userContextId===0&&
  Number.isSafeInteger(native.browsingContextId)&&native.browsingContextId>0&&Number.isSafeInteger(native.browserId)&&native.browserId>0&&
  owner.mainFrameId==='mainframe-'+native.browserId,'Native target to browsing-context/mainframe binding differs');
 const {before,after}=proof;
 check(before&&after&&before.forceActiveState===true&&before.overrideHasFocus===true&&after.forceActiveState===false&&after.overrideHasFocus===false,'Native automation flags were not exactly true to false');
 for(const row of [before,after])check(row.url===owner.url&&row.browsingContextId===native.browsingContextId&&row.browserId===native.browserId&&
  row.state==='visible'&&row.hidden===false&&row.ownState===false&&row.ownHidden===false,'Reset proof is not the exact naturally visible original');
 check(Number.isSafeInteger(before.innerWindowId)&&before.innerWindowId>0&&before.innerWindowId===after.innerWindowId&&
  before.innerWindowId===native.innerWindowId&&before.topBrowsingContextId===native.browsingContextId&&after.topBrowsingContextId===before.topBrowsingContextId&&
  Number.isSafeInteger(native.chromeWindowBrowsingContextId)&&native.chromeWindowBrowsingContextId>0,'Native original document/window identity changed');
 check(before.getters&&after.getters&&Object.keys(before.getters).sort().join(',')==='hidden,visibilityState'&&Object.keys(after.getters).sort().join(',')==='hidden,visibilityState'&&
  before.getters.visibilityState===after.getters.visibilityState&&before.getters.hidden===after.getters.hidden&&
  Object.values(before.getters).every(v=>typeof v==='string'&&v.includes('[native code]')),'Native visibility getters changed');
}
async function ownership(profile,pid,port,clientPort){
 check(Number.isSafeInteger(pid)&&pid>1&&Number.isSafeInteger(port)&&port>1023&&port<65536,'Invalid owned native process/port');
 const ns=await readlink('/proc/'+pid+'/ns/net');check(ns===await readlink('/proc/self/ns/net'),'Native Firefox escaped the private network namespace');
 const command=(await readFile('/proc/'+pid+'/cmdline')).toString().split('\0');
 check(command.includes(profile)&&command.includes('--marionette')&&command.includes('--remote-allow-system-access'),'Owned ephemeral native process/profile/flags differ');
 const suffix=port.toString(16).toUpperCase().padStart(4,'0');const matching=[],connections=[];
 for(const file of ['/proc/net/tcp','/proc/net/tcp6'])for(const line of (await readFile(file,'utf8')).split('\n').slice(1)){
  const c=line.trim().split(/\s+/);if(c[1]?.endsWith(':'+suffix)&&c[3]==='0A')matching.push({file,address:c[1],inode:c[9]});
  if(c[1]?.endsWith(':'+suffix)&&c[3]==='01')connections.push({file,address:c[1],remote:c[2]});
 }
 check(matching.length===1&&matching[0].file==='/proc/net/tcp'&&matching[0].address==='0100007F:'+suffix,'Native listener must be exactly one literal IPv4-loopback socket');
 const inode=matching[0].inode;let owned=false;
 for(const fd of await readdir('/proc/'+pid+'/fd'))try{if(await readlink('/proc/'+pid+'/fd/'+fd)==='socket:['+inode+']')owned=true;}catch{}
 check(owned,'Native loopback listener is not owned by the exact Firefox PID');
 if(clientPort!==undefined)check(Number.isSafeInteger(clientPort)&&connections.length===1&&connections[0].file==='/proc/net/tcp'&&
  connections[0].address==='0100007F:'+suffix&&connections[0].remote==='0100007F:'+clientPort.toString(16).toUpperCase().padStart(4,'0'),'Native endpoint has another/foreign established client');
 return {profilePath:profile,browserPid:pid,networkNamespace:ns,listener:'127.0.0.1',port,listenerInode:inode,exactPIDOwnsListener:true,oneOwnedClient:clientPort!==undefined,...(clientPort!==undefined?{clientPort}:{})};
}
async function pinnedSources(executable){
 const omni=resolve(dirname(executable),'omni.ja');
 const script='import json,zipfile,hashlib,sys;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({n:hashlib.sha256(z.read(n)).hexdigest() for n in json.loads(sys.argv[2])}))';
 const r=spawnSync('python3',['-B','-c',script,omni,JSON.stringify(Object.keys(SHIPPED_SOURCES))],{encoding:'utf8',maxBuffer:16384});
 check(r.status===0,'Could not verify exact installed native Firefox source witness');const sources=JSON.parse(r.stdout);
 check(JSON.stringify(sources)===JSON.stringify(SHIPPED_SOURCES),'Installed Firefox1538 automation source differs');
 return {files:sources,omniSha256:sha(await readFile(omni)),executableSha256:sha(await readFile(executable)),helperSha256:sha(await readFile(import.meta.filename))};
}
export async function createOwnedFirefoxActivityReset({profile,pid,port,executable}){
 check(typeof profile==='string'&&profile.startsWith('/tmp/qa341-native-firefox-'),'Only the fresh owned ephemeral Firefox profile is admitted');
 const active=Number((await readFile(resolve(profile,'MarionetteActivePort'),'utf8')).trim());check(active===port,'Owned active native port differs from the OS-selected port');
 const admitted=await ownership(profile,pid,port),sources=await pinnedSources(executable);
 let buffer=Buffer.alloc(0),messages=[],pending=[],sequence=0,failed=null,closed=false;
 const socket=createConnection({host:'127.0.0.1',port});
 function fail(error){failed=error;for(const p of pending.splice(0)){clearTimeout(p.timer);p.reject(error);}socket.destroy();}
 socket.on('error',fail);socket.on('close',()=>{closed=true;if(pending.length)fail(Error('Owned native client closed while a request was pending'));});
 socket.on('data',chunk=>{try{
  buffer=Buffer.concat([buffer,chunk]);check(buffer.length<=1048576,'Native frame buffer exceeds bound');
  while(true){const colon=buffer.indexOf(58);if(colon<0){check(buffer.length<10,'Native frame prefix exceeds bound');break;}
   const prefix=buffer.subarray(0,colon).toString();check(/^[1-9][0-9]{0,6}$/.test(prefix),'Invalid native frame length');
   const length=Number(prefix);check(length<=1048576,'Native frame exceeds bound');if(buffer.length<colon+1+length)break;
   const value=JSON.parse(buffer.subarray(colon+1,colon+1+length));buffer=buffer.subarray(colon+1+length);
   if(pending.length){const p=pending.shift();clearTimeout(p.timer);p.resolve(value);}else{check(messages.length<8,'Unexpected native response queue');messages.push(value);}
  }
 }catch(error){fail(error);}});
 function receive(){if(failed)return Promise.reject(failed);if(messages.length)return Promise.resolve(messages.shift());if(closed)return Promise.reject(Error('Owned native client is closed'));
  return new Promise((resolve,reject)=>{const p={resolve,reject,timer:null};p.timer=setTimeout(()=>{pending=pending.filter(v=>v!==p);reject(Error('Owned native response timed out'));socket.destroy();},10000);pending.push(p);});}
 async function command(method,args={}){
  check(!failed&&!closed,'Owned native session is unavailable');const id=++sequence,raw=Buffer.from(JSON.stringify([0,id,method,args]));
  check(raw.length<32768,'Native command exceeds bounded script protocol');socket.write(Buffer.concat([Buffer.from(String(raw.length)+':'),raw]));
  try{
   const r=await receive();check(Array.isArray(r)&&r.length===4&&r[0]===1&&r[1]===id,'Native response identity differs');
   check(r[2]===null,'Native operation refused: '+JSON.stringify(r[2]));return r[3];
  }catch(error){fail(error);throw error;}
 }
 try{
  await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
  check(socket.remoteAddress==='127.0.0.1'&&socket.remotePort===port&&socket.localAddress==='127.0.0.1','Native client escaped literal private loopback');
  const hello=await receive();check(hello.marionetteProtocol===3&&hello.applicationType==='gecko','Unexpected owned native protocol greeting');
  await command('WebDriver:NewSession',{capabilities:{alwaysMatch:{}}});
 }catch(error){socket.destroy();throw error;}
 let used=false,busy=false;
 return Object.freeze({
  async resetOriginal(owner){
   check(!used&&!busy&&!failed&&!closed,'Native override reset is one-time for this fresh browser');
   validateOwnerFacts(owner);busy=true;
   await ownership(profile,pid,port,socket.localPort);
   await command('Marionette:SetContext',{value:'chrome'});
   const chromeHandles=await command('WebDriver:GetWindowHandles');
   check(Array.isArray(chromeHandles)&&chromeHandles.length===1&&typeof chromeHandles[0]==='string','Expected one owned native Chrome handle');
   await command('WebDriver:SwitchToWindow',{handle:chromeHandles[0],focus:false});
   const identity=(await command('WebDriver:ExecuteScript',{script:REGISTRY_IDENTITY_SCRIPT,args:[owner],sandbox:'system',newSandbox:true})).value;
   check(identity?.targetId===owner.targetId&&identity?.mainFrameId===owner.mainFrameId&&identity?.url===owner.url,'Native parent identity differs before any reset');
   await command('Marionette:SetContext',{value:'content'});
   const handles=await command('WebDriver:GetWindowHandles');check(Array.isArray(handles)&&handles.length===1&&typeof handles[0]==='string','Expected one owned native content handle');
   await command('WebDriver:SwitchToWindow',{handle:handles[0],focus:false});
   used=true; // Retire this attempt before dispatching the only native writes.
   let flags,afterIdentity;
   try{
    flags=(await command('WebDriver:ExecuteScript',{script:RESET_ACTIVITY_SCRIPT,args:[identity],sandbox:'system',newSandbox:true})).value;
    validateResetIdentity(owner,identity,flags);
    await command('Marionette:SetContext',{value:'chrome'});
    afterIdentity=(await command('WebDriver:ExecuteScript',{script:REGISTRY_IDENTITY_SCRIPT,args:[owner],sandbox:'system',newSandbox:true})).value;
    check(JSON.stringify(afterIdentity)===JSON.stringify(identity),'Native parent document/window identity changed after reset');
   }catch(error){fail(error);throw error;}
   return {kind:'owned-native-Firefox-Juggler-override-reset',owner:{...owner},nativeIdentity:identity,afterNativeIdentity:afterIdentity,...flags,
    ownership:await ownership(profile,pid,port,socket.localPort),sources,
    boundedScripts:{registrySha256:sha(REGISTRY_IDENTITY_SCRIPT),resetSha256:sha(RESET_ACTIVITY_SCRIPT)},
    mode:'restore-native-activity-before-actual-key-input',syntheticVisibility:false,SDKOrDOMPatched:false};
  },
  close(){socket.destroy();},
 });
}
