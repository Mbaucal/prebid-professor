# GAM first-request marker: offline proof (MBA-473)

**Historical prototype, superseded for runtime integration.** The pending/event
policy below passed its bounded local matrix but failed a later full generated
runtime test: a publisher listener registered earlier could reenter public
`refresh()` before the marker listener and emit two `first` requests. Its
generic exact-one/coalescing claims are not production guarantees. The 3.27
candidate instead consumes one initial-attempt reservation before the native
call and cleans it in `finally`; canceled/coalesced attempts may yield zero.
See [the 3.27 reporting guide](../gam-initial-request327.md). The unregistered
prototype and its tests remain historical proof, not the shipping algorithm.

This is an unregistered local prototype. No shipping runtime, loader, saved ZIP,
GAM catalog, site configuration or account is changed. It does not yet provide a
page count in a publisher's GAM reports.

The proposed `aq_page_request` key has two values: `first` and `other`. One
reserved owned slot may carry `first` until GPT confirms its request; the other
slots carry `other`. After that confirmation, later refreshes and slots carry
`other`. `VersionId` and `Variant` remain available
on all requests so a separate all-slot revenue report can be joined in Excel.
`aq_first_request` continues to mean elapsed page-to-first-request time and is
not the counter.

## Local mechanism

- Reserve a latch on the current document before targeting setters or the native
  GPT call. A duplicate factory, `pageshow`, refresh, late lazy slot or SPA route
  does not reset it. A new document starts with a new latch.
- Keep a reserved slot `first` while its request is still pending. GPT can cancel
  that slot in an earlier SRA batch when the same slot is refreshed again
  immediately. Consuming the latch just because `refresh()` returned loses the
  page's marker in that case.
- Confirm the reservation on that slot's `slotRequested` event and immediately
  reset its targeting to `other`. This requires real-wire validation: the first
  outgoing payload must retain its captured `first`, while the live slot already
  holds `other` for subsequent refreshes, including a direct native refresh.
- Use slot targeting; never put `first` in page-level `cust_params`, where an SRA
  batch could apply it to several slots.
- Set the request's markers immediately before the native call. Verify the
  captured outgoing `prev_scp` for each slot rather than inspecting only the
  mutable slot state after the call.
- A failed or ambiguous native call must not re-arm the latch: its side effect
  may already have happened. Delivery and the original exception remain intact.
  Missing request-event support and ambiguous failures are exposed through the
  phase and failure flags, not certified counts. A targeting reset tries
  the modern API, the narrow legacy setter, then the narrow clear operation.

If a pending slot is confirmed absent from GPT's active slots before it emitted
its request event, a later authorized dispatch may reserve another slot. A failed
inspection is not permission to allocate a second `first`. A destroyed pending
slot followed by no later dispatch can leave a document uncounted; a GAM-only
marker cannot recover pages that never produced their marked request. Failure
of every targeting mutation API is an explicit unsupported measurement case:
`first` can remain stuck and repeat on refresh. `resetFailed` and `taggingFailed`
expose this condition even if the native request was already confirmed. Ad
delivery remains independent.

The caller must supply its explicit final consent/visibility-authorized slot
list. The prototype does not acquire consent, filter delivery or wrap public
GPT methods. Full generated-wrapper integration across every owned dispatch
path remains a separate requirement for a new runtime version.

## Evidence required

Use the existing pinned GPT files under `vendor/gpt/m202611120201`, check their
manifest hashes, and intercept every HTTP request. Return local 204 responses
for GAM calls and abort other external destinations. This must generate no paid
traffic or account changes.

Prove an initial multi-slot SRA batch, repeated refresh of the original first
slot, later lazy slots, immediate consecutive calls, duplicate initialization,
new documents and preserved cohort/publisher targeting. Include a negative
control showing that a persistent `first` is repeated on refresh. An empty final
list must not claim the document's first request. Native exceptions and setter
failures must be tested separately.

Wire proof is not GAM server acceptance or proof of reporting attribution.
Availability of a compatible Custom-dimension report containing requests and
unfilled requests still needs verification in the target network. The count
would describe documents reaching the marked GAM request, not all site visits
or a certified A/B population. Keep the whole-cohort revenue report free of the
`first` filter.

## Reproduce and interpret the local result

```sh
node --test tests/gam/page-request-probe.test.mjs
python scripts/verify-gam-page-request-probe.py --width 1440
python scripts/verify-gam-page-request-probe.py --width 390 --case normal-refresh-lazy-duplicate --case immediate-same-slot
```

The native verifier writes `.generated/gam-page-request-probe/result-<width>.json`.
The initial local run passed 10 unit checks and 13 desktop/2 core mobile native
scenarios. The native results intentionally retain `productionReady: false` and
list the unsupported all-targeting-APIs-broken case. A passed diagnostic failure
case does not mean its count is reliable.

Observed outgoing slot markers with the pinned GPT:

| Mechanism | Initial/queued requests | Later refresh |
| --- | --- | --- |
| Retained marker, negative control | `Billboard=first`, `P1=other` | `Billboard=first` again |
| Consume on native return, immediate same-slot refresh | GPT cancels queued Billboard; `P1=other`, then `Billboard=other` | No first reaches the wire |
| Pending until native request event | Same cancellation: `P1=other`, then `Billboard=first` | `Billboard=other` |

Thus `first` identifies the one reserved request that reached the wire; it need
not be the chronologically earliest network request after GPT coalescing.
