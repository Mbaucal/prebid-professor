import {requireRevenueRuntime as previousGuard} from '../runtime-329/settings-guard.mjs';
export {hasRevenueSettings,requireCountryRules} from '../runtime-329/settings-guard.mjs';
export function requireRevenueRuntime(config,descriptor){if(descriptor?.id==='ad-runtime-3.30.0'&&descriptor.version==='3.30.0')return;previousGuard(config,descriptor);}
