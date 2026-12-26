/** Source-inspection fixtures only: no runtime, GPT or SDK is executed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {assertHtml3413ProgramContract} from '../../scripts/html3413-parity-contract.mjs';
import {createSdkLease3412} from '../../worker/runtime-3412/browser-sdk-lease.mjs';
import {createGamAutomaticLazy3413} from '../../worker/runtime-3413/browser-gam-lazy.mjs';
import {restoreSdkLeaseSource3413} from '../../worker/runtime-3413/native-bootstrap.mjs';
import {finalizeJavaScript} from '../../worker/runtime/artifact-minifier.mjs';

const metadata='initializeAdRuntimeMetadata(window,[null,null,null,"ad-runtime-3.41.3"]);';
const config={runtime:{runtimeId:'ad-runtime-3.41.3',runtimeVersion:'3.41.3'},core:{explicitUnits:[{id:'Banner'}]}};
const mode=projection=>({projection,effectivePrebid:projection==='native',inactiveFormats:[]});
const native=metadata+'\n'+createSdkLease3412.toString()+`\nObject.getOwnPropertyDescriptor(window,'__AD_AB_SDK_3413');
if(context.runtimeId!=='ad-runtime-3.41.3')throw Error('foreign');var child='ad-slot-3412-';`;
const gam=metadata+'\n'+createGamAutomaticLazy3413.toString()+'\nfunction wireLazyBtf(){}';

for(const [projection,source]of [['gam-only',gam],['extended-gam',metadata+"var child='ad-slot-3412-';"],['native',native]])test(projection+' inspects both program formats with inherited factories and current identity',async()=>{
 const files=await finalizeJavaScript(source);
 for(const raw of [files.adsJs,files.adsMinJs]){
  const program=projection==='native'?restoreSdkLeaseSource3413(raw):raw;
  const inspected=assertHtml3413ProgramContract(program,{mode:mode(projection),config});
  assert.equal(inspected.runtimeId,'ad-runtime-3.41.3');assert.equal(inspected.projection,projection);
  assert.equal(inspected.automaticGamFactory?.name,projection==='gam-only'?'createGamAutomaticLazy3413':undefined);
  assert.equal(inspected.sdkLease?.factory,projection==='native'?'createSdkLease3412':undefined);
  assert.equal(inspected.sdkLease?.abContext,projection==='native'?'__AD_AB_SDK_3413':undefined);
 }
});
test('inactive OFF requires neither Automatic GAM nor native ownership',()=>{
 const inactive={...mode('extended-gam'),inactiveFormats:['Video']},empty={...config,core:{explicitUnits:[]}};
 const inspected=assertHtml3413ProgramContract(metadata,{mode:inactive,config:empty});
 assert.equal(inspected.inactive,true);assert.equal(inspected.automaticGamFactory,null);assert.equal(inspected.sdkLease,null);assert.equal(inspected.nativeChildPrefix,null);
});
test('an explicit-rule program without the automatic hook does not invent its factory',()=>{
 assert.equal(assertHtml3413ProgramContract(metadata,{mode:mode('gam-only'),config}).automaticGamFactory,null);
});
for(const [label,source]of [
 ['foreign A/B context',native.replace('__AD_AB_SDK_3413','__AD_AB_SDK_3412')],
 ['foreign context runtime',native.replace("context.runtimeId!=='ad-runtime-3.41.3'","context.runtimeId!=='ad-runtime-3.41.2'")],
 ['altered canonical SDK factory',native.replace('timeoutMs = 3000','timeoutMs = 3001')],
 ['renamed inherited SDK factory',native.replaceAll('createSdkLease3412','createSdkLease3413')],
 ['foreign native child prefix',native.replace('ad-slot-3412-','ad-slot-3413-')],
])test(label+' is rejected by current program inspection',()=>{
 assert.throws(()=>assertHtml3413ProgramContract(source,{mode:mode('native'),config}));
});
test('automatic GAM factory mutation and an active factory in inactive OFF are rejected',async()=>{
 const source=(await finalizeJavaScript(gam)).adsJs;
 assert.throws(()=>assertHtml3413ProgramContract(source.replace('createGamAutomaticLazy3413','createGamAutomaticLazy3412'),{mode:mode('gam-only'),config}));
 assert.throws(()=>assertHtml3413ProgramContract(source,{mode:{...mode('gam-only'),inactiveFormats:['Video']},config:{...config,core:{explicitUnits:[]}}}));
});
