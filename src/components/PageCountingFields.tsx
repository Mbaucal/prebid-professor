import './page-counts.css';

export type PageCountingOptions={population:'all-assigned-v1';timeZone:string;allowedOrigins:string[];startsAt:string;endsAt:string};
export type PageCountingForm={enabled:boolean;timeZone:string;origins:string;startsAt:string;endsAt:string};
export type PageCountingCapability={supported:boolean;reason?:string;defaults?:{timeZone?:string;allowedOrigins?:string[]};retention?:{pageHours:number;dailyDays:number}};

function localTime(date:Date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}T${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`;}
export function initialPageCountingForm(domain?:string):PageCountingForm{
  const start=new Date(),end=new Date(start.getTime()+7*86400000);let timeZone='UTC',origins='';
  try{timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';}catch{/* UTC is a valid fallback. */}
  if(domain)try{const value=new URL(domain.includes('://')?domain:`https://${domain}`);if(value.protocol==='https:')origins=value.origin;}catch{/* The operator supplies missing origins explicitly. */}
  return {enabled:false,timeZone,origins,startsAt:localTime(start),endsAt:localTime(end)};
}
export function pageCountingOptions(form:PageCountingForm):{options:PageCountingOptions|null;error:string|null}{
  if(!form.enabled)return {options:null,error:null};
  const timeZone=form.timeZone.trim();
  try{new Intl.DateTimeFormat('en-US',{timeZone}).format();}catch{return {options:null,error:'Use a valid IANA time zone, for example Europe/Belgrade.'};}
  const inputs=form.origins.split(/[\n,]+/).map(value=>value.trim()).filter(Boolean),allowedOrigins:string[]=[];
  if(!inputs.length||inputs.length>10)return {options:null,error:'Enter 1 to 10 exact HTTPS page origins, one per line.'};
  for(const input of inputs){
    try{const url=new URL(input);if(url.protocol!=='https:'||url.origin!==input||url.username||url.password)throw new Error();allowedOrigins.push(url.origin);}
    catch{return {options:null,error:'Each page origin must be an exact HTTPS origin, for example https://example.com, with no path or trailing slash.'};}
  }
  const start=new Date(form.startsAt),end=new Date(form.endsAt),duration=end.getTime()-start.getTime();
  if(!form.startsAt||!form.endsAt||!Number.isFinite(duration)||duration<=0||duration>30*86400000)return {options:null,error:'Choose a collection end after its start, within 30 days.'};
  return {options:{population:'all-assigned-v1',timeZone,allowedOrigins:[...new Set(allowedOrigins)].sort(),startsAt:start.toISOString(),endsAt:end.toISOString()},error:null};
}

type Props={value:PageCountingForm;onChange:(value:PageCountingForm)=>void;disabled:boolean;originalSources:boolean;capability:PageCountingCapability};
export default function PageCountingFields({value,onChange,disabled,originalSources,capability}:Props){
  const available=capability.supported&&!originalSources,enabled=available&&value.enabled;
  const error=enabled?pageCountingOptions(value).error:null;
  const change=(field:keyof PageCountingForm,next:string|boolean)=>onChange({...value,[field]:next});
  return <fieldset className="ab-page-counting-fields">
    <legend>Page counting for this new package</legend>
    <label className="ab-page-counting-choice" htmlFor="ab-page-counting-enabled"><input id="ab-page-counting-enabled" type="checkbox" checked={enabled} disabled={disabled||!available} onChange={event=>change('enabled',event.target.checked)}/><span>Count assigned page views</span></label>
    {originalSources?<p className="ab-tests-help">The original scripts do not support this counter. Choose two saved built-in versions to create a new counted package.</p>:!capability.supported?<p className="ab-tests-help">{capability.reason??'Page counting is unavailable in this workspace.'}</p>:<p className="ab-tests-help">Only this new ZIP sends counts. Existing packages stay unchanged. Saving does not deploy the ZIP.</p>}
    {enabled?<>
      <p className="ab-tests-note">Count all randomly assigned pages, including pages with no ad, a load error or a rejected advertising CMP decision. This separate measurement choice does not change the scripts’ advertising consent policy.</p>
      <p className="ab-tests-help">Counts are sent in the background with a document-scoped random ID and script outcomes. No cookie or visitor ID is added. Page IDs expire after 24 hours and daily totals after 90 days; physical cleanup can finish later. Received counts do not establish complete coverage or a revenue winner.</p>
      <div className="ab-tests-fields">
        <div className="ab-tests-field"><label htmlFor="ab-count-timezone">Page count time zone</label><input id="ab-count-timezone" value={value.timeZone} disabled={disabled} onChange={event=>change('timeZone',event.target.value)} autoComplete="off"/><p className="ab-tests-help">Daily counts use the date received in this IANA time zone.</p></div>
        <div className="ab-tests-field"><label htmlFor="ab-count-origins">Allowed page origins</label><textarea id="ab-count-origins" rows={3} value={value.origins} disabled={disabled} onChange={event=>change('origins',event.target.value)} placeholder="https://example.com" spellCheck={false}/><p className="ab-tests-help">Exact HTTPS origins of pages running the ZIP, one per line. Include www separately when used.</p></div>
        <div className="ab-tests-field"><label htmlFor="ab-count-start">Collection starts (your local time)</label><input id="ab-count-start" type="datetime-local" required value={value.startsAt} disabled={disabled} onChange={event=>change('startsAt',event.target.value)}/></div>
        <div className="ab-tests-field"><label htmlFor="ab-count-end">Collection ends (your local time)</label><input id="ab-count-end" type="datetime-local" required value={value.endsAt} disabled={disabled} onChange={event=>change('endsAt',event.target.value)}/><p className="ab-tests-help">Up to 30 days. Stopping collection does not stop ads or the A/B package.</p></div>
      </div>
      {error?<p className="ab-tests-help ab-page-counting-invalid" role="alert">{error}</p>:null}
    </>:null}
  </fieldset>;
}
