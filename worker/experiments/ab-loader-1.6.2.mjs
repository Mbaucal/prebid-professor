import {makeLoader3401} from './ab-loader-cmp3401.mjs';
export {PUBLIC_AB_CONFIG_PLACEHOLDER as AB_LOADER_PLACEHOLDER} from '../../shared/runtime-branding/public-contract-v1.mjs';
export const AB_LOADER_VERSION='1.6.2';
export const AB_REPORTING_KEY='VersionId';
export const {AB_LOADER_TEMPLATE,AB_LOADER_CONFIG_SCHEMA,renderAbLoader}=makeLoader3401(AB_LOADER_VERSION,false);
