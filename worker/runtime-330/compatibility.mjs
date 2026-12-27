/** consistentTIDs is native Prebid configuration, supported since 10.14.0. */
export function requireConsistentTidVersion(version) {
  const match=typeof version==='string'&&/^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if(!match||Number(match[1])<10||Number(match[1])===10&&Number(match[2])<14)
    throw Error('Ad runtime 3.30.0 requires a checked Prebid.js 10.14.0 or later build for consistent transaction IDs. Select a compatible checked artifact before generating.');
}
