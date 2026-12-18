# Container readiness in 3.37.4 Preview

This explicitly selected GAM / AdX profile applies the same container checks to every publisher identity. It has no domain, GAM-network, root-path, placement-name or publisher-class allowlist. Existing Prebid-capable profiles and frozen packages remain unchanged; this Preview does not enable Prebid, TakeOver or Outstream.

## Operator flow

Choose **3.37.4 Preview** in Script setup when preparing a new package. Empty-container recovery is enabled by default for this version in both standard and Publisher integration modes. Saving settings, generating a package and selecting a version do not promote a publisher delivery channel.

The **Container layout** card in Runtime controls provides optional policies per configured logical ad unit. These policies work with any publisher, including different physical DOM IDs and GAM codes. A policy is never inferred from a publisher's name or domain.

- **Available space:** use a centered anchor or a carrier's left edge, with optional structural selectors for the carrier and intrinsic width limit. Fixed request sizes are filtered against the measured space. An explicitly required carrier that is absent waits for layout.
- **Content alignment:** choose the side, structural ancestor, measured reference outer width, minimum viewport width and signed margin adjustment. Existing transforms and unrelated margins remain publisher-owned. The signed adjustment modifies the selected margin; it is not a guarantee of an absolute content gap.

Previously publisher-specific layouts require explicit equivalent policies when preparing a 3.37.4 package. For example, the Novosti qualification fixture declares its left-rail reference width and carousel carrier as configuration data. These are available options, not runtime identity checks.

Use **Remove saved settings** to remove only the two new settings branches when returning to an older generator. The selected version and unrelated settings are preserved. Enabled new settings cannot be silently ignored by an older generator.

## Recovery and ownership

Only configured active placements are considered. In visible-copy mode an already measurable visible copy takes priority. An eligible empty intrinsic-width container can receive an owned `min-width:1px` correction, followed by a new measurement and the normal strict positive-width check. The correction changes neither minimum height nor centering and permits expansion to the creative's actual width. Cleanup restores only values still owned by the wrapper.

Intentional hiding, opacity, clipping, zero-size constraints, closed placements and inactive maps prevent requests. Reserved minimum heights do not override a clipping container's authored closed-height intent. Where Typed OM is unavailable, accessible CSS rules are checked conservatively. An ambiguous layout, including unreadable CSS without reliable computed evidence, waits and reports its reason.

One CSS pixel is not a GAM 1×1 format, a request-size budget or viewability evidence. This feature does not add sizes to maps. CMP authority, lazy thresholds, refresh overrides and native request ownership remain in force. No-fill and repeated scans do not create another initial request for the same active native slot.

Responsive replacement uses a new native slot instance. Delivery-gate render history and short duplicate-call timing belong to that native instance; they cannot suppress the first request of its replacement. Late events from a retired slot cannot update its successor. Targeted observers reconcile connected candidates and release their resources during teardown.

## Diagnostics and acceptance

The existing slot-height Debug command includes cached container state and reason separately from current DOM measurements. `window.__AD_CONTAINER_READINESS.inspect()` returns cached scalar evidence and does not scan, request or change the page.

Qualification generates, saves, reopens and downloads unmodified packages through the compiled Tessera Worker and production ZIP client in isolated D1/R2. Browser tests cover both JS outputs, multiple unrelated publisher configurations, Chromium/Firefox/WebKit, negative and late layouts, ownership changes, responsive duplicates, CMP/lazy gates and refresh overrides. Novosti original-template and native GPT tests use the explicit real-layout policy. A separately labeled centered reference configuration exists only for frozen synthetic markup that has no carousel carrier.

Synthetic GAM responses and a real pinned GPT SDK verify request serialization and runtime behavior. They do not establish live campaign matching, AdX fill, revenue or publisher CSP acceptance. The release report records the exact source, downloaded file hashes, completed CI checks and observed deployment level.

The Nportal harness fulfills only its static in-memory document during bootstrap, then restores offline mode before any stub or ad program executes. Unknown HTTP and WebSocket traffic remains blocked. Responsive transition checks retain an initialized hidden slot without sending or refreshing it, then verify its teardown when the active copy changes. Recovery checks target the shown copy and separately assert that the hidden duplicate remains untouched.
