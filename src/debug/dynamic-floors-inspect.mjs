/** Read only, bounded projection. Do not copy the configured endpoint or model rules. */
export const dynamicFloorsInspectCommand = `(() => {
  const own=(object,key)=>{try{const d=object&&Object.getOwnPropertyDescriptor(object,key);return d&&Object.prototype.hasOwnProperty.call(d,'value')?d.value:undefined;}catch{return undefined;}};
  const owner=own(window,'__AD_FLOORS'),read=own(owner,'snapshot');
  if(own(owner,'protocol')!=='ad-dynamic-floors-1'||!['3.32.0','3.33.0','3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.36.0','3.36.1'].includes(own(owner,'runtimeVersion'))||typeof read!=='function'){
    console.info('Dynamic floor diagnostics are unavailable. The option may be off or this page uses an earlier version.');return;
  }
  const raw=read(),data={};
  const text=(value,max=80)=>typeof value==='string'?value.slice(0,max):null;
  for(const key of ['enabled','configured','stopped','pending'])data[key]=own(raw,key)===true;
  for(const key of ['phase','source','modelVersion','currency','expiresAt'])data[key]=text(own(raw,key));
  const events=own(raw,'events');
  data.events=Array.isArray(events)?events.slice(-50).map(row=>{
    const safe={};for(const key of ['reason','source','code','modelVersion','currency','rule'])safe[key]=text(own(row,key),key==='code'||key==='rule'?256:80);
    for(const key of ['floor','ruleCount']){const value=own(row,key);safe[key]=typeof value==='number'&&Number.isFinite(value)?value:null;}return safe;
  }):[];
  console.info('Dynamic floor model — local diagnostics. This does not prove SSP acceptance or revenue.');
  console.log(data);
  return data;
})();`;
