// First: functions embedded in generated code must serialize to their source text.
import './runtime-canonical/install-app.mjs';
import {activeCompilerExecutor,appendCompilerGenerationReceipt} from '../scripts/active-compiler-executor.mjs';
import {contextualBuildKitResponse} from './site-runtime/contextual-signals-build-kit.mjs';
import {requireContextualRuntime} from '../shared/contextual-signals/settings.mjs';
import {requireBidderRulesRuntime} from '../shared/bidder-rules/settings.mjs';
import {requireBidderRulesScript} from './site-runtime/script-version-guidance.mjs';
import {bidderRuleSettingsResponse} from './site-runtime/bidder-rule-settings.mjs';
import { dealSettingsResponse } from './site-runtime/deal-settings.mjs';
import { countryResponse } from './geo-country.mjs';
import { outstreamSettingsResponse } from './site-runtime/outstream-settings.mjs';
import { contextualSignalSettingsResponse } from './site-runtime/contextual-signals-settings.mjs';
import { requireRevenueRuntime } from './runtime-3201/settings-guard.mjs';
import { organizationResponse } from './organization/service.mjs';
import { gamResponse } from './integrations/gam-service.mjs';
import { blockStoredDraftCdn } from './runtime/stored-draft-safety.mjs';
import baseApp from './app-ads-txt-managed-file';
import { getAuthenticatedUser, isSameOriginMutation, type AuthEnv } from './auth';
import { handleBuiltinPreview, readPreviewSnapshot, runtimeDescriptor } from './runtime/builtin-preview-service.mjs';
import { previewInput, digest } from './runtime/preview-snapshot.mjs';
import { handlePrebidPreflight } from './runtime/prebid-preflight-service.mjs';
import { handleArtifactBundle } from './runtime/artifact-bundle-service.mjs';
import type { ReleaseEnv } from './releases';
import { siteRuntimeResponse } from './site-runtime/service.mjs';
import { packageResponse, packageAssetResponse, builtInCdn } from './site-runtime/releases.mjs';
import { packageTestPageResponse } from './site-runtime/test-page.mjs';
import { abEditorResponse } from './site-runtime/ab-editor.mjs';
import {requireSupportedCacheGenerator} from './site-runtime/prebid-cache-settings.mjs';
import { scriptLibraryResponse } from './site-runtime/script-library.mjs';
import { mainAbTestsResponse } from './site-runtime/ab-tests.mjs';
import { pageCountIntakeResponse } from './experiments/ab-page-count-api.mjs';
import {packageFileName} from '../shared/integration-kit/path.mjs';
interface Env extends AuthEnv, ReleaseEnv { ASSETS: Fetcher; GAM_CREDENTIALS_KEY?: string }
const downstream = baseApp as {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>;
  scheduled?(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> | void;
};
export default {
  async fetch(request, env, ctx): Promise<Response> {
    const pageCount = await pageCountIntakeResponse(request, env);
    if (pageCount) return pageCount;
    const country = countryResponse(request);
    if (country) return country;
    try { const cdn = await builtInCdn(request,env); if(cdn)return cdn; }
    catch { return new Response('Release file unavailable',{status:404,headers:{'cache-control':'no-store'}}); }
    const draftBlock = blockStoredDraftCdn(request);
    if (draftBlock) return draftBlock;
    const url = new URL(request.url);
    if (url.pathname === '/api/organization' || url.pathname.startsWith('/api/organization/')) {
      const actor = await getAuthenticatedUser(request, env);
      return organizationResponse(request, env, actor?.email);
    }
    const abTestsMatch=url.pathname.match(/^\/api\/publishers\/([a-z0-9][a-z0-9-]{0,97})\/ab-tests(?:\/.*)?$/);
    if(abTestsMatch){
      const actor=await getAuthenticatedUser(request,env);
      const fail=(error:string,status:number)=>Response.json({error},{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
      if(!actor)return fail('Authentication required.',401);
      if(!isSameOriginMutation(request)||(['POST','DELETE','PUT'].includes(request.method)&&request.headers.get('origin')!==url.origin))return fail('Same-origin request required.',403);
      return mainAbTestsResponse(request,env,abTestsMatch[1],actor.email);
    }
    const libraryMatch=url.pathname.match(/^\/api\/publishers\/([a-z0-9][a-z0-9-]{0,97})\/script-library(?:\/(scripts|tests)(?:\/(tanjug-(?:script-[12]|test-1)\.0\.0-[a-f0-9]{64})\.zip)?)?$/);
    if(libraryMatch){
      const actor=await getAuthenticatedUser(request,env);
      const fail=(error:string,status:number)=>new Response(JSON.stringify({error}),{status,headers:{'content-type':'application/json','cache-control':'private, no-store'}});
      if(!actor)return fail('Authentication required.',401);
      if(!isSameOriginMutation(request)||(['POST','DELETE','PUT'].includes(request.method)&&request.headers.get('origin')!==url.origin))return fail('Same-origin request required.',403);
      return scriptLibraryResponse(request,env,libraryMatch[1],libraryMatch[2]??null,libraryMatch[3]??null,actor.email);
    }
    const abEditorMatch=url.pathname.match(/^\/api\/publishers\/([a-z0-9][a-z0-9-]{0,97})\/ab-experiments(?:\/(baseline|tanjug-ab-2\.0\.0-[a-f0-9]{64})\.zip)?$/);
    if(abEditorMatch){
      const actor=await getAuthenticatedUser(request,env);
      const fail=(error:string,status:number)=>new Response(JSON.stringify({error}),{status,headers:{'content-type':'application/json','cache-control':'private, no-store'}});
      if(!actor)return fail('Authentication required.',401);
      if(!isSameOriginMutation(request)||(['POST','DELETE','PUT'].includes(request.method)&&request.headers.get('origin')!==url.origin))return fail('Same-origin request required.',403);
      return abEditorResponse(request,env,abEditorMatch[1],abEditorMatch[2]??null,actor.email);
    }
    if (url.pathname.startsWith('/api/integrations/gam/')) {
      const actor = await getAuthenticatedUser(request, env);
      if (!actor) return new Response(JSON.stringify({error:'Authentication required.'}), {status:401,headers:{'content-type':'application/json','cache-control':'no-store'}});
      return gamResponse(request,env,actor.email);
    }

    const packageMatch=url.pathname.match(/^\/api\/publishers\/([a-z0-9][a-z0-9-]{0,97})\/builtin-releases(?:\/(builtin-release-[a-f0-9]{64})\/(index|test-page|files\/(.+)))?$/);
    if(packageMatch){
      const actor=await getAuthenticatedUser(request,env);
      const fail=(error:string,status:number)=>new Response(JSON.stringify({error}),{status,headers:{'content-type':'application/json','cache-control':'private, no-store'}});
      if(!actor)return fail('Authentication required.',401);
      if(!isSameOriginMutation(request)||(request.method==='POST'&&request.headers.get('origin')!==url.origin))return fail('Same-origin request required.',403);
      if(packageMatch[3]==='test-page')return packageTestPageResponse(request,env,packageMatch[1],packageMatch[2]);
      if(packageMatch[2]){
        const name=packageMatch[4]===undefined?null:packageFileName(packageMatch[4]);
        if(packageMatch[4]!==undefined&&name===null)return fail('File not found.',404);
        return packageAssetResponse(request,env,packageMatch[1],packageMatch[2],name);
      }
      return packageResponse(request,env,packageMatch[1],actor.email);
    }
    // Channel changes must use the verified package workflow. The shared delete
    // endpoint already authenticates, confirms the exact ID and protects active
    // releases; allow only that exact route through (never a channel sub-route).
    const builtinReleasePath=/^\/api\/publishers\/[^/]+\/releases\/builtin-release-[a-f0-9]{64}(?:\/|$)/.test(url.pathname);
    const builtinReleaseDelete=request.method==='DELETE'&&/^\/api\/publishers\/[^/]+\/releases\/builtin-release-[a-f0-9]{64}$/.test(url.pathname);
    if(builtinReleasePath&&!builtinReleaseDelete&&!['GET','HEAD'].includes(request.method))return new Response(JSON.stringify({error:'Use Generate and releases for this built-in package.'}),{status:409,headers:{'content-type':'application/json','cache-control':'no-store'}});
    const oldGenerate=url.pathname.match(/^\/api\/publishers\/([a-z0-9][a-z0-9-]{0,97})\/releases\/(generate|validate)$/);
    if(oldGenerate){
      if(!await getAuthenticatedUser(request,env))return new Response('Authentication required.',{status:401});
      const row=await env.DB?.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').bind(oldGenerate[1]).first<{config_json:string}>();
      // A site with a saved built-in script version is told to use Generate and releases, not
      // to select a version it may already have; this older route never applies bid caching.
      if(row){try{if(!JSON.parse(row.config_json).builtinRuntimeSelection)requireSupportedCacheGenerator(JSON.parse(row.config_json));requireRevenueRuntime(JSON.parse(row.config_json),null);requireContextualRuntime(JSON.parse(row.config_json),null);requireBidderRulesScript(JSON.parse(row.config_json),null);requireBidderRulesRuntime(JSON.parse(row.config_json),null);}catch(e){return new Response(JSON.stringify({error:(e as Error).message}),{status:409,headers:{'content-type':'application/json','cache-control':'no-store'}});}}
      if(row&&JSON.parse(row.config_json).builtinRuntimeSelection)return new Response(JSON.stringify({error:'Use Generate and releases with the saved built-in script version.'}),{status:409,headers:{'content-type':'application/json','cache-control':'no-store'}});
    }
    const revenueMatch=url.pathname.match(/^\/api\/publishers\/([a-z0-9][a-z0-9-]{0,97})\/(deals|outstream-settings|contextual-signals|bidder-rules)(\/build-kit)?$/);
    if(revenueMatch){
      const fail=(error:string,status:number)=>Response.json({error},{status,headers:{'cache-control':'private, no-store'}});
      const actor=await getAuthenticatedUser(request,env);
      if(!actor)return fail('Authentication required.',401);
      if(url.search)return fail('Unknown query.',400);
      if(!['GET','POST'].includes(request.method))return fail('Method not allowed.',405);
      if(!isSameOriginMutation(request)||(request.method==='POST'&&request.headers.get('origin')!==url.origin))return fail('Same-origin request required.',403);
      if(revenueMatch[3])return revenueMatch[2]==='contextual-signals'?contextualBuildKitResponse(request,env,revenueMatch[1]):fail('Not found.',404);
      if(revenueMatch[2]==='contextual-signals')return contextualSignalSettingsResponse(request,env,revenueMatch[1],actor.email);
      if(revenueMatch[2]==='bidder-rules')return bidderRuleSettingsResponse(request,env,revenueMatch[1],actor.email);
      return revenueMatch[2]==='deals'?dealSettingsResponse(request,env,revenueMatch[1],actor.email):outstreamSettingsResponse(request,env,revenueMatch[1],actor.email);
    }
    const settingsMatch=url.pathname.match(/^\/api\/publishers\/([a-z0-9][a-z0-9-]{0,97})\/builtin-site-settings$/);
    if(settingsMatch){
      const actor=await getAuthenticatedUser(request,env);
      const fail=(error:string,status:number)=>new Response(JSON.stringify({error}),{status,headers:{'content-type':'application/json','cache-control':'private, no-store'}});
      if(!actor)return fail('Authentication required.',401);
      if(url.search)return fail('Unknown query.',400);
      if(!['GET','POST'].includes(request.method))return fail('Method not allowed.',405);
      if(!isSameOriginMutation(request)||(request.method==='POST'&&request.headers.get('origin')!==url.origin))return fail('Same-origin request required.',403);
      return siteRuntimeResponse(request,env,settingsMatch[1],actor.email);
    }
    const match = url.pathname.match(/^\/api\/publishers\/([^/]+)\/(builtin-runtime-preview|builtin-runtime-prebid-check|builtin-runtime-bundle)$/);
    if (!match) return downstream.fetch(request, env, ctx);
    const headers = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
    const fail = (error: string, status: number) => new Response(JSON.stringify({ error }), { status, headers });
    const actor=await getAuthenticatedUser(request, env);
    if (!actor) return fail('Authentication required.', 401);
    const prebidCheck = match[2] === 'builtin-runtime-prebid-check';
    const bundle = match[2] === 'builtin-runtime-bundle';
    if (bundle ? request.method !== 'POST' : prebidCheck ? request.method !== 'GET' : !['GET', 'POST'].includes(request.method)) return fail('Method not allowed.', 405);
    if (!isSameOriginMutation(request) || (request.method === 'POST' && request.headers.get('origin') !== url.origin)) return fail('Same-origin request required.', 403);
    let siteId: string;
    try { siteId = decodeURIComponent(match[1]); } catch { return fail('Invalid site ID.', 400); }
    const revenueConfig=await env.DB?.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').bind(siteId).first<{config_json:string}>();
    if(revenueConfig){try{requireRevenueRuntime(JSON.parse(revenueConfig.config_json),null);requireContextualRuntime(JSON.parse(revenueConfig.config_json),null);requireBidderRulesScript(JSON.parse(revenueConfig.config_json),null);requireBidderRulesRuntime(JSON.parse(revenueConfig.config_json),null);}catch(e){return fail((e as Error).message,409);}}
    if (bundle) {
      if(revenueConfig){try{requireSupportedCacheGenerator(JSON.parse(revenueConfig.config_json));}catch(e){return fail((e as Error).message,409);}}
      const reviewedRequest=activeCompilerExecutor()?request.clone():null;
      const response=await handleArtifactBundle(request, env, siteId);
      if(reviewedRequest&&response.ok){
        const bytes=await response.clone().arrayBuffer();
        const contentSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),value=>value.toString(16).padStart(2,'0')).join('');
        const review=await reviewedRequest.json() as {reviewHash:string};
        await appendCompilerGenerationReceipt(env.DB,{siteId,actor:actor.email,artifactId:`candidate-${contentSha256}`,
          contentSha256,hashKind:'zip-sha256',disposition:'generated',operation:'minify-legacy-builtin-candidate-download',
          inputs:[{kind:'reviewed-configuration',sha256:review.reviewHash},{kind:'runtime-source',sha256:runtimeDescriptor.codeSha256}]});
      }
      return response;
    }
    if (prebidCheck) return handlePrebidPreflight(request, env, siteId, {
      readSnapshot: readPreviewSnapshot, normalizeInput: previewInput, digest, runtime: runtimeDescriptor,
    });
    return handleBuiltinPreview(request, env, siteId);
  },
  scheduled(controller, env, ctx): Promise<void> | void { return downstream.scheduled?.(controller, env, ctx); },
} satisfies ExportedHandler<Env>;
