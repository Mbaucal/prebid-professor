# MBA-501 combined Preview: isolated TEST carry

## Observed source and deployment boundary

Read-only GitHub inspection during this round found MAIN at
`c93ea9daf22935744a6cc7a4760d1be50256a839`, CMP PR276 at
`be689403be443f73d2f09478c13eb0cefdd822b9`, and the connected TEST branch
`feature/isolated-runtime-workspace-v1` at
`bdc0c77da33049092a7c1279598c94d75271a6cc`.
The TEST commit has a successful Cloudflare check, build
`23ad152f-e669-4745-b521-16a413046115`; that is evidence for the old TEST
commit, not the new combined version or its UI acceptance.

Keep Worker `prebid-professor-test`, origin
`https://prebid-professor-test.mbaucal.workers.dev`, D1
`d27843e4-a53c-403a-baed-04a193f6d5c6`, private R2
`prebid-professor-test-builds`, separate TEST credentials/session namespace,
disabled non-production branch builds, empty routes and no cron.
Do not substitute MAIN's DB, R2, router, credentials, assets configuration or
scheduled handlers. `deploy-builtin-test.yml` delivers an immutable **ad package**
to Pages TEST; it does not publish the dashboard Worker or Config controls.

## Bounded integration

The TEST router already offers Script setup, Generate and releases, immutable
download and an authenticated React site workspace. The carry extends that
existing flow rather than exposing the production application router:

- `worker/test-workspace/config-controls.mjs` delegates exactly three fixed-site
  APIs to the same configuration handlers as MAIN: container layout, publisher
  integration and Supply chain & consent. The TEST router's host, binding,
  authentication and same-origin checks run first. The adapter also verifies the
  recognized TEST schema and current `test-site` snapshot; queries, unknown
  fields, arbitrary site IDs and unsupported methods fail closed.
- `worker/test-workspace/index.mjs` adds only the adapter and its explicit method
  allowlist. Keep TEST-specific routes already present on its branch when
  resolving this small integration diff; never replace its whole entrypoint
  with an older MAIN copy.
- `src/site-workspace/test-entry.tsx` adds Config navigation and reuses the three
  existing components with fixed TEST endpoint props. One panel mounts at a
  time, so switching sections obtains a fresh revision. The components retain
  their normal validation, CAS, loading and recovery behavior. MAIN endpoints
  remain the components' defaults.
- `worker/test-workspace/page.mjs` links to Config. The existing
  `prepare-site-workspace.mjs`, called by `prepare-test-workspace.mjs`, embeds
  this complete code-owned React bundle; no public asset service, production
  cookie or new infrastructure is required.
- Carry the exact combined 3.39.0 descriptor/compiler, its source manifest and
  transitive source closure, the versioned settings readers and mutable admin
  compatibility wiring. Preserve every existing frozen source and TEST release
  record. Parent audit found 168 identical inputs and 230 absent inputs in the
  frozen 398-file parent union; the CMP/new-version inputs are additional.
  Recompute the full final closure against the exact TEST base instead of
  copying a guessed count or replacing the entire TEST branch.

Retain the TEST branch's sealed toolchain/profile files and its accepted
configuration. MAIN's toolchain does not accept the TEST profile flags, and
copying it wholesale would remove that deployment contract. Resolve only the
new preparation imports and new source dependencies into the TEST profile.
No schema reset, production seeds, publish endpoint, general publisher API or
channel promotion is introduced by this bridge.

## Verification and promotion sequence

On a clean reviewed TEST carry, use its existing fixed commands:

```sh
node scripts/bootstrap-toolchain.mjs --profile test
node scripts/isolated-toolchain.mjs typecheck --profile test
node scripts/isolated-toolchain.mjs test-build --profile test
node scripts/isolated-toolchain.mjs test-deploy-check --profile test
```

These are local checks. The PM owns branch publication, review and merging to
the existing connected TEST branch, followed by the existing Workers Build.
Record the actual build source commit and deployed version/effective bindings
before claiming TEST deployment. Do not retry an old build or change build
settings merely because CI passed. The exact latest rollback version must be
read from the service, not inferred from this document.

After deployment, sign in through the normal TEST login. In the TEST copy,
save Container layout, Publisher integration and CMP choices, select combined
3.39.0 explicitly, reopen the forms, Generate and save, reopen Releases and
download the original ZIP. Verify manifest hashes and run the acceptance
matrices against both archived programs. Change an unrelated setting, generate
again, and prove the three saved choices remain. Preserve old packages and all
active publisher selections. Local fixtures and synthetic SDKs do not establish
hosted acceptance, campaign delivery or revenue.

Only after the combined TEST/ZIP acceptance and its required checks should the
PM use the user's approved production promotion to make the Preview selectable
in Tessera. Availability is separate from publisher activation; no publisher
script selection, active package, GAM setting or website file changes as part
of this promotion.

## Git transport without weakening TLS

The first local Git fetch failed certificate validation. The environment already
provides its proxy CA through `SSL_CERT_FILE`; selecting that same trust bundle
with `git -c http.sslCAInfo="$SSL_CERT_FILE" fetch origin` restored verified TLS.
Do not disable certificate verification or extract a token. If CLI credentials
are unavailable, the connected GitHub Git Data tools support reading known
commits/trees/blobs and creating exact trees and commits. For an authorized publication, build a tree from committed local
changes, verify its returned SHA equals the local tree, create the commit on
the observed expected parent and update only the intended branch with an
expected-SHA lease. The PM owns these writes and PRs. Source-proof commits and
runtime registration remain separate; immutable published records stay exact.

## Concrete isolated TEST carry

This branch starts from the observed TEST head
`bdc0c77da33049092a7c1279598c94d75271a6cc`. It keeps that branch's
26 offered engines and adds only the explicitly selected 3.39.0 Preview.
The source registry prepends the missing parent registrations needed to verify
those frozen sources; all 27 original TEST release records, including their
TEST-specific source commits and order, remain exact. TEST guidance and history
name its available engines; parent registrations do not implicitly become
operator choices.

The combined runtime's real source proof is
`734aa7c79497e6b48dfffbfb4d710a86d7306ea9`, with source checksum
`24b6ed7172b87ced22d43c10c3015b3a91a85c7c3b7ca37423866b2ab075d761`.
All 416 tracked inputs equal that commit's Git blobs; the verified reference
module is component 417. Of those tracked inputs, 168 already existed on TEST
and remain unchanged, while 248 were absent. Preparation also supplies the
standalone parent manifests referenced by the catalog. Generated bundles are
rebuilt and are not committed.

The bounded mutable carry includes the three configuration APIs/components,
versioned readers, selection/compiler compatibility, original-package metadata
and download checks, consent-aware test-page clients, source preparation and
canonical function installers. The TEST entry adds fixed Config routes and
scoped package-file handling to its current router. Existing named scripts,
CSV inventory editor, bid caching, package cleanup tombstones, release recovery
and TEST-specific credentials/bindings stay in place. Publisher CSV cleanup is
admitted only for exact registered pins; interrupted deletion retains its
scoped retry queue. The original TEST Prebid requirements also remain in use
for its retained demand preview.

`tests/runtime/test-combined-carry.test.mjs` checks the sealed deployment,
authentication, schema and toolchain files against the TEST baseline, retains
all old release records and verifies the actual 417 source components. CI keeps
its existing matrices and adds the new runtime/API/browser gates. Unsupported
3.39.0 Prebid and TakeOver combinations are explicit negative cases; the old
engines retain their existing positive coverage.

Run the four sealed commands above on the committed tree. The deploy check
intentionally refuses a dirty source tree or a receipt captured before the
commit. Then run the focused checks and browser proof:

```sh
node --experimental-strip-types --experimental-loader ./tests/support/ts-extension-loader.mjs --test tests/runtime/runtime339-*.test.mjs tests/runtime/test-config-controls.test.mjs tests/runtime/test-combined-carry.test.mjs tests/runtime/test-package-cleanup.test.mjs
node --experimental-strip-types --experimental-loader ./tests/support/ts-extension-loader.mjs --test tests/runtime/canonical-browser-text.test.mjs
python -B scripts/verify-test-config-controls.py
```

The browser proof uses the bundled shared TEST UI and actual source Worker
handlers with local SQLite and a synthetic R2 store. It saves/reopens all three
settings on desktop and narrow screens, selects 3.39.0 explicitly and verifies
two original saved ZIPs across an independent setting change. Its receipt and
screenshots are under `.generated/test-config-controls/`. This is local
application verification, separate from compiled-workerd parity and hosted
Cloudflare acceptance. The existing generation-parity CI lane continues to
compare every offered engine's served output with direct compilation.

For the hosted Biz fixture, the existing `/site-settings` editor supports the
reviewed replacement transaction. CSV import upserts, so remove unrelated
positions first and remove unused maps after their positions. Import the exact
six maps before the twenty ad units, review ATF/BTF, display and loading choices,
then confirm and Save the TEST copy once. A fresh import avoids retaining old
TakeOver/lazy choices from matching codes. Configure the saved publisher mapping
and three new choices through Config; verify the generated ZIP inventory before
running the original acceptance tools. Saved releases are not changed by this
inventory edit. Do not use a database reset or credentials/cookie extraction.

## Reviewed inventory guard exception

The PM approved one explicit TEST-only exception to the protected baseline: `worker/test-workspace/site-draft.mjs`. Its original baseline SHA-256 remains `80cf387e9d3afa6eace07f8536fa7a70e0f0238d154e83593c71e0b4bced518f` in the unchanged receipt; the reviewed file is `8d34d70430b9b427706e8c489ff217f935fc46686c941d96f5b3312831e06c50`. A confirmed inventory removal may prune only an empty advanced metadata object or exactly `{lazy:null}` belonging to a removed position. SQL rules, active or explicitly disabled lazy settings, refresh, timeout, unknown fields and malformed values still block removal. The same existing revision-checked transaction performs the change, so a concurrent edit prevents the prune. Current tests cover both inert forms, all refused forms, stale saves and unchanged saved releases. This file is outside the 417-component runtime source closure.
