# Runtime 3.39 acceptance references

These are historical comparison inputs copied byte for byte from local QA artifacts. They are not newly downloaded packages, native-generator results, deployment evidence, campaign delivery evidence, or evidence that the publisher's live layout had these dimensions before a request. `provenance.json` hashes every vendored file and the actual local archive bytes. It records historical result member hashes without presenting those reports as a new run.

The complete product requirement was read from `/workspace/scratch/348a77fb1fa7/upload/Tessera-Branding-articleTags-Dev-QA(1).md`.

## Inputs and import layout

- Bizportal's exact original generated configuration and manifest are `biz/baseline/config.json` and `biz/baseline/manifest.json`, copied from the verified original 11-member Tessera ZIP. The release ID and JavaScript hashes remain historical. The independent supplied-wrapper extraction is `biz/biz_audit/source.json`.
- `biz/inventory.json` freezes constants from `biz/biz_qa/verify_biz.py`: 20 units and six maps. The old model scripts are `biz/biz_templates/template.py` and `biz/biz_compat/fixed.py`; both locate their sibling `biz/biz_qa` automatically. The load-order script `biz/biz/load_order.py` also locates that sibling. Pass candidate/output directories explicitly; historical default paths are not candidate paths.
- `alo/inventory.json` freezes constants from `alo/tests/verify_alo.py`: 27 units and seven raw source maps. `alo/inventory/Alo-size-maps.csv` contains eight effective map names because the old source's P4–P12 map is split for P8–P12 activation. Native snapshot reconstruction must also apply `effectiveActivation`: Branding starts at 1201, InFeed at 1001, and P8–P12 stop at 1000. The seven raw maps alone do not encode these source definition gates.
- ALO's exact original generated ZIP/config/manifest were not found in the inspected local sources. The original source JS hashes appear in `alo/build-compat.py`; those hashes are historical claims, not checks of absent bytes. The 28-member QA-v2 ZIP supplies the patched JavaScript and all ALO harnesses. `alo/tests/test_width.py` imports the preserved `verify_nportal.py` sibling.
- Python harnesses need Playwright and a browser executable in `CHROMIUM_PATH`. Node is needed for targeting-edge checks. Chromium was 138.0.7204.0 in the historical reports. The new runner must record its own browser version and hash both candidate JS files.

## Exact acceptance matrix and count derivation

| Publisher and check | Required count | Exact source and limits |
|---|---:|---|
| Bizportal reduced templates | 48 models, 372 calls | `biz/biz_templates/template.py`: 24 combinations per JS file, then readable and minified. Three page types × six widths (1363, 1599, 1600, 1899, 1900, 1920), four extra 2×1 home cases and two extra narrow/wide tall-format home cases. Historical compat: 48 passes and 372 calls; original: 12 passes and 300 calls. |
| Bizportal Branding in templates | 72 calls | Both Brandings across active template cases. Historical original emits 0/72; compat 72/72. Preserve all original map formats including 2×1; do not insert 1×1. |
| Bizportal publisher targeting | 20 comparisons | Ten input cases × two JS files in `verify_biz.py`. Historical native matches source publisher keys in 2/20, compat in 20/20. See the new-contract caveat below. |
| Bizportal base regression | 186 scenarios | `biz/biz_qa/summarize.py`: flex 40 + block 40 + additional 32 + targeting 20 + repeated CMP 10 + late CMP 6 + resize 4 + width 32 + long refresh 2. Base flex/block inventory count is 1,352/1,352 across 20 widths, two layouts and two JS files. |
| Bizportal fixed parents | 54 scenarios | `biz/biz_compat/fixed.py`: 27 scenarios × two JS files. Includes auto dimensions, explicit zero constraints, hidden state, nested/nonfixed/unrelated negative controls, duplicate divs and no-fill. Historical native's 54/54 is measured against native expectations that intentionally block auto parents; it is not equivalent to patched acceptance. |
| Bizportal simulated refresh | 98 seconds plus long-cap regression | Branding test in `verify_biz.py` requires each Branding once and P1 four times with the required visibility. `long_refresh.py` separately advances 800,000 ms, expects 21 total P1 requests and a 20-refresh cap. |
| Bizportal duplicate InText_4 | One request and frame allocation [1,0] | Article reduced model contains two visible copies; only the first is eligible. |
| Bizportal load order | Six scenarios | Two JS files × three GPT/CMP/double-wrapper orderings from `biz/biz/load_order.py`. |
| ALO block/flex initial inventory | 1,476 calls | `alo/tests/verify_alo.py`: 18 widths × two JS files × two layouts = 72 scenarios; each layout's historical report totals 738 calls. |
| ALO measured templates | 78 calls | `alo/tests/templates.py`: three pages × two JS files = six cases, all at width 1363. |
| ALO auto-sized templates | 78 calls | The same six cases with automatic rail dimensions. This sensitivity model does not establish actual pre-request publisher geometry. |
| ALO fixed parents | 32 scenarios | `alo/tests/fixed.py`: 16 cases × two JS files. |
| ALO remaining QA-v2 | Width 32, late CMP 6, repeated CMP 5, targeting/edge coverage | Repeated CMP runs the minified file; preserve that historical limitation and separately test both new candidate files. README's 12 targeting/refresh comparisons comprise eight browser targeting comparisons plus four `matchesRequestedBuckets` comparisons from the additional group. The separate edge report additionally checks 23 bucket inputs and 10 keyword inputs per JS file. |
| Geometry | Report separately from request totals | Historical Bizportal 10px side gap and 15px scrollbar model flags eight of 48 compat cases: 160×600 at width 1600 can overflow 15px; 300×600 at 1900 can overflow 5px. Model neighboring widths and both outer/content edges. A successful request does not establish a fitting creative. |

## Preserved old assumptions versus the new contract

The copied harness bytes are unchanged. Do not silently delete assertions, alter counts, or reuse historical result JSON as a passing native result.

The old Bizportal compatibility patch and QA-v2 ALO patch use publisher-specific allowlists and suppress `tags` as a GAM key unconditionally. The new generic product contract preserves additional publisher keys and suppresses `tags` only when it is actually used as the fallback source. Consequently, the old `primary` and `empty-array` Bizportal targeting expectations are not the complete new contract. A runner may construct an explicit derived oracle outside this frozen folder, recording the exact changed expectation and reason, while preserving all original mapping, lifecycle, visibility, refresh, CMP and duplicate assertions. It must independently verify `tags` retention when the primary exists and when fallback is disabled; suppression when fallback is used; nullish-only fallback; comma handling; trimming; empty-result omission; duplicates and order; unchanged source object; and global binding/window sources.

The old `fixed.py` Bizportal case `unrelated-id` is a negative control for its historical hardcoded Branding patch. New per-unit policy must be tested separately with generic logical IDs and divs; do not treat a universal policy-enabled placement as forbidden because its name differs. The additional generic suite must vary domain, GAM network, unit codes, div IDs and CSS classes while retaining P1 centering and independently selecting tag behavior.

The old GPT stub observes arrays delivered to `setTargeting`; it does not prove the current serialized request or real GAM behavior. A fresh native wire test must verify both the targeting API values and decoded wire values.

## Reproducible local command shapes

Run these only with explicit candidate and output locations outside the frozen reference folder. The existing base launcher prints failures from child groups, but `summarize.py` enforces completeness, consistent candidate hashes and total failure status. The native owner supplies generated candidate directories; never patch a finished native ZIP.

```bash
export CHROMIUM_PATH=/absolute/path/to/chromium
export BIZ_TAG_MODE=compatible
bash tests/support/runtime339-reference/biz/biz_qa/run.sh "$BIZ_CANDIDATE" "$OUT/biz-base"
python3 -B tests/support/runtime339-reference/biz/biz_templates/template.py "$BIZ_CANDIDATE" "$OUT/biz-templates.json"
python3 -B tests/support/runtime339-reference/biz/biz_compat/fixed.py "$BIZ_CANDIDATE" "$OUT/biz-fixed.json"
python3 -B tests/support/runtime339-reference/biz/biz/load_order.py "$BIZ_CANDIDATE" "$OUT/biz-load-order.json"
python3 -B tests/support/runtime339-reference/alo/tests/verify_alo.py "$ALO_CANDIDATE" --group block --compat --json "$OUT/alo-block.json"
python3 -B tests/support/runtime339-reference/alo/tests/verify_alo.py "$ALO_CANDIDATE" --group flex --compat --json "$OUT/alo-flex.json"
python3 -B tests/support/runtime339-reference/alo/tests/templates.py "$ALO_CANDIDATE" "$OUT/alo-templates.json"
python3 -B tests/support/runtime339-reference/alo/tests/fixed.py "$ALO_CANDIDATE" "$OUT/alo-fixed.json"
```

These historical commands alone may reject the generic new targeting contract for the documented reasons. ALO scripts sometimes infer compatibility mode from a directory basename of `compat`; a new runner must set that mode deliberately instead of assuming an arbitrary candidate basename works. The copied `alo/tests/run.sh` accepts only `compat` or `release` and creates output beneath its own parent, so the native runner should call individual scripts or invoke a copied launcher from isolated output. `biz/biz_audit/verify_release.py` rewrites a historical report alongside itself; do not run it in this frozen folder. Use the native manifest verification instead.

## Remaining acceptance evidence

Run fresh Chromium, Firefox and WebKit checks for hidden/revealed divs, resizing, no-fill, close, delayed/repeated CMP and repeated wrapper loading. Preserve Novosti/Nportal mapping, duplicate, Branding, special path, lazy-loading and refresh regressions. Save/reopen the selected site, generate and save a release on TEST, reopen Releases and download the unchanged stored ZIP. Verify manifest hashes and both JS files, then change one unrelated setting, regenerate and prove the layout/tag choices persist. Record the actual TEST address/version, CI results, downloaded ZIP hashes and production option availability separately. A synthetic local pass is not a TEST deployment, production rollout or real campaign delivery.

## Verification performed for these reference copies

All 21 copied Python files were compiled in memory with `compile(..., 'exec')`, with bytecode disabled. The copy operation checked Bizportal source/member equality against the actual local original and QA ZIPs, checked ALO ZIP integrity, and hashed the actual ALO standalone minified script. No old artifact, publisher, GAM setting or remote file was changed.
