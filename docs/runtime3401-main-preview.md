# 3.40.1 Preview: foreground Sticky refresh

This corrective HTML GAM / AdX profile keeps the 3.40.0 display, Sticky, layout,
targeting, CMP and revenue controls. When ordinary display refresh is disabled,
Sticky still installs its pause/resume lifecycle before the first render. Mixed
builds bind that lifecycle before the delayed standard display setup. A deferred
empty retry held by consent remains queued while the page is hidden and is
rechecked on return; a closed or ineligible Sticky cannot dispatch it.

The source is the qualified TEST implementation from PR #284: source commit
`23b4a3db4e9d86b98f9f416714da1e96d203adca`, SHA-256
`8f09bd178f71217f9ed09b7a73350a6db03acea6355a719b17c7eff0f875a9d8`.
Its closure contains 430 literal repository paths and one reference component.
All 425 pre-existing repository inputs already match MAIN; only the five new
3.40.1 files are added. The previous 56 MAIN release records are an unchanged
tail beneath one new record. TEST-only creative/demand registrations are not
imported, and internal 3.38.x profiles remain unavailable for new MAIN packages.

Script setup offers this version explicitly; it keeps the audited stable
recommendation, existing saved selections and the saved-unavailable recovery
path. Selecting or generating a package does not switch a publisher channel.
The version remains GAM / AdX only; enabling Prebid gives an actionable refusal.

Local qualification covers the complete MAIN production build and strict
typecheck, the actual source pin, Sticky timer regressions, public availability,
authenticated settings/save/reopen and immutable package generation, plus
desktop and narrow Script setup and Config flows. Existing CI is extended with
the 3.40.1 Config/save/reopen/download check; its existing runtime340 test glob
also executes the new timer regression. The prior full legacy matrices stay
enabled. Hosted original-ZIP and deployment receipts are recorded separately
by the release owner; these local checks do not claim paid ad traffic or revenue.
