# Full managed special-format independent QA

Prepare an explicitly selected unregistered compiler source in a new, empty
evidence directory. The preparer records the entire canonical source closure,
working-tree status, and readable/minified fixture byte hashes. It uses genuine
saved-configuration snapshot adapters and the production styling/minification
pipeline. It never registers a runtime or modifies publisher settings.

```sh
node scripts/prepare-managed-special-formats-qa.mjs --runtime-root /path/to/repo --out /tmp/special-fixtures --mode development --version 3350
python scripts/verify-managed-special-formats-qa.py --fixtures /tmp/special-fixtures --out /tmp/special-report.json
```

Use `--version 3350` (the default) for the frozen 3.35.0 baseline and `--version
3351` or `--version 3352` for the separate immutable patches. The selection binds its own compiler,
snapshot adapter, canonical source function, generated descriptor and release
row. It never reuses a different version after failure. The 3.35.0 native baseline
keeps SDK profile 1; 3.35.1 and 3.35.2 use the approved managed SDK profile 2, SHA `46503f…`.
Both SDK byte hashes and the selected profile are recorded.

Final CI must use `--mode registered` after regular canonical preparation. This
mode requires a clean committed worktree, the exact selected registered row, the
regular generated descriptor and complete source-component manifest, a matching
recomputed source closure, and unchanged HEAD/source before and after generation.
Every real source component is also checked against the row's immutable
`sourceCommit`. Receipts include that commit and registered source SHA. Development
mode is always labeled `unregistered-development-candidate` and cannot imply a
registered-byte qualification.

The runner verifies **12 distinct scenarios × 2 byte programs = 24 browser
executions**. `--case` can be repeated for a bounded reproduction. It exercises
desktop/mobile Sticky, close then route replacement, document TakeOver,
Interstitial no-fill fallback, delayed document responses during unknown business
signals, responsive Outstream, a disabled size-map breakpoint, and a delayed
renderer after immediate route replacement.

Native GPT and native Prebid 11.34.0 are unmodified and SHA-pinned. Every HTTP
request is locally fulfilled or aborted; there are no live publisher, GAM or SSP
requests. Synthetic HTTP200 creatives really render in native GPT iframes. Native
Prebid really parses synthetic OpenRTB/VAST and its actual `renderAd` path selects
the video renderer. A local BlueBillywig bootstrap stand-in observes that dispatch;
this does **not** qualify the real vendor player's layout, playback, measurement,
or advertising demand. The report keeps `vendorPlayerQualified` and
`productionReady` false.

Document formats and presentation leases have separate checks: the native
Interstitial guard is document-owned; a page transition may retire an old
TakeOver presentation, and no old response may display while current business
signals are unknown. A deferred empty response must resume its single fallback
only after business readiness returns. Native Outstream results must contain
the selected map dimensions, cannot auto-refresh, and a late retired renderer
cannot consume the new route's element or VAST.

Native GPT uses its own DOM element IDs for TakeOver and Interstitial. Wire
receipts retain those raw IDs and map them to native `getAdUnitPath()` values
before selecting synthetic response dimensions. A destroyed empty TakeOver is
valid; a second request or replacement definition is not.

Evidence directories are immutable. Preserve initial harness failures separately
from actual product reproductions, and rerun after the final registered source
pin before claiming release acceptance. Browser product previews and this native
format qualification have different scopes; neither proves live revenue.
