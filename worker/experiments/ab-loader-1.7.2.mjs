import {makeLoader3411} from './ab-loader-cmp3411.mjs';
export {PUBLIC_AB_CONFIG_PLACEHOLDER as AB_LOADER_PLACEHOLDER} from '../../shared/runtime-branding/public-contract-v1.mjs';
export const AB_LOADER_VERSION='1.7.2';
export const AB_REPORTING_KEY='VersionId';
export const {AB_LOADER_TEMPLATE,AB_LOADER_CONFIG_SCHEMA,renderAbLoader}=makeLoader3411(AB_LOADER_VERSION,false);
