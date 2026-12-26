# HTML 3.41.3 bounded qualification

These sources qualify newly generated 3.41.3 originals. They do not modify,
relabel or requalify an immutable 3.41.2 program or its frozen GAM-only control.

| Suite, per engine | ON | Ordinary OFF | Extended OFF | Both program total |
| --- | ---: | ---: | ---: | ---: |
| Automatic BTF lifecycle | 7 | 6 | 6 | 38 |
| Sticky with global display refresh OFF | 1 | 1 | 1 | 6 |
| Actual hidden tab | 2 | 2 | 2 | 12 |
| Configured500 archived ALO/Novosti rule controls | 0 | 2 | 0 | 4 |
| Native total | 10 | 11 | 9 | 60 |
| Missing IO, separate unavailable-dependency disposition | 2 | 0 | 1 | 6 |

Chromium, Firefox and WebKit therefore require 180 native rows. The 18 missing-IO
rows must carry `EXPECTED_NATIVE_GPT_DEPENDENCY_UNAVAILABLE` and
`nativeAcceptance:false`; they do not count as native creative-delivery support.

The BTF cases cover far offscreen/prefetch/display thresholds, refresh, same-ID
physical replacement after an accepted first request, hidden duplicate IDs,
responsive visible-copy switches, width 0 at viewport entry followed by restore
without another scroll, initially zero-width authored HTML, pending CMP, revoked
CMP during replacement and recovery. ON adds held old/current native SSP-response
retirement. The node controller tests cover explicitly stale observer callbacks.
Ordinary OFF retains its historical absence of an Automatic missing-IO fallback.
Ordinary OFF preserves the inherited `createPublisherIntegration` duplicate
transition: the first duplicate ID, including a hidden copy, retires a direct
GPT host and creates a unique `ad-publisher-slot-N` child inside the same visible
outer. The redraw case therefore requires five Peer initials in ordinary OFF
(old direct, redrawn direct, duplicate migration, mobile child, desktop-return
child), while ON and extended OFF retain four. Each physical generation receives
one initial; retired callbacks, hidden-copy requests and refresh-count advances
remain failures. Public native `slotRequested` observations retain the exact DOM
node identity, unique native child and visible authored parent for every request.

All comparisons use actual GPT slot object identity and authored DOM references;
ordinary OFF starts with authored wire IDs and migrates to unique child IDs for
duplicates, so a same string ID is not physical ownership evidence. The independent
receipt reader requires each case checkpoint, typed host and GPT
identities, exact raw wire prefixes, native slotRequested object events, CMP
authority and accepted handoff sequences. Healthy peers and available operation
counters are checked. Tabs bind the exact admitted ZIP/config/program/SDK and
recompute the immutable native handoff/wire ledger.

The producer generates eleven originals: the existing nine plus two ordinary
OFF configured500 controls. These controls use synthetic inventory and preserve
the separately archived ALO `__BTF__` fetch/render500 rule and Novosti disabled
`__ATF__`0 plus `__BTF__`500 rules. Their exact archive/config hashes are recorded
in `ruleControl`. They do not represent recovered current publisher drafts,
actual publisher inventory, or full publisher HTML/CSS templates.

The separate configured case starts at width0, restores beyond500px, refuses
width0 at +200px below the viewport, and restores without another scroll. It
then replaces the same authored ID at width0, restores it and introduces a
hidden duplicate. The independent reader requires three legitimate GPT initial
generations (initial, replacement, direct-to-child duplicate migration), one
healthy ATF initial, exact raw DOM/native-event/wire prefixes and no SDK demand.
Configured render500 permits the first GAM request at 0% viewport visibility;
Automatic50% assertions are never used for this case. A node comparison proves
these configured programs retain the parent program with only the new runtime
identity, and do not acquire the Automatic controller.

Its default ON source is the pinned
checked-in public 11.34 SDK, SHA-256
`ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc`.
Set `TESSERA_3413_PRIVATE_SDK_ZIP` to use the separately authorized original 11.11
SDK, SHA-256
`c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098`.
Private SDK bytes are read in memory and retained only inside new original ZIPs.
The two SDK profiles remain separately identified in each original input record.

## Review and execution

No browser/server process may start until the new source, helper closure and
closed-launcher plan have been reviewed. The local host has no usable native
engines; native execution belongs to the existing CI Ubuntu 22 job after its
explicit OS-dependency preparation. Do not retry unavailable local browser/CDN
installation paths.

Preparation and pure checks, with a clean committed release source:

```sh
node scripts/prepare-runtime3413-qa.mjs
python -B -m unittest discover -s tests/runtime3413 -p 'test_*binding.py'
TESSERA_3413_NATIVE_INPUTS=.generated/runtime3413-qa/inputs.json python -B -m unittest discover -s tests/runtime3413 -p test_native_admission.py
```

Inside the reviewed fresh user/network namespace, with only its own loopback
available for the actual-tab bridge, execute the following for each engine:

```sh
python -B scripts/verify-runtime3413-lazy.py --engine chromium
python -B scripts/verify-runtime3413-lazy.py --engine chromium --configured
python -B scripts/verify-runtime3413-lazy.py --engine chromium --resilience
python -B scripts/verify-runtime3413-tabs.py --engine chromium
python -B scripts/verify-runtime3413-result.py --inputs .generated/runtime3413-qa/inputs.json --result .generated/runtime3413-qa/lazy-native-chromium.json
python -B scripts/verify-runtime3413-result.py --inputs .generated/runtime3413-qa/inputs.json --result .generated/runtime3413-qa/configured-native-chromium.json
python -B scripts/verify-runtime3413-result.py --inputs .generated/runtime3413-qa/inputs.json --result .generated/runtime3413-qa/missing-io-resilience-chromium.json
python -B scripts/verify-runtime3413-result.py --inputs .generated/runtime3413-qa/inputs.json --result .generated/runtime3413-qa/tabs-chromium/result.json
```

The launcher must pin the full committed runtime/harness closure, close inherited
file descriptors, remove proxy/desktop-session environment endpoints and prove
unchanged parent network topology. The namespace has no live external interface.
Browser traffic is additionally fulfilled or aborted through one context route;
service workers are blocked and all websockets are closed. No live publisher,
SSP or GAM request is allowed to leave the namespace.

Served executable bytes come only from the admitted original ZIP and pinned
`vendor/gpt` files read by the immutable native-asset loader. Synthetic routes
fulfill the fixture HTML, exact package members, the exact pinned GPT URLs,
OpenX/PubMatic requests, GAM `/gampad/ads` at the two known GAM hosts, and the
currency-file response. All other HTTP requests are recorded and aborted. Only
HTML geometry, viewport/scroll, actual CMP callbacks, synthetic response timing
and the controlled clock change. IO, SDK and GPT outcomes are never substituted.
The inherited observer delegates GPT slot creation and `pubads.refresh` to their
original methods while recording calls and native public events. It does not
replace the packaged SDK, Prebid `requestBids`, visibility getters or events.

Raw outputs are `lazy-native-ENGINE.json`, `configured-native-ENGINE.json`,
`missing-io-resilience-ENGINE.json` and `tabs-ENGINE/result.json` under the chosen
original input directory. Existing results cannot be overwritten. A diagnostic
subset receives `DIAGNOSTIC`, never a complete native PASS. Preserve the original
ZIPs, input index, all raw outcomes and the launcher/topology proof together.
Hosted TEST acquisition and actual publisher-package verification remain
separate release gates.

The first native CI batch remains recorded as 42 PASS and 2 FAIL per engine: the
ordinary-OFF redraw cases stopped at the earlier incorrect stable-slot assertion
when the inherited direct-to-child migration occurred. Those raw results remain
unchanged failures. The subsequent mobile/desktop-return sequence and the added
DOM-parent request ledger require fresh execution before native acceptance.
