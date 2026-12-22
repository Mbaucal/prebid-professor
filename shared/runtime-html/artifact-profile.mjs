/** Current platform dispatch. Each immutable runtime keeps its own validators. */
import * as original from '../runtime-341/artifact-profile.mjs';
import * as patch from '../runtime-3411/artifact-profile.mjs';
export const isHtml341Runtime = runtime => original.isHtml341Runtime(runtime) || patch.isHtml3411Runtime(runtime);
export const isHtml3411Runtime = patch.isHtml3411Runtime;
export const html341PackageInventory = (runtime, options) => patch.isHtml3411Runtime(runtime)
  ? patch.html3411PackageInventory(runtime, options) : original.html341PackageInventory(runtime, options);
export const assertHtml341PackageMetadata = options => patch.isHtml3411Runtime(options.runtime)
  ? patch.assertHtml3411PackageMetadata(options) : original.assertHtml341PackageMetadata(options);
export const assertHtml341NativeIntegrity = (manifest, bytes) => patch.isHtml3411Runtime(manifest?.runtime)
  ? patch.assertHtml3411NativeIntegrity(manifest, bytes) : original.assertHtml341NativeIntegrity(manifest, bytes);
