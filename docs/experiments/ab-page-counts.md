# Received A/B page assignments

Page counting is an optional feature of a **new** built-in A/B package. It does
not instrument an existing ZIP, change a saved reporting plan or select a new
publisher deployment. Original-script packages and earlier loaders retain their
original behavior.

## Population and installation

When creating a new test, select **Count assigned page views**, review the page
origins, reporting time zone and collection period, then check compatibility and
save the test. The explicit `all-assigned-v1` population includes every randomized
document reached by that loader, independently of whether an advertisement loads,
fills or is permitted by the advertising CMP. This option is a separate choice
to transmit the minimal counting payload; a completed advertising CMP decision
is not inferred to be analytics permission. Advertising consent enforcement is
unchanged. An existing test or ZIP cannot be upgraded in place.

The new ZIP includes its counting scope and uses a new registered loader. Deploy
the complete ZIP through the existing publisher installation process. Saving the
test registers its collection, but does not deploy the package. Check the exact
publisher page origins: the origin of the page running the tag is different from
the host serving `/ads.js`.

The publisher page's existing Content Security Policy must permit connections
to the collection endpoint shown in the saved configuration. Review that exact
endpoint with the page's existing policy; the feature does not change the policy
or install a second advertising tag.

The page unit is one document. Duplicate tags, SPA reinsertion and a BFCache
return reuse that document's assignment; virtual SPA navigation does not create
a new page count. Forced QA variants and exclusions before randomization are
outside this population. An assigned B page that later executes A remains in B.

## What is sent

Counting runs in the background and never waits before loading advertisements.
Each document uses a fresh random nonce, original assignment, assignment time,
sequence and cumulative script outcomes. Retries reuse the same identity.
There is no cookie or persistent visitor ID. The payload contains no page URL,
referrer, user agent, IP address or raw CMP consent string. The configured
capability identifies the collection; it is public in the package and is not
proof of an authentic visitor.

The receiver validates the capability, exact allowed origin, immutable
collection and page identities, collection window, bounded payload and write
budget. Atomic storage merges duplicate and out-of-order messages. Stopping a
collection rejects subsequent intake, including outcome updates; it does not
stop publisher ads or alter a deployed ZIP. Already received counters remain
available under their original retention policy.
The saved Stop marker survives registration repair; completing setup cannot
reactivate an already stopped collection. A new collection needs a new package.

Page nonce rows expire after 24 hours and daily aggregates after 90 days.
Initial messages older than ten minutes are rejected, so an expired deduplication
row cannot make a normal delayed retry count again. Expired data is excluded
from reads immediately. Physical deletion is bounded and runs during a dedicated
15-minute cleanup schedule as well as ordinary counting maintenance. Expiry is not a
guarantee of deletion at that exact second; any remaining expired-data backlog
is reported. The cleanup schedule does not run publisher monitoring or send
additional notifications.

## Reading the results

The site's **Overview → Page activity** card also shows these stored counters.
Choose one **Saved package / Version ID**, then use **7 days** or **30 days**.
The same **Recorded A/B page views** chart is available beside the detailed counts
in Measurement. One recorded page opening remains one page even if it displays
several ads. The selector describes a saved package; it does not verify which
package is deployed, and collections are never added together as total site traffic.

Periods are calendar dates ending on the server's read date in the collection's
immutable time zone. Cards sum only the selected dates, not the lifetime totals.
Missing dates are gaps rather than invented zero pageviews. The chart marks
partial boundary/today dates and collection limits; its daily table contains the
exact values. A failed refresh keeps the last successful result and its read time.
Stopped, ended, unregistered and expired collections retain their separate states.
**Open Measurement** opens the selected package's full reporting controls.

The current counted ZIP collects for a fixed period of **at most 30 days**.
Its **90-day daily retention** is a separate limit, not an always-on collection
promise. Refreshing a chart does not extend that period. For the storage model,
retention options and sourced cost examples, see [Page-count capacity](page-count-capacity.md).

Open the saved test in the site's **Measurement** workspace. Received assignments
are shown separately for A and B, with script execution, fallback, load errors,
exclusions and pending outcomes. Script execution is not an impression, a filled
slot or revenue. A no-fill page is included through its assignment even when no
advertisement is displayed.

Refresh reads the stored counters; JSON export preserves their collection scope
and quality notes. If saving the ZIP succeeded but registration did not, use
**Complete page-count setup** to retry registration of that exact saved package.
Refreshing never starts collection or rewrites the package. Counts use the
collection's immutable IANA time zone and the first server receipt date. They
are not silently rebucketed into a different GAM
time zone or treated as the date on which an impression happened.

**Received assignments are not verified complete coverage.** A blocked request
or a page lost before transmission is invisible to the receiver. A successful
acknowledgment confirms receipt of that page only. A missing outcome remains
unknown; a missing page is never fabricated as zero. Limits, expiry and stopped
collection windows must remain visible.

The existing GAM reviews therefore continue to leave verified page RPM, uplift
and a winner unavailable. A future revenue join needs independent population and
coverage evidence, matching Version ID and assigned Variant, the same reporting
scope, currency and revenue basis, and treatment of midnight, lost labels and
fallback. Neither a checkbox nor a ratio of received messages can certify that
join.

On a page running the new ZIP, `window.AdVariant.pageCounting()` returns local
transmission diagnostics without the capability or document nonce. Check origin,
window, retry and acknowledgment status there when no counts arrive. A local
acknowledgment does not certify complete site coverage.

## Counted loader 1.4.1

New packages with **Count assigned page views** explicitly selected use counted
loader **1.4.1**. Packages without counting retain their existing selection.
A retry of an already saved 1.4.0 package returns that exact record, ZIP and
capability; it does not upgrade the package. To use 1.4.1, save a new package with
a new Version ID and deploy its complete ZIP through the normal installation.

The in-memory history still records an earlier failed arm. On the counting
receipt, `terminalFailure` means both permitted attempts have been consumed,
none remains eligible, and no own or external runtime is running. A failed first
control arm remains unresolved while a second control attempt is still possible;
a slow eligible arm remains unresolved after the loading deadline. Successful
recovery reports the executing arm with `terminalFailure:false`. If both attempts
finally fail, the receipt reports `executed:null` and `terminalFailure:true`, even
when the historical memory event was already recorded after the first failure.

This changes the receipt projection only. Native startup, targeting, ad requests,
collection opt-in, transport limits and the receiver's cumulative merge rules
stay unchanged. Coverage remains unknown; received counts do not enable page RPM,
revenue uplift or an A/B winner.

## Verification boundary

Automated verification uses local D1/R2, generated packages, intercepted browser
transport and synthetic demand. It covers duplicate and concurrent requests,
lost acknowledgments, out-of-order outcomes, failures, fallback, expiry, stop,
site boundaries and desktop/narrow-screen flows. It does not activate a publisher
package, create GAM entities, prove actual visitors or measure revenue uplift.
