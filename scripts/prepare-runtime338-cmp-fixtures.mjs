/** Offline qualification fixtures: exact new compiler output, synthetic identities. */
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {genericSnapshot} from '../tests/support/runtime3374-fixture.mjs';
import {bidCacheSite} from '../tests/runtime/bid-cache323-site.mjs';
import {descriptor,fullDescriptor,staticDescriptor} from '../.generated/runtime-338-manifest.mjs';
import {previewInput} from '../worker/runtime-338/snapshot.mjs';
import {compileRuntime338} from '../worker/runtime-338/compiler.mjs';
import {finalizeJavaScript} from '../worker/runtime/artifact-minifier.mjs';
const root=resolve(import.meta.dirname,'..'),hash=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function prepareCmpFixtures(out=resolve(root,'.generated/runtime338-cmp')){
 await mkdir(out,{recursive:true});const profiles=[];
 for(const name of ['publisher-gam','managed-gam','managed-prebid','static-prebid'])for(const mode of ['recover','observe']){
  let snapshot,dom,code,managed=name.startsWith('managed');
  if(!managed&&name==='publisher-gam'){const fixture=genericSnapshot();snapshot=fixture.snapshot;dom=fixture.dom;code=fixture.code;}
  else {snapshot=bidCacheSite({cache:{enabled:false,maxBidAgeSeconds:60}});dom=code='Billboard';}
  snapshot.units=snapshot.units.filter(unit=>unit.code===code);snapshot.rules=snapshot.rules.filter(rule=>!['__BTF__'].includes(rule.rule_key));
  snapshot.rules=snapshot.rules.map(rule=>{const value=JSON.parse(rule.rule_json);value.refresh={enabled:false,minSeconds:30,minViewPct:0,maxRefreshes:20};return {...rule,rule_json:JSON.stringify(value)};});
  const config=JSON.parse(snapshot.config.config_json);config.enablePrebid=name==='managed-prebid'||name==='static-prebid';config.runtimeControls.consentLifecycle={mode,stallAfterMs:30000};
  if(config.runtimeControls.publisherCompatibility)config.runtimeControls.publisherCompatibility.units=Object.fromEntries(Object.entries(config.runtimeControls.publisherCompatibility.units).filter(([key])=>key===code));
  if(managed)config.runtimeControls.integrationKitFormat='react';
  if(!config.enablePrebid)snapshot.bidders=[];
  snapshot.config.config_json=JSON.stringify(config);snapshot.site.id='cmp-qualification-'+name;snapshot.site.domain=name+'.example.invalid';
  const generated=compileRuntime338(previewInput(snapshot,name==='static-prebid'?staticDescriptor:managed?fullDescriptor:descriptor,'20261219_150000'));
  const finalized=await finalizeJavaScript(generated.adsJs,{cleanComments:true}),files={};
  for(const [suffix,source]of[['js',finalized.adsJs],['min.js',finalized.adsMinJs]]){
   const file=name+'-'+mode+'.'+suffix;await writeFile(resolve(out,file),source);files[suffix]={file,sha256:hash(source)};
  }
  profiles.push({name:name+'-'+mode,version:name==='static-prebid'?'3.38.2':managed?'3.38.1':'3.38.0',mode,dom,code,managed,prebid:config.enablePrebid,files});
 }
 const native=await readFile(resolve(root,'vendor/prebid/tanjug-11.34.0/prebid.js'));
 const manifest={schemaVersion:1,version:'3.38.0',profiles,prebid:{version:'11.34.0',file:'vendor/prebid/tanjug-11.34.0/prebid.js',sha256:hash(native)},scope:'Exact generated readable/minified programs; synthetic CMP/demand and intercepted native SDK network only. No production traffic, fill, revenue or provider acceptance.'};
 await writeFile(resolve(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');return manifest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const result=await prepareCmpFixtures(process.argv[2]);console.log(JSON.stringify({profiles:result.profiles.length,version:result.version}));}
