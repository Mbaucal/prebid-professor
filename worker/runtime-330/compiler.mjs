import {compileRuntime329} from '../runtime-329/compiler.mjs';
import {browserSources} from '../../.generated/runtime-330-browser-source.mjs';
import {neutralizePublisherRuntime} from './neutralize.mjs';
export {idempotentStickyStyles} from '../runtime-329/compiler.mjs';

export function compileRuntime330(input){
 if(input.core?.generatorProfileId!=='ad-runtime-3.30.0')throw Error('Neutral output requires the explicit 3.30 snapshot.');
 const previous=compileRuntime329(input),factory=browserSources.createAdAuctionId;
 if(typeof factory!=='string')throw Error('Neutral auction factory source is unavailable.');
 const {source}=neutralizePublisherRuntime(previous.adsJs,factory);
 return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,
  '3.30.0: neutral publisher-owned identifiers, startup protocol, cache ownership and fresh frequency namespace',
  '3.30.0: one fresh neutral UUIDv4 auction identifier stays exact through native callbacks, cache and permitted shared transaction IDs']};
}
