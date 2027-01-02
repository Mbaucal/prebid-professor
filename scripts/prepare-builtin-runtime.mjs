import {prepareRuntime3414Preview4} from './prepare-runtime3414-preview4.mjs';
import {prepareRuntime3414Preview3} from './prepare-runtime3414-preview3.mjs';
import {prepareRuntime3414Preview2} from './prepare-runtime3414-preview2.mjs';
import {prepareRuntime3414} from './prepare-runtime3414.mjs';
import {prepareRuntime3413} from './prepare-runtime3413.mjs';
import {prepareRuntime3412} from './prepare-runtime3412.mjs';
import {prepareRuntime3411} from './prepare-runtime3411.mjs';
import {prepareRuntime341} from './prepare-runtime341.mjs';
import {prepareRuntime3401} from './prepare-runtime3401.mjs';
import {prepareRuntime340} from './prepare-runtime340.mjs';
import {prepareRuntime339} from './prepare-runtime339.mjs';
import {prepareRuntime338} from './prepare-runtime338.mjs';
import {prepareRuntime3374} from './prepare-runtime3374.mjs';
import {prepareRuntime3373} from './prepare-runtime3373.mjs';
import {prepareRuntime3372} from './prepare-runtime3372.mjs';
import {prepareRuntime3371} from './prepare-runtime3371.mjs';
import {prepareRuntime337} from './prepare-runtime337.mjs';
import {prepareRuntime3354} from './prepare-runtime3354.mjs';
import {prepareRuntime3353} from './prepare-runtime3353.mjs';
import {prepareRuntime3352} from './prepare-runtime3352.mjs';
import {prepareRuntime3351} from './prepare-runtime3351.mjs';
import {prepareRuntime335} from './prepare-runtime335.mjs';
import {prepareRuntime334} from './prepare-runtime334.mjs';
import {prepareRuntime3341} from './prepare-runtime3341.mjs';
import {prepareRuntime333} from './prepare-runtime333.mjs';
import {prepareRuntime332} from './prepare-runtime332.mjs';
import {prepareRuntime331} from './prepare-runtime331.mjs';
import {prepareRuntime3301} from './prepare-runtime3301.mjs';
import {prepareRuntime3302} from './prepare-runtime3302.mjs';
import {prepareRuntime3303} from './prepare-runtime3303.mjs';
import {prepareRuntime3304} from './prepare-runtime3304.mjs';
import {prepareRuntime330} from './prepare-runtime330.mjs';
import {prepareRuntime329} from './prepare-runtime329.mjs';
import {prepareRuntime328} from './prepare-runtime328.mjs';
import {prepareRuntime327} from './prepare-runtime327.mjs';
import {prepareRuntime326} from './prepare-runtime326.mjs';
import {prepareRuntime3251} from './prepare-runtime3251.mjs';
import { prepareRuntime325 } from './prepare-runtime325.mjs';
import { prepareRuntime324 } from './prepare-runtime324.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { brotliDecompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { assertBuildTimestamp, sha256, REFERENCE_SHA256 } from './extract-reference391.mjs';
import { runtimeReleaseHistory, assertRuntimeReleaseSource } from '../worker/runtime/runtime-release-history.mjs';

import { prepareRevenueRuntime } from './prepare-revenue-runtime.mjs';
import { prepareRevenueV2Runtime } from './prepare-revenue-v2-runtime.mjs';
import { prepareRevenueV3Runtime } from './prepare-revenue-v3-runtime.mjs';
import { prepareRuntime316 } from './prepare-runtime316.mjs';
import { prepareRuntime3161 } from './prepare-runtime3161.mjs';
import { prepareRuntime3191 } from './prepare-runtime3191.mjs';
import { prepareRuntime3222 } from './prepare-runtime3222.mjs';
import { prepareRuntime3221 } from './prepare-runtime3221.mjs';
import { prepareRuntime322 } from './prepare-runtime322.mjs';
import { prepareRuntime321 } from './prepare-runtime321.mjs';
import { prepareRuntime3211 } from './prepare-runtime3211.mjs';
import { prepareRuntime3212 } from './prepare-runtime3212.mjs';
import { prepareRuntime323 } from './prepare-runtime323.mjs';
import { prepareRuntime3201 } from './prepare-runtime3201.mjs';
import { prepareRuntime320 } from './prepare-runtime320.mjs';
import { prepareRuntime319 } from './prepare-runtime319.mjs';
import { prepareRuntime318 } from './prepare-runtime318.mjs';
import { prepareRuntime317 } from './prepare-runtime317.mjs';
import { prepareRuntime3162 } from './prepare-runtime3162.mjs';
import { prepareReadinessRuntime } from './prepare-readiness-runtime.mjs';
import { prepareReportingRuntime } from './prepare-reporting-runtime.mjs';
import { prepareNextRuntime } from './prepare-next-runtime.mjs';
import { prepareTestPageClient } from './prepare-test-page-client.mjs';
import { prepareReactTestPage } from './prepare-react-test-page.mjs';
import { prepareBrowserCanonical } from './prepare-browser-canonical.mjs';
const currentRuntimeRelease=runtimeReleaseHistory.find(r=>r.codeSha256==='222569881b377c085f0b5d373523d092d64e2ac5dab05d421c3cc9f371078de9');

export const BUILDER_SHA256 = '2f0e5c93a9c1dc2137fac63e08d0b0f493f74b91c5df4419a8403886d28b91ec';
export const MODULE_SHA256 = '80a5e8259a579891043e0d49bb47e18fb4c3b8319cfd73af49a1461c18447639';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function decodeBuilder(parts) {
  if (!Array.isArray(parts) || parts.length !== 4) throw new Error('All four reference archive parts are required.');
  const encoded = parts.map((part) => part.trim()).join('');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.length !== 47988) throw new Error('Reference archive is malformed.');
  const bytes = brotliDecompressSync(Buffer.from(encoded, 'base64'), { maxOutputLength: 200000 });
  if (bytes.length !== 173840 || sha256(bytes) !== BUILDER_SHA256) throw new Error('Approved reference builder checksum mismatch.');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function adaptBuilder(raw) {
  const replacements = [
    ['function buildScript(st) {', 'export function buildReference391(st, options = {}) {\n    const buildTimestamp = assertBuildTimestamp(options.buildTimestamp);'],
    ['    const BUILD_TS = Utilities.formatDate(\n        new Date(),\n        Session.getScriptTimeZone(),\n        "yyyyMMdd_HHmmss"\n    );', '    const BUILD_TS = buildTimestamp;'],
  ];
  let builder = raw;
  for (const [before, after] of replacements) {
    if (builder.split(before).length !== 2) throw new Error('Approved builder structure changed.');
    builder = builder.replace(before, after);
  }
  const code = [
    '// Mechanically extracted v3.9.1 reference candidate. NOT a stable Tessera runtime.',
    `// Original SHA-256: ${REFERENCE_SHA256}`,
    '// Only the build-time clock adapter has changed. Browser output is checked for byte parity.',
    assertBuildTimestamp.toString(), '', builder, '',
  ].join('\n');
  if (sha256(code) !== MODULE_SHA256) throw new Error('Adapted module checksum mismatch.');
  return code;
}

export async function prepareBuiltinRuntime(root = ROOT) {
  const parts = await Promise.all([0, 1, 2, 3].map((i) => readFile(resolve(root, `vendor/reference391/builder.part${i}.b64`), 'utf8')));
  const original = decodeBuilder(parts);
  const code = adaptBuilder(original);
  const sourceFiles = [
    'worker/runtime-compiler.ts', 'worker/runtime/reference-bridge.mjs',
    'worker/runtime/consent-timer.mjs', 'worker/runtime/version-pin.mjs',
    'worker/runtime/preview-snapshot.mjs',
    'worker/runtime/artifact-candidate.mjs', 'worker/runtime/artifact-styles.mjs',
    'worker/runtime/artifact-minifier.mjs', 'worker/runtime/prebid-artifact-check.mjs', 'package-lock.json',
  ];
  const components = [{ path: 'reference391.mjs', sha256: MODULE_SHA256 }];
  for (const path of sourceFiles) components.push({ path, sha256: sha256(await readFile(resolve(root, path))) });
  components.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const codeSha256 = sha256(JSON.stringify(components));
  assertRuntimeReleaseSource(codeSha256,currentRuntimeRelease);
  const { id, version, configSchemaVersion, channel, capabilities } = currentRuntimeRelease;
  const descriptor = { id, version, codeSha256, configSchemaVersion, channel, capabilities };
  await mkdir(resolve(root, '.generated'), { recursive: true });
  await writeFile(resolve(root, '.generated/reference391.mjs'), code);
  await writeFile(resolve(root, '.generated/reference391-original.js'), original);
  await writeFile(resolve(root, '.generated/runtime-manifest.mjs'),
    `// Generated from checksum-verified source; no network or runtime eval.\nexport const descriptor = ${JSON.stringify(descriptor, null, 2)};\nexport const sourceComponents = ${JSON.stringify(components, null, 2)};\n`);
  await prepareNextRuntime(root);
  await prepareReportingRuntime(root);
  await prepareReadinessRuntime(root);
  await prepareRevenueRuntime(root);
  await prepareRevenueV2Runtime(root);
  await prepareRevenueV3Runtime(root);
  await prepareRuntime316(root);
  await prepareRuntime3161(root);
  await prepareRuntime3162(root);
  await prepareRuntime317(root);
  await prepareRuntime318(root);
  await prepareRuntime319(root);
  await prepareRuntime3191(root);
  await prepareRuntime320(root);
  await prepareRuntime3201(root);
  await prepareRuntime321(root);
  await prepareRuntime3211(root);
  await prepareRuntime3212(root);
  await prepareRuntime322(root);
  await prepareRuntime3221(root);
  await prepareRuntime3222(root);
  await prepareRuntime323(root);
  await prepareRuntime324(root);
  await prepareRuntime325(root);
  await prepareRuntime3251(root);
  await prepareRuntime326(root);
  await prepareRuntime327(root);
  await prepareRuntime328(root);
  await prepareRuntime329(root);
  await prepareRuntime330(root);
  await prepareRuntime3301(root);
  await prepareRuntime3302(root);
  await prepareRuntime3303(root);
  await prepareRuntime3304(root);
  await prepareRuntime331(root);
  await prepareRuntime332(root);
  await prepareRuntime333(root);
  await prepareRuntime334(root);
  await prepareRuntime3341(root);
  await prepareRuntime335(root);
  await prepareRuntime3351(root);
  await prepareRuntime3352(root);
  await prepareRuntime3353(root);
  await prepareRuntime3354(root);
  await prepareRuntime337(root);
  await prepareRuntime3371(root);
  await prepareRuntime3372(root);
  await prepareRuntime3373(root);
  await prepareRuntime3374(root);
  await prepareRuntime338(root);
  await prepareRuntime339(root);
  await prepareRuntime340(root);
  await prepareRuntime3401(root);
  await prepareRuntime341(root);
  await prepareRuntime3411(root);
  await prepareRuntime3412(root);
  await prepareRuntime3413(root);
  await prepareRuntime3414(root);
  await prepareRuntime3414Preview2(root);
  await prepareRuntime3414Preview3(root);
  await prepareRuntime3414Preview4(root);
  await prepareTestPageClient(root);
  await prepareReactTestPage(root);
  // Source text the Worker entries install; see worker/runtime-canonical/functions.mjs.
  await prepareBrowserCanonical(root);
  return descriptor;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await prepareBuiltinRuntime(), null, 2));
}
