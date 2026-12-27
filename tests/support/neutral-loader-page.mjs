import vm from 'node:vm';
const forbidden=['localStorage','sessionStorage','fetch','XMLHttpRequest','__tcfapi','__gpp','__uspapi'];

export function createNeutralLoaderPage(source,runtimeSource,globals={},options={}) {
 const scripts=[],timers=new Map(),values={},touched=[],policies=[];let timer=0;
 const tag={src:'https://publisher.example.invalid/bundle/ads.js',getAttribute(){return null;}};
 const trustedMark=Symbol('TrustedScriptURL');
 const document={currentScript:tag,readyState:'complete',baseURI:'https://publisher.example.invalid/',addEventListener(){},
  createElement(){const el={setAttribute(){},remove(){}};if(options.trusted){let value='';Object.defineProperty(el,'src',{get(){return value;},set(next){if(!next||!next[trustedMark])throw TypeError('TrustedScriptURL required');value=next[trustedMark];}});}return el;},
  head:{appendChild(el){if(options.fail==='append')throw Error('DOM locked');scripts.push(el);return el;}}};
 const service={getTargeting:k=>values[k]?[values[k]]:[],setTargeting(k,v){values[k]=v;return this;},clearTargeting(k){delete values[k];return this;},getSlots:()=>[],refresh(){}};
 const sandbox={document,URL,location:{search:''},crypto:{getRandomValues(a){a.fill(0xffffffff);return a;}},googletag:{cmd:[],pubads:()=>service,display(){}},
  setTimeout(fn,ms){timers.set(++timer,{fn,ms});return timer;},clearTimeout(id){timers.delete(id);},console};
 if(options.trusted)sandbox.trustedTypes={createPolicy(name,rules){policies.push({name,rules});if(options.trusted==='deny')throw TypeError('Policy blocked by CSP');return {createScriptURL(url){return {[trustedMark]:rules.createScriptURL(url)};}};}};
 for(const [k,v]of Object.entries(globals))Object.defineProperty(sandbox,k,v&&v.probeDescriptor?v.value:{value:v,writable:true,configurable:true,enumerable:true});
 for(const name of forbidden)Object.defineProperty(sandbox,name,{get(){touched.push(name);return undefined;}});
 sandbox.window=sandbox;vm.createContext(sandbox);
 return {sandbox,document,scripts,timers,touched,policies,run(){document.currentScript=tag;vm.runInContext(source,sandbox);return this;},drain(){for(const f of sandbox.googletag.cmd.splice(0))f();return this;},
  runtime(el){document.currentScript=el;return !!vm.runInContext(runtimeSource,sandbox);},
  snap(){return sandbox.AdVariant?.snapshot()??null;}};
}
