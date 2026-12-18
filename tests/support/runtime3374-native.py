"""Local demand only. The nested owned DOM models GPT; it is not a real SDK."""
import html
import json
import time

DECIDED={'gdprApplies':True,'cmpStatus':'loaded','eventStatus':'useractioncomplete','tcString':'local-reject',
         'purpose':{'consents':{'1':False,'3':False,'4':False}},'vendor':{'consents':{'755':False}}}
STUB=r'''(() => {
 const log=window.__fixture={slots:[],wire:[],destroyed:[],errors:[],forbidden:[],listeners:[]};
 addEventListener('error',e=>log.errors.push(String(e.error||e.message)));
 addEventListener('unhandledrejection',e=>log.errors.push(String(e.reason)));
 const events=new Map(),pageKeys=new Map();
 const emit=(type,value)=>{for(const fn of events.get(type)||[])fn(value);};
 const service={addEventListener(n,fn){if(!events.has(n))events.set(n,[]);events.get(n).push(fn);return this;},
 removeEventListener(){},enableSingleRequest(){},setCentering(){},collapseEmptyDivs(){},disableInitialLoad(){},setPrivacySettings(){},
 getSlots:()=>log.slots.slice(),getTargeting:k=>pageKeys.get(k)||[],getTargetingKeys:()=>[...pageKeys.keys()],
 setTargeting(k,v){pageKeys.set(k,[].concat(v).map(String));return this;},clearTargeting(k){pageKeys.delete(k);return this;},
 refresh(slots){for(const slot of slots||[]){
  const host=document.getElementById(slot.id),empty=window.__empty===true;
  let outer=host;while(outer?.parentElement?.classList.contains('wrapperAd'))outer=outer.parentElement;
  const row={nativeId:slot.id,path:slot.path,copy:host?.closest('[data-copy]')?.dataset.copy||null,
    hostWidthBeforeFill:host?.getBoundingClientRect().width??null,outerWidthBeforeFill:outer?.getBoundingClientRect().width??null,
    outerMinWidthBeforeFill:outer?.style.minWidth??null,
    sizes:structuredClone(slot.sizes),mapping:structuredClone(slot.mapping),targeting:Object.fromEntries(slot.keys),at:Date.now()};
  log.wire.push(row);emit('slotRequested',{slot});
  if(host&&!empty){
   host.querySelectorAll('[data-fixture-gpt]').forEach(e=>e.remove());
   const root=document.createElement('div');root.id='google_ads_'+slot.id+'__container__';root.dataset.fixtureGpt='';
   root.style.cssText='display:inline-block;width:300px;height:250px;';
   const wrapper=document.createElement('div');wrapper.id='google_ads_'+slot.id+'__inner';wrapper.style.cssText='width:300px;height:250px;';
   const frame=document.createElement('iframe');frame.id='google_ads_iframe_'+slot.id+'_0';frame.width='300';frame.height='250';frame.style.cssText='border:0;vertical-align:bottom';
   frame.srcdoc='<!doctype html><title>Local synthetic demand</title>';wrapper.append(frame);root.append(wrapper);host.append(root);
  }
  setTimeout(()=>{emit('slotResponseReceived',{slot});emit('slotRenderEnded',{slot,isEmpty:empty,size:empty?null:[300,250]});
   if(!empty){emit('slotOnload',{slot});emit('impressionViewable',{slot});}},20);
 }}};
 const makeSlot=(path,sizes,id)=>{const keys=new Map();const slot={id,path,sizes,keys,mapping:[],addService(){return this;},
  defineSizeMapping(rows){this.mapping=rows;return this;},setConfig(c){for(const[k,v]of Object.entries(c?.targeting||{}))v===null?keys.delete(k):keys.set(k,[].concat(v).map(String));return this;},
  setTargeting(k,v){keys.set(k,[].concat(v).map(String));return this;},clearTargeting(k){keys.delete(k);return this;},getTargeting:k=>keys.get(k)||[],getTargetingKeys:()=>[...keys.keys()],
  getSlotElementId:()=>id,getAdUnitPath:()=>path,getSizes:()=>sizes,getResponseInformation:()=>null,getHtml:()=>''};log.slots.push(slot);return slot;};
 window.__heldCmd=[];window.googletag={apiReady:true,pubadsReady:true,cmd:{push:fn=>window.__holdCmd?__heldCmd.push(fn):fn()},pubads:()=>service,companionAds:()=>service,enableServices(){},setConfig(){},display(){},
  sizeMapping(){const rows=[];return{addSize(v,s){rows.push([v,s]);return this;},build:()=>rows};},defineSlot:makeSlot,
  defineOutOfPageSlot:(p,id)=>makeSlot(p,[[1,1]],String(id)),destroySlots(slots){for(const s of slots||[]){log.destroyed.push(s);const i=log.slots.indexOf(s);if(i>=0)log.slots.splice(i,1);}return true;},
  enums:{OutOfPageFormat:{INTERSTITIAL:5,BOTTOM_ANCHOR:3,TOP_ANCHOR:2}}};
 window.__emitGpt=emit;window.__tcfapi=(cmd,v,cb)=>{if(cmd==='addEventListener')log.listeners.push(cb);};
 window.__cmp=(data,success=true)=>log.listeners.forEach(cb=>cb(data,success));
 window.pbjs={que:{push(){log.forbidden.push('queue');}},requestBids(){log.forbidden.push('auction');},setConfig(){log.forbidden.push('config');},onEvent(){log.forbidden.push('event');},getUserIdsAsync(){log.forbidden.push('ids');}};
 window.__originalPb=pbjs;
})();'''
OBSERVER_SPY=r'''() => {
 window.__roRecords=[];const Native=ResizeObserver;
 window.ResizeObserver=class extends Native{
  constructor(fn){super(fn);this.record={targets:new Set()};__roRecords.push(this.record);}
  observe(node,options){this.record.targets.add(node);return super.observe(node,options);}
  unobserve(node){this.record.targets.delete(node);return super.unobserve(node);}
  disconnect(){this.record.targets.clear();return super.disconnect();}
 };
}'''

def box(dom,copy='active',kind='flex',style='',slot_style='',attrs='',carrier='carrier'):
    return f'<section class="{carrier}" data-copy="{copy}" style="display:{kind};justify-content:center;align-items:center;{style}" {attrs}><div id="{html.escape(dom,quote=True)}" class="wrapperAd" style="{slot_style}"></div></section>'

def advance(page,ms=500):
    page.wait_for_timeout(35)
    page.clock.run_for(ms)
    page.wait_for_timeout(35)
    page.clock.run_for(100)

def requests(page,path):
    return page.evaluate('p=>__fixture.wire.filter(r=>r.path===p).map(r=>r.copy)',path)

def await_requests(page,path,expected):
    """Bounded positive settlement, before any subsequent DOM mutation."""
    deadline=time.monotonic()+1.5
    while True:
        actual=requests(page,path)
        if actual==expected:return actual
        if len(actual)>len(expected) or time.monotonic()>=deadline:
            raise AssertionError(f'Expected {expected}; observed {actual}')
        advance(page,80)

def scenario(browser,source,profile,case,width=1366,fallback=False,baseline=False):
    dom=profile['dom'];path=profile['path'];lazy=profile['lazyDom'];lazy_path=profile['lazyPath']
    body=box(dom);extra_css='';action=None;expected=['active'];late_expected=None
    if case=='block':body=box(dom,kind='block')
    elif case=='fixed-positive':body=box(dom,slot_style='width:300px;min-width:40px;height:250px')
    elif case.startswith('legacy-'):
        attr=case.removeprefix('legacy-')if case in ['legacy-data-slot','legacy-data-ad','legacy-data-gpt']else'data-slot'
        value='unconfigured-attribute'if case=='legacy-unknown'else dom
        body=box(dom).replace('id="'+html.escape(dom,quote=True)+'"',attr+'="'+html.escape(value,quote=True)+'"')
        if case=='legacy-unknown':expected=[]
    elif case=='different-class':body=box(dom,carrier='publisher-unrelated-class')
    elif case=='no-class':body=box(dom,carrier='')
    elif case=='grid':body=box(dom,kind='grid',style='justify-content:normal;justify-items:center')
    elif case=='ambiguous-grid':body=box(dom,kind='grid',style='justify-items:center');expected=[]
    elif case=='closed-grid':body=box(dom,kind='grid',style='width:640px;grid-template-columns:0px 640px;justify-content:normal;overflow:hidden');expected=[]
    elif case=='auto-closed-grid':body=box(dom,kind='grid',style='width:640px;grid-template-columns:auto 640px;justify-content:normal;overflow:hidden');expected=[]
    elif case=='inline-flex':body=box(dom,kind='inline-flex',style='min-width:700px')
    elif case=='natural-copy':body=box(dom,'empty')+box(dom,'natural',kind='block');expected=['natural']
    elif case=='duplicate-recovery-ownership':body=box(dom,'first')+box(dom,'second');expected=['first']
    elif case=='hidden-copy':body=box(dom,'hidden',style='display:none')+box(dom)
    elif case in ['display-none','visibility-hidden','visibility-collapse','opacity-zero','content-visibility','hidden-attribute','slot-hidden']:
        expected=[]
        styles={'display-none':'display:none','visibility-hidden':'visibility:hidden','visibility-collapse':'visibility:collapse','opacity-zero':'opacity:0','content-visibility':'content-visibility:hidden'}
        body=box(dom,style=styles.get(case,''),attrs='hidden'if case=='hidden-attribute'else'',slot_style='visibility:hidden'if case=='slot-hidden'else'')
    elif case in ['width-zero','max-width-zero','inline-size-zero','calc-zero','variable-zero','important-zero','stylesheet-zero','media-zero','empty-zero']:
        expected=[]
        styles={'width-zero':'width:0;overflow:hidden','max-width-zero':'max-width:0;overflow:hidden','inline-size-zero':'inline-size:0;overflow:hidden','calc-zero':'width:calc(1px - 1px);overflow:hidden','variable-zero':'--closed:0px;width:var(--closed);overflow:hidden','important-zero':'width:0!important;overflow:hidden'}
        body=box(dom,slot_style=styles.get(case,''))
        if case=='stylesheet-zero':extra_css='.carrier>.wrapperAd{width:0;overflow:hidden}'
        if case=='media-zero':extra_css='@media(min-width:1100px){.carrier>.wrapperAd{width:0;overflow:hidden}}'
        if case=='empty-zero':extra_css='.carrier>.wrapperAd:empty{width:0;overflow:hidden}'
    elif case=='clipped-parent':body=box(dom,style='width:0;overflow:hidden');expected=[]
    elif case=='padded-zero':body=box(dom,slot_style='width:0;padding:10px;overflow:hidden');expected=[]
    elif case=='padded-max-zero':body=box(dom,slot_style='max-width:0;padding:10px;overflow:hidden');expected=[]
    elif case=='subpixel-max-width':body=box(dom,slot_style='max-width:0.5px;overflow:hidden');expected=[]
    elif case=='subpixel-parent-space':body=box(dom,style='width:0.5px;overflow:hidden');expected=[]
    elif case=='grid-percent-limit':body=box(dom,kind='grid',style='width:640px;grid-template-columns:320px 320px;justify-content:normal;justify-items:start',slot_style='display:inline-block;max-width:0.2%');expected=[]
    elif case=='multicol-percent-limit':body=box(dom,kind='block',style='width:640px;column-count:2;column-gap:0',slot_style='display:inline-block;max-width:0.2%');expected=[]
    elif case=='intrinsic-max-percent':
        body='<section data-copy="active" style="display:flex;justify-content:center;align-items:center"><div style="display:flex;justify-content:center;max-width:100%"><div id="'+html.escape(dom,quote=True)+'" class="wrapperAd" style="max-width:100%"></div></div></section>'
    elif case=='clip-path':body=box(dom,style='clip-path:inset(100%)');expected=[]
    elif case=='disjoint-clips':
        body='<div style="width:80px;overflow:hidden"><div style="width:80px;overflow:hidden;transform:translateX(200px)">'+box(dom,kind='block',slot_style='width:500px;transform:translateX(-200px)')+'</div></div>';expected=[]
    elif case=='animated-zero':body=box(dom,slot_style='animation:closed 1s infinite');extra_css='@keyframes closed{from{width:0px}to{width:0px}}';expected=[]
    elif case=='animated-height-zero':body=box(dom,slot_style='width:300px;height:auto;overflow:hidden;animation:closed 10s infinite');extra_css='@keyframes closed{from{height:0px}to{height:0px}}';expected=[]
    elif case=='opaque-css':body=box(dom);extra_css='.carrier{width:700px}';expected=[];fallback=True
    elif case=='unknown-id':body=box('unknown-publisher-placement');expected=[]
    elif case=='no-active-size':width=1920;expected=[]
    elif case=='reveal':body=box(dom,style='display:none');expected=[];action="document.querySelector('section').style.display='flex'";late_expected=['active']
    elif case=='parent-width':body=box(dom,style='width:0;overflow:hidden');expected=[];action="document.querySelector('section').style.width='700px'";late_expected=['active']
    elif case=='cssom-parent-width':body=box(dom);extra_css='.carrier{width:0;overflow:hidden}';expected=[];action="document.getElementById('fixture-css').sheet.cssRules[1].style.width='700px'";late_expected=['active']
    elif case=='late':body='';expected=[];action='document.body.insertAdjacentHTML("afterbegin",'+json.dumps(box(dom))+')';late_expected=['active']
    elif case=='lazy':body='<div style="height:2300px"></div>'+box(lazy);expected=[];path=lazy_path
    elif case=='cmp-timeout':expected=[]
    elif case in ['queued-zero','queued-unknown-id','queued-known-id']:expected=[]
    elif case=='duplicate-switch':
        body=box(dom,'mobile',carrier='mobile-copy')+box(dom,'desktop',carrier='desktop-copy');width=390
        extra_css='.desktop-copy{display:none!important}@media(min-width:992px){.desktop-copy{display:flex!important}.mobile-copy{display:none!important}}';expected=['mobile']
    elif case in ['no-fill','no-fill-shrink']:pass
    elif case in ['cleanup','publisher-overwrite','filled-geometry','repeat-scans','filled-shrink','observer-cleanup','diagnostics']:pass
    else:
        if case!='flex':raise ValueError(case)
    if baseline:
        assert case in ['flex','width-zero']
        expected=['active']if profile['mode']=='standard'else[]
    row={'case':case,'fallback':fallback,'width':width,'passed':False,'networkAttempts':0,'baseline':baseline}
    context=browser.new_context(offline=True,service_workers='block',viewport={'width':width,'height':950})
    page=context.new_page();issues=[];page.on('pageerror',lambda e:issues.append(str(e)))
    context.route('**/*',lambda route:(row.__setitem__('networkAttempts',row['networkAttempts']+1),route.abort()))
    try:
        page.set_content('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style id="fixture-css">body{margin:0}'+extra_css+'</style></head><body>'+body+'<div style="height:1600px"></div></body></html>')
        row['widthsBeforeWrapper']=page.evaluate('id=>[...document.querySelectorAll("[id]")].filter(e=>e.id===id).map(e=>e.getBoundingClientRect().width)',dom)
        if case.startswith('legacy-'):
            assert page.evaluate('document.querySelector(".wrapperAd").id')=='','Legacy fixture already had an ID'
            assert page.evaluate('document.querySelector(".wrapperAd").getBoundingClientRect().width')==0,'Legacy fixture must start0px'
        if case in ['flex','different-class','no-class','grid','inline-flex','filled-geometry','repeat-scans','cleanup','publisher-overwrite','filled-shrink','no-fill-shrink','observer-cleanup','diagnostics','no-fill','intrinsic-max-percent']:
            assert 0 in row['widthsBeforeWrapper'],'Fixture no longer starts at actual0px'
        if case in ['grid-percent-limit','multicol-percent-limit']:
            assert row['widthsBeforeWrapper']==[0],'Fractional containing-block fixture must start empty0px'
        page.clock.install();page.add_script_tag(content=STUB)
        page.evaluate('v=>window.__empty=v',case in ['no-fill','no-fill-shrink'])
        if case=='observer-cleanup':page.evaluate(OBSERVER_SPY)
        if fallback:page.evaluate("Object.defineProperty(Element.prototype,'computedStyleMap',{value:undefined,configurable:true})")
        if case=='opaque-css':page.evaluate("Object.defineProperty(document.getElementById('fixture-css').sheet,'cssRules',{get(){throw new DOMException('Opaque author CSS','SecurityError')}})")
        page.add_script_tag(content="let adsKeywords={category:'Synthetic'};window.adsKeywords={category:'Synthetic'};")
        page.add_script_tag(content=source);advance(page,900)
        assert not page.evaluate('__fixture.wire.length'),'Request before CMP'
        if case=='cmp-timeout':
            page.evaluate("__cmp({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'})");advance(page,12000)
            assert not page.evaluate('__fixture.wire.length'),'Timeout granted consent'
            page.evaluate("__cmp({cmpStatus:'loaded',eventStatus:'useractioncomplete',tcString:'unknown'})");advance(page,1000)
            assert not page.evaluate('__fixture.wire.length'),'Unknown scope granted consent'
        else:
            if case in ['queued-zero','queued-unknown-id','queued-known-id']:page.evaluate('window.__holdCmd=true')
            page.evaluate('data=>__cmp(data)',DECIDED);advance(page,900)
            if expected:await_requests(page,path,expected)
            else:assert requests(page,path)==expected,requests(page,path)
        row['initial']=requests(page,path)
        if case in ['queued-zero','queued-unknown-id','queued-known-id']:
            assert page.evaluate('__heldCmd.length>0'),'Queued dispatch fixture did not intercept any native command'
            row['atomicDelivery']=page.evaluate('''args=>{
              const saved=setTimeout,zero=[];window.setTimeout=function(fn,ms,...args){if(Number(ms||0)===0){zero.push(()=>fn(...args));return-9999;}return saved(fn,ms,...args);};
              try{const commands=__heldCmd.splice(0);__holdCmd=false;for(const fn of commands)fn();}finally{window.setTimeout=saved;}
              if(!zero.length)throw Error('No final consent delivery callback intercepted');
              window.__renamedNode=document.getElementById(args.dom);
              if(args.kind==='queued-zero')__renamedNode.style.width='0px';else __renamedNode.id=args.replacement;
              for(const fn of zero)fn();return{callbacks:zero.length,wiresBeforeObserver:__fixture.wire.length};
            }''',{'dom':dom,'kind':case,'replacement':lazy if case=='queued-known-id'else'publisher-unknown'})
            assert row['atomicDelivery']['wiresBeforeObserver']==0,'Changed geometry/identity admitted before observer turn'
            advance(page,500);assert requests(page,path)==[],'Old binding admitted after publisher change'
            if case=='queued-known-id':path=lazy_path;await_requests(page,path,['active'])
            else:
                assert page.evaluate('__fixture.wire.length')==0,'Unknown identity or closed geometry requested'
                if case=='queued-zero':page.evaluate('id=>document.getElementById(id).style.width=""',dom)
                else:page.evaluate('id=>__renamedNode.id=id',dom)
                advance(page,900);await_requests(page,path,['active'])
        if action:
            page.evaluate('()=>{'+action+'}');advance(page,700)
            await_requests(page,path,late_expected);row['beforeResize']=requests(page,path)
        if case=='lazy':
            page.evaluate('id=>{const e=document.getElementById(id);scrollTo(0,e.offsetTop-innerHeight-370)}',lazy);advance(page,700)
            assert requests(page,path)==[],'Lazy request beyond350px'
            page.evaluate('id=>{const e=document.getElementById(id);scrollTo(0,e.offsetTop-innerHeight-330)}',lazy);advance(page,700)
            await_requests(page,path,['active'])
        if case=='duplicate-switch':
            page.evaluate("window.__first=__fixture.slots.find(s=>s.path==="+json.dumps(path)+")")
            for target,want in [(1366,['mobile','desktop']),(390,['mobile','desktop','mobile'])]:
                page.set_viewport_size({'width':target,'height':950});advance(page,900);await_requests(page,path,want)
            assert page.evaluate('__fixture.destroyed.includes(__first)'),'Old native slot not retired'
            before=requests(page,path);page.evaluate("__emitGpt('slotRenderEnded',{slot:__first,isEmpty:true,size:null})");advance(page,1000)
            assert requests(page,path)==before,'Stale event changed current slot'
        if case in ['filled-geometry','duplicate-recovery-ownership','intrinsic-max-percent']:
            geometry=page.evaluate('id=>{const host=document.getElementById(id);const frame=host.querySelector("iframe");const p=host.closest("section");return {host:host.getBoundingClientRect().toJSON(),frame:frame.getBoundingClientRect().toJSON(),parent:p.getBoundingClientRect().toJSON(),scroll:document.documentElement.scrollWidth,viewport:innerWidth}}',dom)
            assert geometry['frame']['width']==300 and geometry['frame']['height']==250,geometry
            assert abs((geometry['frame']['left']+150)-(geometry['parent']['left']+geometry['parent']['width']/2))<1,geometry
            assert geometry['scroll']<=geometry['viewport'],geometry
            row['geometry']=geometry
        if case=='duplicate-recovery-ownership':
            owned=page.evaluate('id=>[...document.querySelectorAll("[id]")].filter(e=>e.id===id).map(e=>({min:e.style.minWidth,frames:e.querySelectorAll("iframe").length}))',dom)
            assert len(owned)==2 and owned[0]['frames']==1 and owned[0]['min']in['','1px'] and owned[1]=={'min':'','frames':0},('Recovery touched an inactive duplicate',owned)
        if case in ['natural-copy','hidden-copy']:
            assert page.evaluate('args=>[...document.querySelectorAll("[id]")].filter(e=>e.id===args.id&&e.closest("[data-copy]").dataset.copy!==args.copy).every(e=>!e.style.minWidth&&!e.querySelector("iframe"))',{'id':dom,'copy':expected[0]}),'Unchosen duplicate was altered'
        if case=='no-fill':
            advance(page,65000)
            for _ in range(3):page.evaluate("dispatchEvent(new Event('resize'))");advance(page,200)
            assert requests(page,path)==['active'],'No-fill repeated initial'
        if case in ['filled-shrink','no-fill-shrink']:
            page.evaluate('path=>{window.__kept=__fixture.slots.find(s=>s.path===path);window.__keptFrame=document.getElementById(__kept.id).querySelector("iframe")}',path)
            page.evaluate("document.querySelector('section').style.cssText+=';width:0px;overflow:hidden'");advance(page,1000)
            assert page.evaluate('__fixture.slots.includes(__kept)&&!__fixture.destroyed.includes(__kept)'),'Same physical slot retired on temporary width change'
            assert requests(page,path)==['active'],'Width shrink triggered a new request'
            page.evaluate("document.querySelector('section').style.width='700px'");advance(page,1200)
            assert requests(page,path)==['active'],'Width restoration repeated initial'
            assert page.evaluate('document.getElementById(__kept.id).querySelector("iframe")===__keptFrame'),'Creative identity changed'
        if case=='repeat-scans':
            for _ in range(8):page.evaluate("dispatchEvent(new Event('resize'))");advance(page,100)
            assert requests(page,path)==['active'],'Repeated scan duplicated request'
        if case=='publisher-overwrite':
            page.evaluate('id=>document.getElementById(id).style.minWidth="7px"',dom);advance(page,500)
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            assert page.evaluate('id=>document.getElementById(id).style.minWidth',dom)=='7px','Cleanup overwrote publisher style'
        if case=='cleanup':
            assert page.evaluate('__fixture.wire[0].outerMinWidthBeforeFill')=='1px','No owned probe existed at request'
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            assert page.evaluate('id=>document.getElementById(id).style.minWidth',dom)=='','Owned minimum survived teardown'
        if case=='legacy-id-cleanup':
            assert page.evaluate('document.querySelector(".wrapperAd").id')==dom,'Legacy ID was not assigned'
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            assert page.evaluate('document.querySelector(".wrapperAd").id')=='','Owned legacy ID survived teardown'
        if case=='legacy-id-publisher-change':
            page.evaluate('id=>document.getElementById(id).id="publisher-changed-id"',dom);advance(page,700)
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            assert page.evaluate('document.querySelector(".wrapperAd").id')=='publisher-changed-id','Cleanup overwrote publisher ID'
        if case=='observer-cleanup':
            assert page.evaluate('__roRecords.some(r=>r.targets.size>0)'),'No resize observation established'
            page.evaluate("document.querySelector('section').remove()");advance(page,900)
            assert page.evaluate('__roRecords.every(r=>[...r.targets].every(n=>n.isConnected))'),'Detached nodes retained by ResizeObserver'
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            assert page.evaluate('__roRecords.every(r=>r.targets.size===0)'),'Observer targets survived teardown'
        if case=='diagnostics':
            result=page.evaluate('id=>{const api=__AD_CONTAINER_READINESS;const first=api.inspect(id);const before=JSON.stringify(first);if(first.candidates?.length)first.candidates[0].reason="MUTATED";first.candidates?.push({reason:"MUTATED"});return before===JSON.stringify(api.inspect(id));}',dom)
            assert result,'Diagnostic result aliases mutable runtime state'
        row['final']=requests(page,path)
        if case=='fixed-positive':
            assert page.evaluate('id=>document.getElementById(id).style.minWidth',dom)=='40px','Publisher positive minimum was overwritten'
        final_expected=late_expected if late_expected is not None else expected
        if case=='lazy':final_expected=['active']
        if case=='duplicate-switch':final_expected=['mobile','desktop','mobile']
        if case in ['queued-zero','queued-unknown-id','queued-known-id']:final_expected=['active']
        assert row['final']==final_expected,('Unexpected final count/copy',row['final'],final_expected)
        if case=='unknown-id':
            assert page.evaluate('document.getElementById("unknown-publisher-placement").getBoundingClientRect().width')==0,'Unknown node altered by a global recovery rule'
        if case=='legacy-unknown':
            assert page.evaluate('document.querySelector(".wrapperAd").id===""&&document.querySelector(".wrapperAd").getBoundingClientRect().width===0'),'Unknown legacy attribute mutated publisher DOM'
        if not final_expected and case not in ['cmp-timeout','unknown-id']:
            assert page.evaluate('id=>[...document.querySelectorAll("[id]")].filter(e=>e.id===id).every(e=>!e.style.minWidth)',dom),'Recovery changed a blocked physical copy'
        row['debug']=page.evaluate('id=>window.__AD_CONTAINER_READINESS?.inspect(id)??null',dom)
        if not baseline:assert row['debug'] is not None,'Missing recovery diagnostic'
        wire=page.evaluate('__fixture.wire')
        row['dispatchGeometry']=[{k:r[k]for k in ['nativeId','hostWidthBeforeFill','outerWidthBeforeFill','outerMinWidthBeforeFill']}for r in wire]
        assert all(r['path']==path for r in wire),'Requested a GAM path without a matching scenario DOM'
        assert len(wire)==len(final_expected),'Unexpected global request count'
        if not baseline:assert all(r['hostWidthBeforeFill']>0 and r['outerWidthBeforeFill']>0 for r in wire),'Requested a zero-width host before synthetic fill'
        assert all([1,1]not in r['sizes']for r in wire),'Recovery invented1×1 inventory'
        assert not issues,issues
        assert page.evaluate('pbjs===__originalPb&&!__fixture.forbidden.length&&!__fixture.errors.length'),'Prebid or runtime error'
        assert row['networkAttempts']==0,'Network attempt'
        row['passed']=True
    except Exception as exc:
        row['error']=str(exc)[:1600]
        try:
            row['debug']=page.evaluate('id=>window.__AD_CONTAINER_READINESS?.inspect(id)??null',dom);row['final']=requests(page,path)
            row['failureState']=page.evaluate('''() => ({virtual:Date.now(),wire:__fixture.wire,
              live:__fixture.slots.map(s=>({id:s.id,path:s.path,initial:s.__AD_INITIAL_ATF,lazy:s.__AD_LAZY_WIRED})),
              destroyed:__fixture.destroyed.map(s=>({id:s.id,path:s.path})),readiness:window.__AD_READINESS?.snapshot()})''')
        except Exception:pass
    finally:context.close()
    return row
