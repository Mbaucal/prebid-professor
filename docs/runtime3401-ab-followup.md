# 3.40.1 Preview A/B compatibility follow-up

The existing composer selected a legacy loader for actual 3.40.1 arms and then
refused them with `startup-guard-missing` before writing storage. MAIN's verified
release example also uses `./ads.js`, whereas TEST draft examples use
`./ads.min.js`. Both verified 3.40.1 forms now compose through a matching,
separately registered CMP-first loader. Mixed 3.40.0/3.40.1 arms are refused
before writes. Both arms must retain the same exact runtime pin and compatible
GAM inventory, CMP and layout. Prebid remains unavailable in this profile.

New immutable loader identities:

| Mode | Loader | Template SHA-256 |
| --- | --- | --- |
| Plain | 1.6.2 | 389e80391fbd1a12474f155a1fd2dfd4e7824b07464c3c5137fa1ee17f333861 |
| Optional received counting | 1.6.3 | af42334174672dea17436199edb21234290d99952092bebd433c887535eecc54 |

The loader reserves `Variant` and `VersionId` before ordinary page and slot
setters can overwrite assignment. Native display/OOP slot creation and slot
`setConfig` retain other targeting and parameters. A native setter's reentrant
callback cannot leave a late owned key after the outer setter returns.

Existing foreign reserved labels are preserved. A nonmatching foreign VersionId
or Variant-only slot conflict excludes measurement and keeps the complete native
batch unmeasured. A foreign VersionId matching this experiment, or a detected
native ownership loss, holds the document and throws before the entire native
call. It requires correcting the integration and reloading. This is unsupported
A/B startup, not normal per-position eligibility cancellation. There is no late
partial filtering or silently successful cancelled native call. The README and
existing A/B panel state the reserved-key installation prerequisite.

The runtime remains `8f09bd178f71217f9ed09b7a73350a6db03acea6355a719b17c7eff0f875a9d8`
over 431 components. All 13 previous loader/helper files and all 12 previous
loader registry rows remain byte-for-byte unchanged. Four regenerated historical
3.40.0 plain/counted A/B ZIPs match their pre-follow-up hashes. No saved package,
active script or publisher configuration is upgraded.

Local qualification includes the focused 224-test Node batch, actual compiled
MAIN Worker/D1/R2 save/check/retry/reopen/download and measurement projections,
full saved 3.40.1 ZIP browser checks in Chromium, Firefox and WebKit, and the
existing MAIN panel plus the new 3.40.1 desktop/narrow error/recovery/save/reopen
flow. Browser demand and collectors are intercepted. Strict typecheck and the
production build remain required. Existing CI workflows run the new checks.

Independent review identified two native-wire defects in the first unpublished
candidate: a pre-commit reentrant setter could leave an orphan VersionId, and
slot-level matching VersionId could survive in `prev_scp`. Their failed native
receipts remain separate from subsequent qualification. The final loader's
independent pinned-GPT proof, startup rollback, exact TEST bridge deployment and
hosted original ZIP verification are distinct release gates; local/mocked checks
alone do not establish them. The original hosted standalone 3.40.1 receipts are
unchanged.

The initial MAIN CI consent-list failure is retained as a failed prior run. Its
strict assertion now includes 3.40.1 before the unchanged 3.40.0 and 3.39.0 public
entries; no consent checks were weakened. TEST has a different existing catalog
and must not receive this MAIN-only expectation.
