import {assertReportPlan} from './ab-report-plan.mjs';
import {AB_MEASUREMENT_KIND} from './ab-measurement-contracts.mjs';
import {canonical,check,isRecord} from './ab-measurement-utils.mjs';
import {PUBLIC_AB_MEASUREMENT_KIND,PUBLIC_AB_MEASUREMENT_PREVIEW_KIND,PUBLIC_AB_LOADER_VERSION} from '../../shared/runtime-branding/public-contract-v1.mjs';
import loaderRegistry from './ab-loader-registry.json' with {type:'json'};

// Offline inspection only. These observations do not prove collection coverage,
// source authenticity, CMP eligibility or a GAM revenue/pageview cohort join.
const TOP='arms,assignment,collection,consentPolicy,coverage,createdAt,droppedEvents,events,experimentId,kind,loader,pageId,schemaVersion,site,testId,trafficBPercent';
const EVENTS={assignment:['variant'],'script-requested':['arm'],'script-loaded':['arm'],'runtime-started':['arm'],
  'arm-failed':['arm','reason'],fallback:['fromArm','toArm','reason'],exclusion:['reason','phase'],
  'terminal-failure':['arm','reason'],'qa-forced':['arm'],'random-unavailable':[],'duplicate-loader':[]};
const EVENTS_V2={...EVENTS,'arm-deadline':['arm'],'control-retry':['arm','reason'],'fallback-requested':['fromArm','toArm','reason']};
const exact=(value,keys)=>isRecord(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const side=value=>value==='A'||value==='B';
// Only these frozen modules produce this envelope. 1.3.0 has snapshot(), but
// no memory ledger; registration alone does not establish a measurement schema.
const MEMORY_SCHEMAS=Object.freeze({'1.1.0':1,'1.1.1':2,'1.2.0':2,'1.4.0':2,'1.4.1':2,'1.5.0':2,'1.6.0':2,'1.6.1':2,'1.6.2':2,'1.6.3':2,'1.7.0':2,'1.7.1':2,'1.7.10':2,'1.7.11':2});
const isNeutral=version=>[PUBLIC_AB_LOADER_VERSION,'1.6.0','1.6.1','1.6.2','1.6.3','1.7.0','1.7.1','1.7.10','1.7.11'].includes(version);
function instant(value){return typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;}

/** Schema 2 records arm identities, not attempt IDs. Keep all feasible matches
 * for two same-arm A attempts instead of inventing an execution ordinal.
 * DOM/TT setup can fail after allocating an attempt but before requesting it. */
function advanceAttempts(states,row,{assignment,forced,excluded,preAssignmentTerminal,hasAssignment}){
  const next=[],copy=value=>structuredClone(value);
  const allocate=state=>{
    const reentered=state.terminal&&assignment&&state.recoveryExclusion&&state.attempts.length===1&&state.attempts[0].arm==='A'&&!state.attempts[0].eligible;
    if(state.winner!==null||state.terminal&&!reentered||state.blocked||state.attempts.length>=2||hasAssignment&&!assignment)return null;
    const first=state.attempts[0],expected=excluded||preAssignmentTerminal&&!forced?'A':assignment||forced||'A';
    if(first?row.arm!=='A'||(!state.permit&&!reentered&&!(excluded&&first.arm==='B')):row.arm!==expected)return null;
    const value=copy(state);value.permit=false;value.terminal=false;
    value.attempts.push({arm:row.arm,requested:false,eligible:true,deadline:false,loaded:false,reason:null});return value;
  };
  for(const state of states){
    const value=copy(state),attempts=value.attempts;
    if(row.type==='script-requested'){
      const created=allocate(state);if(created){created.attempts.at(-1).requested=true;next.push(created);}continue;
    }
    if(row.type==='arm-failed'){
      if(value.winner!==null||value.blocked||!['error','trusted-types-blocked','no-start'].includes(row.reason))continue;
      // A failed setup consumes an attempt even though no script was requested.
      if(row.reason!=='no-start'){
        const created=allocate(state);
        if(created){Object.assign(created.attempts.at(-1),{eligible:false,reason:row.reason});created.lastReason=row.reason;next.push(created);}
      }
      if(!value.terminal&&row.reason!=='trusted-types-blocked')for(let i=0;i<attempts.length;i++){
        const attempt=attempts[i];
        if(attempt.arm!==row.arm||!attempt.requested||!attempt.eligible||row.reason==='no-start'&&!attempt.loaded||row.reason==='error'&&attempt.loaded)continue;
        const failed=copy(value);Object.assign(failed.attempts[i],{eligible:false,reason:row.reason});failed.lastReason=row.reason;next.push(failed);
      }
      continue;
    }
    if(row.type==='control-retry'||row.type==='fallback-requested'){
      const first=attempts[0],arm=row.type==='control-retry'?'A':'B';
      if(excluded||value.winner!==null||value.terminal||value.blocked||value.controlUsed||attempts.length!==1||assignment!==arm||first.arm!==arm)continue;
      if(row.type==='control-retry'?row.arm!=='A':row.fromArm!=='B'||row.toArm!=='A')continue;
      if(row.reason!==(first.reason||(first.deadline?'timeout':null)))continue;
      value.permit=true;value.controlUsed=true;next.push(value);continue;
    }
    if(row.type==='exclusion'){
      value.lastReason=row.reason;
      value.recoveryExclusion=row.phase==='after-assignment'&&['excluded-key-conflict','excluded-targeting-cleared'].includes(row.reason);
      if(row.reason==='existing-runtime-conflict'||row.reason==='no-current-script')value.blocked=true;
      if(value.winner===null)for(const attempt of attempts)if(attempt.arm==='B'||value.blocked)attempt.eligible=false;
      next.push(value);continue;
    }
    if(row.type==='terminal-failure'){
      if(value.winner===null&&!value.terminalObserved&&!value.blocked&&attempts.length&&attempts.every(attempt=>!attempt.eligible)&&row.arm===attempts.at(-1).arm&&row.reason===value.lastReason){value.terminal=value.terminalObserved=true;next.push(value);}continue;
    }
    if(['arm-deadline','script-loaded','runtime-started'].includes(row.type)){
      if(value.terminal||value.blocked)continue;
      for(let i=0;i<attempts.length;i++){
        const attempt=attempts[i];
        if(attempt.arm!==row.arm||!attempt.requested||!attempt.eligible)continue;
        if(row.type==='arm-deadline'){
          if(value.winner!==null||attempt.deadline||attempt.loaded)continue;
          const timed=copy(value);timed.attempts[i].deadline=true;next.push(timed);
        }else if(row.type==='script-loaded'){
          if(attempt.loaded||value.winner!==null&&value.winner!==i)continue;
          const loaded=copy(value);loaded.attempts[i].loaded=true;next.push(loaded);
        }else{
          if(value.winner!==null||attempt.loaded||hasAssignment&&!assignment)continue;
          const started=copy(value);started.winner=i;
          started.attempts.forEach((candidate,j)=>{if(j!==i)candidate.eligible=false;});next.push(started);
        }
      }
      continue;
    }
    next.push(value);
  }
  const errors={
    'terminal-failure':'A terminal failure cannot discard a pending arm or follow execution.',
    'runtime-started':'More than one runtime or execution before assignment/request, or after failure, was observed.',
    'arm-failed':'A failed arm does not match an eligible attempt or a permitted setup failure.',
  };
  check(next.length,errors[row.type]??'The memory events do not match the frozen two-attempt loader contract.');
  return [...new Map(next.map(state=>[JSON.stringify(state),state])).values()];
}
function inspectMemoryMeasurement(plan,value){
  assertReportPlan(plan);
  check(exact(value,TOP.split(','))&&(value.schemaVersion===1||value.schemaVersion===2)&&value.kind===(isNeutral(value?.loader?.version)?PUBLIC_AB_MEASUREMENT_KIND:AB_MEASUREMENT_KIND),'Use a complete memory measurement export.');
  const modern=value.schemaVersion===2;
  check(value.site===plan.site&&value.experimentId===plan.experimentId&&value.testId===plan.testId&&value.trafficBPercent===plan.trafficBPercent&&canonical(value.loader)===canonical(plan.loader),'Measurement belongs to another saved experiment.');
  check(exact(value.loader,['version','sha256'])&&Object.hasOwn(MEMORY_SCHEMAS,value.loader.version)&&MEMORY_SCHEMAS[value.loader.version]===value.schemaVersion&&value.loader.sha256===loaderRegistry[value.loader.version]?.sha256,'Memory schema or registered loader pin is unsupported.');
  const pins=Object.fromEntries(['A','B'].map(key=>[key,{release:plan.arms[key].release,scriptSha256:plan.arms[key].scriptSha256}]));
  check(canonical(value.arms)===canonical(pins),'Measurement script pins differ from the reporting plan.');
  check(value.collection==='memory-only'&&value.coverage==='unknown'&&value.consentPolicy==='native-runtime-unchanged','Memory observations cannot claim collector coverage or a different consent policy.');
  check((value.pageId===null||typeof value.pageId==='string'&&/^[a-f0-9]{32}$/.test(value.pageId))&&instant(value.createdAt),'Invalid page observation identity.');
  check(Number.isSafeInteger(value.droppedEvents)&&value.droppedEvents>=0&&Array.isArray(value.events)&&value.events.length<=64,'Invalid bounded memory event sequence.');
  check(value.assignment===null||exact(value.assignment,['variant','at'])&&side(value.assignment.variant)&&instant(value.assignment.at),'Invalid original assignment.');
  let assignment=null,execution=null,preAssignmentTerminal=false,fallbackCount=0,excluded=false,forced=null;
  let states=[{attempts:[],permit:false,controlUsed:false,winner:null,terminal:false,terminalObserved:false,recoveryExclusion:false,blocked:false,lastReason:null}];
  for(let index=0;index<value.events.length;index++){
    const row=value.events[index],fields=(modern?EVENTS_V2:EVENTS)[row?.type];
    check(fields&&exact(row,['seq','at','type',...fields])&&row.seq===index+1&&instant(row.at),'Invalid memory event.');
    for(const key of ['variant','arm','fromArm','toArm'])if(key in row)check(side(row[key]),'Invalid observed arm.');
    if('reason' in row)check(typeof row.reason==='string'&&/^[a-z-]{1,64}$/.test(row.reason),'Invalid observation reason.');
    if(row.type==='assignment'){check(!assignment&&!preAssignmentTerminal&&value.assignment&&row.variant===value.assignment.variant,'The original assignment changed or followed excluded/QA traffic.');assignment=row.variant;}
    if(modern)states=advanceAttempts(states,row,{assignment,forced,excluded,preAssignmentTerminal,hasAssignment:value.assignment!==null});
    if(row.type==='runtime-started'){
      check(execution===null&&(!value.assignment||assignment),'More than one runtime or execution before assignment/request, or after failure, was observed.');execution=row.arm;
    }
    if(row.type==='fallback'){
      check(assignment&&row.toArm==='A','Fallback must retain its original assignment and use control A.');
      if(modern)check(assignment==='B'&&row.fromArm==='B'&&execution==='A'&&++fallbackCount===1,'An actual fallback must execute A for assigned B exactly once.');
    }
    if(row.type==='exclusion'){check(row.phase===(assignment?'after-assignment':'before-assignment'),'Exclusion phase does not match the assignment sequence.');if(!assignment)preAssignmentTerminal=true;excluded=true;}
    if(row.type==='qa-forced'||row.type==='random-unavailable'){check(!assignment,'QA-forced/random-unavailable traffic cannot be a randomized assignment.');preAssignmentTerminal=true;if(row.type==='qa-forced')forced=row.arm;}
  }
  check((assignment===null)===(value.assignment===null),'Original assignment is missing from the event sequence.');
  if(modern&&assignment==='B'&&execution==='A'&&value.droppedEvents===0)check(fallbackCount===1,'An executed control fallback is missing its observation.');
  return {value,modern,states};
}

export function validateAbMemoryMeasurement(plan,value){return inspectMemoryMeasurement(plan,value).value;}

/** Inspect copied exports in memory, without accepting a coverage claim or CSV revenue join. */
export function previewAbMemoryMeasurements(plan,snapshots){
  assertReportPlan(plan);check(Array.isArray(snapshots)&&snapshots.length<=10000,'Use at most 10,000 copied memory exports per offline inspection.');
  const pages=new Map(),inspections=new WeakMap();let duplicateExports=0,unidentifiedExports=0;
  for(const value of snapshots){
    inspections.set(value,inspectMemoryMeasurement(plan,value));
    if(value.pageId===null){unidentifiedExports++;continue;}
    const old=pages.get(value.pageId);
    if(old){
      duplicateExports++;
      const stable=row=>canonical({...row,events:[],droppedEvents:0});
      check(stable(old)===stable(value),'The same page identifier has conflicting immutable metadata.');
      const shorter=old.events.length<=value.events.length?old:value,longer=shorter===old?value:old;
      check(canonical(shorter.events)===canonical(longer.events.slice(0,shorter.events.length)),'Conflicting event history for the same page identifier.');
      if(value.events.length<old.events.length||value.events.length===old.events.length&&value.droppedEvents<old.droppedEvents)continue;
    }
    pages.set(value.pageId,value);
  }
  const assignments={A:0,B:0},execution={A:{A:0,B:0,none:0},B:{A:0,B:0,none:0}},fallbacks={A:0,B:0},exclusions={beforeAssignment:0,afterAssignment:0};
  let droppedEvents=0,terminalFailures=0;
  for(const value of pages.values()){
    droppedEvents+=value.droppedEvents;check(Number.isSafeInteger(droppedEvents),'Observation counters exceed supported precision.');
    const original=value.assignment?.variant;
    if(original){assignments[original]++;const executed=value.events.find(row=>row.type==='runtime-started')?.arm??'none';execution[original][executed]++;if(value.events.some(row=>row.type==='fallback'))fallbacks[original]++;}
    if(value.events.some(row=>row.type==='exclusion'&&row.phase==='before-assignment'))exclusions.beforeAssignment++;
    if(value.events.some(row=>row.type==='exclusion'&&row.phase==='after-assignment'))exclusions.afterAssignment++;
    const inspected=inspections.get(value);
    // Frozen schema-2 loaders latch the first terminal observation. A later
    // repeated targeting exclusion may admit their second A attempt without
    // emitting that same exclusion/terminal row again. Count a final failure
    // only if every feasible interpretation is exhausted and has no winner.
    if(inspected.modern?inspected.states.every(state=>state.terminalObserved&&state.winner===null&&state.attempts.every(attempt=>!attempt.eligible)):value.events.some(row=>row.type==='terminal-failure'))terminalFailures++;
  }
  const count=assignments.A+assignments.B;
  return {schemaVersion:1,kind:isNeutral(plan.loader.version)?PUBLIC_AB_MEASUREMENT_PREVIEW_KIND:'tessera-ab-memory-preview',planId:plan.id,experimentId:plan.experimentId,testId:plan.testId,
    receivedExports:snapshots.length,identifiedPages:pages.size,duplicateExports,unidentifiedExports,assignments,execution,fallbacks,exclusions,terminalFailures,droppedEvents,
    srm:{status:'unavailable',reason:'The all-assigned collection population and missingness are unknown.',expectedBPercent:plan.trafficBPercent,observedBPercent:count?100*assignments.B/count:null},
    coverage:'unknown',revenueReady:false,pageRpm:{A:null,B:null},upliftPercent:null,winner:null,
    blockers:['Copied memory exports are not a verified all-assigned population; missing pages cannot be zero.',
      'Runtime start is not an impression or paid win. GAM aggregate revenue is not joined to these pages.',
      'CMP eligibility and collector legal basis, population, retention and activation are not configured.',
      'Assignment-day and impression-day cohorts require an explicit join, including midnight and Stop.',
      ...(exclusions.afterAssignment?['Post-assignment exclusions retain their assigned cohort and can leave unlabelled revenue.']:[]),
      ...(unidentifiedExports?['Some exports have no page identifier and cannot be deduplicated.']:[]),
      ...(droppedEvents?['The bounded memory ledger dropped events; outcomes are incomplete.']:[])]};
}
