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
