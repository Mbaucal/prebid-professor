# Universal HTML 3.41.2 Preview

This is an explicitly selected HTML generator for every compatible publisher.
GAM / AdX only requires no Prebid file and waits for no auction. Prebid remains
optional. Offering this Preview does not select it on a site, activate Prebid,
modify an existing configuration, replace an active script or rewrite a package.

## Script setup and compatibility

The Script version choice, closed select and saved summary identify HTML and
Preview consistently. The stable-version button names the actual server-provided
stable target; it never selects this Preview automatically. Exact 3.41.0 and
3.41.1 sources remain available with Limited notices and a separate 3.41.2
alternative. Historical release records and source checksums remain unchanged.

Before saving 3.41.2, Tessera validates the actual saved GAM inventory and settings.
Invalid settings refuse the save before its compare-and-swap write. With an
explicit current SDK, active Prebid settings are also validated before saving.
An absent or unverified SDK may remain a clearly pending choice so operators can
save the mode, then use Prebid.js to choose its build. It does not make Generate
ready; generation rechecks the original SDK bytes and modules.

Known React 3.30.4 and managed integration-driver profiles require a separate
integration migration before selecting 3.41.2. A version selection cannot safely
replace their document lifecycle or loader. Other supported HTML profiles retain
their existing inventory and preferences; no publisher, domain or network ID is
required for these safeguards.

User sync values are preserved intentionally. A version-only change with Prebid
already on does not invent absent User ID preferences: absent values retain
cookie sync off and the existing review warning. An explicit OFF-to-ON change to
a legacy profile follows its existing initialization behavior for absent values.
Saved `false` or other explicit settings are never replaced with defaults.

## Installing a newly generated package

Choose one of `ads.js` and `ads.min.js`. Upload and reference that same file once.
`implementation.html` uses `ads.min.js` as the example; using `ads.js` means changing
that one reference. Replace the old wrapper and remove any separate old
`prebid.js` script tag. When Prebid is on, upload the packaged adjacent SDK; the
wrapper owns its consent-gated loading. GAM / AdX-only packages need no SDK.

Keep authored publisher divs and their IDs, classes and styles. Extended HTML
features can create native GPT child IDs (`ad-slot-3412-N`) inside those hosts in
both modes. Those child IDs are separate from logical placement codes; they are
not replacement publisher divs to install. Saved GAM paths, targeting, size maps
and the publisher integration CSV retain the mapping. The ordinary GAM-only
projection retains the 3.40.1 serving path with the explicitly selected identity.

## Evidence boundaries

Local setup tests use isolated SQLite and storage fixtures. UI checks intercept
all requests and abort external routes; SDK metadata there is setup proof, not
real auction or SSP acceptance proof. Versioned artifact acceptance separately
checks original generated ZIPs in Chromium, Firefox and WebKit. Deployment,
hosted acquisition and production Preview availability must be recorded only
after those actions actually succeed through TEST → MAIN.

## Recovery and verification

Automatic BTF work belongs to its current physical host. Replacing a responsive
container retires its queued work and callbacks. If layout temporarily refuses
an unsent target, the next layout wake can observe it again even when its native
intersection ratio stays in the same threshold bucket. Accepted requests and
healthy peer positions keep their existing state.

Native qualification uses the browsers' actual capabilities, pinned original
SDK/GPT bytes and synthetic demand. Missing-browser-API fault injection is
reported separately with its original third-party errors; it is not native
browser support or a substitute for the original-package release gate.
