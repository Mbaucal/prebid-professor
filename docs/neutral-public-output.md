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

## Verification status

Implementation and independent QA are in progress. Final evidence must bind the
accepted source commit and exact integration head to complete generated ZIPs,
UUID/TID wire values, single-start/fallback controls, consent refusal/revocation,
fresh demand plus valid cache, device changes and physical TakeOver. Use pinned
native Prebid 11.11/11.34 and a checked vendor build without gptPreAuction; all
HTTP demand is intercepted locally. Keep source, library and publisher inputs
verifiable rather than inferring success from configuration alone.
