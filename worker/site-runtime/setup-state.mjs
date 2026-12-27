import {isHtml341Runtime} from '../../shared/runtime-html/artifact-profile.mjs';
/** Read-only setup guidance. A current row is not a verified artifact: saving
 * the version and generating still check the original file and its modules. */
export function siteSetupState(saved) {
 const config=JSON.parse(saved.config.config_json),current=saved.prebidBuilds;
 const selection=config.builtinRuntimeSelection,html341=isHtml341Runtime(selection?.runtime)&&selection.schemaVersion===2;
 const selectedId=html341?selection.requestedPrebidBuildId:null;
 const prebid=config.enablePrebid!==true
  ? {status:'off',message:'Prebid is off. This site uses GAM / AdX only.'}
  : html341&&current.length===1&&selectedId!==current[0].id
   ? {status:selectedId===null?'unselected':'selection-changed',id:current[0].id,version:current[0].version,message:selectedId===null
     ? 'Prebid is enabled in your saved setup. Open Prebid.js and use a build for this script before generating.'
     : 'The current Prebid file differs from this script’s saved choice. Open Prebid.js and choose the file explicitly before generating.'}
  : current.length===1
   ? {status:'current',id:current[0].id,version:current[0].version,message:html341
     ? `Selected Prebid file: ${current[0].version} (${selectedId}). Its contents and required modules are checked again when generating a package.`
     : `Available current Prebid file: ${current[0].version}. Saving the script setup explicitly checks and selects its contents.`}
   : {status:current.length?'ambiguous':'missing',message:current.length
     ? 'More than one Prebid file is marked current. Open Prebid.js and set one file as current.'
     : 'No current Prebid file is selected for this site. Open Prebid.js, upload the site’s prebid.js or use Set current on an existing file, then return here.'};
 const needsPrebid=['missing','ambiguous','unselected','selection-changed'].includes(prebid.status);
 return {
  prebid:{...prebid,setupComplete:prebid.status==='off'||prebid.status==='current'&&(!html341||selection.prebid?.id===selectedId&&selection.prebid?.version===current[0]?.version)},
  userSyncWarning:config.enablePrebid===true&&!Object.hasOwn(config,'userSync')
   ? 'User ID settings have not been saved. This script will use cookie sync off. Open User ID modules, review the settings and save before generating a new package.' : null,
  releaseWorkflow:config.builtinRuntimeSelection?.runtime||!(typeof config.generatorProfileId==='string'&&config.generatorProfileId.trim())?'builtin':'legacy',
  nextStep:needsPrebid?'prebid':!config.builtinRuntimeSelection?.runtime?'versions':null,
  setupMessage:needsPrebid?prebid.message:!config.builtinRuntimeSelection?.runtime?'Choose and save an ads.js version. Tessera generates the script from your saved settings; no template is needed.':null,
 };
}
