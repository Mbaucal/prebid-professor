export function displayError() {
  return Object.assign(new Error('React 3.30.4 supports standard GAM display slots only. Disable Prebid and special formats or choose another version.'), {status:422});
}

export function requireDisplay(input) {
  const {enablePrebid, sticky, takeOver} = input.options;
  if (enablePrebid || sticky.bottomAdUnitId || sticky.topAdUnitId || takeOver?.enabled ||
      input.overlay || input.outstream.disabledRefreshCodes.length || input.placementSignals?.enabled ||
      input.core.explicitUnits.some(u => u.formats.some(f => f !== 'banner'))) throw displayError();
}
