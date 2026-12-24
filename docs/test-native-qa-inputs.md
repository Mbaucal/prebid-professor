# Private original-ZIP checks on TEST

This is a TEST admin verification path, not a publisher deployment service. It
adds no login, credential, account, database, bucket or production route. The
existing exact TEST host/resource boundary and separate TEST sign-in remain the
outer guards. The existing deployment runner, deployment ledger, stored-release
quota, twenty old package spaces, publisher configuration and frozen runtime
sources are unchanged.

Generate and releases links to **Check downloaded ZIPs** only in the authenticated
TEST copy. The default **Compare both modes** choice accepts unchanged ON and OFF
ZIPs produced by **Prepare TEST ZIP**, with an optional original after turning
Prebid back on. **AdX-only package** accepts only an OFF ZIP. It does not require
activating Prebid, choosing SSP partners or providing an SDK.
Uploading or running these checks never changes the selected script or settings.

## Input authority and storage

An uploaded manifest is not producer evidence. Before ZIP parsing/storage the
server must find the same account's private `compiler.generation.receipt` for
the exact raw ZIP SHA, `test-site`, `minify-builtin-candidate-download` operation
and reviewed runtime source. It records that generation's configuration revision.
ON and OFF naturally have different historical revisions, and the editor may
already have been restored; neither current configuration nor a caller-provided
revision can replace the immutable generation evidence. Missing, invalid,
foreign, future or older-than-seven-day generation evidence is refused. Generate
again through the existing authenticated flow if necessary.

Every admitted runtime must appear with its exact version and source hash in
`QA_PROFILES`. A new registry record alone grants no execution authority. The
343 Source777 record is a control. The explicitly reviewed 3.41.4 candidate is
`443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8`,
with durable source witness `572648a631840d8a8cc41c5ea804d3798dfaae13` (527
physical components plus one virtual reference). This is an input admission
pin, not a native qualification claim. Future candidates must be explicitly
reviewed and pinned. A control's expected failure is still stored as a failed
native result. Each request contains originals from one profile only.

Original ZIPs are capped at 13 MiB, expanded at 12 MiB, and each flat member at
8 MiB. Duplicate/unknown/nested names and manifest/file/SDK/SRI mismatches fail.
The immutable original, manifest and raw proof objects use only the private
`test-native-qa/v1/` R2 namespace. There is no bucket listing, cleanup, package
deletion, config write, migration or release registration. The independent CAS
ledger caps retained input records at 48 and requests at 24. New work stops at
those caps; prior evidence is retained. Input/request leases are at most 72 hours.

## Runner protocol

The TEST server uses its existing GitHub integration to read the exact TEST
branch head and dispatch the existing `test-workspace.yml` workflow with only:

```json
{
  "native_qa_request_id": "request UUID",
  "native_qa_manifest_sha256": "exact private manifest SHA256",
  "expected_sha": "exact reviewed TEST commit"
}
```

No input bytes, configuration, SDK, credentials, private URLs or signed download
URLs are workflow inputs. The workflow must validate repository, TEST ref and
commit before the existing transfer secret is made available. The private
protocol is separate from `/deployment-runner`; it never claims, publishes,
reports, reopens or unlocks a deployment.

The exact `/test-api/native-qa/runner/{uuid}/` namespace uses the existing
`TESSERA_TEST_DEPLOY_SECRET` repository secret as `TEST_TRANSFER_SECRET` in the
runner and `TEST_DEPLOY_SECRET` on TEST. It is not returned to a browser. An
explicitly staged QA request grants that same existing runner access only to
those approved immutable originals. There is no arbitrary site, object key,
remote origin or file URL selector.

* `POST claim`: `{runId, commit, manifestSha256}`. A second identity, stale source,
  different manifest, expired lease or completed request is refused. The exact
  same claim may be retried while running. The first claim also verifies actual
  public GitHub run metadata: exact repository, this workflow path, dispatch
  event, TEST branch, source SHA, run ID and in-progress status. Redirects and
  unavailable metadata fail closed. The verified public identity is cached in
  that claim, so an identical retry does not fetch again. No additional GitHub
  scope or credential is needed for this public metadata read.
* `GET manifest` and `GET inputs/{on|off|onRoundtrip}` require the bearer plus
  `x-tessera-run-id`. The raw manifest binds source, exact member hashes, SDK
  metadata and private compiler receipt/revision. Its dates are UTC ISO strings.
* `POST proof/{chromium|firefox|webkit}` receives at most 32 MiB of private ZIP
  evidence, with `x-tessera-proof-sha256` and the run ID header. A CAS intent
  reserves one immutable hash before any proof object write. Interrupted uploads
  can retry the same bytes; rejected replacements cannot leave unbounded orphan
  objects outside the history caps.
* `POST results/{engine}` receives `{runId,commit,status,proof,receipt}`. The proof
  is `{sha256,byteSize}`. The only allowed receipt fields are `engine`,
  `manifestSha256`, `runtimeSha256`, `requestedCohort`, `commandsPlanned`, `commandsAttempted`,
  `commandsPassed`, `casesTotal`, and `casesPassed`. Pass requires every planned
  command and nonzero case to have passed. Each result is immutable, including
  failures; a later engine may still finish after a failure. All three are needed
  for a final request status.

The immutable manifest binds `requestedCohort` (`adx-only` or `dual-mode`) and
`modeCoverage` (`{adx:true,prebid:false}` for OFF-only). The server derives these
from the exact requested input roles, not a caller's coverage claim. The result
receipt must repeat the same cohort. An OFF-only request cannot download an ON
package or record dual-mode coverage. A passed OFF-only cohort qualifies only
its AdX checks; it never grants Prebid or full platform-release acceptance.

The workflow must remove secrets from the closed native subprocess environment,
use the existing private user/network namespace, and execute unchanged originals
against synthetic transport. Raw originals, configuration, SDK, queries, native
rows and logs must never be uploaded to a public Actions artifact or printed in
public logs. Public output may contain only the approved counters and hashes.
Full sealed proof remains in private TEST R2 and is downloadable only through the
same account's authenticated TEST evidence route for independent review.

GitHub dispatch uncertainty is saved rather than retried. The same originals and
commit cannot silently create a second request. No ambiguous attempt is marked
successful from HTTP initiation or job completion alone.

## Validation scope

The Node suite exercises provenance, malformed input/bounds, current-editor
independence, stale CAS, duplicate/uncertain dispatch, exact runner identity,
expiry, private proof reservation, immutable results, cross-site/host/session
guards and unchanged legacy records. Existing TEST boundary/schema/deployment
regressions remain required. `verify-native-qa-ui.py` covers desktop/narrow
loading, failure/recovery, retained file selection and actual admin upload with
synthetic server results and intercepted network. It does not execute ads or
qualify any native engine. The separately reviewed hosted-native driver and its
raw sealed proofs supply that evidence.
