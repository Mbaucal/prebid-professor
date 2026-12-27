# Neutral future publisher packages — MBA-480

The new explicit runtime generation is 3.30.0 (`ad-runtime-3.30.0`). It is based
on 3.29 behavior and uses a matching neutral, uncounted A/B loader 1.5.0. Existing
published scripts, saved releases, historical pins and ZIP bytes remain intact.
Selecting or generating a package does not replace a publisher's hosted script.

## Public contract

The startup flag is `__AD_RUNTIME_STARTED`. Owned runtime names, experiment
ownership, cache-policy markers, frequency storage, debug labels and public
package metadata use neutral technical names. The shared versioned contract is
`shared/runtime-branding/public-contract-v1.mjs`.

Auction IDs are allocated once before each native request and retained through
readiness, callbacks, cache admission and reporting. Native `consistentTIDs`
continues to use the permitted auction identity across bidders. Allocation must
produce a fresh UUID under normal platform randomness, bound retry/history work,
and release the current opportunity safely if no acceptable ID can be obtained.
Completed or cached response identities are never rewritten.

The normal clean fixture must contain no case-insensitive occurrence of the old
tool name in its complete standalone or A/B ZIP, including readable/minified
JavaScript, both arms, README, HTML, config and manifest. This is a requirement
for owned branding, not permission to modify publisher-provided strings or
third-party library bytes. Names, domains, GPID overrides, account IDs, SChain
seller data and uploaded source remain exact; a separate adversarial fixture
checks values that happen to contain the old name.

## Composition and startup

Two neutral arms use loader 1.5.0. Existing all-legacy pairs retain their original
loader path and are not represented as neutral output. Mixed legacy/neutral
pairs are refused before saving or generating an incompatible bundle. Generate
both versions with the new runtime when preparing a neutral A/B ZIP.

Optional counted composition with the new generation is refused explicitly.
It is never silently converted to uncounted output and no collector is enabled.
Existing legacy counted records remain readable through their existing path.
The GAM request marker and VersionId/Variant reporting are separate from a
counting collector and retain their existing purpose.

The runtime and loader share startup ownership checks. A timestamp alone is not
proof of an existing owner; a coherent set of own scalar build/release/site/
profile markers can identify an earlier owner without emitting its branded
flag name. An existing coherent owner from a different site also prevents a
second runtime. Getter callbacks must not be invoked by this marker check.
Fallback must never start another runtime after the first one has claimed work.

## Deployment considerations

The new generation uses its own neutral TakeOver session-cap key. It does not
read old branded storage keys. Frequency settings remain configured as before;
records from a previous generation are not migrated into this new key.

The neutral loader uses the Trusted Types policy name `ad-ab-loader`. A publisher
with a restricted `trusted-types` CSP allowlist must include that policy when
deploying the new package. Existing policies and hosted publisher files are not
changed by package generation. QA forcing uses `ad_variant=A` or `ad_variant=B`.

The future GAM application name, mail MIME boundary, monitoring User-Agent and
owned diagnostic CMS headers are neutral. These substitutions preserve request
bodies, authorization and stored credentials. Private encryption/HMAC namespaces
and historical records are not renamed. The internal admin application's visual
brand is outside this publisher-output change.

## Verification evidence

Frozen source: `be1492d627b5954ab220c9a29c16689fdd4d59b4`, 227 literal source
inputs, code SHA-256
`e7694232b7bd97bbe5eb40179d4c28bca65a9892d6fdeb78dff3ff29a8d5452c`.
Loader 1.5.0 template SHA-256:
`660822a97d05993b2895a4617c2be199aad519c0e6f02565a9b3517d291be2ad`.

Local acceptance covers:

- 77 neutral runtime, UUID, startup, debug, A/B, saved/downloaded ZIP and external
  identifier checks; 91 registration/API/service regressions; 69 A/B/external
  regressions. These groups overlap and must not be added as unique test counts.
- 25 adversarial startup controls, including the actual historical runtime
  prefix and synchronous reentry at all four public metadata writes. Startup
  installs own data descriptors without invoking marker accessors and refuses
  an unsafe nonconfigurable marker before writing metadata.
- 12 actual browser executions: readable/minified with cache OFF/ON and a mobile
  refusal case on native Prebid 11.11.0 and 11.34.0; the exact vendored 11.34.0
  without gptPreAuction; and cold/warm UUID failure followed by recovery. There
  are 3,095 assertions over 286 intercepted bidder and 166 intercepted GAM HTTP
  requests, with no network passthrough. These are local synthetic results.
- Desktop 1440 and narrow 390 UI: loading, incompatible pair, save error/retry,
  saved VersionId, ZIP download, neutral debug copy/preview/download: 19 checks.
- Strict app/Worker/tooling typechecks, production dashboard/Worker build,
  isolated TEST compilation and 14 workerd selection/restart checks.
- All 216 prior 3.29 source inputs, 31 historical release rows, older loader
  pins and private encryption/HMAC inputs retain their exact bytes. Existing
  saved 3.29 files and downloadable ZIP remain identical after new generation.

The UUID helper samples fresh platform crypto and bounds work to four source
pairs (up to four randomUUID and four getRandomValues calls). It remembers 256
accepted IDs to detect recent repeated entropy. Standard UUID uniqueness remains
probabilistic; it does not promise unlimited adversarial uniqueness or impose a
lifetime auction budget. Unavailable entropy declines the current Prebid
opportunity and releases its normal locks through the existing consent-gated
GAM completion path. A later opportunity can recover.

Regenerate CI evidence using `tests/runtime/*330*.test.mjs`,
`tests/runtime/neutral*.test.mjs`, `scripts/verify-neutral-ab-ui.py` and the two
`prepare-runtime330-browser-fixtures.mjs` / `verify-runtime330-browser.py` CLIs.
The existing site-editor workflow also retains focused `--control no-gpt` and
`--control entropy` reports. Source pins and generated byte hashes are recorded
in each native manifest. Final MAIN merge, CI and provider delivery are recorded
in MBA-480 rather than inferred from local execution.

Remote SSP/GAM acceptance and revenue are not measured by these synthetic
checks. Two owned duplicate-path placements cannot be expressed in the current
generator: native proof covers a late foreign duplicate and pure helper tests
cover duplicate compiled plans. Publisher FPD is introduced through the native
requestBids event; pure helpers separately check precedence before decoration.
