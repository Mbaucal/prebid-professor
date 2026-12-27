# Optional display viewability feedback: independent browser checks

These checks use synthetic demand and intercept every browser HTTP request.
They do not contact a publisher, GAM account, SSP or analytics collector. The
synthetic adapter and its policy controls are compiled only into the separately
marked audit artifact; they must never enter a publisher package.

After the pinned project installation and committed native implementation:

```sh
node scripts/build-prebid-viewability401.mjs \
  --modules shared/bid-viewability/display-profile.json \
  --out .generated/viewability401-native-build \
  --build-date 2026-12-09 \
  --audit-module tests/runtime/viewability401Qa.js

python3 tests/runtime/viewability401-policy-browser.py \
  --prebid .generated/viewability401-native-build/audit/prebid.js \
  --manifest .generated/viewability401-native-build/audit/manifest.json \
  --out .generated/viewability401-qa/policy

python3 tests/runtime/viewability401-native-browser.py \
  --prebid .generated/viewability401-native-build/audit/prebid.js \
  --manifest .generated/viewability401-native-build/audit/manifest.json \
  --out .generated/viewability401-qa/native

python3 tests/runtime/viewability401-real-gpt-browser.py \
  --prebid .generated/viewability401-native-build/audit/prebid.js \
  --manifest .generated/viewability401-native-build/audit/manifest.json \
  --out .generated/viewability401-qa/real-gpt

python3 tests/runtime/viewability401-dom-browser.py \
  --out .generated/viewability401-qa/dom
```

The runners use the installed Playwright Chromium. Set `CHROMIUM_PATH` only when
an explicitly selected browser executable is required. Each SDK runner validates
the artifact SHA-256 and the marked audit profile before executing it. Preserve
the generated manifests and all output JSON receipts, including failed runs.

The policy runner calls the actual bundled native TCF/activity functions using
synthetic data at the native consent-handler boundary. It checks exact aliases,
bidder and analytics GVL collisions, publisher mapping, purpose/vendor consent,
legitimate interest, restrictions, activity overrides and uninstall behavior.
Raw native defaults may allow unknown/uninstalled scope, and a direct native rule
may throw for absent data. The optional bridge needs its additional fail-closed
guards; native-policy results alone do not prove feedback is safe.

The native runner uses actual native auctions, retained response objects, the
compiled stock modern renderer and native callbacks/trackers. Its GPT event
dispatcher is deliberately controlled. It checks response/render object identity,
serial requests, unused retained bids, exact aliases, tracker IMG/JS separation,
deferred billing, consent/callback races, direct/backfill exclusion, overlap,
deduplication, owner cleanup and same-turn DOM ownership changes. It makes no
claim that GAM naturally selected a synthetic winning creative.

The real-GPT runner validates the checked-in GPT byte pins, loads those unmodified
bytes and observes natural `slotRequested`/empty `slotRenderEnded` events. Actual
outgoing GAM URLs receive local HTTP 204 responses. It checks dispatch counts,
serialization, owner deduplication and cleanup, with no fabricated GPT events.
This is an empty-response integration boundary check; it does not establish
winning-creative attribution, SSP receipt, paid impressions or revenue.

The DOM runner independently records same-turn mutation queues and browser
identity/liveness semantics. Document/owner observers can detect render ownership
replacement, but they do not identify arbitrary creative pixels. Dynamic content,
Shadow DOM, canvas, CSSOM and form state are distinct from native render-instance
ownership and must not be advertised as completely covered by a MutationObserver.

The generated 3.31 wrapper/loader package checks are a separate integration
layer. Approval requires those checks and the production artifact's exact-byte
profile/provenance checks as well as this audit matrix. None of these receipts
activate the feature on an existing publisher or measure revenue impact.

For the generated wrapper boundary, prepare two explicit synthetic packages with
the checked production build, then run the independent package verifier:

```sh
node --experimental-strip-types --experimental-loader ./tests/support/ts-extension-loader.mjs \
  scripts/prepare-runtime331-browser-fixtures.mjs \
  --prebid vendor/prebid/ad-viewability-11.34.0-1 \
  --out .generated/runtime331-browser-on --feedback on
node --experimental-strip-types --experimental-loader ./tests/support/ts-extension-loader.mjs \
  scripts/prepare-runtime331-browser-fixtures.mjs \
  --prebid vendor/prebid/ad-viewability-11.34.0-1 \
  --out .generated/runtime331-browser-off --feedback off
python3 tests/runtime/viewability401-generated-browser.py \
  --on .generated/runtime331-browser-on \
  --off .generated/runtime331-browser-off \
  --out .generated/viewability401-qa/generated
```

This verifier loads exact gzip/hash-verified readable and minified A/B arms
through frozen loader 1.5.0, with the approved production SDK and actual upstream
OpenX/PubMatic adapters. It installs no audit module and never calls private
consent or owner admission helpers. A controlled GPT dispatcher represents the
selected creative; actual native response/render/event object identity proves
fresh and unused retained cached bids. Refusal, activity denial, unrelated/old
renders and feedback OFF omit feedback, and repeated viewability events add no
auction or GAM dispatch. These checks establish local `BID_VIEWABLE` behavior.
The stock fixture bids expose no viewability trackers or adapter callbacks, so
the verifier makes no partner transport or acceptance claim.
