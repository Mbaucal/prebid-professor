# MBA-501 independent browser acceptance

All new runners read the generated programs unchanged. `runtime339-reference/provenance.json` hashes the preserved original ALO and Bizportal reference files. Historical receipts describe the comparison baseline, not a new pass. The old scripts and old generated packages are immutable.

Prepare the registered profile with the existing bootstrap/prepare workflow first, then:

```bash
node scripts/prepare-runtime339-acceptance.mjs --root . --out .generated/runtime339-acceptance
python -B scripts/verify-runtime339-acceptance.py .generated/runtime339-acceptance --out .generated/runtime339-reference-results --browser all
python -B scripts/verify-runtime339-wire.py .generated/runtime339-acceptance/generic --browser chromium --json .generated/runtime339-wire-chromium.json
python -B scripts/verify-runtime339-generic.py .generated/runtime339-acceptance/generic --browser chromium --include-lifecycle --json .generated/runtime339-generic-chromium.json
python -B scripts/verify-runtime339-legacy.py .generated/runtime339-acceptance --browser chromium --out .generated/runtime339-legacy-chromium
python -B scripts/verify-runtime339-legacy-wire.py .generated/runtime339-acceptance/novosti --browser chromium --include-no-fill-refit --json .generated/runtime339-legacy-wire-chromium.json
```

Repeat each single-browser command with `firefox` and `webkit`. `--profiles biz,alo,generic,novosti,novosti-compat,nportal` may select preparation inputs for diagnosis. Final qualification runs all profiles. No production frontend build is needed for these compiler/artifact-builder packages. `npm ci` and the existing builtin preparation are needed. Complete local artifact-builder files are produced, including the original config, CSS and manifest from that builder; the runner does not repair them after generation.

The `novosti` profile retains actual available-space and content-alignment policies for captured-template geometry and native GPT request checks. `novosti-compat` deliberately has no layout policies for the older 14-case synthetic compatibility markup whose fixed 300px host cannot fit its desktop Billboard map. The separate profile is never labeled actual-template geometry.

For the hosted acceptance stage, save/reopen/generate/reopen Releases/download an original immutable ZIP through Tessera. Verify every manifest file and archive checksum independently, extract into equivalent publisher directories, and pass those unchanged files through the same runners. Local artifact-builder output is not evidence of hosted persistence, deployment, or a downloaded server release. Record both generations when testing unrelated setting retention.

Every HTTP request is intercepted before navigation and either fulfilled with local fixture bytes or aborted. No route continues to the network, service workers are blocked where navigation uses a context, and WebSockets are closed. Firefox and WebKit reject intercepted HTTPS navigations when the protocol `offline=True` flag is set; their adapter uses complete route interception instead, with a default abort route installed before creating any page. This is a local synthetic traffic test; there is no live demand, paid serving, fill or revenue claim.

`verify-runtime339-wire.py` uses the exact pinned native GPT SDK, not a mock serializer. Actual call-through `setTargeting` argument arrays and native getters prove each tag value and its boundaries. Native GPT joins all values with commas before encoding `cust_params`, so serialized URL bytes cannot distinguish an element containing a comma from separate values. The runner separately verifies the wire key/value join and absence of empty keys; it reports that protocol limit explicitly. Repeated identical targeting application is allowed; duplicate initial ad requests are forbidden.

The original Bizportal QA always removed `tags`, including when `articleTags` was present or empty. The new adapter explicitly follows the uploaded specification: fallback only for missing/null `articleTags`, suppress `tags` when actually used as fallback, otherwise retain existing passthrough. It reports new-contract matches separately from historical original-publisher-key equality. No historical reference assertion is silently rewritten. Native type edge cases and original tag comparisons remain separate evidence.

The reference geometry matrix intentionally reports eight known outer-edge risk models separately from its 372-call inventory result. A count pass is not proof that every mapped format fits the viewport. The generic native runner checks actual iframe bounds, centering and publisher-owned styles independently. Active fitting policies must be qualified separately; original configuration maps, including 2x1, remain intact.

Installed-engine versions, candidate JS hashes, raw per-case receipts and byte-preservation checks belong in the final receipt. Runtime scaffold/fake-pin development runs are preliminary, even when individual checks pass. A final source or program change requires fresh qualification, or explicit byte-equivalence evidence for metadata-only changes.
