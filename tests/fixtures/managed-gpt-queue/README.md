# Native GPT queued-submission regression

This independent browser suite consumes the exact fixture manifest emitted by
`prepare-managed-monetization-qa.mjs`. It does not compile a second copy of the
runtime or change its registry. Use a new evidence directory for each run.

```sh
python scripts/verify-managed-gpt-queue-qa.py --fixtures /tmp/registered-monetization-fixtures --out /tmp/native-gpt-queue.json --mode fixed --require-registered
```

Final CI must use registered fixtures prepared from the final clean source pin,
with `--mode fixed --require-registered`. The fixture manifest, complete source
closure, immutable release row, generated descriptor, SDK hashes, every fixture
file hash and the runner's own hash are retained in the receipt. Development
fixtures remain explicitly unregistered. `--mode baseline` records known failures
and returns success so the evidence can be preserved; it is not an acceptance
mode and must not gate a release. `--case` and `--demand` support bounded repros.

The full suite has **8 distinct scenarios × 2 demand configurations × 2 programs
= 32 browser executions**. The configurations are GAM-only and genuine Prebid;
the programs are readable and production-minified bytes. Scenarios cover immediate
native consent, delayed native consent, subsequent automatic refreshes, a native
CMP update during refresh, disposal, A-to-B navigation, unknown business status,
and changed business keywords while GPT has accepted but not acknowledged a
submission. It checks raw submissions, native events, actual serialized GAM
requests, auction counts and stale bid targeting separately.

Only GPT's own direct CMP consumer is delayed. The wrapper and native Prebid get
the same complete, valid EU consent decision immediately. The consumer distinction
uses the immediate call site's native SDK filename and is recorded in the CMP
journal. A passing delayed case must have no wire request before release and a
real native callback waiting. This reproduces a separate GPT readiness boundary,
not a wrapper consent timeout or an invented permission fallback.

Pinned GPT and Prebid SDKs execute unmodified. All HTTP requests are intercepted
and locally fulfilled or aborted. Synthetic HTTP 200 GAM creatives render through
the native friendly iframe; Prebid creatives invoke the real `pbjs.renderAd` path.
No publisher, GAM or SSP endpoint receives traffic, and no revenue or demand
acceptance is claimed. Tests advance a controlled browser clock while allowing
asynchronous native events and local HTTP completion.

The runner records whether native `slotRequested` fires synchronously inside
`refresh`. It does not force that behavior. A synchronous fake-native reentrancy
test is separate unit evidence. The `aq_page_request` wire count is diagnostic:
canceling an already submitted first request can consume the approximate first
marker before any wire request; this suite does not present it as page counting.

Chromium is the qualified local browser. Unavailable Firefox/WebKit environments
must be reported separately rather than counted as passing cases. Preserve old
3.35.0/3.35.1 receipts and failure reproductions; a new immutable version carries
the correction.
