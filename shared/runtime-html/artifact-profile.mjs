/** Current platform dispatch. Each immutable runtime keeps its own validators. */
import * as original from '../runtime-341/artifact-profile.mjs';
import * as patch from '../runtime-3411/artifact-profile.mjs';
import * as current from '../runtime-3412/artifact-profile.mjs';
import * as recovery from '../runtime-3413/artifact-profile.mjs';
export const isHtml341Runtime = runtime => original.isHtml341Runtime(runtime) || patch.isHtml3411Runtime(runtime) || current.isHtml3412Runtime(runtime) || recovery.isHtml3413Runtime(runtime);
export const isHtml3411Runtime = patch.isHtml3411Runtime;
export const isHtml3412Runtime = current.isHtml3412Runtime;
export const isHtml3413Runtime = recovery.isHtml3413Runtime;
export const html341PackageInventory = (runtime, options) => recovery.isHtml3413Runtime(runtime)
  ? recovery.html3413PackageInventory(runtime, options) : current.isHtml3412Runtime(runtime)
  ? current.html3412PackageInventory(runtime, options) : patch.isHtml3411Runtime(runtime)
  ? patch.html3411PackageInventory(runtime, options) : original.html341PackageInventory(runtime, options);
export const assertHtml341PackageMetadata = options => recovery.isHtml3413Runtime(options.runtime)
  ? recovery.assertHtml3413PackageMetadata(options) : current.isHtml3412Runtime(options.runtime)
  ? current.assertHtml3412PackageMetadata(options) : patch.isHtml3411Runtime(options.runtime)
  ? patch.assertHtml3411PackageMetadata(options) : original.assertHtml341PackageMetadata(options);
export const assertHtml341NativeIntegrity = (manifest, bytes) => recovery.isHtml3413Runtime(manifest?.runtime)
  ? recovery.assertHtml3413NativeIntegrity(manifest, bytes) : current.isHtml3412Runtime(manifest?.runtime)
  ? current.assertHtml3412NativeIntegrity(manifest, bytes) : patch.isHtml3411Runtime(manifest?.runtime)
  ? patch.assertHtml3411NativeIntegrity(manifest, bytes) : original.assertHtml341NativeIntegrity(manifest, bytes);
