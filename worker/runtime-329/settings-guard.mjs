import {requireRevenueRuntime as previousGuard} from '../runtime-328/settings-guard.mjs';
export {hasRevenueSettings,requireCountryRules} from '../runtime-328/settings-guard.mjs';
export function requireRevenueRuntime(config,descriptor){if(descriptor?.id==='tessera-3.29.0'&&descriptor.version==='3.29.0')return;previousGuard(config,descriptor);}
