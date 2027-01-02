import * as targetingConfig from '../runtime-3414-preview4/artifact-profile.mjs';
import * as stickyRefresh from '../runtime-3414-preview3/artifact-profile.mjs';
import * as deferredRecovery from '../runtime-3414-preview2/artifact-profile.mjs';
import * as migration from '../runtime-3414/artifact-profile.mjs';
/** Current platform dispatch. Each immutable runtime keeps its own validators. */
import * as original from '../runtime-341/artifact-profile.mjs';
import * as patch from '../runtime-3411/artifact-profile.mjs';
import * as current from '../runtime-3412/artifact-profile.mjs';
import * as recovery from '../runtime-3413/artifact-profile.mjs';
export const isHtml341Runtime = runtime => original.isHtml341Runtime(runtime) || patch.isHtml3411Runtime(runtime) || current.isHtml3412Runtime(runtime) || recovery.isHtml3413Runtime(runtime) || migration.isHtml3414Runtime(runtime) || deferredRecovery.isHtml3414Preview2Runtime(runtime) || stickyRefresh.isHtml3414Preview3Runtime(runtime) || targetingConfig.isHtml3414Preview4Runtime(runtime);
export const isHtml3414Preview4Runtime = targetingConfig.isHtml3414Preview4Runtime;
export const isHtml3414Preview3Runtime = stickyRefresh.isHtml3414Preview3Runtime;
export const isHtml3414Preview2Runtime = deferredRecovery.isHtml3414Preview2Runtime;
export const isHtml3411Runtime = patch.isHtml3411Runtime;
export const isHtml3412Runtime = current.isHtml3412Runtime;
export const isHtml3414Runtime = migration.isHtml3414Runtime;
export const isHtml3413Runtime = recovery.isHtml3413Runtime;
export const html341PackageInventory = (runtime, options) => targetingConfig.isHtml3414Preview4Runtime(runtime)
  ? targetingConfig.html3414Preview4PackageInventory(runtime, options) : stickyRefresh.isHtml3414Preview3Runtime(runtime)
  ? stickyRefresh.html3414Preview3PackageInventory(runtime, options) : deferredRecovery.isHtml3414Preview2Runtime(runtime)
  ? deferredRecovery.html3414Preview2PackageInventory(runtime, options) : migration.isHtml3414Runtime(runtime)
  ? migration.html3414PackageInventory(runtime, options) : recovery.isHtml3413Runtime(runtime)
  ? recovery.html3413PackageInventory(runtime, options) : current.isHtml3412Runtime(runtime)
  ? current.html3412PackageInventory(runtime, options) : patch.isHtml3411Runtime(runtime)
  ? patch.html3411PackageInventory(runtime, options) : original.html341PackageInventory(runtime, options);
export const assertHtml341PackageMetadata = options => targetingConfig.isHtml3414Preview4Runtime(options.runtime)
  ? targetingConfig.assertHtml3414Preview4PackageMetadata(options) : stickyRefresh.isHtml3414Preview3Runtime(options.runtime)
  ? stickyRefresh.assertHtml3414Preview3PackageMetadata(options) : deferredRecovery.isHtml3414Preview2Runtime(options.runtime)
  ? deferredRecovery.assertHtml3414Preview2PackageMetadata(options) : migration.isHtml3414Runtime(options.runtime)
  ? migration.assertHtml3414PackageMetadata(options) : recovery.isHtml3413Runtime(options.runtime)
  ? recovery.assertHtml3413PackageMetadata(options) : current.isHtml3412Runtime(options.runtime)
  ? current.assertHtml3412PackageMetadata(options) : patch.isHtml3411Runtime(options.runtime)
  ? patch.assertHtml3411PackageMetadata(options) : original.assertHtml341PackageMetadata(options);
export const assertHtml341NativeIntegrity = (manifest, bytes) => targetingConfig.isHtml3414Preview4Runtime(manifest?.runtime)
  ? targetingConfig.assertHtml3414Preview4NativeIntegrity(manifest, bytes) : stickyRefresh.isHtml3414Preview3Runtime(manifest?.runtime)
  ? stickyRefresh.assertHtml3414Preview3NativeIntegrity(manifest, bytes) : deferredRecovery.isHtml3414Preview2Runtime(manifest?.runtime)
  ? deferredRecovery.assertHtml3414Preview2NativeIntegrity(manifest, bytes) : migration.isHtml3414Runtime(manifest?.runtime)
  ? migration.assertHtml3414NativeIntegrity(manifest, bytes) : recovery.isHtml3413Runtime(manifest?.runtime)
  ? recovery.assertHtml3413NativeIntegrity(manifest, bytes) : current.isHtml3412Runtime(manifest?.runtime)
  ? current.assertHtml3412NativeIntegrity(manifest, bytes) : patch.isHtml3411Runtime(manifest?.runtime)
  ? patch.assertHtml3411NativeIntegrity(manifest, bytes) : original.assertHtml341NativeIntegrity(manifest, bytes);
