# Novosti empty-container correction — 3.37.2 Preview

An empty advertisement inside a centered flex wrapper can have zero width even
with a reserved height. The existing strict visibility check correctly rejects
zero-width nodes, so a creative never arrives to expand that empty container.
The new explicitly selected 3.37.2 runtime installs the supplied QA-01 minimum
width rules before the first position scan.

The policy requires all three saved conditions: publisher compatibility is
enabled, the site domain is `novosti.rs` or `www.novosti.rs`, and the GAM root is
`/34670701/novosti.rs/`. Isolated and staging page hostnames may differ. A copied
configuration on an unrelated publisher does not receive these rules.

Only active configured bindings are included, and mapped DOM IDs use the
existing CSS escaping. The rules reserve a minimum width of one CSS pixel for
Billboard, Billboard2_Homepage, Billboard_3–7 and InText_1–5 inside `.bnr`, and
Citulje_P1 inside `.obituary-slider`. P1–P12 receive that minimum only inside
`.bnr` through 991.98 px. Branding is hidden below 1600 px and receives the
minimum inside `.big-banner` at 1600 px and above. Sticky keeps its inherited
behavior. These rules do not assign a fixed width or change minimum heights,
centering or desktop P column widths.

The wrapper owns one tagged style element and restores it on a later scan if it
is removed. Late containers are covered by the same stylesheet. Strict
visibility, hidden-parent checks, duplicate ownership, native slot retirement,
stale event guards, CMP decisions, keywords and scheduling come from 3.37.1.
The captured publisher carousel uses the original `loop:false` configuration.
Native intersection behavior is tested for offstage advertisements and for
navigating away and back to the same Citulje creative.

## Settings and release scope

The isolated target configuration retains 28 active units, eight maps, six ATF
and 22 BTF positions, original GAM paths and position values, 500 px BTF lazy
loading, 30-second refresh, 60% visibility and a 20-refresh cap. Branding and
Citulje have refresh disabled. Adhesion maps to Sticky; Citulje uses
`/34670701/citulje.novosti.rs/P1`, position `citulje`, size 300×250. Prebid is
disabled. Existing saved demand settings are retained for future explicit
configuration changes.

The publication adds a generator version to Tessera. It does not select it for
Novosti or replace the publisher's live wrapper. Existing frozen sources,
release entries and saved package bytes remain immutable. Publisher migration
requires replacing the previous wrapper once; placement HTML and extra CSS
links are not needed.

## Exact saved-package download

The qualification executes the compiled production Worker with authenticated
requests, local D1/R2 and blocked outbound traffic. It saves and reopens the
publisher mappings, selects each exact runtime, generates immutable releases
and calls the actual production `downloadStoredPackage` client. The Blob/anchor
boundary is captured locally; index, identity, file-size and SHA checks execute
as in the application. It writes the complete downloaded ZIP and its unchanged
files for browser tests. A second download must be byte-identical.

This exposed a separate client defect: publisher mapping CSVs were saved but
were absent from the download allowlist. Exact publisher runtime families now
admit that CSV, bind it to the configuration's mappings, and cross-check the
index, configuration and manifest identities. Ordinary packages keep their
existing inventory rules. Neither this fix nor download verification rewrites
previously saved packages.

## Verification

Run the standard locked bootstrap and production build first, then:

```sh
TESSERA_TEST_TOOLCHAIN=isolated node --experimental-strip-types \
  --experimental-loader ./tests/support/ts-extension-loader.mjs \
  scripts/qualify-runtime3372-workerd.mjs .generated/runtime3372-workerd
node scripts/verify-runtime3372-zero-width.mjs \
  --package-dir .generated/runtime3372-workerd/downloaded-package \
  --out .generated/runtime3372-zero-width --prepare-only
CHROMIUM_PATH=/path/to/chromium python scripts/verify-runtime3372-zero-width.py \
  .generated/runtime3372-workerd/downloaded-package \
  --control-dir .generated/runtime3372-workerd/control-3371 \
  --original-templates tests/support/novosti-original-templates3372 \
  --inputs .generated/runtime3372-zero-width/inputs.json \
  --json .generated/runtime3372-zero-width/report.json
```

The supplied reference scripts are retained unchanged with their input hashes.
The native suite covers both programs at 390, 991, 992, 993, 1024, 1366, 1599,
1600 and 1920 px, with true empty flex containers and no predefined ad width.
It also covers late/hidden/removed positions, duplicate transitions and stale
events, orientation, lazy thresholds, refresh limits and visibility, CMP waiting,
Sticky close, no-fill and the original carousel. Old 3.37.1 is a failing control.

All four original template fixtures retain advertisement DOM, original layout
CSS and pinned publisher layout excerpts. CSSOM controls must establish valid
Bootstrap/layout parsing and a genuinely zero-width Billboard before wrapper
startup. Editorial glyphs/assets/fonts are neutralized; these are bounded offline
layout copies, not a claim of exact live editorial pixel geometry. Branding
retains the original visible gutter, including intentional clipping of a wide
creative outside that gutter. Assertions check that the wrapper does not alter
that geometry or add clipping.

Results distinguish direct candidates, exact downloaded packages, native local
Chromium, CI, isolated TEST and hosted availability. No test sends paid GAM
traffic. Live GAM fill, campaign matching and revenue are not established by
this release's synthetic checks.

## Qualified local receipt (2026-12-17)

The immutable source commit is `c35a3c263fed255c7259c7e4bf2f40be460196b8`.
Its runtime SHA-256 is
`35577a7dbd158ce5d81c113113540b88a52d22081fe140ee433bd70c63b7ec01`
(275 source paths plus the reference component).

The actual client-downloaded ZIP qualified in Chromium 156.0.8078.79 has SHA-256
`213956fa488292e2a655a2ef63b142c22166be1a81c3eefe4362f2f569e9adab`.
Both unedited programs passed 18/18 supplied cases (452/452 expected calls),
2/2 transition cases, 22/22 advanced cases and 72/72 original-template cases.
All 18 frozen 3.37.1 negative controls reproduced the zero-width failure.
The native JSON receipt SHA-256 is
`22247cfd36485e9166aeae1cbd73f223868aeab5de31669c641fda6e8be8c926`.

The final mutable application build also passed a separate three-package
compiled-Worker download qualification with zero outbound requests. Its fresh
package timestamp changes its archive/program metadata; that fresh archive is
not substituted for the byte-identical primary native-tested ZIP above.
108 focused Node checks, strict TypeScript and production build passed. All
48 previous release records and frozen 3.37.0/3.37.1 sources were preserved.
Independent source, download, original-carousel and integration reviews approved.
CI and connected deployment evidence is recorded separately in MBA-496 and the
final delivery report; these local results do not assert hosted publication.
