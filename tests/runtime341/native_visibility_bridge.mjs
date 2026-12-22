// Native browser control only. No SDK/application/DOM getter or event patching.
// The existing Playwright server exports the same owned native browser to Python;
// the narrow side channel reaches its genuine WebKit page-proxy visibility API.
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';

const flags=new Map();
for(let i=2;i<process.argv.length;i++){
  const key=process.argv[i];
  if(!['--engine','--playwright-package','--headful'].includes(key)||flags.has(key))throw Error('Choose explicit unique bridge options.');
  flags.set(key,key==='--headful'?true:process.argv[++i]);
}
const engine=flags.get('--engine'),packageRoot=resolve(flags.get('--playwright-package')||'');
if(!['chromium','firefox','webkit'].includes(engine))throw Error('Choose one installed native browser.');
if(flags.get('--headful')&&!process.env.DISPLAY)throw Error('Headful native control requires a separately admitted private X display.');
const require=createRequire(import.meta.url),manifest=JSON.parse(await readFile(resolve(packageRoot,'package.json'),'utf8'));
if(manifest.version!=='1.62.0')throw Error('Native bridge requires pinned installed Playwright1.62.0.');
const pw=require(packageRoot),corePath=resolve(packageRoot,'lib/coreBundle.js'),core=require(corePath);
const sha=value=>createHash('sha256').update(value).digest('hex');
const launch={headless:!flags.get('--headful')};
if(engine==='chromium')Object.assign(launch,{...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
  args:['--no-sandbox','--disable-dev-shm-usage'],ignoreDefaultArgs:['--disable-backgrounding-occluded-windows']});
let browser,server,closing=false;
const send=value=>process.stdout.write(JSON.stringify(value)+'\n');
async function close(){
  if(closing)return;closing=true;
  await server?.close().catch(()=>{});
  await browser?.close().catch(()=>{});
}
try{
  browser=await pw[engine].launch(launch);
  const nativeBrowser=browser._connection.toImpl(browser);
  server=new core.remote.PlaywrightServer({mode:'launchServer',path:'/'+randomUUID(),maxConnections:1,preLaunchedBrowser:nativeBrowser});
  const endpoint=await server.listen(0,'127.0.0.1');
  if(new URL(endpoint).hostname!=='127.0.0.1')throw Error('Native bridge must remain on literal private loopback.');
  send({kind:'native-visibility-bridge',ready:true,engine,headful:!!flags.get('--headful'),endpoint,
    browserPid:nativeBrowser.options.browserProcess.process.pid,
    browserVersion:browser.version(),playwrightVersion:manifest.version,coreSha256:sha(await readFile(corePath)),
    sourceSha256:sha(await readFile(import.meta.filename)),runtime341Qualified:false});
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
  for await(const line of lines){
    let request;
    try{
      if(line.length>8192)throw Error('Native control input exceeds its bounded protocol.');
      request=JSON.parse(line);
      if(!Number.isSafeInteger(request.id)||request.id<0)throw Error('Native control requires a safe request identity.');
      if(request.command==='close'){
        if(Object.keys(request).sort().join(',')!=='command,id')throw Error('Unexpected close fields.');
        await close();send({id:request.id,ok:true,closed:true});break;
      }
      if(!['prepare','webkit-active'].includes(request.command)||typeof request.pageGuid!=='string'||typeof request.url!=='string')throw Error('Unsupported native control.');
      const expected=request.command==='prepare'?['command','id','pageGuid','url']:['active','command','id','pageGuid','url'];
      if(Object.keys(request).sort().join(',')!==expected.sort().join(','))throw Error('Unexpected native control fields.');
      const pages=nativeBrowser.contexts().flatMap(context=>context.pages());
      const matches=pages.filter(page=>page.guid===request.pageGuid&&page.mainFrame().url()===request.url);
      if(matches.length!==1)throw Error('Native control must resolve one exact owned page GUID and current URL.');
      const page=matches[0];
      if(request.command==='prepare'){
        // Clear Playwright's focus/visibility automation default on the actual
        // primary session. A detached secondary CDP session does not own it.
        if(engine==='chromium')await page.delegate._mainFrameSession._client.send(
          'Emulation.setFocusEmulationEnabled',{enabled:false});
        send({id:request.id,ok:true,engine,pageGuid:page.guid,url:page.mainFrame().url(),
          control:'native-page-identity-admitted',
          ownedPageCount:pages.length,
          chromiumPrimaryFocusEmulationDisabled:engine==='chromium'});
      }else{
        if(engine!=='webkit'||typeof request.active!=='boolean')throw Error('Only a genuine WebKit page-proxy accepts the active control.');
        await page.delegate._pageProxySession.send('Emulation.setActiveAndFocused',{active:request.active});
        send({id:request.id,ok:true,engine,pageGuid:page.guid,url:page.mainFrame().url(),
          control:'native-Emulation.setActiveAndFocused',active:request.active});
      }
    }catch(error){send({id:request?.id??null,ok:false,error:String(error)});}
  }
}catch(error){send({ready:false,error:String(error)});process.exitCode=1;}
finally{await close();}
