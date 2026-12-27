# Independent managed-display lifecycle QA

`scripts/prepare-managed-adversarial-fixtures.mjs` compiles the real runtime and
integration kit, bundles the generated adapter with React 19, and performs an
actual Node `renderToString`. It records generated-byte hashes, compiler and kit
hashes, the canonical runtime descriptor, the complete source-component manifest,
and whether the integration kit matches that canonical closure. An unregistered
candidate is always labeled as such. Output directories must be empty.

`scripts/verify-managed-adversarial.py` uses those exact bytes, the pinned
unmodified GPT SDK, and actual React `Activity`, `StrictMode`, `hydrateRoot` and
`startTransition`. Every HTTP request is fulfilled locally or aborted. There is
no publisher traffic, live GAM traffic, telemetry, or billable ad delivery.

After the repository's locked toolchain has been prepared:

```sh
node scripts/prepare-managed-adversarial-fixtures.mjs --out /tmp/managed-audit
python scripts/verify-managed-adversarial.py --fixtures /tmp/managed-audit --out /tmp/managed-before.json --mode baseline
```

For a new 3.34.1 candidate, use explicit compiler and kit paths:

```sh
node scripts/prepare-managed-adversarial-fixtures.mjs --out /tmp/managed-candidate --version 3.34.1 --compiler /path/to/repo/worker/runtime-3341/compiler.mjs --kit /path/to/repo/shared/integration-kit-v2/build.mjs
python scripts/verify-managed-adversarial.py --fixtures /tmp/managed-candidate --out /tmp/managed-after.json --mode fixed
```

`--mode baseline` records expected failures without claiming acceptance. A HIGH
reproduction requires completed assertions and no harness exception. `--mode
fixed` fails the process unless all requested cases pass. Existing evidence is
never overwritten. `--case` can be repeated; `--browser` selects Chromium, Firefox,
or WebKit. A browser that cannot launch receives a failed, zero-execution receipt.

The matrix contains **21 distinct scenarios**, each run against readable and
minified bytes (**42 browser executions**, not 42 independent scenarios):

| Area | Checks |
| --- | --- |
| HTML | Signal at DOMContentLoaded before libraries; absent configured position |
| React | Activity A→B→A, StrictMode cleanup, real server render/hydration, transitions |
| Ownership | Old native HTTP response after unmount/remount; foreign enabled GPT refusal |
| Timing | 10 seconds visible, 120 hidden, then visible dwell; fetch versus render margin |
| GAM | Initial SRA, 31-slot boundary (30+1), stable page correlators, new route correlator, one document-first marker, auto-refresh opt-outs before enable |
| Policy | Valid EU TCF decision on native request, missing CMP, timeout then decision, business-pending diagnostics, promo refresh pause/resume |
| Filled delivery | Actual native creative iframe, nonempty render, visibility and impression-viewable events, filled late response disposal, React Activity routes with three actual filled native renders |

## Synthetic filled native response

The pinned `vendor/gpt/m202611120201` SDK accepts newline-delimited alternating
metadata and escaped HTML. The fixture creates one pair per requested slot, in
request order, and ends with a newline. The metadata object maps the synthetic
ad-unit path to a protobuf-style JSON array. Zero-based fields 5/6 contain
height/width, field 7 is `false` (not empty), and field 33 is a synthetic query ID.
This protocol fixture is specific to the pinned SDK and is not an export from a
GAM network. The runner creates no SDK callbacks or artificial GPT events:
`slotRenderEnded`, `slotVisibilityChanged`, `slotOnload` and `impressionViewable`
come from the unmodified SDK after its actual iframe renders.

The receipt qualifies this synthetic native render pipeline only. It does not
qualify live demand, actual revenue, physical BFCache/heavy-ad browser actions,
or physical background-tab throttling. The hidden-tab case explicitly controls
document visibility to test the wrapper's dwell accounting. `productionReady`
remains false: a passing QA matrix alone does not approve publisher rollout.

Receipts distinguish SDK-pinned metadata, generated-byte identity, registered
versus candidate sources, build multipliers, harness failures, and browser
availability. Keep before and after receipts separate.
