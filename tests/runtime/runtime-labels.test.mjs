import test from 'node:test';
import assert from 'node:assert/strict';
import {htmlDeliveryNote,isHtmlWithoutCountryVersion,isReactDivRuntime,runtimeIntegrationSuffix,runtimeLabel,publicRuntimeHistory,publicRuntimeChoices,runtimeVersionDisplay,abReportingKey} from '../../src/site-workspace/runtime-labels.ts';

test('HTML 3.30.1 appears alongside 3.30.0 with mode-specific delivery guidance only for its own pin',()=>{
 const pin=version=>Object.freeze({runtimeId:'ad-runtime-'+version,runtimeVersion:version});
 const choices=publicRuntimeChoices(['3.30.0','3.31.0','3.30.1'].map(version=>({version,pin:pin(version)})));
 assert.deepEqual(choices.map(item=>runtimeLabel(item.version)+runtimeIntegrationSuffix(item.pin)),
  ['3.31.0','3.30.1 · HTML · No GEO','3.30.0']);
 const html=choices[1].pin;
 const gam=htmlDeliveryNote(html,false),prebid=htmlDeliveryNote(html,true);
 for(const mode of [gam,prebid]){
  assert.match(mode,/skips country lookup and omits geo_country/);
  assert.match(mode,/Google Publisher Tag \(GPT\) and your CMP/);
 }
 assert.match(gam,/no extra scripts or currency feed/);
 assert.match(prebid,/Prebid\.js with the currency module and an external exchange rate feed/);
 assert.doesNotMatch(prebid,/no extra scripts/);
 for(const other of [pin('3.30.0'),{...html,runtimeId:'ad-runtime-3.30.0'},{...html,runtimeVersion:'3.30.0'},null]){
  assert.equal(runtimeIntegrationSuffix(other),'');
  assert.equal(htmlDeliveryNote(other,true),'');
 }
 assert.equal(runtimeIntegrationSuffix(pin('3.35.4')),' · HTML + React');
});

for (const modular of ['3.30.2','3.30.3']) test(modular + ' identifies the modular HTML build and its delivery requirements only on a matching pin',()=>{
 const pin={runtimeVersion:modular,runtimeId:'ad-runtime-'+modular};
 for (const version of ['3.30.1','3.30.2','3.30.3','3.30.4']) assert.equal(isHtmlWithoutCountryVersion(version),true);
 for (const version of [null,'3.30.0','3.30.5','3.35.4']) assert.equal(isHtmlWithoutCountryVersion(version),false);
 assert.equal(runtimeIntegrationSuffix(pin),' · HTML · No GEO · Modular');
 assert.equal(runtimeIntegrationSuffix(pin,true),' · HTML · No GEO');
 assert.match(htmlDeliveryNote(pin,false),/automatically omits code for unused formats.*skips country lookup.*no extra scripts or currency feed/);
 assert.match(htmlDeliveryNote(pin,true),/automatically omits code for unused formats.*currency module and an external exchange rate feed/);
 for (const other of [{...pin,runtimeId:'ad-runtime-3.30.1'},{...pin,runtimeVersion:'3.30.1'}]){
  assert.equal(runtimeIntegrationSuffix(other),'');
  assert.equal(htmlDeliveryNote(other,true),'');
 }
});

test('3.30.4 clearly identifies automatic React div renewal without a managed kit',()=>{
 const pin={runtimeVersion:'3.30.4',runtimeId:'ad-runtime-3.30.4'};
 assert.equal(isReactDivRuntime(pin),true);
 assert.equal(runtimeIntegrationSuffix(pin),' · React · HTML divs · GAM only · No GEO');
 assert.equal(runtimeIntegrationSuffix(pin,true),' · React · HTML divs');
 assert.match(htmlDeliveryNote(pin,false),/standard display slots.*stable, unique IDs.*automatically detects.*GPT.*CMP.*No React component kit/);
 assert.match(htmlDeliveryNote(pin,true),/Switch to GAM \/ AdX only/);
 for(const other of [{...pin,runtimeId:'ad-runtime-3.30.3'},{...pin,runtimeVersion:'3.30.3'}]){
  assert.equal(isReactDivRuntime(other),false);
  assert.equal(runtimeIntegrationSuffix(other),'');
  assert.equal(htmlDeliveryNote(other,true),'');
 }
});

test('public version labels hide only known development suffixes and never mutate pins',()=>{
 for(const [input,output] of [['3.16.0','3.16.0'],['3.16.0-revenue.preview.3','3.16.0'],['3.10.0-tessera.preview.1','3.10.0'],['3.16.0-customer.preview.3','3.16.0-customer.preview.3'],['custom-revenue.preview.3','custom-revenue.preview.3'],['','Invalid saved version']])assert.equal(runtimeLabel(input),output);
 const pin=Object.freeze({runtimeVersion:'3.16.0-revenue.preview.3',runtimeSha256:'c257412bbcfa4e004a4e56dd320b4c043bdfc4b755bde7cdfa32b09ce4a189da'});
 assert.equal(runtimeLabel(pin.runtimeVersion),'3.16.0');assert.equal(pin.runtimeVersion,'3.16.0-revenue.preview.3');
});

test('HTML 3.41.3 keeps explicit dual-mode delivery guidance only for its exact identity',()=>{
 const pin=Object.freeze({runtimeVersion:'3.41.3',runtimeId:'ad-runtime-3.41.3'});
 assert.equal(runtimeIntegrationSuffix(pin),' · HTML');
 assert.match(htmlDeliveryNote(pin,false),/GAM inventory.*loads no Prebid file and waits for no auction/);
 assert.match(htmlDeliveryNote(pin,true),/wrapper loads that verified file.*remove any separate prebid\.js script tag/);
 assert.deepEqual(pin,{runtimeVersion:'3.41.3',runtimeId:'ad-runtime-3.41.3'});
 for(const other of [{...pin,runtimeId:'ad-runtime-3.41.2'},{...pin,runtimeVersion:'3.41.2'},
   {runtimeVersion:'3.41.5',runtimeId:'ad-runtime-3.41.5'}]){
  assert.equal(runtimeIntegrationSuffix(other),'');assert.equal(htmlDeliveryNote(other,false),'');
 }
});

test('HTML 3.41.4 keeps explicit dual-mode delivery guidance only for its exact identity',()=>{
 const pin=Object.freeze({runtimeVersion:'3.41.4',runtimeId:'ad-runtime-3.41.4'});
 assert.equal(runtimeIntegrationSuffix(pin),' · HTML');
 assert.match(htmlDeliveryNote(pin,false),/GAM inventory.*loads no Prebid file and waits for no auction/);
 assert.match(htmlDeliveryNote(pin,true),/wrapper loads that verified file.*remove any separate prebid\.js script tag/);
 assert.deepEqual(pin,{runtimeVersion:'3.41.4',runtimeId:'ad-runtime-3.41.4'});
 for(const other of [{...pin,runtimeId:'ad-runtime-3.41.2'},{...pin,runtimeVersion:'3.41.2'},
   {runtimeVersion:'3.41.5',runtimeId:'ad-runtime-3.41.5'}]){
  assert.equal(runtimeIntegrationSuffix(other),'');assert.equal(htmlDeliveryNote(other,false),'');
 }
});

test('supported choices use clean descending versions and the exact stable identity',()=>{
 const older=Object.freeze({version:'3.14.0',channel:'stable',pin:'readiness'}),stable=Object.freeze({version:'3.16.0',channel:'stable',pin:'stable'});
 const early=Object.freeze({version:'3.16.0-revenue.preview.1',channel:'preview',pin:'early'}),latest=Object.freeze({version:'3.16.0-revenue.preview.3',channel:'preview',pin:'latest'});
 const inputs=Object.freeze([early,older,{version:'3.9.1-tessera.preview.2',channel:'preview'},latest,stable,{version:'3.17.0-custom.preview.1',channel:'preview'},{version:'3.15.0-tessera.preview.2',channel:'preview'},{version:'3.15.0-tessera.preview.10',channel:'preview'}]);
 const before=JSON.stringify(inputs),choices=publicRuntimeChoices(inputs);
 assert.deepEqual(choices.map(item=>runtimeLabel(item.version)),['3.16.0','3.14.0']);
 assert.equal(choices[0],stable);assert.equal(choices[1],older);
 assert.equal(JSON.stringify(inputs),before);
 assert.deepEqual(publicRuntimeChoices([latest,early]),[],'Frozen development builds are not freshly selectable under public aliases');
 const duplicate={version:'3.16.0',channel:'preview',pin:'non-stable'};
 assert.deepEqual(publicRuntimeChoices([duplicate,stable]),[stable]);
});

test('future stable versions are supported without hardcoding the current release',()=>{
 const current={version:'3.16.0',channel:'stable',pin:'current'},fixed={version:'3.16.1',channel:'stable',pin:'fixed'};
 const choices=publicRuntimeChoices([current,fixed]);
 assert.deepEqual(choices,[fixed,current]);assert.equal(choices[0].channel,'stable');
});
test('public history groups known builds into one version and always prefers its stable record',()=>{
 const stable=Object.freeze({version:'3.16.0',codeSha256:'stable',title:'Tessera 3.16.0'}),preview1=Object.freeze({version:'3.16.0-revenue.preview.1',codeSha256:'old1'}),preview3=Object.freeze({version:'3.16.0-revenue.preview.3',codeSha256:'old3'}),older=Object.freeze({version:'3.14.0',codeSha256:'older'});
 for(const records of [[preview1,older,preview3,stable],[stable,preview1,preview3,older]]){
  const frozen=Object.freeze(records);const before=JSON.stringify(frozen),visible=publicRuntimeHistory(frozen);
  assert.equal(visible.filter(item=>runtimeLabel(item.version)==='3.16.0').length,1);
  assert.equal(visible.find(item=>runtimeLabel(item.version)==='3.16.0'),stable);
  assert(visible.includes(older));assert.equal(JSON.stringify(frozen),before);
 }
 const unknown=[{version:'3.16.0-other.preview.1'},{version:'3.16.0-other.preview.2'}];assert.deepEqual(publicRuntimeHistory(unknown),unknown);
});

test('only the explicit HTML Preview2, Preview3 and Preview4 are newly selectable and remain distinct from frozen 3.41.4',()=>{
 const pin=Object.freeze({runtimeVersion:'3.41.4-preview.2',runtimeId:'ad-runtime-3.41.4-preview.2'});
 const preview=Object.freeze({version:pin.runtimeVersion,channel:'preview',pin});
 const pin3=Object.freeze({runtimeVersion:'3.41.4-preview.3',runtimeId:'ad-runtime-3.41.4-preview.3'});
 const pin4=Object.freeze({runtimeVersion:'3.41.4-preview.4',runtimeId:'ad-runtime-3.41.4-preview.4'});
 const preview3=Object.freeze({version:pin3.runtimeVersion,channel:'preview',pin:pin3});
 const preview4=Object.freeze({version:pin4.runtimeVersion,channel:'preview',pin:pin4});
 const original=Object.freeze({version:'3.41.4',channel:'preview',pin:{runtimeVersion:'3.41.4',runtimeId:'ad-runtime-3.41.4'}});
 const choices=publicRuntimeChoices([original,preview,preview3,preview4,{version:'3.41.4-preview.5',channel:'preview'}]);
 assert.deepEqual(choices,[preview4,preview3,preview,original]);
 assert.deepEqual(publicRuntimeChoices([preview3,original,preview4,preview]),[preview4,preview3,preview,original],'input order does not decide the 3.41.4 order');
 assert.equal(runtimeLabel(pin.runtimeVersion)+runtimeIntegrationSuffix(pin),'3.41.4 · HTML · Preview2');
 assert.equal(runtimeLabel(pin3.runtimeVersion)+runtimeIntegrationSuffix(pin3),'3.41.4 · HTML · Preview3 · Sticky refresh fix');
 assert.equal(runtimeLabel(pin4.runtimeVersion)+runtimeIntegrationSuffix(pin4),'3.41.4 · HTML · Preview4 · GPT targeting');
 assert.equal(runtimeLabel(pin3.runtimeVersion)+runtimeIntegrationSuffix(pin3,true),'3.41.4 · HTML · Preview3');
 assert.equal(runtimeLabel(pin4.runtimeVersion)+runtimeIntegrationSuffix(pin4,true),'3.41.4 · HTML · Preview4');
 assert.equal(runtimeIntegrationSuffix({...pin3,runtimeId:'ad-runtime-3.41.4-preview.2'}),'','a mismatched Preview3 identity gets no HTML suffix');
 assert.equal(runtimeIntegrationSuffix({...pin4,runtimeId:'ad-runtime-3.41.4-preview.3'}),'','a mismatched Preview4 identity gets no HTML suffix');
 assert.equal(runtimeVersionDisplay(pin3.runtimeVersion),'3.41.4 Preview3');
 assert.equal(runtimeVersionDisplay(pin4.runtimeVersion),'3.41.4 Preview4');
 assert.deepEqual(publicRuntimeHistory([preview4,preview3,preview,original]),[preview4,preview3,preview,original]);
 assert.deepEqual(publicRuntimeHistory([preview,original]),[preview,original]);
 assert.deepEqual(publicRuntimeHistory([preview3,preview,original]),[preview3,preview,original]);
 assert.match(htmlDeliveryNote(pin4,true),/wrapper loads that verified file/);
 assert.match(htmlDeliveryNote(pin4,false),/loads no Prebid file and waits for no auction/);
 assert.match(htmlDeliveryNote(pin,false),/loads no Prebid file and waits for no auction/);
 assert.match(htmlDeliveryNote(pin,true),/wrapper loads that verified file/);
 assert.equal(runtimeIntegrationSuffix({...pin,runtimeId:'ad-runtime-3.41.4'}),'');
 assert.equal(pin.runtimeVersion,'3.41.4-preview.2');
 assert.equal(runtimeVersionDisplay(pin.runtimeVersion),'3.41.4 Preview2');
 assert.equal(runtimeVersionDisplay('3.41.4'),'3.41.4');
 for(const version of ['1.7.10','1.7.11'])assert.equal(abReportingKey(version),'VersionId');
 for(const version of ['1.7.12',null,'custom'])assert.equal(abReportingKey(version),'TestId');
});
