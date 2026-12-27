import {createHash} from 'node:crypto';
import {neutralDraft} from './neutral-ab-fixtures.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';

const encode=new TextEncoder(),decode=new TextDecoder();
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

/** Compositor-only synthetic records: these prove saved-byte compatibility, not
 * the runtime compiler or the native viewability module. Those have their own
 * generated-runtime/native-build tests. No publisher or live demand is used. */
export async function runtime331AbDraft({label='A',version='3.31.0',enabled=false,firePixels=false,config:overrides={}}={}){
  const script=`window.ADS_BUILD_TS='20261207_120000';window.ADOPS_RELEASE='20261207_120000';window.ADOPS_SITE_ID='neutral-site';window.ADOPS_GENERATOR_PROFILE='ad-runtime-${version}';`;
  const draft=await neutralDraft({label,script});
  return rewriteRuntime331AbDraft(draft,config=>{
    config.runtime={...config.runtime,runtimeId:'ad-runtime-'+version,runtimeVersion:version,
      capabilities:['neutral-publisher-output',...(version==='3.31.0'?['bid-viewability']:[])]};
    config.core={gamPath:'/123/synthetic/',bidders:[{bidder:'openx',params:{unit:'synthetic-unit',delDomain:'synthetic.example.invalid'}}],
      userSync:{userIds:[{name:'id5Id',params:{partner:123}}]},maxCmpTimeout:3000};
    config.options.schain={validation:'strict',config:{ver:'1.0',complete:1,nodes:[{asi:'synthetic.example.invalid',sid:'123',hp:1}]}};
    if(version==='3.31.0')config.bidViewability={enabled,firePixels};
    Object.assign(config,overrides);
  });
}

/** Re-seal a deliberate settings/file change, exactly as a distinct saved draft.
 * An unsealed mutation should instead be rejected by the compositor. */
export async function rewriteRuntime331AbDraft(draft,change=()=>{},replaceFiles={}){
  const files={...draft.files,...replaceFiles};
  const config=JSON.parse(decode.decode(files['config.json']));
  change(config);
  files['config.json']=encode.encode(JSON.stringify(config));
  const manifest=JSON.parse(decode.decode(files['manifest.json']));
  manifest.runtime=config.runtime;
  manifest.prebidBuild=config.prebidBuild;
  manifest.configHash=hash(files['config.json']);
  manifest.files=Object.fromEntries(Object.entries(files).filter(([path])=>path!=='manifest.json')
    .map(([path,bytes])=>[path,{byteSize:bytes.length,sha256:hash(bytes)}]));
  files['manifest.json']=encode.encode(JSON.stringify(manifest));
  const {descriptor}=await describeCandidate(manifest.siteId,{files});
  return {files,release:{...draft.release,id:descriptor.releaseId,runtime:config.runtime}};
}
