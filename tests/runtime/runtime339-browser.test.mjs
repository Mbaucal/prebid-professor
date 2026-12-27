import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readPublisherKeywords} from '../../worker/runtime-339/browser-publisher.mjs';
import {createContainerRecovery} from '../../worker/runtime-339/browser-container.mjs';
import {createLayoutReadiness} from '../../worker/runtime-339/browser-layout.mjs';
import {defaultLayoutPolicy} from '../../shared/container-layout/settings-v2.mjs';
const plain=value=>JSON.parse(JSON.stringify(value));
function keywords(source,options={},lexical=true){const context={source,win:{adsKeywords:lexical?{articleTags:'wrong'}:source},settings:{enabled:true,keywordSource:lexical?'global-binding':'window',articleTagsMode:'multiple',fallbackToTags:true,...options}};vm.createContext(context);return plain(vm.runInContext((lexical?'const adsKeywords=source;':'')+'('+readPublisherKeywords.toString()+')(win,settings)',context));}
for(const[input,expected]of [[{articleTags:' Banke, Krediti, '},['Banke','Krediti']],[{articleTags:['A,B',' C ','','C']},['A,B','C','C']],[{articleTags:[' x ',null,false,0,'']},['x','null','false','0']],[{articleTags:['Biz'],tags:['Drugo']},['Biz']],[{tags:'A,B'},['A','B']],[{articleTags:null,tags:['Biz']},['Biz']],[{articleTags:[],tags:['Drugo']},undefined],[{articleTags:'',tags:['Drugo']},undefined],[{},undefined]])test('articleTags values: '+JSON.stringify(input),()=>{
  const before=structuredClone(input),result=keywords(input);assert.deepEqual(result.articleTags,expected);assert.deepEqual(input,before);
  if(input.articleTags==null&&Object.hasOwn(input,'tags'))assert.equal(Object.hasOwn(result,'tags'),false);else if(Object.hasOwn(input,'tags'))assert.deepEqual(result.tags,input.tags);
});
test('tag options are site-wide, selected source is honored and legacy/additional keys stay unchanged',()=>{
  const source={articleTags:['A,B',' C '],articleId:[1,2],category:['news','money'],custom:'keep',position:'external'};
  assert.deepEqual(keywords(source,{enabled:false},true).articleTags,['A,B','C']);assert.deepEqual(keywords(source,{},false).articleTags,['A,B','C']);
  const legacy=keywords(source,{articleTagsMode:'legacy',fallbackToTags:false});assert.equal(legacy.articleTags,'A,B, C ');assert.equal(legacy.articleId,'1,2');assert.deepEqual(legacy.category,['news','money']);assert.equal(legacy.custom,'keep');
  assert.equal(keywords({tags:['A,B','C']},{articleTagsMode:'legacy'}).articleTags,'A,B,C');
  assert.equal(keywords({tags:'A,B'},{fallbackToTags:false}).articleTags,undefined);
});
class Decl{constructor(values={},priorities={}){this.values={...values};this.priorities={...priorities};}getPropertyValue(key){return this.values[key]||'';}getPropertyPriority(key){return this.priorities[key]||'';}setProperty(key,value,priority=''){this.values[key]=value;this.priorities[key]=priority;}removeProperty(key){delete this.values[key];delete this.priorities[key];}}
const rect=(left,width,height=0)=>({left,right:left+width,top:0,bottom:height,width,height});
const css={display:'block',visibility:'visible',opacity:'1',contentVisibility:'visible',position:'static',overflowX:'visible',overflowY:'visible',transform:'none',clipPath:'none',clip:'auto',contain:'none',animationName:'none',transitionDuration:'0s',paddingLeft:'0px',paddingRight:'0px',paddingTop:'0px',paddingBottom:'0px',maxWidth:'none',maxInlineSize:'none',boxSizing:'content-box',height:'0px'};
function recovery({enabled=true,optIn=true,hidden=false,zero=false,zeroHeight=false,ancestorClip=false,extra=false,pseudo=false,eligible=true,noTyped=false,rules=[],inline={}}={}){
  let mapEligible=eligible;
  const body={nodeType:1,parentElement:null,style:new Decl(),clientWidth:1000,clientHeight:800,computed:{...css},getBoundingClientRect:()=>rect(0,1000,800)};
  const upper={nodeType:1,parentElement:body,style:new Decl(),clientWidth:ancestorClip?0:1000,clientHeight:800,computed:{...css,overflowX:ancestorClip?'hidden':'visible'},getBoundingClientRect:()=>rect(0,ancestorClip?0:1000,800)};
  const node={id:'promo-left',nodeType:1,tagName:'DIV',isConnected:true,hidden:false,style:new Decl(inline),firstChild:null,getClientRects:()=>[{}],computed:{...css}};
  const parent={nodeType:1,tagName:'DIV',parentElement:upper,isConnected:true,style:new Decl(),firstChild:node,computed:{...css,position:'fixed',overflowX:'hidden',overflowY:'auto',display:hidden?'none':'block'}};node.parentElement=parent;
  if(extra){const text={nodeType:3,nodeValue:'publisher content',nextSibling:null};node.nextSibling=text;}else node.nextSibling=null;
  const measured=()=>node.style.getPropertyValue('min-width')==='1px'&&!zero?1:0;
  node.getBoundingClientRect=()=>rect(20,measured());parent.getBoundingClientRect=()=>rect(20,measured());
  Object.defineProperties(node,{clientWidth:{get:measured},clientHeight:{get:()=>0}});Object.defineProperties(parent,{clientWidth:{get:measured},clientHeight:{get:()=>0}});
  for(const element of[node,parent,upper,body]){
    element.matches=selector=>element===node&&!!selector;
    if(!noTyped)element.computedStyleMap=()=>({get:key=>({value:(zero&&element===parent&&key==='width'||zeroHeight&&element===parent&&key==='height')?0:undefined,toString:()=>zero&&element===parent&&key==='width'||zeroHeight&&element===parent&&key==='height'?'0px':key.startsWith('max-')?'none':'auto'})});
  }
  const doc={body,documentElement:body,styleSheets:rules.length?[{cssRules:rules}]:[],adoptedStyleSheets:[],querySelectorAll:()=>[node],addEventListener(){},removeEventListener(){}};
  const win={document:doc,getComputedStyle:(element,pseudoSelector)=>pseudoSelector?{display:'block',content:pseudo?'"authored"':'none'}:{...element.computed,width:element.clientWidth+'px'},setTimeout:()=>1,clearTimeout(){},addEventListener(){},removeEventListener(){}};
  const bindings={'promo-left':{code:'Rail_A',domId:'promo-left'}};
  const helper=createContainerRecovery(win,{enabled,duplicateDomIds:'visible-only',policies:{Rail_A:{recoverEmptyFixedParent:optIn}}},bindings,{sticky:()=>false,eligible:()=>mapEligible,registered:()=>false,wake(){}});
  helper.prepare();return{helper,node,parent,upper,setEligible:value=>mapEligible=value};
}
test('fixed empty parent measurement requires both opt-ins and preserves strict final protections',()=>{
  const positive=recovery();assert.equal(positive.node.style.getPropertyValue('min-width'),'1px');assert.equal(positive.helper.visible(positive.node,'promo-left'),true);assert.equal(positive.helper.provisionalParent('promo-left',positive.parent),true);assert.equal(positive.helper.inspect('Rail_A').candidates[0].fixedParentMeasurement.phase,'remeasured');
  for(const options of[{enabled:false},{optIn:false},{hidden:true},{zero:true},{zeroHeight:true},{ancestorClip:true},{extra:true},{pseudo:true},{eligible:false}]){
    const h=recovery(options);assert.equal(h.node.style.getPropertyValue('min-width'),'',JSON.stringify(options));assert.equal(h.helper.visible(h.node,'promo-left'),false,JSON.stringify(options));
  }
  positive.parent.computed.display='none';positive.helper.prepare();assert.equal(positive.node.style.getPropertyValue('min-width'),'');assert.equal(positive.helper.visible(positive.node,'promo-left'),false);
});
test('map withdrawal, close and later publisher style changes do not leak measurement ownership',()=>{
  const h=recovery();h.setEligible(false);h.helper.prepare();assert.equal(h.node.style.getPropertyValue('min-width'),'');h.setEligible(true);h.helper.prepare();assert.equal(h.node.style.getPropertyValue('min-width'),'1px');h.node.style.setProperty('min-width','7px');h.helper.stop();assert.equal(h.node.style.getPropertyValue('min-width'),'7px');
  const closed=recovery();closed.helper.close('promo-left');assert.equal(closed.node.style.getPropertyValue('min-width'),'');assert.equal(closed.helper.visible(closed.node,'promo-left'),false);
});
test('CSS fallback proves only effective structural auto overrides; explicit zero and ambiguity stay blocked',()=>{
  const rule=(selector,values,priorities={})=>({type:1,selectorText:selector,style:new Decl(values,priorities)});
  for(const rules of [[rule('.host',{width:'300px'}),rule('.auto .host',{width:'auto'})],[rule('.auto .host',{width:'auto'}),rule('.host',{width:'0px'})],[rule('.host',{width:'0px'}),rule('.host',{width:'auto'})]]){
    const h=recovery({noTyped:true,rules});assert.equal(h.helper.visible(h.node,'promo-left'),true);assert.equal(h.node.style.getPropertyValue('min-width'),'1px');
  }
  const inline=recovery({noTyped:true,rules:[rule('#promo-left',{width:'0px'})],inline:{width:'auto'}});assert.equal(inline.helper.visible(inline.node,'promo-left'),true);
  for(const rules of [[rule('#promo-left',{width:'0px'}),rule('.auto .host',{width:'auto'})],[rule('.host',{width:'0px'},{width:'important'}),rule('#promo-left',{width:'auto'})],[rule('.host',{width:'auto'}),rule('.host',{width:'0px'})],[rule(':is(.auto,.host)',{width:'auto'})],[rule('.host',{'max-width':'0px'})],[{type:0,constructor:{name:'CSSLayerBlockRule'},cssRules:[rule('.host',{width:'auto'})]}]]){
    const h=recovery({noTyped:true,rules});assert.equal(h.helper.visible(h.node,'promo-left'),false,JSON.stringify(rules));assert.equal(h.node.style.getPropertyValue('min-width'),'');
  }
});
test('CSS fallback treats an anonymous import layer as layered, preserving unlayered explicit zero',()=>{
  const rule=(selector,values)=>({type:1,selectorText:selector,style:new Decl(values)});
  for(const layerName of['',null,undefined]){
    const imported={type:3,layerName,styleSheet:{cssRules:[rule('.auto#promo-left',{width:'auto'})]}};
    const h=recovery({noTyped:true,rules:[imported,rule('#promo-left',{width:'0px'})]});
    assert.equal(h.helper.visible(h.node,'promo-left'),layerName!=='' ,'CSSImportRule.layerName='+String(layerName));
    assert.equal(h.node.style.getPropertyValue('min-width'),layerName===''?'':'1px');
  }
});
function layout(mode='publisher-css'){
  const native={id:'google_ads_iframe_fixture__container__',tagName:'DIV',style:new Decl({'margin-left':'auto','margin-right':'auto','text-align':'center'})};
  const frame={id:'google_ads_iframe_fixture',parentElement:native};
  const host={id:'promo-left',isConnected:true,style:new Decl({display:'grid',transform:'translateX(7px)','margin-left':'10px','min-height':'600px'}),querySelector:()=>frame,getBoundingClientRect:()=>rect(0,500,600)};native.parentElement=host;
  const slot={id:'slot',getSlotElementId:()=>host.id},binding={code:'Rail_A',domId:'promo-left'},policy={...defaultLayoutPolicy(),centering:mode};let current=slot;
  const win={document:{documentElement:{clientWidth:1000},addEventListener(){},removeEventListener(){}},innerWidth:1000,setTimeout:()=>1,clearTimeout(){},addEventListener(){},removeEventListener(){},getComputedStyle:()=>({...css})};
  const hooks={outer:()=>host,element:()=>host,code:()=>binding.domId,current:value=>value===current,sticky:()=>false,config:()=>({sizes:[[120,600]]}),wake(){}};
  const helper=createLayoutReadiness(win,{bindings:[binding],policies:{Rail_A:policy},centeringManaged:true},hooks);
  return{helper,host,native,slot,retire:()=>current=null};
}
test('publisher CSS surrenders only current rendered native centering and preserves physical host styles',()=>{
  const h=layout(),before={...h.host.style.values};h.helper.update();assert.equal(h.native.style.getPropertyValue('text-align'),'center','foreign-looking pre-render nodes must remain untouched');h.helper.rendered({slot:{},isEmpty:false});assert.equal(h.native.style.getPropertyValue('text-align'),'center');
  h.helper.rendered({slot:h.slot,isEmpty:false});assert.equal(h.native.style.getPropertyValue('text-align'),'');assert.equal(h.native.style.getPropertyValue('margin-left'),'');assert.deepEqual(h.host.style.values,before);
  h.native.style.setProperty('margin-left','17px');h.helper.update();h.helper.stop();assert.equal(h.native.style.getPropertyValue('margin-left'),'17px');assert.deepEqual(h.host.style.values,before);
  for(const mode of['inherit','center']){const other=layout(mode),styles={...other.native.style.values};other.helper.rendered({slot:other.slot,isEmpty:false});assert.deepEqual(other.native.style.values,styles);}
});
test('native refresh resets are reapplied only at the owned render; retirement restores only owned values',()=>{
  const h=layout();h.helper.rendered({slot:h.slot,isEmpty:false});h.native.style.setProperty('text-align','center');h.native.style.setProperty('margin-left','auto');h.native.style.setProperty('margin-right','auto');h.helper.update();h.helper.rendered({slot:h.slot,isEmpty:false});assert.equal(h.native.style.getPropertyValue('text-align'),'');h.retire();h.helper.update();assert.equal(h.native.style.getPropertyValue('text-align'),'center');
});
test('explicit center restores local native centering after a global native change; inherit stays untouched',()=>{
  for(const mode of['center','inherit']){
    const h=layout(mode);for(const property of['margin-left','margin-right','text-align'])h.native.style.removeProperty(property);
    h.helper.update();assert.equal(h.native.style.getPropertyValue('text-align'),'');h.helper.rendered({slot:h.slot,isEmpty:false});
    assert.equal(h.native.style.getPropertyValue('text-align'),mode==='center'?'center':'');assert.equal(h.native.style.getPropertyValue('margin-left'),mode==='center'?'auto':'');
    h.native.style.setProperty('text-align','right');h.helper.update();h.helper.stop();assert.equal(h.native.style.getPropertyValue('text-align'),'right');assert.equal(h.host.style.getPropertyValue('display'),'grid');
  }
});
test('a publisher reset to native-looking values outside render loses ownership permanently until a new render',()=>{
  const h=layout();h.helper.rendered({slot:h.slot,isEmpty:false});h.native.style.setProperty('margin-left','auto');h.helper.update();h.native.style.setProperty('text-align','right');h.helper.stop();assert.equal(h.native.style.getPropertyValue('text-align'),'right');assert.equal(h.native.style.getPropertyValue('margin-left'),'auto');
});
test('provisional measurement width never becomes the creative budget; real clipping still limits sizes',()=>{
  let provisional=true;const carrier={isConnected:true,clientWidth:1,parentElement:null,getBoundingClientRect:()=>rect(800,1)},host={isConnected:true,parentElement:carrier,getBoundingClientRect:()=>rect(800,1),closest:()=>carrier};
  const win={document:{documentElement:{clientWidth:1000}},innerWidth:1015,getComputedStyle:()=>({...css,overflowX:'hidden'})},policy=defaultLayoutPolicy();policy.availableSpace={enabled:true,anchor:'carrier-left',carrierSelector:'.rail',intrinsicCapSelector:'.rail'};
  const helper=createLayoutReadiness(win,{bindings:[{code:'Rail_A',domId:'promo-left'}],policies:{Rail_A:policy}},{outer:()=>host,sticky:()=>false,provisionalParent:()=>provisional});
  assert.equal(helper.budget('promo-left'),200);assert.deepEqual(helper.filter('promo-left',[[2,1],[120,600],[300,600]]),[[2,1],[120,600]]);
  provisional=false;carrier.clientWidth=100;carrier.getBoundingClientRect=()=>rect(800,100);assert.equal(helper.budget('promo-left'),100);assert.deepEqual(helper.filter('promo-left',[[2,1],[120,600]]),[[2,1]]);
});
