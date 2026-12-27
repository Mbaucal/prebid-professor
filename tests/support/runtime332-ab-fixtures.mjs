import {runtime331AbDraft, rewriteRuntime331AbDraft} from './runtime331-ab-fixtures.mjs';

/** Saved-byte compositor fixtures only; not proof of runtime or endpoint behavior. */
export async function runtime332AbDraft({label='A',enabled=false,endpoint='',feedback=false,firePixels=false,config:overrides={}}={}) {
  const draft=await runtime331AbDraft({label,version:'3.32.0'});
  return rewriteRuntime331AbDraft(draft,config=>{
    config.runtime.capabilities=['neutral-publisher-output','bid-viewability','dynamic-price-floors'];
    config.bidViewability={enabled:feedback,firePixels};
    config.dynamicFloors={enabled,endpoint};
    Object.assign(config,overrides);
  });
}
