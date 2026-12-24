import {hasAdvancedContainerLayoutSettings} from '../../shared/container-layout/settings-v2.mjs';
import {hasAdvancedPublisherCompatibility} from '../../shared/publisher-compatibility/settings-v2.mjs';
export function requireRuntime339Settings(config,descriptor){
  const policies=config?.runtimeControls?.layoutPolicies||{},capabilities=descriptor?.capabilities||[];
  const needsCenter=Object.values(policies).some(p=>p&&p.centering!==undefined&&p.centering!=='inherit');
  const needsRecovery=Object.values(policies).some(p=>p&&p.recoverEmptyFixedParent!==undefined&&p.recoverEmptyFixedParent!==false);
  if(hasAdvancedContainerLayoutSettings(config)&&(needsCenter&&!capabilities.includes('per-unit-centering')||needsRecovery&&!capabilities.includes('fixed-parent-recovery'))||hasAdvancedPublisherCompatibility(config)&&!capabilities.includes('article-tags-values'))throw Object.assign(Error('Saved centering, fixed parent measurement or articleTags options require GAM / AdX layout and tags 3.39.0. Select a compatible script explicitly or disable those options before generating; existing packages stay unchanged.'),{status:422});
}
