/** Independent original-inventory fixtures. Never patches generated programs. */
import {readFileSync} from 'node:fs';
const read=path=>JSON.parse(readFileSync(new URL('./runtime339-reference/'+path,import.meta.url),'utf8'));
export const STAMP='20261220_120000';
const clone=x=>structuredClone(x);
const refresh=enabled=>({enabled,minSeconds:30,minViewPct:70,requirePreviousViewable:false,checkEveryMs:1000,exitViewPct:69,accumulateViewTime:false,minGapSeconds:30,maxRefreshes:20,schedule:{mode:'fixed',fixedSeconds:30,firstSeconds:30,nextSeconds:30}});
export function publisherSnapshot(name){
 const ref=read(name+'/inventory.json'),biz=name==='biz'?read('biz/baseline/config.json'):null;
 const policy={};for(const code of ref.branding)policy[code]={centering:'publisher-css',recoverEmptyFixedParent:true};policy.P1={centering:'center'};
 const maps=[],units=[];
 for(const[dom,unit]of Object.entries(ref.units)){
  const gate=ref.effectiveActivation[dom]||{},min=gate.minWidth??unit.min??0,max=gate.maxWidthExclusive??(unit.max==null?null:unit.max+1);
  const rows=clone(ref.maps[unit.map]).map(([viewport,sizes])=>({viewport,sizes})).sort((a,b)=>a.viewport[0]-b.viewport[0]);
  const probes=new Set(rows.map(r=>r.viewport[0]));probes.add(0);if(min)probes.add(min);if(max!==null)probes.add(max);
  const effective=[...probes].sort((a,b)=>a-b).map(w=>({viewport:[w,0],sizes:w<min||max!==null&&w>=max?[]:clone(rows.filter(r=>r.viewport[0]<=w).at(-1)?.sizes||[])}));
  const key='Original_'+unit.map+'_'+min+'_'+(max??'all');if(!maps.some(m=>m.name===key))maps.push({name:key,map_json:JSON.stringify(effective)});
  units.push({code:unit.gam,type:unit.type,media_type:'banner',enabled:1,size_map_key:key,sort_order:units.length+1});
 }
 const compatibility={schemaVersion:1,enabled:true,keywordSource:'global-binding',duplicateDomIds:'visible-only',sendPosition:true,legacyRefreshBucket:true,articleTagsMode:'multiple',fallbackToTags:true,units:{Sticky:{domId:'Adhesion',gamCode:'Sticky',position:'Adhesion'}}};
 const controls={...(biz?{...biz.options}:{}),sticky:{bottomAdUnitId:'Sticky',topAdUnitId:'',refreshSeconds:30},adContainerSelector:'.wrapperAd',floors:{enabled:false},currencyConversion:{enabled:false},containerRecovery:{enabled:true},layoutPolicies:policy,publisherCompatibility:compatibility,consentLifecycle:{mode:'recover',stallAfterMs:30000},output:{cleanComments:true}};
 const rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:1500,cmpTimeout:8000,refresh:{...refresh(true),minViewPct:ref.minViewPct,exitViewPct:ref.minViewPct-1}})},{rule_key:'__ATF__',rule_json:JSON.stringify({lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}})},{rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:name==='alo'?500:350,renderMarginPx:name==='alo'?500:350}})}];
 for(const dom of ref.branding)rules.push({rule_key:dom,rule_json:JSON.stringify({refresh:refresh(false)})});
 // ALO legacy QA has explicit per-position refresh exceptions recorded by its source harness.
 for(const[dom,seconds]of Object.entries(ref.effectiveSeconds))if(!ref.branding.includes(dom)&&seconds!==30)rules.push({rule_key:ref.units[dom].gam,rule_json:JSON.stringify({refresh:{...refresh(seconds!==null),minSeconds:seconds??30,minGapSeconds:seconds??30,schedule:{mode:'fixed',fixedSeconds:seconds??30}}})});
 return {site:{id:'qualification339-'+name,name:name+' original QA inventory',domain:name+'.fixture.invalid',gam_path:ref.root},config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:controls})},maps,units,rules,bidders:[],overrides:[]};
}
export function genericSnapshot(){
 return {site:{id:'qualification339-generic',name:'Renamed controls',domain:'renamed-publisher.fixture.invalid',gam_path:'/76543210/renamed-root/'},config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{adContainerSelector:'.promo-carrier',sticky:{bottomAdUnitId:'',topAdUnitId:''},floors:{enabled:false},currencyConversion:{enabled:false},containerRecovery:{enabled:true},layoutPolicies:{Rail_A:{centering:'publisher-css',recoverEmptyFixedParent:true},Rail_B:{centering:'publisher-css',recoverEmptyFixedParent:true},Rectangle:{centering:'center'}},publisherCompatibility:{schemaVersion:1,enabled:true,keywordSource:'global-binding',duplicateDomIds:'visible-only',sendPosition:true,legacyRefreshBucket:true,articleTagsMode:'multiple',fallbackToTags:true,units:{Rail_A:{domId:'promo-left',gamCode:'InventoryA',position:'left-rail'},Rail_B:{domId:'promo-right',gamCode:'InventoryB',position:'right-rail'},Rectangle:{domId:'story-box',gamCode:'RectC',position:'story'},InheritedRectangle:{domId:'story-inherited',gamCode:'InheritedD',position:'inherited'}}},consentLifecycle:{mode:'recover',stallAfterMs:30000},output:{cleanComments:true}}})},units:[['Rail_A','Rail'],['Rail_B','Rail'],['Rectangle','Rect'],['InheritedRectangle','Rect']].map(([code,map],i)=>({code,type:'ATF',media_type:'banner',enabled:1,size_map_key:map,sort_order:i+1})),maps:[{name:'Rail',map_json:JSON.stringify([{viewport:[0,0],sizes:[[2,1],[120,600],[160,600],[300,600]]}])},{name:'Rect',map_json:JSON.stringify([{viewport:[0,0],sizes:[[120,600],[300,250]]}])}],rules:[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:1500,cmpTimeout:8000,refresh:refresh(false)})}],bidders:[],overrides:[]};
}
