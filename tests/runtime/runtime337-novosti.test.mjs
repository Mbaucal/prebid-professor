import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash, webcrypto} from 'node:crypto';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-337-manifest.mjs';
import {previewInput} from '../../worker/runtime-337/snapshot.mjs';
import {compileRuntime337} from '../../worker/runtime-337/compiler.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-337/artifact-candidate.mjs';
import {descriptor as previous} from '../../.generated/runtime-3303-manifest.mjs';
import {runtime3303Source} from '../../scripts/prepare-runtime3303.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate,saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {isolatedStore} from '../support/isolated-draft-store.mjs';
import {verifyDeliveryZip} from '../../worker/test-workspace/deployment-contract.mjs';
import {zipSync} from 'fflate';
import {bidCachePage, decided} from './bid-cache323-page.mjs';
import {NOVOSTI_STAMP, NOVOSTI_UNITS, NOVOSTI_MAPS, NOVOSTI_WIDTHS, NOVOSTI_REFRESH_BUCKETS,
  novostiFixture, novostiExpectedSizes} from '../support/novosti-compatibility-fixture.mjs';

const plain = value => JSON.parse(JSON.stringify(value));
const decode = value => new TextDecoder().decode(value);
const oneUnit = code => NOVOSTI_UNITS.filter(unit=>unit.code===code);
const expectedUnit = path => NOVOSTI_UNITS.find(unit=>unit.gamPath===path);
const normalized = (snapshot = novostiFixture()) => previewInput(snapshot, descriptor, NOVOSTI_STAMP);
const generated = (snapshot = novostiFixture()) => compileRuntime337(normalized(snapshot)).adsJs;
let packagePromise;
const artifact = () => packagePromise ??= buildArtifactCandidate({snapshot:novostiFixture(),pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});

/** Execute the actual emitted program using the existing clock/CMP/GPT fixture.
 * DOM additions only model identity and visibility; native CSS layout is covered
 * by the separate Playwright check. All ad events and clocks are synthetic.
 */
function pageFixture(source, {width=1440, units=NOVOSTI_UNITS, lexical, keywords={}, duplicates=[]} = {}) {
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
        page:Object.fromEntries(['category','subcategory','pageType','articleId','articleTags','adTest'].map(key=>[key,service.getTargeting(key)]))});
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

test('Novosti fixture keeps all 28 stable codes and all 8 source maps',()=>{
  assert.equal(NOVOSTI_UNITS.length,28);assert.equal(new Set(NOVOSTI_UNITS.map(unit=>unit.code)).size,28);
  assert.equal(Object.keys(NOVOSTI_MAPS).length,8);assert.equal(NOVOSTI_UNITS.filter(unit=>unit.type==='ATF').length,6);
  assert.equal(NOVOSTI_UNITS.find(unit=>unit.code==='Sticky').domId,'Adhesion');
  assert.equal(NOVOSTI_UNITS.find(unit=>unit.code==='Citulje_P1').position,'citulje');
});

test('3.37 alias normalization never mutates saved codes, maps or configuration',()=>{
  const snapshot=novostiFixture(),before=structuredClone(snapshot),input=normalized(snapshot);
  assert.deepEqual(snapshot,before);assert.equal(input.core.generatorProfileId,'ad-runtime-3.37.0');
  assert(input.core.explicitUnits.some(unit=>unit.id==='Adhesion'));
  assert(!input.core.explicitUnits.some(unit=>unit.id==='Sticky'));
  assert.equal(input.options.sticky.bottomAdUnitId,'Adhesion');
  assert.equal(input.options.enablePrebid,false);assert(!Object.hasOwn(input,'countrySignal'));
});

test('3.37 compatibility remains an explicit choice',()=>{
  const disabled=generated(novostiFixture({compatibility:false}));
  assert.doesNotMatch(disabled,/citulje\.novosti\.rs/);
  const page=pageFixture(disabled,{units:NOVOSTI_UNITS.map(unit=>({...unit,domId:unit.code}))}).run();
  assert(page.gptSlots().some(slot=>slot.getAdUnitPath()==='/34670701/novosti.rs/Sticky'));
});

test('3.37 discovers the known publisher IDs without requiring new wrapper classes',async()=>{
  const units=oneUnit('Billboard'),page=pageFixture(generated(novostiFixture({units})),{units});
  page.nodes[0].className='publisher-existing-placement';
  page.run();page.consent(decided());await page.clock.tick(3000);
  assert.equal(page.wire.filter(row=>row.path.endsWith('/Billboard')).length,1);
  assert.equal(page.nodes[0].className,'publisher-existing-placement');
  assert.deepEqual(page.errors,[]);
});

test('the publisher template decides whether Adhesion exists on this page',async()=>{
  const page=pageFixture(generated(),{units:oneUnit('Billboard')}).run();
  page.consent(decided());await page.clock.tick(3000);
  assert.equal(page.document.getElementById('Adhesion'),null);
  assert.equal(page.wire.filter(row=>row.path.endsWith('/Sticky')).length,0);
  assert.equal(page.wire.filter(row=>row.path.endsWith('/Billboard')).length,1);
});

test('both packaged programs preserve 476 source size combinations and the 28 GAM identities',async()=>{
  const result=await artifact();
  for(const name of ['ads.js','ads.min.js']){
    const source=decode(result.files[name]);parse(source,{ecmaVersion:2015});
    for(const width of NOVOSTI_WIDTHS){
      const page=pageFixture(source,{width}).run();await page.clock.tick(50);
      assert.equal(page.wire.length,0,'CMP pending '+name+' '+width);
      const slots=page.gptSlots();
      for(const unit of NOVOSTI_UNITS){
        const slot=slots.find(slot=>slot.getAdUnitPath()===unit.gamPath),expected=novostiExpectedSizes(unit,width);
        if(!expected.length&&!slot)continue; // Original Branding is not defined below 1600px.
        assert(slot,`${name} ${unit.code} ${width}: defined with original GAM path`);
        const rows=(slot.mapping||[]).map(([viewport,sizes])=>({viewport,sizes}));
        const match=rows.sort((a,b)=>b.viewport[0]-a.viewport[0]||b.viewport[1]-a.viewport[1])
          .find(row=>width>=row.viewport[0]&&900>=row.viewport[1]);
        assert.deepEqual(plain(match?.sizes??slot.sizes),expected,`${name} ${unit.code} ${width}`);
      }
      page.consent(decided());await page.clock.tick(3000);
      for(const row of page.wire){
        const unit=expectedUnit(row.path);assert(unit,`${name}: foreign path ${row.path}`);
        assert.equal(row.position,unit.position);assert.equal(row.bucket,'initial');assert.equal(row.count,'0');
      }
      for(const unit of NOVOSTI_UNITS){
        assert.equal(page.wire.filter(row=>row.path===unit.gamPath).length,novostiExpectedSizes(unit,width).length?1:0,
          `${name} ${unit.code} initial ${width}`);
      }
      assert.deepEqual(page.forbidden,[]);assert.equal(page.context.pbjs,page.publisherPrebid);
      assert.deepEqual(page.fetches,[]);assert.deepEqual(page.errors,[]);
    }
  }
});

test('the full package records truthful hashes without publisher libraries or country calls',async()=>{
  const result=await artifact();
  for(const[name,entry]of Object.entries(result.manifest.files))assert.equal(createHash('sha256').update(result.files[name]).digest('hex'),entry.sha256,name);
  for(const name of ['ads.js','ads.min.js','implementation.html'])assert.doesNotMatch(decode(result.files[name]),/\/geo\/v1\/country|prebid-professor|cdn\.id5-sync\.com/);
  assert(!result.files['prebid.js']);
  const described=await describeCandidate(novostiFixture().site.id,result);
  assert(described.descriptor.files.some(file=>file.name==='publisher-integration.csv'));
  const delivered=await verifyDeliveryZip(zipSync(result.files),{siteId:novostiFixture().site.id,packageSha256:described.descriptor.packageSha256});
  assert.deepEqual(delivered.files['publisher-integration.csv'],result.files['publisher-integration.csv']);
  const missing={...result,files:{...result.files}};delete missing.files['publisher-integration.csv'];
  await assert.rejects(describeCandidate(novostiFixture().site.id,missing),/Publisher integration contract/);
  const old={...result,files:{...result.files}},manifest=JSON.parse(decode(old.files['manifest.json']));
  manifest.runtime.runtimeId='ad-runtime-3.30.3';manifest.runtime.runtimeVersion='3.30.3';
  old.files['manifest.json']=new TextEncoder().encode(JSON.stringify(manifest));
  await assert.rejects(describeCandidate(novostiFixture().site.id,old),/Unexpected candidate file set/);
});

test('saved publisher packages reopen with exact mapping and program bytes',async(t)=>{
  const snapshot=novostiFixture();snapshot.site.id='test-site';
  const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
  const fixture=isolatedStore();t.after(()=>fixture.close());
  const saved=await saveDraftRelease(fixture.store,{siteId:'test-site',candidate,actor:'synthetic@example.invalid'});
  const reopened=await readDraftRelease(fixture.store,{siteId:'test-site',releaseId:saved.draft.id});
  assert(reopened);for(const[name,bytes]of Object.entries(candidate.files))assert.deepEqual(reopened.files[name],bytes,name);
});

test('a completely disabled lazy configuration generates and requests normally in both programs',async()=>{
  const units=oneUnit('Billboard'),snapshot=novostiFixture({units});
  snapshot.rules=snapshot.rules.map(rule=>{const value=JSON.parse(rule.rule_json);delete value.lazy;return {...rule,rule_json:JSON.stringify(value)};});
  const config=JSON.parse(snapshot.config.config_json);config.runtimeControls.adPositions={};snapshot.config.config_json=JSON.stringify(config);
  const result=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:NOVOSTI_STAMP});
  assert.doesNotMatch(decode(result.files['ads.js']),/function adWireConfiguredLazy\(/);
  for(const name of ['ads.js','ads.min.js']){
    const page=pageFixture(decode(result.files[name]),{units}).run();page.consent(decided());await page.clock.tick(3000);
    assert.equal(page.wire.length,1,name);assert.equal(page.wire[0].path,'/34670701/novosti.rs/Billboard');assert.deepEqual(page.errors,[]);
  }
});

for(const name of ['ads.js','ads.min.js']){
  test(name+' reads the classic lexical binding and comma-separated article fields before dispatch',async()=>{
    const result=await artifact(),page=pageFixture(decode(result.files[name]),{lexical:{category:'Sport',subcategory:'Fudbal',pageType:'article',articleId:123,articleTags:['A','B']},keywords:{category:'WRONG'}}).run();
    page.context.location.href+='?adTest=fixture';page.consent(decided());await page.clock.tick(3000);
    const row=page.wire.find(row=>row.path.endsWith('/Billboard'));assert(row);
    assert.deepEqual(row.page.category,['Sport']);assert.deepEqual(row.page.subcategory,['Fudbal']);
    assert.deepEqual(row.page.articleId,['123']);assert.deepEqual(row.page.articleTags,['A,B']);
    assert.deepEqual(row.page.pageType,['article']);assert.deepEqual(row.page.adTest,['fixture']);
  });
  test(name+' merges genuinely late lexical keys even after a partial early object',async()=>{
    const result=await artifact(),page=pageFixture(decode(result.files[name]),{lexical:{category:'Sport'}}).run();
    await page.clock.tick(1200);page.keywords({category:'Sport',pageType:'article',articleId:456,articleTags:['late','tag']});
    await page.clock.tick(12000);assert.equal(page.wire.length,0);
    page.consent(decided());await page.clock.tick(3000);
    const row=page.wire.find(row=>row.path.endsWith('/Billboard'));assert(row);
    assert.deepEqual(row.page.articleId,['456']);assert.deepEqual(row.page.articleTags,['late,tag']);
  });
  test(name+' keeps all publisher identities and selects only the visible duplicate',async()=>{
    const result=await artifact(),page=pageFixture(decode(result.files[name]),{duplicates:[{id:'P1',hidden:true,label:'desktop'},{id:'P1',label:'mobile'}]}).run();
    page.consent(decided());await page.clock.tick(3000);
    const copies=page.nodes.filter(node=>node.id==='P1');assert.equal(copies.length,2);
    assert(copies.every(node=>node.className==='wrapperAd'));assert.equal(copies[0].style.display,'none');
    const rows=page.wire.filter(row=>row.path==='/34670701/novosti.rs/P1');assert.equal(rows.length,1);
    const host=page.document.getElementById(rows[0].nativeId);assert(copies[1].contains(host));
  });
  test(name+' deterministically uses the first visible duplicate without a second initial request',async()=>{
    const result=await artifact(),page=pageFixture(decode(result.files[name]),{duplicates:[{id:'P1',label:'first'},{id:'P1',label:'second'}]}).run();
    page.consent(decided());await page.clock.tick(3000);
    const row=page.wire.find(row=>row.path==='/34670701/novosti.rs/P1');assert(row);
    assert(page.nodes.find(node=>node.getAttribute('data-fixture-copy')==='first').contains(page.document.getElementById(row.nativeId)));
    assert.equal(page.wire.filter(row=>row.path==='/34670701/novosti.rs/P1').length,1);
  });
  test(name+' reselects a duplicate before consent without dispatching the hidden original',async()=>{
    const result=await artifact(),page=pageFixture(decode(result.files[name]),{duplicates:[{id:'P1',label:'desktop'},{id:'P1',hidden:true,label:'mobile'}]}).run();
    await page.clock.tick(1000);
    const [desktop,mobile]=page.nodes.filter(node=>node.id==='P1');
    desktop.style.display='none';mobile.style.display='block';page.context.innerWidth=390;page.changed();
    await page.clock.tick(1500);assert.equal(page.wire.length,0);
    page.consent(decided());await page.clock.tick(3000);
    const rows=page.wire.filter(row=>row.path==='/34670701/novosti.rs/P1');assert.equal(rows.length,1);
    assert(mobile.contains(page.document.getElementById(rows[0].nativeId)));
    assert.equal(desktop.id,'P1');assert.equal(mobile.id,'P1');
    assert.deepEqual(page.errors,[]);
  });
  test(name+' retires the old duplicate after resize and ignores its stale render callbacks',async()=>{
    const result=await artifact(),page=pageFixture(decode(result.files[name]),{duplicates:[{id:'P1',hidden:true,label:'desktop'},{id:'P1',label:'mobile'}]}).run();
    page.consent(decided());await page.clock.tick(3000);
    const old=page.wire.find(row=>row.path==='/34670701/novosti.rs/P1');assert(old);
    const [desktop,mobile]=page.nodes.filter(node=>node.id==='P1');
    desktop.style.display='block';mobile.style.display='none';page.changed();
    await page.clock.tick(2500);
    const rows=page.wire.filter(row=>row.path==='/34670701/novosti.rs/P1');assert.equal(rows.length,2);
    const current=rows[1];assert.notEqual(current.slot,old.slot);
    assert(desktop.contains(page.document.getElementById(current.nativeId)));
    page.emit('slotRenderEnded',old.slot,{isEmpty:true,size:null});
    page.emit('slotVisibilityChanged',old.slot,{inViewPercentage:0});
    await page.clock.tick(1000);
    assert(page.document.getElementById(current.nativeId)?.isConnected);
    await page.clock.tick(35000);
    assert(page.wire.filter(row=>row.path==='/34670701/novosti.rs/P1').slice(1).every(row=>row.slot===current.slot));
    assert.deepEqual(page.errors,[]);
  });
  test(name+' a pending CMP does not release on timeout and a late reject resumes once',async()=>{
    const result=await artifact(),page=pageFixture(decode(result.files[name])).run();
    for(const decision of [{gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'},
      {cmpStatus:'loaded',eventStatus:'tcloaded',tcString:'scope-unknown'}]){
      page.consent(decision);await page.clock.tick(15000);assert.equal(page.wire.length,0);
    }
    page.consent(decided('synthetic-reject',{purpose:{consents:{1:false,3:false,4:false}},vendor:{consents:{755:false}}}));
    await page.clock.tick(3000);
    assert.equal(page.wire.filter(row=>row.path.endsWith('/Billboard')).length,1);
    assert.deepEqual(page.forbidden,[]);assert.deepEqual(page.fetches,[]);assert.deepEqual(page.errors,[]);
  });
  test(name+' pxAdClosed permanently stops a duplicated Sticky and prevents resize revival',async()=>{
    const result=await artifact(),units=NOVOSTI_UNITS.filter(unit=>['Billboard','Sticky'].includes(unit.code));
    const page=pageFixture(decode(result.files[name]),{units,duplicates:[{id:'Adhesion',hidden:true,label:'desktop'},{id:'Adhesion',label:'mobile'}]}).run();
    page.consent(decided());await page.clock.tick(3000);
    const requests=()=>page.wire.filter(row=>row.path==='/34670701/novosti.rs/Sticky');
    assert.equal(requests().length,1);
    assert.equal(page.document.getElementById(requests()[0].nativeId).parentElement.getAttribute('data-fixture-copy'),'mobile');
    page.context.dispatchEvent(new page.context.Event('pxAdClosed'));
    await page.clock.tick(95000);assert.equal(requests().length,1);
    const [desktop,mobile]=page.nodes.filter(node=>node.id==='Adhesion');
    desktop.style.display='block';mobile.style.display='none';page.changed();
    await page.clock.tick(35000);assert.equal(requests().length,1);
    assert.equal(desktop.id,'Adhesion');assert.equal(mobile.id,'Adhesion');assert.deepEqual(page.errors,[]);
  });
}

test('runtime metadata rewriting preserves publisher GAM codes and position literals that resemble old version IDs',async()=>{
  const units=oneUnit('Billboard'),snapshot=novostiFixture({units}),config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.publisherCompatibility.units.Billboard={gamCode:'3.30.3',position:'ad-runtime-3.30.3'};
  snapshot.config.config_json=JSON.stringify(config);
  const page=pageFixture(generated(snapshot),{units}).run();page.consent(decided());await page.clock.tick(3000);
  assert.equal(page.wire.length,1);assert.equal(page.wire[0].path,'/34670701/novosti.rs/3.30.3');
  assert.equal(page.wire[0].position,'ad-runtime-3.30.3');assert.deepEqual(page.errors,[]);
});

test('actual timed GAM requests cover all eight legacy refresh buckets in order',async()=>{
  const snapshot=novostiFixture({units:oneUnit('Billboard')}),page=pageFixture(generated(snapshot),{units:oneUnit('Billboard')}).run();
  page.consent(decided());await page.clock.tick(850000);
  const requests=page.wire.filter(row=>row.path.endsWith('/Billboard'));
  assert.deepEqual([...new Set(requests.map(row=>row.bucket))],NOVOSTI_REFRESH_BUCKETS);
  for(let i=0;i<requests.length;i++)assert.equal(requests[i].count,String(i));
  for(let i=1;i<requests.length;i++)assert(requests[i].at-requests[i-1].at>=30000,'minimum wall-clock gap');
  assert.deepEqual(page.forbidden,[]);assert.deepEqual(page.errors,[]);
});

test('3.30.3 frozen source identity remains unchanged',async()=>{
  const source=await runtime3303Source(process.cwd());
  assert.equal(source.codeSha256,'58724762bb1fa7bccd89efea31fe870d5b1faf829c5df3f73af46956d834776f');
  assert.equal(previous.codeSha256,source.codeSha256);
});
