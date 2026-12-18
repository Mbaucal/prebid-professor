import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const version=process.argv[3]??'3.37.0';
if(!['3.37.0','3.37.1','3.37.2','3.37.3'].includes(version))throw Error('Select exact publisher runtime 3.37.0, 3.37.1, 3.37.2 or 3.37.3.');
const stem=version==='3.37.0'?'337':version.replaceAll('.','');
const {descriptor}=await import(`../.generated/runtime-${stem}-manifest.mjs`);
const {buildArtifactCandidate}=await import(`../worker/runtime-${stem}/artifact-candidate.mjs`);
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {novostiFixture,NOVOSTI_STAMP} from '../tests/support/novosti-compatibility-fixture.mjs';

const projectRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const result=await buildArtifactCandidate({snapshot:novostiFixture(),pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
const python=await readFile(resolve(projectRoot,'scripts/verify-runtime337-novosti.py'),'utf8');
const extract=name=>{const match=python.match(new RegExp(name+' = (?:r)?"""([\\s\\S]*?)"""'));if(!match)throw Error('Missing native fixture '+name);return match[1];};
let stub=extract('STUB');
// Keep the same browser GPT mock and add a controllable empty Sticky response.
stub=stub.replace("if(host){", "if(host && !(log.emptySticky && slot.getAdUnitPath().endsWith('/Sticky'))){");
stub=stub.replace("frame.width='300';frame.height='250';", "const dims=slot.getAdUnitPath().endsWith('/Sticky')?(innerWidth>=1024?[728,90]:[320,100]):[300,250];frame.width=String(dims[0]);frame.height=String(dims[1]);");
stub=stub.replace('isEmpty:false,size:[300,250]', "isEmpty:!!(log.emptySticky&&slot.getAdUnitPath().endsWith('/Sticky')),size:log.emptySticky&&slot.getAdUnitPath().endsWith('/Sticky')?null:slot.getAdUnitPath().endsWith('/Sticky')?(innerWidth>=1024?[728,90]:[320,100]):[300,250]");
const payload={programs:Object.fromEntries(['ads.js','ads.min.js'].map(name=>[name,new TextDecoder().decode(result.files[name])])),
  hashes:Object.fromEntries(['ads.js','ads.min.js'].map(name=>[name,result.manifest.files[name].sha256])),
  runtime:result.manifest.runtime,stub,markup:extract('HTML')};

function controller(data){
  'use strict';
  const button=document.getElementById('run'),status=document.getElementById('status'),output=document.getElementById('results'),surface=document.getElementById('surface');
  const cases=['lexical','late_partial','late_binding','both_visible','resize_pending','resize_rendered','pending_reject','wide1920','sticky_duplicate_close','sticky_direct_hidden','sticky_retire_retry'];
  const report={state:'ready',runtime:data.runtime,programHashes:data.hashes,expected:cases.length*2,passed:0,failed:0,checks:[]};
  window.__nativeQaResult=report;
  const realDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const check=(condition,message,details)=>{if(!condition)throw Error(message+(details?' '+JSON.stringify(details):''));};
  const decided={gdprApplies:true,cmpStatus:'loaded',eventStatus:'useractioncomplete',tcString:'synthetic-reject',purpose:{consents:{1:false,3:false,4:false}},vendor:{consents:{755:false}}};
  const csp="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; frame-src 'self' about: data: blob:; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

  function installClock(win){
    const NativeDate=win.Date, timers=new Map();let now=1700000000000,seq=0;
    class SyntheticDate extends NativeDate{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
    win.Date=SyntheticDate;
    try{Object.defineProperty(win.performance,'now',{configurable:true,value:()=>now-1700000000000});}catch(ignored){}
    function add(fn,ms,every,args){const id=++seq;timers.set(id,{fn,at:now+Math.max(0,Number(ms)||0),every,args});return id;}
    win.setTimeout=(fn,ms,...args)=>add(fn,ms,0,args);win.clearTimeout=id=>timers.delete(id);
    win.setInterval=(fn,ms,...args)=>add(fn,ms,Math.max(1,Number(ms)||1),args);win.clearInterval=id=>timers.delete(id);
    win.__clockNow=()=>now;
    win.__clockTick=async ms=>{
      const end=now+ms;let guard=0;
      for(;guard<50000;guard++){
        let due=null;
        for(const[id,item]of timers)if(item.at<=end&&(!due||item.at<due[1].at||item.at===due[1].at&&id<due[0]))due=[id,item];
        if(!due)break;
        now=due[1].at;if(due[1].every)due[1].at+=due[1].every;else timers.delete(due[0]);
        try{due[1].fn(...due[1].args);}catch(error){win.__fixture?.errors.push(String(error.stack||error));}
        await Promise.resolve();
      }
      check(guard<50000,'Synthetic timer limit');now=end;await Promise.resolve();
    };
  }
  function script(win,text){const node=win.document.createElement('script');node.textContent=text;win.document.head.appendChild(node);}
  function css(win,text){const node=win.document.createElement('style');node.textContent=text;win.document.head.appendChild(node);}
  async function advance(win,ms){await win.__clockTick(ms);await realDelay(40);await win.__clockTick(0);await realDelay(20);await win.__clockTick(0);}
  function rows(win,suffix){return win.__fixture.wire.filter(row=>row.path===('/34670701/novosti.rs/'+suffix));}
  function identity(win){return [...win.document.querySelectorAll('#P1')].map(node=>({id:node.id,class:node.className,style:node.getAttribute('style')}));}
  function snapshot(row){return {path:row.path,nativeId:row.nativeId,copy:row.copy,targeting:row.targeting,page:row.page,at:row.at};}
  async function viewport(frame,width){frame.style.width=width+'px';await realDelay(50);frame.contentWindow.dispatchEvent(new frame.contentWindow.Event('resize'));await advance(frame.contentWindow,1500);}

  async function runCase(name,source,kind){
    const frame=document.createElement('iframe');frame.title=name+' '+kind;frame.style.cssText='width:'+(kind==='wide1920'?1920:390)+'px;height:1000px;background:white;border:1px solid #a9b8c7;display:block';
    surface.replaceChildren(frame);
    let markup=data.markup.replace('<head>','<head><meta http-equiv="Content-Security-Policy" content="'+csp+'">');
    const sticky=kind.startsWith('sticky_');
    if(sticky)markup=markup.replace('</body>',`<div class="copies desktop-copy" data-copy="sticky-desktop"><div id="Adhesion" class="wrapperAd publisher-sticky"></div></div><div class="copies mobile-copy" data-copy="sticky-mobile"><div id="Adhesion" class="wrapperAd publisher-sticky"></div></div></body>`);
    if(kind==='sticky_direct_hidden')markup=markup.replace('class="copies desktop-copy" data-copy="sticky-desktop"','data-copy="sticky-desktop"').replace('class="copies mobile-copy" data-copy="sticky-mobile"','data-copy="sticky-mobile"');
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Local srcdoc fixture did not load')),5000);frame.onload=()=>{clearTimeout(timer);resolve();};frame.srcdoc=markup;});
    const win=frame.contentWindow;frame.tabIndex=0;frame.focus();win.focus();
    win.document.body.tabIndex=-1;win.document.body.focus();
    installClock(win);script(win,data.stub);
    css(win,'*,*::before,*::after{transition:none!important;animation:none!important}');
    if(kind==='sticky_direct_hidden')css(win,'[data-copy="sticky-desktop"]>#Adhesion{display:none!important}[data-copy="sticky-mobile"]>#Adhesion{display:flex!important}@media(min-width:1024px){[data-copy="sticky-desktop"]>#Adhesion{display:flex!important}[data-copy="sticky-mobile"]>#Adhesion{display:none!important}}');
    const network=[];win.fetch=(url)=>{network.push('fetch:'+url);return Promise.reject(Error('Network blocked by synthetic fixture'));};
    if(win.XMLHttpRequest){win.XMLHttpRequest.prototype.open=function(method,url){network.push('xhr:'+url);throw Error('Network blocked');};}
    if(win.navigator.sendBeacon)win.navigator.sendBeacon=url=>{network.push('beacon:'+url);return false;};
    win.addEventListener('securitypolicyviolation',event=>{if(event.blockedURI&&!['inline','eval'].includes(event.blockedURI))network.push('csp:'+event.violatedDirective+':'+event.blockedURI);});
    if(kind!=='late_binding')script(win,"let adsKeywords={category:'Sport'};window.adsKeywords={category:'WRONG'};");
    if(kind==='lexical')script(win,"adsKeywords={category:'Sport',subcategory:'Fudbal',pageType:'article',articleId:123,articleTags:['A','B']};");
    if(kind==='both_visible')css(win,'.desktop-copy,.mobile-copy{display:block!important}');
    if(kind==='sticky_retire_retry')win.__fixture.emptySticky=true;
    const before=identity(win);script(win,source);await advance(win,1000);
    check(!win.__fixture.wire.length,'CMP bypass before decision');
    if(kind==='late_partial'||kind==='late_binding')script(win,(kind==='late_binding'?'let ':'')+"adsKeywords={category:'Sport',pageType:'article',articleId:456,articleTags:['late','tag']};");
    if(kind==='resize_pending'){await viewport(frame,1440);check(!win.__fixture.wire.length,'resize bypassed pending CMP');}
    if(kind==='pending_reject'){win.__emitCmp({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'});await advance(win,45000);check(!win.__fixture.wire.length,'45-second timeout became permission');}
    win.__emitCmp(decided);await advance(win,3000);
    const billboard=rows(win,'Billboard'),p1=rows(win,'P1');
    check(billboard.length===1,'One initial Billboard',billboard.map(snapshot));
    check(p1.length===1,'One initial P1',p1.map(snapshot));
    check(p1[0].copy===(['resize_pending','both_visible','wide1920'].includes(kind)?'desktop':'mobile'),'Wrong visible duplicate',snapshot(p1[0]));
    check(JSON.stringify(p1[0].targeting.position)==='["P1"]','P1 position');
    check(JSON.stringify(before)===JSON.stringify(identity(win)),'Publisher P1 ID/class/style changed',{before,after:identity(win)});
    if(kind==='lexical'){
      check(JSON.stringify(billboard[0].page.category)==='["Sport"]','Lexical binding lost');
      check(JSON.stringify(billboard[0].page.articleId)==='["123"]','Article ID lost');
      check(JSON.stringify(billboard[0].page.articleTags)==='["A,B"]','Comma-separated tags lost');
    }
    if(kind==='late_partial'||kind==='late_binding'){
      check(JSON.stringify(billboard[0].page.articleId)==='["456"]','Late article ID lost');
      check(JSON.stringify(billboard[0].page.articleTags)==='["late,tag"]','Late partial tags lost');
    }
    if(!sticky){check(!rows(win,'Sticky').length,'Missing CMS Adhesion requested');check(!win.document.querySelector('#Adhesion'),'Missing CMS Adhesion created');}
    if(kind==='resize_rendered'){
      const old=p1[0].slot,creative=win.document.getElementById(old.getSlotElementId()).querySelector('iframe[data-synthetic-creative]');
      await viewport(frame,1440);await advance(win,1500);
      const current=rows(win,'P1');check(current.length===2&&current[1].copy==='desktop','Retirement did not select desktop',current.map(snapshot));
      win.__emitGpt('slotRenderEnded',{slot:old,isEmpty:true,size:null});win.__emitGpt('slotVisibilityChanged',{slot:old,inViewPercentage:0});await advance(win,1000);
      check(rows(win,'P1').length===2,'Stale render produced a request');check(creative&&!creative.isConnected,'Old creative was moved or retained');
      check(win.__fixture.slots.some(slot=>slot.path.endsWith('/P1')&&slot!==old),'New P1 retired by stale event');
    }
    if(kind==='sticky_duplicate_close'){
      const initial=rows(win,'Sticky');check(initial.length===1,'One initial Sticky',initial.map(snapshot));
      const native=win.document.getElementById(initial[0].nativeId),outer=native?.closest('[id="Adhesion"]');
      check(outer&&outer.closest('[data-copy]').dataset.copy==='sticky-mobile','Sticky uses wrong responsive copy');
      const style=win.getComputedStyle(outer);check(style.position==='fixed'&&style.visibility==='visible'&&Number(style.opacity)>0,'Sticky presentation is hidden or not fixed',{position:style.position,visibility:style.visibility,opacity:style.opacity});
      const rect=outer.getBoundingClientRect();check(rect.height>0&&rect.bottom<=win.innerHeight+2&&rect.top>=0,'Sticky outside viewport',{top:rect.top,bottom:rect.bottom,height:rect.height});
      win.dispatchEvent(new win.Event('pxAdClosed'));await advance(win,90000);
      check(rows(win,'Sticky').length===1,'pxAdClosed did not stop Sticky requests',rows(win,'Sticky').map(snapshot));
      check(!outer.classList.contains('ad-loaded'),'Closed Sticky remains loaded');
      await viewport(frame,1440);await advance(win,35000);check(rows(win,'Sticky').length===1,'Closed Sticky revived on resize');
      check(win.document.querySelectorAll('[id="Adhesion"]').length===2,'Publisher Sticky IDs removed');
    }
    if(kind==='sticky_retire_retry'){
      const first=rows(win,'Sticky');check(first.length===1,'Expected first empty Sticky',first.map(snapshot));const old=first[0].slot;
      await viewport(frame,1440);await advance(win,1500);
      const current=rows(win,'Sticky');check(current.length===2&&current[1].copy==='sticky-desktop','Empty Sticky not renewed after resize',current.map(snapshot));
      win.__emitGpt('slotRenderEnded',{slot:old,isEmpty:true,size:null});await advance(win,40000);
      check(rows(win,'Sticky').slice(1).every(row=>row.slot!==old),'Retired Sticky empty timer requested the old slot');
      check(win.__fixture.slots.some(slot=>slot.path.endsWith('/Sticky')&&slot!==old),'Stale empty event destroyed current Sticky');
    }
    if(kind==='sticky_direct_hidden'){
      const initial=rows(win,'Sticky');check(initial.length===1&&initial[0].copy==='sticky-mobile','Direct display:none selected the hidden Sticky',initial.map(snapshot));
      await viewport(frame,1440);await advance(win,1500);
      const current=rows(win,'Sticky');check(current.length===2&&current[1].copy==='sticky-desktop','Direct hidden Sticky did not switch at desktop',current.map(snapshot));
      win.dispatchEvent(new win.Event('pxAdClosed'));await advance(win,90000);
      check(rows(win,'Sticky').length===2,'Closed direct-hidden Sticky revived');
    }
    check(!win.__fixture.forbidden.length,'Prebid called',win.__fixture.forbidden);check(win.pbjs===win.__publisherPb,'Publisher Prebid replaced');
    check(!win.__fixture.errors.length,'Runtime errors',win.__fixture.errors.map(error=>error.slice(0,800)));check(!network.length,'External network attempted',network);
    return {requests:win.__fixture.wire.length,stickyRequests:rows(win,'Sticky').length,width:win.innerWidth,syntheticMs:win.__clockNow()-1700000000000};
  }
  function paint(){output.textContent=JSON.stringify(report,null,2);status.textContent=report.state+' — '+report.passed+' passed, '+report.failed+' failed ('+report.checks.length+'/'+report.expected+')';}
  button.onclick=async()=>{
    button.disabled=true;report.state='running';report.checks=[];report.passed=0;report.failed=0;paint();
    for(const[name,source]of Object.entries(data.programs))for(const kind of cases){
      status.textContent='Running '+name+' / '+kind;
      try{const evidence=await runCase(name,source,kind);report.checks.push({program:name,case:kind,result:'PASS',...evidence});report.passed++;}
      catch(error){report.checks.push({program:name,case:kind,result:'FAIL',error:String(error.stack||error).slice(0,1800)});report.failed++;}
      paint();await realDelay(30);
    }
    report.state=report.failed?'FAILED':'PASSED';paint();button.disabled=false;
  };
  paint();
}

const json=JSON.stringify(payload).replace(/</g,'\\u003c');
const html=`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';connect-src 'none';img-src 'none';frame-src 'self' about: data: blob:;font-src 'none';object-src 'none';base-uri 'none'">
<title>Novosti ${version} native browser self-test</title><style>body{font:15px system-ui;margin:20px;background:#f5f7fa;color:#132338}button{padding:10px 18px;font:inherit}#status{font-weight:600;margin:12px 0}#surface{overflow:auto;background:#dce3eb;min-height:120px;max-height:470px;border:1px solid #b8c5d6}pre{font:12px ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;background:white;padding:16px;border:1px solid #b8c5d6}</style></head><body>
<h1>Novosti ${version} native browser self-test</h1><p>22 checks on the actual readable and minified wrapper. GPT and CMP are synthetic. Network and images are blocked by CSP. No live ad traffic.</p>
<button id="run">Run 22 synthetic browser checks</button><div id="status" role="status"></div><div id="surface"></div><pre id="results"></pre>
<script>(${controller.toString()})(${json});</script></body></html>`;
const target=process.argv[2]?resolve(process.argv[2]):resolve(projectRoot,`.generated/runtime${stem}-native-selftest/index.html`);
await mkdir(dirname(target),{recursive:true});await writeFile(target,html);
console.log(JSON.stringify({file:target,checks:22,runtime:descriptor.id,hashes:payload.hashes}));
