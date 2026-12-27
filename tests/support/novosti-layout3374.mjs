/** Existing Novosti inventory with explicit, reusable layout policies.
 * Publisher selectors are fixture data; the new runtime must not identify sites.
 */
import {brandingSnapshot} from './novosti-branding3373.mjs';

export const NOVOSTI_LAYOUT_BASE = '350031b2fc569711e3e1ac852c8fbdba9eb0c764';
export const NOVOSTI_ORIGINAL_ZIP_SHA256 = '1fa9b2d709d4fe37e675dafee751e722c7b80b74acdf03128d8f984e12f050bc';

export function novostiLayoutSnapshot() {
  const snapshot = brandingSnapshot();
  const config = JSON.parse(snapshot.config.config_json);
  config.runtimeControls.containerRecovery = {enabled:true};
  config.runtimeControls.layoutPolicies = {};
  for (const unit of snapshot.units) {
    if (unit.enabled !== 1 || unit.type === 'DRAFT' || ['Sticky','Branding_Left','Branding_Right'].includes(unit.code)) continue;
    config.runtimeControls.layoutPolicies[unit.code] = {
      availableSpace:unit.code === 'Citulje_P1'
        ? {enabled:true,anchor:'carrier-left',carrierSelector:'.obituary-item.banner .banner-wrapper',intrinsicCapSelector:''}
        : {enabled:true,anchor:'center',carrierSelector:'.bnr',intrinsicCapSelector:'.category-section .bnr'},
    };
  }
  config.runtimeControls.layoutPolicies.Branding_Left = {
    contentAlignment:{enabled:true,side:'left',containerSelector:'.big-banner.banner-left',referenceOuterWidth:486,minViewportWidth:1600,gapPx:0},
  };
  snapshot.config.config_json = JSON.stringify(config);
  return snapshot;
}

/** Only for the frozen synthetic reference markup, which has no Owl carrier.
 * Generate and save this profile separately; never relabel it as the target ZIP.
 */
export function novostiReferenceLayoutSnapshot() {
  const snapshot=novostiLayoutSnapshot(),config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.layoutPolicies.Citulje_P1.availableSpace={enabled:true,anchor:'center',carrierSelector:'',intrinsicCapSelector:''};
  snapshot.config.config_json=JSON.stringify(config);
  return snapshot;
}
