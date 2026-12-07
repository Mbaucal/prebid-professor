# Position delivery diagnostics — MBA-403

The existing site Debug page provides a position snapshot and a separate,
explicit command for observing a subsequent natural GAM delivery. Select one
ad position and, optionally, an exact bidder or alias before copying a command.
Copying, previewing or downloading a command in the dashboard executes no ads.

## Inspect or observe

**Position delivery inspect** reads the evidence already available on the page.
It does not install listeners, write page state, start an auction or refresh a
slot. A missing selection, wrong Console frame, missing library or unavailable
history is reported explicitly. Select the top page in the DevTools Console.

**Observe next position delivery** is a separate operator action. Running that
copied command observes only natural GPT events for the selected slot. It must
stop within 60 seconds or 100 retained events, and manual stop removes listeners
and the timer. It never requests an ad, refreshes a slot, changes targeting,
intercepts transport, writes storage or sends a diagnostic report anywhere.
The owned `__AD_POSITION_DEBUG` API exposes `start()`, `stop()` and `snapshot()`.
An unrelated existing global is preserved; an owned previous observation must
be stopped before replacement. A stable public owner tag identifies this
protocol across repeated copied commands and dashboard reloads. This is a
namespace collision guard, not authentication against hostile same-origin code.

The summary uses an allowlist of technical fields. It does not clone or export
user IDs/EIDs, consent strings, hashed emails, partner `pd`, arbitrary config,
bidder parameters, raw payloads or creative markup. The existing **Ad request**
tools remain the separate, explicit path for inspecting an original captured
request. Such raw batches can contain sensitive fields and must be reviewed
before sharing; they are not included in this summary.

## What the evidence establishes

- A configured rule, module or signal establishes configuration, not delivery.
- Exact bidder-rule events can establish an eligibility decision for the
  matching position, bidder and auction. Aggregate cache rejection counters or
  an uncorrelated last policy cannot explain one request.
- Native Prebid events establish the observed request, response, no-bid,
  timeout or rejection only when their identities match. `P1` does not match
  `P10`; bidder aliases are exact identities. Missing or ambiguous mappings
  remain unknown.
- A Prebid request object is not an adapter HTTP payload. Captured HTTP is not
  proof of SSP acceptance. Each evidence level is reported separately.
- GAM targeting and a highest bid do not prove which creative won. Direct/AdX
  delivery must not be attributed to Prebid just because bid targeting existed.
- A cached response retains its original auction identity. It cannot be
  relabelled as a response from the latest auction to make correlation fit.
- GPT request/response/render/viewability observations describe those specific
  events. Multiple outstanding requests or a replaced slot with the same DOM
  ID can make correlation ambiguous; do not assume FIFO or invent an auction
  ID that GPT did not provide.
- No-fill, absence of a recorded event or an unavailable API does not establish
  a cause, zero demand, SSP rejection or revenue.

The inspector deliberately avoids `adopsDebug.slot()`,
`getHighestCpmBids()` and `getAdserverTargetingForAdUnitCode()`: computing these
older diagnostic results can run cache selection hooks or modify native bid
state, and some also print full identity/config data. Native event arguments
are shared objects, so filtering/redaction must never mutate them.

## Verification and release boundary

Local final validation on the integrated code passes:

- 23 new engine controls, including actual esbuild-minified copied command
  interoperability, within 89 existing/new diagnostic checks.
- 106 actual minified React/command browser assertions at desktop 1440 and
  narrow 390: loading and read-error recovery, required position, scope
  changes, delayed clipboard success/rejection, copy/preview/download equality,
  privacy canaries, natural GPT event observation, overlap ambiguity, replacement,
  expiry, event limit and manual cleanup. Screenshots were inspected without
  overlap or horizontal overflow.
- 29 independent adversarial controls on the exact engine source, including
  native-event identity shapes, empty/skipped bidder auctions, conflicting
  captured SChains, delayed timer callbacks, proxy lengths and foreign
  namespaces. Event fixtures and GPT are synthetic/local; this is not a live
  SSP/GAM acceptance or revenue test.
- Strict app/Worker/tooling typechecks and the production dashboard/Worker build.

The engine source is `f341c63ecf45aa97d2ea4c54120d7e57c4a37603`, SHA-256
`3b5f49d7853b75fd428107a207426bddb45faab9ce278e1fc5af6529d9f00c5f`.
The dashboard preserves the frozen 227 source inputs and 32 release records of
3.30, older loader pins and saved publisher artifacts. It does not introduce a
new publisher runtime version. Final exact-head CI, independent integration
approval and MAIN/provider delivery are recorded in MBA-403.

Reproduce the focused checks using `tests/runtime/position-delivery*.test.mjs`
and `python scripts/verify-position-delivery-debug.py`. The existing
site-editor workflow includes both and retains
`.generated/position-delivery-debug-evidence/`.
