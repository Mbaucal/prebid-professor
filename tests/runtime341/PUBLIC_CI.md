# Public compiled-original CI and the private release gate

The existing native-tabs workflow retains its48 headed cases. Its shared public producer also creates12 focused compiled-Worker originals, ordinary `browser-results.json` with12 honest unexecuted handoffs, and **one** committed pre-run seal. Each native engine runs72 cases. The independent aggregate recomputes216 cases with the existing `qualify_runtime341`; it never grants whole-release acceptance.

The generic site-editor CI uses `--qualify-retained-ci`. It retains all existing managed/native/queue/audit assertions and strictly attests the12 compiled341 handoffs. Version3.41 remains pending/unqualified in that scope. Default `--qualify-full` still requires exact native216 and cold whole18 raw inputs.

## Artifacts from one exact workflow run

- `runtime341-public-originals-HEAD`: index plus index-pinned public original/source/seal files. Preserve the producer job's exact `index_sha256` output and official artifact SHA/CRC/member hashes.
- `runtime341-public-parity-ENGINE-HEAD`: unchanged actual engine receipt, process exit witness and execution-time helper snapshots, for all three engines.
- `runtime341-public-parity-qualification-HEAD`: aggregate input references, accepted summary and independently recomputed minimum proof only after validation. `failure.json` or `aggregation-inputs.json` alone is not accepted evidence.

Private1111 SDK inputs, private original ZIPs and whole18 raw data are not uploaded to these public artifacts. Browser timing remains Playwright-controlled fixture time.

## Exact post-CI restoration

Do not change the immutable outer f854 GitHub source mirror. Do not run the public wrapper's normal `restore` path from that mirror: the wrapper correctly requires its own outer HEAD to match the new HEAD.

1. Verify original artifact SHA/CRC/safe members and the producer `index_sha256` before trusting `index.json`. Keep all original JSON bytes unchanged.
2. Read the exact recorded `sourceRoot` and `sourceHead`. It must be the head-specific path `/home/runner/work/prebid-professor/prebid-professor/.generated/runtime341-ci/source/HEAD`, with `HEAD` equal to the reviewed40-digit commit. Hydrate that commit into Git through the normal verified route if absent.
3. Create a genuine detached Git worktree **at that recorded path**, for example `git -C VERIFIED_REPOSITORY worktree add --detach RECORDED_SOURCE_ROOT HEAD`. Verify its Git top-level, exact HEAD, clean tracked/untracked state and unchanged outer f854 HEAD. No alias or JSON path rewrite is permitted.
4. Import `scripts/verify-runtime341-public-ci.py` from that new worktree after verifying it against its exact Git blob. Call its pure `hydrate_index(recorded_root, head, runtime_sha, original_payload, index_sha)` API. This verifies the genuine worktree, producer witnesses, exact file inventory, checksums and lengths before restoring only the indexed original files and three prepared manifests. It does not create another nested source root or run a release gate.
5. Use `hydrate_engines` with exactly the three original downloaded engine directories. It restores their raw bytes to the original `RECORDED_SOURCE_ROOT/.generated/runtime341-ci-native/ENGINE` locations. Recheck every engine file against the preserved artifact member map. Restore the accepted aggregate JSON files at their original paths too, without rewriting their references. These paths are head-specific and do not replace old evidence.
6. Both the whole18 input envelope's `primaryFixturesPath` and its parity cohort must now reference this genuine current compiled input and its actual current216 summary. The other17 cohorts retain their actual f854 inputs/paths and independent raw validators for unchanged4b7/455 source. Do not relabel old receipts or count the old and new216 twice.
7. From the **nested current-HEAD root**, run the existing strict gate against the focused report and raw whole18 envelope:

```bash
python -B scripts/verify-generation-parity-browser.py \
  .generated/runtime341-ci-compiled --qualify-full \
  --native-341-summary .generated/runtime341-ci-native/qualification.json \
  --native-341-release /ABSOLUTE/REVIEWED/WHOLE18-RAW-INPUTS.json
```

The unchanged all-dual branch checks current native216, source/config/snapshot equality and all whole18 raw predicates. A saved PASS flag, missing private data, foreign source/seal, partial engine matrix,48-case substitute or copied historical qualification cannot satisfy it. MAIN promotion remains blocked until this strict result and the separate current TEST/platform checks pass.
