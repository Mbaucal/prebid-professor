# Independent HTML341 native acceptance

Historical evidence: `scripts/verify-runtime341-native.py` qualifies the original
3.41.0 source and its matching platform fixture. Run it from that exact historical
checkout; it is not a qualifier for the current platform or a later HTML release.
Its frozen source and fixtures are intentionally unchanged. Use the selected
release's versioned acceptance suite for a new Preview.

Owner: independent QA. Application runtime, platform, catalog and CI edits belong
to their separate owners. Historical runtime sources and all3401 evidence remain
unchanged. Root owns actual TEST acquisition and release promotion.

`scripts/verify-runtime341-native.py --calibrate-sdk` currently calibrates only
unchanged native SDK/GPT transport. Its receipt is explicitly
`kind=native-environment-calibration`, `runtime341Qualified=false`; it can never
qualify a generated341 program or a publisher-parity handoff. No readiness flag,
native auction callback/result or opaque checked-SDK proof is fabricated.

Mandatory SDK baselines are the exact external private saved-reference1111 SDK
and the separately approved standard HTML1134 v1 feature build. Raw private SDK,
wrapper and SSP configuration bytes are never committed or copied into public
fixtures. The managed1134 v2 reference stays separately named: active v2 feedback
is a truthful retained-preference refusal for341, not a bypass of333/331 checks.

Every browser cohort creates fresh Linux user/network namespaces, with distinct
parent identities, loopback only and no external routes before and after. All
HTTP is fulfilled from byte-attested local resources or aborted. No host firewall,
TLS protection or native SDK bytes are changed. The filled transport uses the
actual captured GAM path rather than inventing a path from a native slot ID; its
creative invokes native renderAd with the actually targeted native adId.

The actual acceptance lane consumes complete original generated/saved341
artifact folders or TEST ZIPs. It will bind registered source components/history,
candidate versus MAIN source kind, original snapshot identity, exact effective
config digest, mode and native-bootstrap descriptor. ON has exactly13 members;
OFF has11. The final descriptor keys are schemaVersion, protocol, namespace,
asset, version, sha256, byteSize, integrity and requiredModules. Candidate
configHash remains the original recursively key-sorted snapshot digest; MAIN
configHash is public config bytes and snapshotHash preserves original lineage.
`artifact_attestation.py` independently checks that lineage and exact inventory;
its controlled reader tests are not native execution evidence. Original fixtures
with a DEV pin, missing source registration, wrong kind or incomplete SDK proof
cannot enter the acceptance CLI.

Freeze the committed calibrated QA code before running original artifacts:

```sh
python3 scripts/seal-runtime341-native.py --out .generated/341-native/harness-seal.json
python3 scripts/verify-runtime341-native.py --fixtures /absolute/runtime341-native-fixtures.json --harness-seal .generated/341-native/harness-seal.json --engine chromium --output .generated/341-native/chromium
```

Repeat the engine command for Firefox and WebKit with distinct new output dirs.
The runner starts its own fresh user/network namespace, keeps loopback DOWN,
snapshots every sealed QA source and rechecks every original input after browser
closure. Only synthetic page geometry and transport change; generated programs,
SDK bytes, native methods and native results remain unchanged. Failed inputs or
process startup do not produce a successful engine receipt.

The Python API `native_qualification.qualify_runtime341(fixtures_path,
report_path, expected_artifact_keys)` checks the exact engine receipts against
the source, fixtures, pre-execution harness seal and actual native request/render
ledgers. CLI: `scripts/check-runtime341-native-qualification.py --fixtures FILE
--report FILE [--out NEW_FILE]`. The aggregate report uses
`kind=runtime341-native-acceptance`, the exact `source` returned by
`source_identity`, `fixturesSha256`, `harnessSeal:{path,sha256}` and exactly three
`engines:[{engine,path,sha256}]` references. All active rows must execute
`initial-filled`, `initial-no-fill` and `pending-cmp` in each engine using both
original readable/minified programs. Genuinely inactive-only OFF inventory uses
`inactive-only-no-requests` and must define/request nothing.

This API returns `scope=parity-minimum` and `fullAcceptance=false`. The separate
`qualify_runtime341_release` gate deliberately refuses all claims until the
mandatory advanced native cohort validators are complete. A parity report,
calibration, list of claimed scenario names or PASS flag cannot qualify the
whole version.

The bounded advanced `--cohort refresh-core` runner uses the top-level
`cohorts.refresh.artifactKeys` mapping. The validator owns its scenario list:
primary geometry becomes invalid before auction, on actual native auctionEnd,
or after the actual GAM slot.setConfig/slot.setTargeting hb_adid mutation returns. ON covers all
three; OFF covers the first. The SDK requestBids pointer remains unchanged;
native.before hooks observe calls and forwarded GPT setters observe real results.
Primary and a healthy peer must first complete genuine initial handoffs under
their saved30-second refresh policies. The primary must then send no additional
GAM request or committed cycle while the peer continues. Post-target cancellation
also retains the actual targeted bid's native status.

TakeOver no-fill may dispatch its configured Interstitial fallback. That handoff
needs the same actual native object captured by defineOutOfPageSlot, the exact
original policy path and actual takeover_fallback targeting. A fallback alone
cannot substitute for executing the primary owned Overlay. Serialized GPT dids
tokens use the pinned implementation's30-UTF16-code-unit prefix; an independently
decoded wire GAM path disambiguates the full native getter ID. Ambiguous/unbound
token/path pairs fail the gate.

Its engine receipts use `kind=runtime341-native-cohort-engine`,
`cohort=refresh-core`, `scope=partial-release-cohort` and
`runtime341Qualified=false`. Aggregate reports use `kind=runtime341-native-cohort`
with the same source/fixture/seal/engine-reference fields as the parity report,
plus `cohort=refresh-core` and `fullAcceptance=false`.
`qualify_runtime341_refresh_core` or the checker CLI's matching `--cohort` flag
requires both modes and all three engines, exact fixed coverage, actual native
handoffs/wire and original source bindings. It returns only a partial cohort
proof; mandatory Sticky, consent, identity, cache, policy, SDK/AB and persistence
cohorts remain independently required by the whole-version gate.

Required independent browser cases include:

- L=saved policy, D=authored outer and fresh N=native host/Prebid code. Native bid
  objects and real GPT getters remain N. Include cross-namespace collisions,
  configured/MCM paths, custom gptPreAuction and duplicate-host retirement.
- Same current N with an OLD auction response after consent epoch changes and a
  NEW auction starts. Bind real auction/request IDs to their captured consent,
  account, floor and size context; never relabel an old response with latest-N
  context. This is separate from old retired-N response/render tests.
- Initial, configured lazy prefetch/display and automatic refresh; late library,
  CMP, targeting/expiry-replacement, geometry/map and tab changes; Sticky close;
  actual eligible healthy peers continue. Do not apply refresh minViewPct to all
  ordinary initial requests or suppress quality request volume to pass a test.
- Pre-target cancelled bids may participate in normal fresh-auction caching only
  while original context and TTL remain valid. After native targeting or render,
  SDK statuses are never reset to manufacture reusable bids.
- Wrapper counters, reporting and cache submission/selected-win/no-bid accounting
  commit only for actual native GAM handed slots. Reservation/cancellation and
  native auction-attempt diagnostics stay separate. A genuine GPT API handoff
  waiting on GPT's own CMP/wire is not replayed; observe invocation, return/error,
  slotRequested, native render and serialized wire as distinct milestones.
- OFF accepted-domain body/behavior parity with3401 and zero SDK file/fetch/wait/
  auction. Extended OFF supports GAM/legacy/site TakeOver fallback through one
  bootstrap; hybrid outstream retains the banner, pure video is inactive.
- Lossless ON/OFF/ON/reopen/unrelated saves; requested ON pending setup versus
  strict Generate proof; absent userSync stays absent; exact bidder/account/
  override/current-build rows survive. Old profile behavior stays unchanged.
- New homogeneous same341/same-mode A/B pair, exact shared verified SDK lease and
  SRI, no nested SDK fetch, old loader/archive pins preserved.

The calibrated final harness must be frozen before final acceptance. Intermediate
failures and environment calibration receipts stay separate. Actual readable and
minified original programs, both modes, both SDK baselines and Chromium/Firefox/
WebKit are mandatory. Native-core/adapter/GPT/render observations, byte attestation
and completed process-isolation receipts are required; a mock SDK, prepared
fixture, compiler success or report self-declaration is never native acceptance.
