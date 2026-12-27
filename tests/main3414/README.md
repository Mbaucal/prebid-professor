# MAIN private-original qualification

This independent execution profile runs exact original packages through the
existing closed-network native GPT/Prebid harness in Chromium, Firefox and
WebKit. It preserves the separate TEST protocol and does not deploy a runtime,
change an active script, save publisher configuration or enable Prebid.

`control3414` admits only Source443, the original SDK `c2718b3a…`, and the exact
ON/OFF/ON-roundtrip ZIP triplet pinned in `main_admission.py`. Another candidate
needs an explicitly reviewed source/SDK profile. Candidate original hashes must
come from the private service's immutable generation set and its compiler
receipts for one configuration snapshot. They cannot be uploaded replacements,
rebuilt SDK bytes, arbitrary sources or ordinary public synthetic CI fixtures.

The private service produces a manifest and digest for a signed-in owner. An
authorized operator dispatches the existing `test-workspace.yml` workflow on
the exact reviewed `codex/mba518-3414-integration` commit with these existing
inputs:

- `native_qa_request_id`
- `native_qa_manifest_sha256`
- `expected_sha`

The job uses only the repository's existing private-transfer secret. The service
independently verifies fixed public GitHub metadata for the exact repository,
workflow, event, branch, commit, active run and run attempt. No GitHub token is
sent to the service, and a metadata lookup failure prevents transfer. One
immutable request is owned by one run attempt, including all three engines.

Original bytes, generated manifests, raw browser outcomes, logs and closed
execution proofs remain in private storage. Public Actions artifacts contain
only the three independently allowlisted scalar/hash receipts. A failing
driver prints a generic failure category and keeps exception details private.
Credentials and foreign desktop/network session endpoints are removed before
the closed launcher starts. Native tools install before private input transfer;
browser execution is confined to an owned user/network namespace and synthetic
demand. No live paid advertising traffic is allowed.

The shared native row reader checks both exact programs (`ads.js` and
`ads.min.js`) in ON/OFF modes across all 15 cases. The original roundtrip is
admitted for configuration and SDK preservation; it is not silently substituted
for an ON package. Missing saved configuration is reported with the existing
bounded unavailable disposition rather than counted as native acceptance.
These isolated package fixtures do not certify every current publisher draft,
actual live fill, revenue or production SSP behavior.

Pure checks require no private originals, network, credentials or native browser:

```sh
python -B -m unittest discover -s tests/hosted343 -p 'test_*.py'
python -B -m unittest discover -s tests/main3414 -p 'test_*.py'
```

Native execution belongs to the reviewed CI job. Do not run unavailable local
browser installation paths or replace closed-network execution with live sites.
