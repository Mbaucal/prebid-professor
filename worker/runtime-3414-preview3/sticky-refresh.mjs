import {parse} from 'acorn';
import {walk3412} from '../runtime-3412/publisher.mjs';

/* Sticky refresh after the Sticky fade-in (3.41.4 Preview3).
 *
 * The inherited Sticky host starts at opacity 0 / visibility hidden and fades
 * in after render. GPT can report the rendered Sticky as 100% visible, which
 * starts the refresh timer, and the controller's own IntersectionObserver
 * callback can run in the same frame while the fade has not started. That
 * geometry sample sees opacity 0 and pauses the timer. An opacity change never
 * fires the IntersectionObserver again and GPT already reported 100%, so the
 * Sticky never refreshed.
 *
 * Preview3 keeps every inherited rule and adds one bounded re-sample: when a
 * geometry sample (observer callback, timer expiry, tab resume) turns an
 * in-view position into a paused one, the position is measured once more after
 * its check interval. The re-sample has its own timer (r.recheck); measure()
 * never clears, replaces or shortens the inherited retry (r.retry, e.g. the gap
 * retry of defer()) or the refresh timer (r.timer). The re-sample is one
 * ordinary sample() call, as from an observer callback: it starts the dwell only
 * when it measures the position in view, never a second timer or a request
 * while one is pending, and it cannot chain. It does nothing for a hidden tab,
 * for a retired, closed or replaced position, or when an observer or GPT sample
 * already put the position back in view. GPT visibility events, the startup
 * scan, rendered(), sticky(), retry(), retire(), pause(), reserve(), decision()
 * and dispatch are unchanged.
 *
 * The texts below are literal reviewed source. They are compared as syntax
 * trees, so the readable and the minified package programs are both covered.
 * The GAM-only (3.40) and the shared-container (3.41.2) refresh controllers
 * emit identical text for these functions. */
export const STICKY_REFRESH_INHERITED=Object.freeze({
  observe:`function observe(r) {
    if(r.observer || typeof IntersectionObserver!=='function' || r.emptyRetry) return;
    try {
      var target=creative(r)||r.host;
      r.observer=new IntersectionObserver(function(){
        if(current(r) && !r.awaitingRender) sample(r,geometry(r));
      },{threshold:[0,r.rule.exitViewPct/100,r.rule.minViewPct/100,1]});
      r.observer.observe(target);
    } catch (_) {}
  }`,
  sample:`function sample(r,pct) {
    if(!current(r) || !active() || r.emptyRetry || r.awaitingRender) return;
    observe(r);
    if(!(pct>0) || pct<=r.rule.exitViewPct) {
      leave(r);
      return;
    }
    if(!r.inView && pct<r.rule.minViewPct) return;
    r.inView=true;
    if(r.pending || r.timer!==null) return;
    clearTimeout(r.retry);
    r.retry=null;
    r.since=now();
    if(r.remaining>0) note(r.id,'refresh-timer',{entryPct:r.rule.minViewPct,pct:pct,remainingMs:r.remaining});
    r.timer=setTimeout(function(){
      stopTimer(r);
      if(!r.remaining) reserve(r);
      else sample(r,geometry(r));
    },r.remaining);
  }`,
  retry:`function retry(r,delay) {
    clearTimeout(r.retry);
    if(!active() || !current(r) || r.pending) return;
    r.retry=setTimeout(function(){
      r.retry=null;
      if(!current(r) || !active()) return;
      if(r.emptyRetry) reserve(r);
      else sample(r,geometry(r));
    },Math.max(1,delay));
  }`,
  resume:`function resume() {
    if(!pageActive()) return;
    paused=false;
    records.forEach(function(r){
      if(r.emptyRetry) reserve(r);
      else if(!r.empty || !r.sticky) sample(r,geometry(r));
    });
  }`
});
export const STICKY_REFRESH_PATCHED=Object.freeze({
  observe:`function observe(r) {
    if(r.observer || typeof IntersectionObserver!=='function' || r.emptyRetry) return;
    try {
      var target=creative(r)||r.host;
      r.observer=new IntersectionObserver(function(){
        if(current(r) && !r.awaitingRender) measure(r);
      },{threshold:[0,r.rule.exitViewPct/100,r.rule.minViewPct/100,1]});
      r.observer.observe(target);
    } catch (_) {}
  }`,
  sample:`function sample(r,pct) {
    if(!current(r) || !active() || r.emptyRetry || r.awaitingRender) return;
    observe(r);
    if(!(pct>0) || pct<=r.rule.exitViewPct) {
      leave(r);
      return;
    }
    if(!r.inView && pct<r.rule.minViewPct) return;
    r.inView=true;
    if(r.pending || r.timer!==null) return;
    clearTimeout(r.retry);
    r.retry=null;
    r.since=now();
    if(r.remaining>0) note(r.id,'refresh-timer',{entryPct:r.rule.minViewPct,pct:pct,remainingMs:r.remaining});
    r.timer=setTimeout(function(){
      stopTimer(r);
      if(!r.remaining) reserve(r);
      else measure(r);
    },r.remaining);
  }`,
  // A geometry sample that pauses an in-view position is measured once more
  // after the check interval: a fade-in or late style can end without any
  // observer or GPT event. The re-check has its own timer and never clears the
  // inherited retry or refresh timer; a later pause replaces only an earlier
  // re-check. Like any observer sample, its sample() supersedes a waiting retry
  // only by starting the dwell, and it cannot schedule another re-check.
  measure:`function measure(r) {
    var was=r.inView;
    sample(r,geometry(r));
    if(!was || r.inView) return;
    clearTimeout(r.recheck);
    r.recheck=setTimeout(function(){
      r.recheck=null;
      if(current(r) && active() && !r.inView) sample(r,geometry(r));
    },Math.max(250,r.rule.checkEveryMs));
  }`,
  retry:STICKY_REFRESH_INHERITED.retry,
  resume:`function resume() {
    if(!pageActive()) return;
    paused=false;
    records.forEach(function(r){
      if(r.emptyRetry) reserve(r);
      else if(!r.empty || !r.sticky) measure(r);
    });
  }`
});

const OWNED=['observe','sample','retry','resume'];
// Readable output writes {pct:pct} as the equivalent shorthand {pct}.
const shape=node=>JSON.stringify(node,(key,value)=>['start','end','raw','loc','shorthand'].includes(key)?undefined:value);
const declaration=text=>{
  const body=parse(text,{ecmaVersion:2015}).body;
  if(body.length!==1||body[0].type!=='FunctionDeclaration')throw Error('HTML3414 Preview3 Sticky refresh text is not one function.');
  return shape(body[0]);
};
const INHERITED_SHAPE=Object.freeze(Object.fromEntries(OWNED.map(name=>[name,declaration(STICKY_REFRESH_INHERITED[name])])));
const PATCHED_SHAPE=Object.freeze(Object.fromEntries([...OWNED,'measure'].map(name=>[name,declaration(STICKY_REFRESH_PATCHED[name])])));

/** The refresh controller's declarator and its direct function declarations. */
function controller(tree) {
  const found=[];
  walk3412(tree,node=>{if(node.type==='VariableDeclarator'&&node.id?.name==='adRefresh340'){found.push(node);return false;}});
  if(found.length!==1)throw Error('HTML3414 Preview3 expected one refresh controller ('+found.length+').');
  const fn=found[0].init?.type==='CallExpression'?found[0].init.callee:null;
  if(fn?.type!=='FunctionExpression'||found[0].init.arguments.length!==0)throw Error('HTML3414 Preview3 refresh controller boundary changed.');
  const functions=new Map();
  for(const node of fn.body.body)if(node.type==='FunctionDeclaration'){
    if(functions.has(node.id.name))throw Error('HTML3414 Preview3 refresh controller repeats '+node.id.name+'.');
    functions.set(node.id.name,node);
  }
  return {node:found[0],functions};
}
function identifiers(node,name) {
  let count=0;
  walk3412(node,child=>{if(child.type==='Identifier'&&child.name===name)count++;});
  return count;
}

/** Replace exactly the reviewed inherited functions in one refresh controller. */
export function patchStickyRefresh3414Preview3(source) {
  const tree=parse(source,{ecmaVersion:2015}),{node,functions}=controller(tree);
  if(identifiers(node,'measure'))throw Error('HTML3414 Preview3 refresh controller already names measure.');
  if(identifiers(node,'recheck'))throw Error('HTML3414 Preview3 refresh controller already uses recheck.');
  const edits=[];
  for(const name of OWNED){
    const fn=functions.get(name);
    if(!fn||shape(fn)!==INHERITED_SHAPE[name])throw Error('HTML3414 Preview3 inherited refresh '+name+' changed.');
    if(name==='retry')edits.push({start:fn.start,end:fn.start,text:STICKY_REFRESH_PATCHED.measure+'\n  '});
    else edits.push({start:fn.start,end:fn.end,text:STICKY_REFRESH_PATCHED[name]});
  }
  let out='',end=0;
  for(const edit of edits.sort((a,b)=>a.start-b.start||a.end-b.end)){out+=source.slice(end,edit.start)+edit.text;end=edit.end;}
  out+=source.slice(end);
  assertStickyRefresh3414Preview3(out);
  return out;
}

/** Contract for a generated Preview3 program: the reviewed Sticky refresh
 * functions are present exactly once. Returns the source with the inherited
 * functions restored, for comparison with the Preview2 program contract. */
export function assertStickyRefresh3414Preview3(source) {
  const tree=parse(source,{ecmaVersion:2015}),{node,functions}=controller(tree);
  for(const name of [...OWNED,'measure']){
    const fn=functions.get(name);
    if(!fn||shape(fn)!==PATCHED_SHAPE[name])throw Error('HTML3414 Preview3 Sticky refresh '+name+' differs from its reviewed source.');
  }
  // Exactly three geometry samples route through the bounded re-sample, and
  // only measure() touches its re-check timer.
  if(identifiers(node,'measure')!==4)throw Error('HTML3414 Preview3 Sticky refresh uses measure an unexpected number of times.');
  if(identifiers(node,'recheck')!==3||identifiers(functions.get('measure'),'recheck')!==3)throw Error('HTML3414 Preview3 Sticky refresh re-check timer escaped measure.');
  const edits=[];
  for(const name of OWNED)edits.push({start:functions.get(name).start,end:functions.get(name).end,text:STICKY_REFRESH_INHERITED[name]});
  const measure=functions.get('measure'),retry=functions.get('retry');
  if(source.slice(measure.end,retry.start).trim()!=='')throw Error('HTML3414 Preview3 Sticky refresh helper moved.');
  edits.push({start:measure.start,end:retry.start,text:''});
  let out='',end=0;
  for(const edit of edits.sort((a,b)=>a.start-b.start||a.end-b.end)){
    if(edit.start<end)throw Error('HTML3414 Preview3 Sticky refresh edits overlap.');
    out+=source.slice(end,edit.start)+edit.text;end=edit.end;
  }
  return out+source.slice(end);
}
