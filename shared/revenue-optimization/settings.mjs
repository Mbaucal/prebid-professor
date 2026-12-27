// Settings are keyed by the logical unit. Translate to the publisher's slot only after inheritance.
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(v));
function check(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { status: 422 });
}
function fields(value, names) {
  check(record(value) && Object.keys(value).every(k => names.includes(k)), 'Review the revenue settings. An unsupported field was supplied.');
}
export const batchWindows = [0,100,250,500,1000,2000];
export const emptyRevenue = () => ({schemaVersion:1, scopes:{}});
function normalizeDevice(v) {
  fields(v,['mode','distancePx','adaptive','maxPx','estimateMs']);
  if (v.mode !== undefined) check(['immediate','lazy'].includes(v.mode),'Select a supported loading mode.');
  if (v.adaptive !== undefined) check(typeof v.adaptive === 'boolean','Choose On or Off for adaptive loading.');
  for (const k of ['distancePx','maxPx','estimateMs']) {
    const min = k==='estimateMs' ? 1 : 0;
    if (v[k] !== undefined) check(Number.isInteger(v[k]) && v[k]>=min && v[k]<=10000,
      'Use a whole number between '+min+' and 10,000 for '+k+'.');
  }
  return {...v};
}
export function normalizeRevenue(value, units) {
  if (value === undefined) return emptyRevenue();
  fields(value,['schemaVersion','scopes']);
  check(value.schemaVersion===1 && record(value.scopes),'Review the saved revenue settings version.');
  const allowed = new Set(['__DEFAULT__','__ATF__','__BTF__',...units.map(u=>u.code)]);
  const rows = [];
  for (const [scope,rule] of Object.entries(value.scopes)) {
    check(allowed.has(scope) && !Object.hasOwn(Object.prototype,scope),'Revenue settings refer to a missing position. Review saved settings.');
    fields(rule,['refreshBatchWindowMs','advertiserIds','lineItemIds','all','desktop','mobile']);
    const out = {};
    if (rule.refreshBatchWindowMs!==undefined) {
      check(batchWindows.includes(rule.refreshBatchWindowMs),'Choose a supported refresh batch window.');
      out.refreshBatchWindowMs=rule.refreshBatchWindowMs;
    }
    for (const key of ['advertiserIds','lineItemIds']) if (rule[key]!==undefined) {
      const list=rule[key];
      check(Array.isArray(list) && list.length<=500 && list.every(x=>Number.isSafeInteger(x)&&x>0),'Enter at most 500 positive GAM IDs per exclusion list.');
      if (list.length) out[key]=[...new Set(list)].sort((a,b)=>a-b);
    }
    for (const key of ['all','desktop','mobile']) if (rule[key]!==undefined) {
      const dev=normalizeDevice(rule[key]);
      if (Object.keys(dev).length) out[key]=dev;
    }
    if (Object.keys(out).length) rows.push([scope,out]);
  }
  return {schemaVersion:1,scopes:Object.fromEntries(rows)};
}
export function resolveRevenue(settings,code,type) {
  const effective={refreshBatchWindowMs:2000,advertiserIds:[],lineItemIds:[],desktop:{},mobile:{}};
  const sources={desktop:{},mobile:{}};
  for (const k of ['__DEFAULT__',type==='ATF'?'__ATF__':'__BTF__',code]) {
    if (!Object.hasOwn(settings.scopes,k)) continue;
    const rule=settings.scopes[k];
    if (rule.refreshBatchWindowMs!==undefined) {
      effective.refreshBatchWindowMs=rule.refreshBatchWindowMs;
      sources.refreshBatchWindowMs=k;
    }
    for (const key of ['advertiserIds','lineItemIds']) if (rule[key])
      effective[key]=[...new Set([...effective[key],...rule[key]])];
    for (const device of ['desktop','mobile']) for(const level of ['all',device]) {
      for(const [field,value] of Object.entries(rule[level]||{})){
        effective[device][field]=value;
        sources[device][field]=k+' / '+level;
      }
    }
  }
  return {...effective,sources};
}
export function requireRevenue(config,descriptor){
  const selection=config?.runtimeControls?.revenueOptimization;
  if (selection!==undefined && (descriptor?.id!=='ad-runtime-3.40.0'||descriptor?.version!=='3.40.0'))
    check(false,'Saved revenue settings require GAM / AdX 3.40.0. Select that script or reset the revenue settings before generating.');
}
