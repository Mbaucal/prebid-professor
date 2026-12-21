import {readPreviewSnapshot} from '../runtime/builtin-preview-service.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {commitSiteConfiguration} from './service.mjs';
import {normalizeOutstream,hasEnabledOutstream,outstreamContext} from '../../shared/outstream/selected-settings.mjs';
import {playerSizeMaps,outstreamSizingReview} from '../../shared/outstream/settings-v3.mjs';
export {hasEnabledOutstream};
async function handle(request,env,siteId,actor) {
  const fail=(message,status=422)=>{throw Object.assign(Error(message),{status});};
  if(!/^[a-z0-9][a-z0-9-]{0,97}$/.test(siteId)) fail('Invalid site ID.',400);
  const db=env.DB?.withSession('first-primary');if(!db)fail('Site storage is unavailable.',503);
  if(!await db.prepare('SELECT id FROM publishers WHERE id=? LIMIT 1').bind(siteId).first())fail('Site not found.',404);
  const saved=await readPreviewSnapshot(db,siteId,{includePrebid:true});
  let config=JSON.parse(saved.config.config_json);
  if(request.method==='POST') {
    if(!(request.headers.get('content-type')??'').toLowerCase().startsWith('application/json'))fail('Use JSON format settings.',415);
    const reader=request.body?.getReader();if(!reader)fail('Missing settings.');
    const chunks=[];let bytes=0;while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>32768){await reader.cancel();fail('Settings are too large.',413);}chunks.push(part.value);}
    const text=new TextDecoder().decode(Uint8Array.from(chunks.flatMap(c=>Array.from(c))));
    let body;try{body=JSON.parse(text);}catch{fail('Invalid JSON settings.',400);}
    if(!body||Object.keys(body).sort().join(',')!=='outstream,revision')fail('Use the displayed outstream fields only.');
    if(body.revision!==await digest(saved))fail('Site settings changed. Reload before saving.',409);
    const outstream=normalizeOutstream(body.outstream,outstreamContext(saved));
    config={...config,runtimeControls:{...config.runtimeControls,outstream}};
    await commitSiteConfiguration(env,saved,JSON.stringify(config),actor,{audit:{action:'outstream.settings_saved',details:{positions:Object.keys(outstream.units),published:false}}});
    // Return the persisted snapshot revision, including the updated config only.
    saved.config={...saved.config,config_json:JSON.stringify(config)};
  } else if(request.method!=='GET') fail('Method not allowed.',405);
  const ctx=outstreamContext(saved);
  return Response.json({revision:await digest(saved),outstream:config.runtimeControls?.outstream??{schemaVersion:1,units:{}},
    prebidVersion:ctx.prebidVersion,modules:ctx.modules,bidders:ctx.bidders.map(b=>({bidder:b.bidder,enabled:b.enabled===1})),
    enablePrebid:ctx.enablePrebid===true,units:ctx.units.map(u=>({code:u.code,enabled:u.enabled===1})),
    formatReviewRequired:outstreamSizingReview(config.runtimeControls?.outstream,ctx),
    responsiveSizing:ctx.responsiveSizing===true,
    sizeMaps:Object.fromEntries(ctx.units.map(unit=>{try{return [unit.code,{maps:playerSizeMaps(unit.code,ctx)}];}catch(error){return [unit.code,{error:error.message}];}})),
    runtimeEligible:(config.builtinRuntimeSelection?.runtime?.runtimeId==='ad-runtime-3.41.0'&&config.builtinRuntimeSelection?.runtime?.runtimeVersion==='3.41.0')||['3.38.2','3.38.1','3.35.4','3.35.3','3.35.2','3.35.1','3.35.0','3.33.0','3.32.0','3.31.0','3.30.3','3.30.2','3.30.1','3.30.0','3.29.0','3.28.0','3.27.0','3.26.0','3.25.1','3.25.0','3.24.0','3.22.2','3.23.0','3.22.1','3.22.0','3.21.2','3.21.1','3.21.0','3.20.1','3.20.0','3.19.1','3.16.0','3.16.0-revenue.preview.1','3.16.0-revenue.preview.2','3.16.0-revenue.preview.3'].includes(config.builtinRuntimeSelection?.runtime?.runtimeVersion),published:false},{headers:{'cache-control':'no-store'}});
}

export async function outstreamSettingsResponse(request,env,siteId,actor) {
  try{return await handle(request,env,siteId,actor);}
  catch(error){return Response.json({error:error?.status?error.message:'Could not process outstream settings.'},{status:error?.status??500,headers:{'cache-control':'no-store'}});}
}
