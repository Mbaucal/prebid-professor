import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-3371-manifest.mjs';
import {descriptor as frozen} from '../../.generated/runtime-337-manifest.mjs';
import {previewInput} from '../../worker/runtime-3371/snapshot.mjs';
import {previewInput as frozenInput} from '../../worker/runtime-337/snapshot.mjs';
import {buildArtifactCandidate as frozenCandidate} from '../../worker/runtime-337/artifact-candidate.mjs';
import {normalizePublisherCompatibility} from '../../shared/publisher-compatibility/settings.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate,saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {verifyDeliveryZip} from '../../worker/test-workspace/deployment-contract.mjs';
import {isolatedStore} from '../support/isolated-draft-store.mjs';
import {zipSync} from 'fflate';
import {runtime3371Source} from '../../scripts/prepare-runtime3371.mjs';
import {bidCachePage,decided} from './bid-cache323-page.mjs';
import {NOVOSTI_UNITS,NOVOSTI_WIDTHS,NOVOSTI_STAMP,novostiFixture,novostiExpectedSizes} from '../support/novosti-compatibility-fixture.mjs';
import {ID_CASES,UNIT,regressionSnapshot,makeCandidate} from '../../scripts/verify-runtime3371-publisher-regressions.mjs';
const plain=value=>JSON.parse(JSON.stringify(value)),decode=value=>new TextDecoder().decode(value);
const candidates=new Map();
const artifact=(domId='P1')=>{if(!candidates.has(domId))candidates.set(domId,makeCandidate(regressionSnapshot(domId)));return candidates.get(domId);};

function publisherPage(source, {width=1440, units=NOVOSTI_UNITS, lexical, keywords={}, duplicates=[]} = {}) {
  const page = bidCachePage(source, {containers:[],prebid:false,width,keywords});
  const {context:win,document:doc,clock,service,googletag} = page;
  win.crypto = webcrypto;
  win.URL=URL;win.URLSearchParams=URLSearchParams;
  const mutations = new Set(), intersections = new Set(), wire = [], listeners = new Map();
  const rawCreate = doc.createElement, rawRefresh = service.refresh, rawDefine = googletag.defineSlot;
  function style(node) {
    return {display:node.style.display || 'block',visibility:node.style.visibility || 'visible',
      opacity:node.style.opacity || '1',position:node.style.position || 'static',height:'250px',width:'300px',
      getPropertyValue(key){return this[key] || '';}};
  }
  function visible(node) {
    if (!node.isConnected) return false;
    for (let parent=node; parent?.nodeType===1; parent=parent.parentElement) {
      const cs=style(parent);
      if (cs.display==='none'||cs.visibility==='hidden'||cs.opacity==='0') return false;
    }
    return true;
  }
  function decorate(node) {
    const get=node.getAttribute.bind(node),has=node.hasAttribute.bind(node),remove=node.removeAttribute.bind(node);
    const priorities=new Map();
    node.style.setProperty=(key,value,priority='')=>{node.style[key]=String(value);priorities.set(key,String(priority));};
    node.style.getPropertyValue=key=>String(node.style[key]??'');
    node.style.getPropertyPriority=key=>priorities.get(key)||'';
    node.style.removeProperty=key=>{const old=node.style.getPropertyValue(key);delete node.style[key];priorities.delete(key);return old;};
    node.getAttribute=key=>key==='id'?(node.id||null):get(key);
    node.hasAttribute=key=>key==='id'?!!node.id:has(key);
    node.removeAttribute=key=>{if(key==='id')node.id='';remove(key);};
    node.getBoundingClientRect=()=>{
      if (!visible(node)) return {top:0,bottom:0,left:0,right:0,width:0,height:0,x:0,y:0};
      const top=node.top??node.parentElement?.top??10;
      return {top,bottom:top+250,left:0,right:300,width:300,height:250,x:0,y:top};
    };
    node.getClientRects=()=>visible(node)?[node.getBoundingClientRect()]:[];
    return node;
  }
  doc.createElement=tag=>decorate(rawCreate(tag));
  [doc.documentElement,doc.head,doc.body].forEach(decorate);
  win.getComputedStyle=style;
  win.MutationObserver=class {
    constructor(callback){this.callback=callback;}
    observe(){mutations.add(this);} disconnect(){mutations.delete(this);} takeRecords(){return [];}
  };
  win.IntersectionObserver=class {
    constructor(callback,options={}){this.callback=callback;this.options=options;this.nodes=new Set();}
    observe(node){this.nodes.add(node);intersections.add(this);clock.setTimeout(()=>this.sample(node),0);}
    unobserve(node){this.nodes.delete(node);} disconnect(){this.nodes.clear();intersections.delete(this);} takeRecords(){return [];}
    sample(node){
      if(!this.nodes.has(node))return;
      const rect=node.getBoundingClientRect(),margin=parseFloat(this.options.rootMargin)||0;
      const h=Math.max(0,Math.min(rect.bottom,win.innerHeight+margin)-Math.max(rect.top,-margin));
      const ratio=visible(node)&&rect.height?h/rect.height:0;
      this.callback([{target:node,isIntersecting:ratio>0,intersectionRatio:ratio,boundingClientRect:rect,
        intersectionRect:{...rect,height:h},rootBounds:{top:0,bottom:win.innerHeight,width:win.innerWidth,height:win.innerHeight}}],this);
    }
  };
  const add=service.addEventListener;
  service.addEventListener=function(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);return add.call(this,type,fn);};
  googletag.defineSlot=(path,sizes,id)=>{
    const slot=rawDefine(path,sizes,id),setMap=slot.defineSizeMapping;
    slot.defineSizeMapping=function(rows){slot.mapping=plain(rows);return setMap.call(this,rows);};
    return slot;
  };
  service.refresh=function(slots,...args){
    for(const slot of slots||[]){
      const value=key=>slot.getTargeting(key).join(',');
      wire.push({slot,path:slot.getAdUnitPath(),nativeId:slot.getSlotElementId(),
        position:value('position'),bucket:value('refresh_bucket'),count:value('refresh_count'),at:clock.now(),
        page:Object.fromEntries(['category','subcategory','pageType','page_type','articleId','articleTags','adTest'].map(key=>[key,service.getTargeting(key)]))});
    }
    return rawRefresh.call(this,slots,...args);
  };
  const nodes=[];
  function append(id,{hidden=false,className='wrapperAd',label=''}={}){
    const outer=doc.createElement('div');outer.id=id;outer.className=className;outer.top=10;
    outer.setAttribute('data-fixture-copy',label);if(hidden)outer.style.display='none';doc.body.appendChild(outer);nodes.push(outer);return outer;
  }
  units.forEach(unit=>{
    const copies=duplicates.filter(copy=>copy.id===unit.domId);
    if(copies.length)copies.forEach(copy=>append(unit.domId,copy));else append(unit.domId);
  });
  const forbidden=[];
  win.pbjs={que:{push(){forbidden.push('que');}},requestBids(){forbidden.push('requestBids');},
    setConfig(){forbidden.push('setConfig');},onEvent(){forbidden.push('onEvent');},getUserIdsAsync(){forbidden.push('userIds');}};
  const publisherPrebid=win.pbjs;
  win.dispatchEvent=event=>{for(const fn of win.listeners.get(event.type)||[])fn.call(win,event);return true;};
  if(lexical!==undefined)vm.runInContext('let adsKeywords = '+JSON.stringify(lexical)+';',win);
  function changed(){
    for(const mo of [...mutations])mo.callback([{type:'attributes',target:doc.body,attributeName:'class'}],mo);
    for(const fn of win.listeners.get('resize')||[])fn();
    for(const io of [...intersections])for(const node of [...io.nodes])io.sample(node);
  }
  return {...page,wire,nodes,forbidden,publisherPrebid,append,changed,
    emit:(name,slot,extra={})=>{for(const fn of listeners.get(name)||[])fn({slot,...extra});},
    keywords:value=>vm.runInContext('adsKeywords = '+JSON.stringify(value)+';',win),
    run(){page.run();return this;}};
}

test('3.37.1 remains explicit and accepts only IDs allowed by the existing publisher schema',()=>{
  assert.equal(descriptor.id,'ad-runtime-3.37.1');assert.equal(descriptor.channel,'preview');
  assert.throws(()=>pinRuntime(descriptor),/explicit opt-in/);
  for(const domId of ID_CASES){
    const snapshot=regressionSnapshot(domId),before=structuredClone(snapshot),config=JSON.parse(snapshot.config.config_json);
    assert.equal(normalizePublisherCompatibility(config.runtimeControls.publisherCompatibility,snapshot.units).units.P1.domId,domId);
    assert.throws(()=>frozenInput(snapshot,frozen,NOVOSTI_STAMP),/GAM ad unit code|Use a GAM/i,'Frozen3.37 reproduces the DOM/GAM identity defect');
    const next=previewInput(snapshot,descriptor,NOVOSTI_STAMP);
    assert.equal(next.core.generatorProfileId,descriptor.id);assert.deepEqual(snapshot,before);
  }
  for(const domId of ['x'.repeat(129),'x'.repeat(200),'has space','constructor'])assert.throws(()=>previewInput(regressionSnapshot(domId),descriptor,NOVOSTI_STAMP));
  for(const code of ['logical[unit]','x'.repeat(101)]){
    const snapshot=regressionSnapshot('valid-dom'),config=JSON.parse(snapshot.config.config_json);
    snapshot.units[0].code=code;config.runtimeControls.publisherCompatibility.units={[code]:config.runtimeControls.publisherCompatibility.units.P1};snapshot.config.config_json=JSON.stringify(config);
    assert.throws(()=>previewInput(snapshot,descriptor,NOVOSTI_STAMP),/GAM ad unit code|Use a GAM/i,'Logical GAM inventory still validates');
  }
  for(const mapping of [{gamCode:'bad[code]'},{gamPath:'/34670701/site/bad[code]'}]){
    const snapshot=regressionSnapshot(),config=JSON.parse(snapshot.config.config_json);
    config.runtimeControls.publisherCompatibility.units.P1={domId:'ad[header]',...mapping};snapshot.config.config_json=JSON.stringify(config);
    assert.throws(()=>previewInput(snapshot,descriptor,NOVOSTI_STAMP),/GAM|absolute/i);
  }
});

for(const domId of ID_CASES){
  test('public package preserves exact publisher ID '+JSON.stringify(domId),async()=>{
    const result=await artifact(domId),config=JSON.parse(decode(result.files['config.json']));
    assert.equal(config.publisherCompatibility.units.P1.domId,domId);
    assert(config.core.explicitUnits.some(unit=>unit.id===domId));
    assert.deepEqual(plain(config.publisherBindings[domId]),{code:'P1',domId,gamPath:UNIT.gamPath,position:UNIT.position});
    assert(decode(result.files['publisher-integration.csv']).includes(domId.replaceAll('"','""')));
    for(const [name,bytes]of Object.entries(result.files))assert.doesNotMatch(decode(bytes),/TesseraGamCode/,name+' contains a private compiler alias');
    for(const name of ['ads.js','ads.min.js'])parse(decode(result.files[name]),{ecmaVersion:2015});
  });
  for(const name of ['ads.js','ads.min.js'])test(name+' requests and reselects '+JSON.stringify(domId)+' without changing publisher containers',async()=>{
    const page=publisherPage(decode((await artifact(domId)).files[name]),{units:[{...UNIT,domId}],lexical:{category:'Sport'},duplicates:[{id:domId,label:'desktop',hidden:true},{id:domId,label:'mobile'}]}).run();
    await page.clock.tick(9000);assert.equal(page.wire.length,0,'No CMP timeout permission');
    page.consent({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'});await page.clock.tick(1000);assert.equal(page.wire.length,0);
    page.consent(decided());await page.clock.tick(3000);assert.equal(page.wire.length,1);
    const first=page.wire[0],[desktop,mobile]=page.nodes;
    assert.equal(first.path,UNIT.gamPath);assert.equal(first.position,UNIT.position);assert(mobile.contains(page.document.getElementById(first.nativeId)));
    const child=page.document.getElementById(first.nativeId),childCss=child.querySelector('style')?.textContent??'';
    assert.match(childCss,new RegExp('#'+first.nativeId+'\\{min-height:[1-9]\\d*px;\\}'),'Unique native child receives the mapped CSS reservation');
    desktop.style.display='block';mobile.style.display='none';page.changed();await page.clock.tick(2500);
    assert.equal(page.wire.length,2);const current=page.wire[1];assert.notEqual(current.slot,first.slot);
    assert(desktop.contains(page.document.getElementById(current.nativeId)));assert.equal(current.path,UNIT.gamPath);assert.equal(current.position,UNIT.position);
    page.emit('slotRenderEnded',first.slot,{isEmpty:true,size:null});page.emit('slotVisibilityChanged',first.slot,{inViewPercentage:0});await page.clock.tick(1000);
    assert.equal(page.wire.length,2);assert(page.document.getElementById(current.nativeId)?.isConnected);
    assert.deepEqual(page.nodes.map(node=>node.id),[domId,domId]);assert(page.nodes.every(node=>node.className==='wrapperAd'));
    assert.deepEqual(page.errors,[]);assert.deepEqual(page.forbidden,[]);assert.deepEqual(page.fetches,[]);
  });
}

let oldArtifact;
for(const name of ['ads.js','ads.min.js']){
  test('frozen 3.37 control '+name+' retains missing derived page_type after partial lexical keywords',async()=>{
    oldArtifact??=frozenCandidate({snapshot:regressionSnapshot(),pin:pinRuntime(frozen,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
    const page=publisherPage(decode((await oldArtifact).files[name]),{units:[UNIT],lexical:{category:'Sport'}}).run();
    await page.clock.tick(1000);page.keywords({category:'Sport',pageType:'Article Story'});await page.clock.tick(500);
    assert.deepEqual(page.service.getTargeting('page_type'),[]);assert.equal(page.wire.length,0);
    page.consent(decided());await page.clock.tick(3000);assert.equal(page.wire.length,1);
    assert.deepEqual(page.wire[0].page.pageType,['Article Story']);assert.deepEqual(page.wire[0].page.page_type,[]);
  });
  test(name+' recomputes derived page_type during poll and at first and refresh native send',async()=>{
    const page=publisherPage(decode((await artifact()).files[name]),{units:[UNIT],lexical:{category:'Sport'}}).run();
    await page.clock.tick(1000);page.keywords({category:'Sport',pageType:'Article Story'});await page.clock.tick(500);
    assert.deepEqual(page.service.getTargeting('page_type'),['article_story']);assert.equal(page.wire.length,0);
    await page.clock.tick(10000);page.keywords({category:'Sport',pageType:'Video News'});page.consent(decided());await page.clock.tick(3000);
    assert.equal(page.wire.length,1);assert.deepEqual(page.wire[0].page.pageType,['Video News']);assert.deepEqual(page.wire[0].page.page_type,['video_news']);
    page.keywords({category:'Sport',pageType:'Live Updates'});await page.clock.tick(1000);assert.equal(page.wire.length,1,'Keyword change must not create an extra request');
    for(let second=0;second<90&&page.wire.length<2;second++)await page.clock.tick(1000);assert.equal(page.wire.length,2);
    assert.deepEqual(page.wire[1].page.pageType,['Live Updates']);assert.deepEqual(page.wire[1].page.page_type,['live_updates']);
    assert.equal(page.wire[1].count,'1');assert(page.wire[1].at-page.wire[0].at>=30000);
    assert.deepEqual(page.errors,[]);assert.deepEqual(page.forbidden,[]);assert.deepEqual(page.fetches,[]);
  });
}

test('both 3.37.1 programs retain all 28 Novosti GAM identities and 476 size combinations',async()=>{
  const result=await makeCandidate(novostiFixture());
  for(const name of ['ads.js','ads.min.js'])for(const width of NOVOSTI_WIDTHS){
    const page=publisherPage(decode(result.files[name]),{width}).run();await page.clock.tick(50);assert.equal(page.wire.length,0);
    for(const unit of NOVOSTI_UNITS){
      const expected=novostiExpectedSizes(unit,width),slot=page.gptSlots().find(slot=>slot.getAdUnitPath()===unit.gamPath);
      if(!expected.length&&!slot)continue;
      assert(slot,name+' '+unit.code+' '+width);
      const selected=(slot.mapping||[]).map(([viewport,sizes])=>({viewport,sizes})).sort((a,b)=>b.viewport[0]-a.viewport[0]||b.viewport[1]-a.viewport[1]).find(row=>width>=row.viewport[0]&&900>=row.viewport[1]);
      assert.deepEqual(plain(selected?.sizes??slot.sizes),expected,name+' '+unit.code+' '+width);
    }
    page.consent(decided());await page.clock.tick(3000);
    for(const unit of NOVOSTI_UNITS){const rows=page.wire.filter(row=>row.path===unit.gamPath);assert.equal(rows.length,novostiExpectedSizes(unit,width).length?1:0);for(const row of rows)assert.equal(row.position,unit.position);}
    assert.deepEqual(page.errors,[]);assert.deepEqual(page.forbidden,[]);assert.deepEqual(page.fetches,[]);
  }
});


test('the 3371 descriptor attests the actual additive compiler source',async()=>{
  assert.equal((await runtime3371Source(process.cwd())).codeSha256,descriptor.codeSha256);
});

test('save, reopen and delivery retain exact special publisher IDs and mapping bytes',async(t)=>{
  const snapshot=regressionSnapshot(ID_CASES[3]);snapshot.site.id='test-site';
  const result=await makeCandidate(snapshot),fixture=isolatedStore();t.after(()=>fixture.close());
  const store=fixture.store;
  const described=await describeCandidate('test-site',result);
  assert(described.descriptor.files.some(file=>file.name==='publisher-integration.csv'));
  const saved=await saveDraftRelease(store,{siteId:'test-site',candidate:result,actor:'fixture@example.invalid',note:'Local 3371 regression'});
  const reopened=await readDraftRelease(store,{siteId:'test-site',releaseId:saved.draft.id});assert(reopened);
  for(const[name,bytes]of Object.entries(result.files))assert.deepEqual(reopened.files[name],bytes,name);
  const delivery=await verifyDeliveryZip(zipSync(result.files),{siteId:'test-site',packageSha256:described.descriptor.packageSha256});
  assert.deepEqual(delivery.files['publisher-integration.csv'],result.files['publisher-integration.csv']);
  const corrupted={...result,files:{...result.files,'publisher-integration.csv':new TextEncoder().encode('tampered mapping')}};
  await assert.rejects(describeCandidate('test-site',corrupted));
});

test('publisher values equal to a logical GAM code remain literal publisher values',async()=>{
  const snapshot=regressionSnapshot(ID_CASES[0]),config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.publisherCompatibility.units.P1.position='P1';snapshot.config.config_json=JSON.stringify(config);
  const result=await makeCandidate(snapshot);
  for(const name of ['ads.js','ads.min.js']){
    const page=publisherPage(decode(result.files[name]),{units:[{...UNIT,domId:ID_CASES[0]}],lexical:{category:'P1',pageType:'P1'}}).run();
    page.consent(decided());await page.clock.tick(3000);assert.equal(page.wire.length,1);
    assert.equal(page.wire[0].position,'P1');assert.deepEqual(page.wire[0].page.category,['P1']);assert.deepEqual(page.wire[0].page.pageType,['P1']);assert.deepEqual(page.wire[0].page.page_type,['p1']);
    assert.deepEqual(page.errors,[]);
  }
});

test('Sticky uses the escaped physical publisher ID and retains its original GAM identity',async()=>{
  const domId='sticky[bar]&<pane>',unit={...NOVOSTI_UNITS.find(unit=>unit.code==='Sticky'),domId},snapshot=novostiFixture({units:[unit]});
  const config=JSON.parse(snapshot.config.config_json);config.runtimeControls.publisherCompatibility.units.Sticky={domId,gamCode:'Sticky',position:'Adhesion'};snapshot.config.config_json=JSON.stringify(config);
  const result=await makeCandidate(snapshot);
  assert(decode(result.files['sticky.css']).includes('#sticky\\[bar\\]\\&\\<pane\\>'));
  for(const name of ['ads.js','ads.min.js']){
    const page=publisherPage(decode(result.files[name]),{units:[unit]}).run();page.consent(decided());await page.clock.tick(3000);
    assert.equal(page.wire.length,1);assert.equal(page.wire[0].path,'/34670701/novosti.rs/Sticky');assert.equal(page.wire[0].position,'Adhesion');
    assert.equal(page.nodes[0].id,domId);assert.deepEqual(page.errors,[]);assert.deepEqual(page.forbidden,[]);assert.deepEqual(page.fetches,[]);
  }
});
