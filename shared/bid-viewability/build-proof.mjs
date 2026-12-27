import {approvedViewabilityBuilds} from './approved-builds.mjs';

const refusal = reason => ({supported:false,reason});
const validModule = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_]{0,119}$/.test(value);

/** Exact executable bytes plus exact reviewed metadata, never module-name assertion. */
export async function inspectViewabilityBuild(bytes, options = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > 8 * 1024 * 1024) return refusal('The selected Prebid file cannot be checked for bid viewability.');
  if (options.version !== '11.34.0') return refusal('Bid viewability requires the checked Prebid 11.34.0 display build.');
  if (!Array.isArray(options.modules) || options.modules.length < 1 || options.modules.length > 1000 || !options.modules.every(validModule) || new Set(options.modules).size !== options.modules.length) return refusal('The selected Prebid module list is incomplete or invalid.');
  let digest;
  try {
    const input = new Uint8Array(bytes.byteLength); input.set(bytes);
    const hashed = new Uint8Array(await crypto.subtle.digest('SHA-256',input));
    digest = Array.from(hashed,value=>value.toString(16).padStart(2,'0')).join('');
  } catch (_) { return refusal('The selected Prebid file could not be verified.'); }
  if (options.sha256 !== undefined && options.sha256 !== digest) return refusal('The selected Prebid file does not match its saved checksum.');
  const approved = approvedViewabilityBuilds.find(build=>build.sha256 === digest && build.version === options.version);
  if (!approved) return refusal('Upload a reviewed Prebid display feedback build before enabling bid viewability.');
  if (JSON.stringify([...options.modules].sort()) !== JSON.stringify(approved.modules)) return refusal('The selected Prebid module list does not match the reviewed file.');
  return {supported:true,reason:null,proof:{protocol:'ad-viewability-1',version:approved.version,sha256:digest,modules:[...approved.modules],sourceCommit:approved.sourceCommit,variant:approved.variant}};
}
