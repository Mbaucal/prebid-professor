import {descriptor as parentDescriptor} from '../../.generated/runtime-333-manifest.mjs';
import {previewInput as parentInput} from '../runtime-333/snapshot.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
import {normalizeKeywordGate} from '../../shared/keyword-gate/settings.mjs';

/** Preserve the full site's validated account/module/configuration snapshot. */
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
  if(descriptor?.id!=='ad-runtime-3.35.0'||descriptor.version!=='3.35.0')throw Error('Select the explicit full managed runtime 3.35.0.');
  const config=JSON.parse(snapshot.config.config_json),format=config.runtimeControls?.integrationKitFormat??'both';
  if(!['html','react','both'].includes(format))throw Error('Choose HTML, React or Both for the integration kit.');
  const copy=structuredClone(snapshot),clean=JSON.parse(copy.config.config_json),keywordGate=normalizeKeywordGate(config.runtimeControls?.keywordGate);
  if(clean.runtimeControls)delete clean.runtimeControls.keywordGate;
  copy.config.config_json=JSON.stringify(clean);
  const input=parentInput(copy,parentDescriptor,timestamp,takeOver,countryTarget),identity=compilationInput(input);
  input.core.generatorProfileId=descriptor.id;input.integrationKitFormat=format;
  input.keywordGate=keywordGate;
  const overlayCode=input.overlay?.code;
  input.managedDisplay={protocol:'managed-display-v1',runtimeVersion:'3.35.0',siteId:input.core.siteId,
    units:input.core.explicitUnits.filter(unit=>unit.id!==overlayCode&&unit.id!=='Interstitial').map(unit=>structuredClone(unit)),
    documentUnits:[...(overlayCode?[{id:overlayCode,format:'takeover'}]:[]),...(input.options.takeOver?.enabled?[{id:'Interstitial',format:'interstitial-fallback'}]:[])],
    ownership:{display:'page-instance',sticky:'page-instance',takeOver:'document',interstitial:'document'}};
  rememberInput(input,identity.safeInput,identity.identity);return input;
}
