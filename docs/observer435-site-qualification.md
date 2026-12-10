# Site-specific observer lifecycle qualification

The observer fix is an optional Prebid build. Preserve the site's native Prebid
version and its **entire** module profile, including identity and privacy modules
which may exceed the minimum derived requirements. Do not change a site's
configuration, adapters or selected build to make a candidate pass.

The builder defaults to the existing reviewed 11.34.0 recipe. A separately
reviewed 11.11.0 source pin is available only through explicit `--version
11.11.0` with an exact matching module profile. Its reporting helper has the
same original bytes and API as 11.34.0; both display/native call sites are
individually pinned before applying the same document-ownership fix. Other
versions fail closed. This is not an automatic Prebid upgrade.

```sh
npm_config_cache=/workspace/.cache/npm node scripts/build-prebid-observer435.mjs \
  --version 11.11.0 --modules /path/to/politika-prebid-profile.json \
  --build-date 2026-12-10 --out .generated/politika-observer435
```

Each new control/fixed output retains `modules-input.json` as the original
profile input, alongside the normalized `prebid-config.json`. The manifest
records the original input hash, source/lock/patch hashes and output identity.
The old checked-in candidate and all frozen runtimes/vendor files remain
unchanged.

## Preserve the candidate in native integration fixtures

The earlier integration preparer always loaded the checked-in twenty-module
manifest. Passing another upstream checkout therefore did not qualify that
site's complete profile. Supply the actual production candidate explicitly:

```sh
node scripts/prepare-observer435-native-integration.mjs \
  --upstream .generated/politika-observer435/upstream-11.11.0 \
  --candidate .generated/politika-observer435/fixed \
  --out .generated/politika-observer435-integration
```

The preparer checks the original module input, normalized profile, actual bundle
header/hash, reviewed source commit/lock, canonical patch bytes and compiled
renderers before adding instrumentation. It retains every production module and
declares its synthetic audit provider and any required RTD base separately.
The resulting fixture is explicitly **not** a production upload. Nonempty output
directories, unknown source bytes and existing audit files are refused. The
temporary audit file is removed on build failure as well as success.

The default without `--candidate` still uses the old checked-in candidate.
The existing A/B workflow includes the new provenance and profile-selection
regressions; no separate redundant workflow is introduced.

## Bounded evidence from 10 December 2026

The current internal Tanjug release is runtime 3.32.0, native Prebid 11.34.0 and
fifteen modules. Its public immutable/current configuration and Prebid hashes
match the saved package manifest. This confirms the saved production channel,
not the publisher's current HTML embedding.

An exact fifteen-module source-control/fixed pair was built without changing
the exported site configuration:

| Item | Result |
| --- | --- |
| Fixed bundle SHA256 | `a7fd393bb7b406b5acd5cbc8e2be4922a5e844fdd64b574e8aab00fd49a8310b` |
| Module count/version | 15 / 11.34.0 in both new branches |
| Compiled display/native renderer lifecycle | 4/4 functional cases |
| Native late-render/TTL | 10 cases |
| Independent real upload/activation/preflight | 24 checks, isolated D1/R2 |
| Controlled native memory pair | 40 renders per branch; identical 237 clock commands |
| Post-warmup retained-document growth | Control 30; fixed 2 |

The upload test preserves the prior current selection when the replacement is
uploaded, requires explicit local activation, retains all fifteen modules and
preserves the projected account/configuration/SChain data. Missing adapters and
changed checksums are refused. The isolated database projection is derived from
the released normalized input; it is not an authenticated raw production DB
snapshot.

The currently published original bundle and the newly rebuilt control differ
in executable bytes as well as their comment banners. Their original toolchain
equivalence is unproven. The new control/fixed comparison has its own pinned
source/lock provenance; it must not be described as a binary-only edit of the
published file. Memory results apply to the synthetic fixture, not a production
heap budget or revenue effect.

Politika's public Pages loader and its referenced immutable saved package provide
an exact 28-module **11.11.0** profile. The loader, arm and Prebid hashes are
matched. A same-version fixed candidate was built with SHA256
`77cb24967eae0f08e95b1068a4944f9acbd6ed4cfdff1ffcf08206405465062e`.
All 28 modules, including 11 adapter modules, are retained; the saved A input has
10 configured bidders/accounts. Its global and per-account SChain data are
unchanged. Independent isolated upload/preflight checks passed 26/26; compiled
renderer lifecycle passed 4/4 and native late-render/TTL passed ten cases. Its
controlled memory pair also produced 40 renders per branch with the same 237
clock commands and post-warmup document growth of 30 versus 2. These memory
fixtures use the existing frozen 3.25.1 synthetic configuration, not the actual
publisher page; no current-page or SSP acceptance is claimed.

The explicit-candidate instrumentation route retained the exact production
profiles in both real builds: fifteen Tanjug modules plus two declared test
dependencies, and twenty-eight Politika modules plus the same two dependencies.
All 44 source/artifact/profile-selection guard tests passed. The old default
twenty-module artifact remains unchanged.

Publisher HTML embedding is unverified. Magazin/Žurnal complete current
profiles were not recovered; seed rows with empty bidders are not substitutes.

Runtime/partner parameters, SChain and existing saved ZIPs are not changed by
these qualification tools. Hosted upload/Generate acceptance, selection of a
new build and publisher installation remain separate steps.
