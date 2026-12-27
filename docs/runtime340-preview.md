# 3.40.0 Preview · GAM / AdX display and Sticky

Select **Config → Script setup → Script version → 3.40.0 Preview** on an HTML site. Check that Prebid is off. Selection and generation are separate operations. No existing site or stored archive is migrated. Keep the previous tested ZIP and tag before deploying to a publisher. React integrations remain on their own version.

## Operator checks

1. Check the site name and the list of enabled positions. Review **Advanced refresh** for each affected schedule, the time in view, maximum count and minimum gap. The entry threshold starts the timer. The exit threshold pauses or resets it according to **Accumulate view time**. Between thresholds the previous state holds. Automatic refresh of a filled ad requires current entry visibility at handoff. Keep existing sponsorship protections and reconcile the declared refresh type and interval in GAM before use.
2. Use **Display & loading → Revenue optimization**. Without overrides the initial request policy stays inherited. The standard batch window starts at eligibility and defaults to 2,000 ms. A smaller window may split traffic over more HTTP requests. Count requested slots separately. Sticky retains a separate path for bounded no-fill and 1×1 recovery. An explicit OFF remains OFF.
3. Set site defaults, then ATF/BTF and individual overrides. A device setting wins over all devices within that level. Zero is a real choice. Campaign exclusions are additive. Review per-position changes before copying or saving. For guaranteed inventory whose campaign IDs cannot be verified, disable refresh for the position.
4. Start experiments with one change. For a lazy BTF position, compare two static GAM request distances on one device first. Adaptive mode is optional. It uses recent local response times or the supplied estimate, moves requests forward only in the direction of travel and observes the configured ceiling. No Active View target changes inventory automatically.
5. Generate and save a package. Reopen the saved release and download its ZIP. Check the site, runtime, maps, GAM paths, targeting, exceptions and file hashes. For a standalone tag keep the existing CMP stub before the wrapper, followed by native GPT once. No extra publisher markup is required for the new features.
6. For an A/B deployment use the generated instructions. Keep CMP first. The CMP-first loader owns starting one wrapper and the following GPT tag. Replace the standalone wrapper and separate GPT tag together. Page counting is optional. Review [measurement inputs and limits](experiments/revenue-review340.md) before comparing traffic.

## Diagnostics and rollback

Under **Debug**, use **Request and refresh timing** in the page’s top frame. The local JSON includes a bounded history of up to 300 events, queue and timing samples, and current position state. A render event identifies creative code insertion. It cannot establish viewability or revenue. Check ad-server delivery independently. No page URL, consent strings or raw targeting are exported by this command.

To end one experiment, clear its override and save, then generate a new 3.40.0 package. **Inherit this scope** clears the selected level. **Reset all overrides** clears the new settings and leaves the final refresh check in place. Existing release files remain unchanged. To roll back the publisher, restore the matching earlier verified ZIP and its original standalone tags, removing the A/B loader if used. Reverting to a historical wrapper also restores its refresh behavior. Reset incompatible draft options before generating against an older version.

## Technical qualification

The regression workflow compares the compiled Worker with the direct compiler, verifies immutable ZIP downloads before and after a site rename, and executes both JS forms with intercepted traffic. Browser checks cover Chromium, Firefox and WebKit. Versioned control fixtures stay unchanged. Stored evidence separates simulated auctions and geometry from serialized native GPT requests. The tests make no claim about live GAM delivery, revenue, user experience or a winning variant.
