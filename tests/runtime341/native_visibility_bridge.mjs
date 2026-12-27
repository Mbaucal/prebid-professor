// Native browser control only. No SDK/application/DOM getter or event patching.
// The existing Playwright server exports the same owned native browser to Python;
// the narrow side channel reaches its genuine WebKit page-proxy visibility API.
import {createRequire} from 'node:module';
import {readFile,mkdtemp,rm,access,readlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';
import {reserveNativeLoopbackPort,createOwnedFirefoxActivityReset} from './native_firefox_activity.mjs';

const flags=new Map();
for(let i=2;i<process.argv.length;i++){
  const key=process.argv[i];
  if(!['--engine','--playwright-package','--headful','--persistent-default-context'].includes(key)||flags.has(key))throw Error('Choose explicit unique bridge options.');
  flags.set(key,['--headful','--persistent-default-context'].includes(key)?true:process.argv[++i]);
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
let browser,server,profile,firefoxActivity,nativeFirefoxPid,nativeFirefoxPort,retirement=null,closing=false;
const persistent=!!flags.get('--persistent-default-context');
if(persistent&&engine!=='firefox')throw Error('Only owned Firefox uses its fresh ephemeral default context.');
const tabLeases=new Map();
const blankURLs=new Set(['about:blank','about:newtab','chrome://newtab/']);

function returnedNativeTabState(lease,rows){
  if(!lease.closeAuthorized||!lease.blank)throw Error('Native blank return has no exact prior close authorization.');
  if(rows.some(row=>row.page!==lease.original&&row.page!==lease.blank))throw Error('Native return contains an unrelated page.');
  const blank=rows.find(row=>row.page===lease.blank);
  const closed=lease.blank.isClosed();
  if(typeof closed!=='boolean')throw Error('Native blank close lifecycle is unavailable.');
  if(closed){
    if(blank||rows.length!==1||rows[0].page!==lease.original)throw Error('Closed native blank inventory is contradictory.');
    return {state:'original-only',closed:true};
  }
  if(!blank||rows.length!==2||!blankURLs.has(blank.url))throw Error('Pending exact native blank identity changed.');
  return {state:'owned-blank-closing',closed:false};
}

const send=value=>process.stdout.write(JSON.stringify(value)+'\n');
async function close(){
  if(closing)return retirement;closing=true;
  firefoxActivity?.close();
  await server?.close().catch(()=>{});
  await browser?.close().catch(()=>{});
  if(profile){
    await rm(profile,{recursive:true,force:true});
    const absent=async path=>{try{await access(path);return false;}catch(error){if(error.code==='ENOENT')return true;throw error;}};
    const suffix=nativeFirefoxPort.toString(16).toUpperCase().padStart(4,'0');let listenerRetired=true;
    for(const file of ['/proc/net/tcp','/proc/net/tcp6'])for(const line of (await readFile(file,'utf8')).split('\n').slice(1)){
      const columns=line.trim().split(/\s+/);if(columns[1]?.endsWith(':'+suffix)&&columns[3]==='0A')listenerRetired=false;
    }
    retirement={kind:'owned-native-Firefox-retirement',profilePath:profile,browserPid:nativeFirefoxPid,port:nativeFirefoxPort,
      profileRemoved:await absent(profile),browserProcessExited:await absent('/proc/'+nativeFirefoxPid),listenerRetired,
      networkNamespace:await readlink('/proc/self/ns/net')};
  }
  return retirement;
}
try{
  if(persistent){
    profile=await mkdtemp(resolve(tmpdir(),'qa341-native-firefox-'));
    const port=await reserveNativeLoopbackPort();nativeFirefoxPort=port;
    const context=await pw.firefox.launchPersistentContext(profile,{...launch,viewport:{width:1280,height:900},serviceWorkers:'block',
      // Fresh controlled-clock QA profile: zero the native no-budget background-timer clamp.
      args:['--marionette','--remote-allow-system-access'],firefoxUserPrefs:{'marionette.port':port,'dom.min_background_timeout_value_without_budget_throttling':0},
      env:{...process.env,MOZ_MARIONETTE:'1',MOZ_MARIONETTE_PREF_STATE_ACROSS_RESTARTS:JSON.stringify({'marionette.port':port})}});
    browser=context.browser();
    const owned=browser._connection.toImpl(browser);nativeFirefoxPid=owned.options.browserProcess.process.pid;
    firefoxActivity=await createOwnedFirefoxActivityReset({profile,pid:owned.options.browserProcess.process.pid,port,executable:pw.firefox.executablePath()});
  }else browser=await pw[engine].launch(launch);
  const nativeBrowser=browser._connection.toImpl(browser);
  server=new core.remote.PlaywrightServer({mode:persistent?'launchServerShared':'launchServer',path:'/'+randomUUID(),maxConnections:1,preLaunchedBrowser:nativeBrowser});
  const endpoint=await server.listen(0,'127.0.0.1');
  if(new URL(endpoint).hostname!=='127.0.0.1')throw Error('Native bridge must remain on literal private loopback.');
  send({kind:'native-visibility-bridge',ready:true,engine,headful:!!flags.get('--headful'),endpoint,
    browserPid:nativeBrowser.options.browserProcess.process.pid,
    browserVersion:browser.version(),playwrightVersion:manifest.version,coreSha256:sha(await readFile(corePath)),
    sourceSha256:sha(await readFile(import.meta.filename)),runtime341Qualified:false,
    persistentDefaultContext:persistent,defaultContextGuid:persistent?nativeBrowser._defaultContext.guid:null,
    profilePolicy:persistent?'fresh-mkdtemp-owned-profile-removed-after-each-case':'no-persistent-profile'});
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
  for await(const line of lines){
    let request;
    try{
      if(line.length>8192)throw Error('Native control input exceeds its bounded protocol.');
      request=JSON.parse(line);
      if(!Number.isSafeInteger(request.id)||request.id<0)throw Error('Native control requires a safe request identity.');
      if(request.command==='close'){
        if(Object.keys(request).sort().join(',')!=='command,id')throw Error('Unexpected close fields.');
        const retired=await close();send({id:request.id,ok:true,closed:true,...(retired?{retirement:retired}:{})});break;
      }
      if(['tab-lease-begin','tab-lease-state','tab-lease-close-ready','tab-lease-returned'].includes(request.command)){
        if(!flags.get('--headful')||!['chromium','firefox'].includes(engine))throw Error('Native keyboard tab leases require owned headful Chromium/Firefox.');
        const begin=request.command==='tab-lease-begin',closeReady=request.command==='tab-lease-close-ready',returned=request.command==='tab-lease-returned';
        const expected=['command','id','pageGuid','url','contextGuid',...(begin?[]:['lease']),...(closeReady?['blankGuid','blankUrl']:[])];
        if(Object.keys(request).sort().join(',')!==expected.sort().join(',')||typeof request.contextGuid!=='string'||typeof request.pageGuid!=='string'||typeof request.url!=='string')throw Error('Invalid native tab lease fields.');
        const contexts=[...nativeBrowser.contexts()];
        if(nativeBrowser._defaultContext&&!contexts.includes(nativeBrowser._defaultContext))contexts.push(nativeBrowser._defaultContext);
        const rows=contexts.flatMap(context=>context.pages().filter(page=>!page.isClosed()).map(page=>({page,context,contextGuid:page.browserContext.guid,pageGuid:page.guid,url:page.mainFrame().url()})));
        const originals=rows.filter(row=>row.pageGuid===request.pageGuid&&row.url===request.url&&row.contextGuid===request.contextGuid);
        if(originals.length!==1)throw Error('Original native page GUID/context/currentURL no longer uniquely owned.');
        const original=originals[0];
        let nativeReset=null;
        if(begin&&engine==='firefox'){
          const exact=[...nativeBrowser._ffPages].filter(([,page])=>page._page===original.page);
          if(exact.length!==1||!firefoxActivity)throw Error('Exact owned Firefox target/reset service missing.');
          nativeReset=await firefoxActivity.resetOriginal({pageGuid:original.pageGuid,contextGuid:original.contextGuid,
            url:original.url,targetId:exact[0][0],mainFrameId:original.page.mainFrame()._id});
        }
        let lease;
        if(begin){
          if(rows.length!==1)throw Error('Native keyboard admission requires exactly one initialized owned original page.');
          const token=randomUUID();lease={token,original:original.page,context:original.context,contextGuid:original.contextGuid,pageGuid:original.pageGuid,url:original.url,blank:null,closeAuthorized:false,originalWindowId:null};
          tabLeases.set(token,lease);
        }else{
          lease=tabLeases.get(request.lease);
          if(!lease||lease.original!==original.page||lease.context!==original.context||lease.contextGuid!==request.contextGuid||lease.pageGuid!==request.pageGuid||lease.url!==request.url)throw Error('Foreign/stale native tab lease.');
        }
        if(rows.some(row=>row.context!==lease.context)||rows.length>2)throw Error('Native keyboard pair acquired unrelated context/page.');
        const added=rows.filter(row=>row.page!==lease.original);
        if(added.length>1)throw Error('Native keyboard pair is ambiguous.');
        if(added.length&&lease.blank&&added[0].page!==lease.blank)throw Error('Native blank tab GUID was replaced.');
        const blank=added[0]||null;
        if(blank&&blankURLs.has(blank.url)){if(!lease.blank)lease.blank=blank.page;}
        const returnedState=returned?returnedNativeTabState(lease,rows):null;
        // After the real close shortcut, query only the retained original. The
        // exact blank's native closed event is checked without using its dying session.
        const queryRows=returned?[original]:rows;
        if(engine==='chromium')for(const row of queryRows)await row.page.delegate._mainFrameSession._client.send('Emulation.setFocusEmulationEnabled',{enabled:false});
        const windows=[];
        if(engine==='chromium')for(const row of queryRows){
          const targetId=row.page.delegate._targetId;
          if(typeof targetId!=='string'||!targetId)throw Error('Owned Chromium target ID missing.');
          const value=await row.page.delegate._mainFrameSession._client.send('Browser.getWindowForTarget',{targetId});
          if(!Number.isSafeInteger(value.windowId))throw Error('Owned Chromium native window ID missing.');
          windows.push({pageGuid:row.pageGuid,targetId,windowId:value.windowId,bounds:value.bounds});
        }
        const originalWindow=windows.find(row=>row.pageGuid===lease.pageGuid);
        if(originalWindow){
          if(lease.originalWindowId===null)lease.originalWindowId=originalWindow.windowId;
          if(originalWindow.windowId!==lease.originalWindowId)throw Error('Retained original Chromium window identity changed.');
        }
        if(windows.length===2&&windows[0].windowId!==windows[1].windowId)throw Error('Native UI created a different Chromium window.');
        if(closeReady&&(!blank||blank.page!==lease.blank||blank.pageGuid!==request.blankGuid||blank.url!==request.blankUrl||!blankURLs.has(blank.url)))throw Error('Ctrl+W is not authorized for the exact retained new blank tab.');
        if(closeReady)lease.closeAuthorized=true;
        send({id:request.id,ok:true,control:'native-owned-keyboard-tab-pair',engine,lease:lease.token,
          state:returnedState?.state||(blank?(blankURLs.has(blank.url)?'owned-blank-pair':'new-tab-unsettled'):'original-only'),
          ...(returned?{retiredBlankNativeClosed:returnedState.closed}:{}),
          ...(nativeReset?{firefoxNativeActivityReset:nativeReset}:{}),
          original:{pageGuid:original.pageGuid,url:original.url,contextGuid:original.contextGuid},
          blank:blank?{pageGuid:blank.pageGuid,url:blank.url,contextGuid:blank.contextGuid}:null,
          initializedPageCount:rows.length,contextGuid:lease.contextGuid,chromiumNativeWindows:windows,
          firefoxTabWindowIdClaimed:false,chromiumPrimaryFocusEmulationDisabled:engine==='chromium',closeReady});
        continue;
      }
      if(!['prepare','webkit-active'].includes(request.command)||typeof request.pageGuid!=='string'||typeof request.url!=='string')throw Error('Unsupported native control.');
      const expected=request.command==='prepare'?['command','id','pageGuid','url']:['active','command','id','pageGuid','url'];
      if(Object.keys(request).sort().join(',')!==expected.sort().join(','))throw Error('Unexpected native control fields.');
      const contexts=[...nativeBrowser.contexts()];
      if(nativeBrowser._defaultContext&&!contexts.includes(nativeBrowser._defaultContext))contexts.push(nativeBrowser._defaultContext);
      const pages=contexts.flatMap(context=>context.pages());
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
