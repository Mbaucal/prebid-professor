# HTML 3.41.2 qualification

These are new 3.41.2 regression and current-platform persistence gates. They do not relabel the frozen 3.41.0 release matrix.

Prepare the registered sources, then run:

```sh
node scripts/prepare-runtime3412-qa.mjs
python scripts/verify-runtime3412-native.py --engine chromium
python scripts/verify-runtime3412-native.py --engine firefox
python scripts/verify-runtime3412-native.py --engine webkit
node --experimental-strip-types --experimental-loader ./tests/support/ts-extension-loader.mjs scripts/verify-html3412-platform-persistence.mjs
TESSERA_3412_PERSISTENCE_RECEIPT=.generated/html3412-platform-persistence/receipt.json python tests/runtime3412/test_persistence_qualification.py
```

The native driver reads unmodified original ZIP members and uses the pinned real SDK/GPT with isolated synthetic responses. Fifteen request-regression configurations × two program files = 30 targeted rows per engine. A separate actual tab driver executes eight fresh rows per engine (ON/OFF × both programs × early-load/in-flight-refresh hidden). Original ZIPs, request/response bodies, native events, checkpoints and failures are retained in .generated/runtime3412-qa. The driver fails on an unexpected outcome; it does not silently retry or convert missing evidence to PASS.

This matrix covers automatic/no-lazy and explicit controls in ON, ordinary OFF and extended OFF; mixed invalid-size/valid-winner and valid-only control; delayed SDK; late CMP decision; automatic refresh geometry/consent cancellation with an eligible peer; Sticky-only refresh and close during auction. Run `python scripts/verify-runtime3412-tabs.py --engine <engine>` for the separate actual hidden-tab gate; missing Xvfb/XTest/native visibility capabilities fail explicitly. Neither driver claims hosted TEST acquisition or complete feature qualification. Those are separate release gates and must be reported separately.

The persistence producer uses registered authenticated services with synthetic SQLite/R2 data and preserves eight original draft ZIPs plus before/after historical ZIP acquisitions. The independent checker binds all watched platform sources to the caller's current release HEAD. Negative controls rehash coherent state mutations, including an extra SDK memo field, so a broad normalization cannot hide an unrelated save. Missing TESSERA_3412_PERSISTENCE_RECEIPT is a failure, not a skipped test.


The cache peer matrix has nine mandatory roles per SDK: reuse, expiry, bidder rule, changed consent, return to an eligible device, invalid fresh deal, valid 0.25 fresh deal and valid zero-CPM fresh deal and plain zero without a deal. It executes both programs with the public SDK; an explicit checked private SDK adds the complete same nine roles. Only exact identical snapshot plus SDK inputs reuse one generated original, recorded as generatedOriginalKey. Every role still executes separately against its own synthetic transport and native context. No package member is rewritten.

## Current suite inventory

Each suite executes both unchanged original wrapper programs. The optional
private SDK is read in memory from its approved original ZIP, kept inside new
original ZIPs, and verified independently; it is never exported loose.

| Suite | Public SDK only, per engine | With the approved private SDK, per engine |
| --- | ---: | ---: |
| Request regressions | 30 | 34 |
| Automatic BTF lifecycle, native IO present | 22 | 22 |
| Late bid boundary controls | 12 | 24 |
| Native cache and healthy peer | 18 | 36 |
| Actual tab visibility | 8 | 8 |
| Native total | 90 | 124 |

Chromium, Firefox and WebKit therefore provide 270 public-only native rows, or
372 native rows with the complete approved private-SDK controls. The hosted TEST
original ZIP gate remains a separate acquisition and execution proof.

Run `scripts/verify-runtime3412-lazy.py` for the supported BTF lifecycle matrix,
`scripts/verify-runtime3412-late-bids.py` with the separately generated late
inputs, and `tests/runtime3412/cache_peer_native.py` with its cache inputs.
Every driver records source and executed-harness pins; an independent reader
rechecks complete inventories, exact suite kinds and per-row engine bindings.

`verify-runtime3412-lazy.py --resilience` deliberately removes the browser IO
capability for six separate cases per engine. It retains CMP/ownership/one-time
request assertions and the original native errors. The pinned GPT implementation
then reports its missing IO dependency. Its result is explicitly
`EXPECTED_NATIVE_GPT_DEPENDENCY_UNAVAILABLE`, with `nativeAcceptance: false`;
these 18 rows must never be counted as native PASS or creative-delivery support.
Only the exact pinned GPT stacks and observed browser error presentations are
accepted for that limited disposition. Unknown errors, repeated positions,
unconfigured GAM paths, altered source headers and unsupported scope labels fail.

Local release execution uses reviewed plans in fresh user/network namespaces,
with only their own loopback enabled when required by the real tab bridge. Proxy
and desktop session endpoints are removed, inherited descriptors are closed,
all page traffic is fulfilled locally or aborted, and parent topology is checked.
No live publisher or paid demand is used. Debugger traces are attribution only;
pauses change timing and cannot qualify native acceptance.
