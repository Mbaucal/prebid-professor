# Terser-compatible security executor

Security migration: [MBA-475](https://linear.app/mbaucal/issue/MBA-475).

This is a separately identified, BSD-licensed security backport, **not** vanilla
Terser 5.44.0 and not upstream 5.51.3. Its executor ID is
`terser-compatible-security@5.44.0-security.1`. The frozen runtime's
`minifier: terser@5.44.0` metadata remains a **code-generation compatibility ID**;
it does not identify the active executor. New explicit generation attempts record
the selected implementation and actual operation in separate, append-only private
generation receipts. Reuse and preservation never relabel an old stored artifact.
Canonical artifact IDs, manifests, ZIP bytes, old reads and the root Node compiler
remain unchanged.

`index.mjs` contains the canonical 5.44.0 minify implementation and its actual
module dependencies, plus the exact two-file upstream security fix from
[bab93bde](https://github.com/terser/terser/commit/bab93bde6e2156cdd2fdd27eadc4dffd7362dee3).
The fix prevents input source maps from copying `sourcesContent` unless
`includeSources: true` is explicitly selected. The restricted application compiler
continues to accept code-generation options only. `upstream-patch.json` records
the public patch; `LICENSES.txt` includes all bundled package licenses.

Reproduce with `node scripts/build-active-compiler.mjs`; verify with
`node scripts/verify-active-compiler.mjs`. No installation or canonical dependency
mutation occurs. The builder checks the complete immutable package inventories,
all embedded modules, base lock/SRI, exact patched file hashes and deterministic
bundle bytes. `manifest.json` contains the source/dependency SBOM and hashes.
The selected minify function exposes a non-enumerable, frozen executor descriptor;
the unchanged canonical minify function has no such claim.

All active Worker entrypoints alias bare `terser` to this module. Build evidence
records actual module inputs and emitted Worker hashes, rejects root Terser and
must match before deployment. This evidence is separate from historical fixtures.
Direct Wrangler application builds run exact source/patch verification too.

The active audit still queries the full production base graph and tools graph.
Raw historical and active npm responses are retained unchanged. Only the exact
reviewed advisory is recognized as fixed, after complete source reproduction,
raw-library exploit checks and actual Worker module/bundle proof. A new advisory,
changed same-ID impact/update timestamp, changed source/module/bundle or failed
advisory lookup closes the gate. The strict effective active threshold is zero;
there is no general package ignore or severity exception.

Validation covers immutable historical output hashes, identical code generation
for identical source/options, malformed input errors and input-map security.
Actual compiled Worker/package parity is additionally exercised by the existing
full-ZIP comparison. New runtime behavior remains separately versioned.
