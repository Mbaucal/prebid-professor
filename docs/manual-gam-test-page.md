# Manual GAM request check without a publisher CMP

Open an existing saved package's **Open test page** link. No new package is
needed for this diagnostic control.

For the HTML test, select **Skip CMP check for this test**, then **Start test**.
For the React test, choose **Open React test → Open manual GAM mode**, select
the same checkbox, then **Start React test**. React's default simulation still
blocks external network access and does not offer this override.

Managed packages also wait for business signals. Enter the required test
keywords, select **Business signals are ready**, and apply them explicitly.
Skipping the CMP check does not mark business signals ready or change the saved
lazy-load rules. Scroll near lazy positions to exercise their requests.

Use **Google Publisher Console** or the browser Network filter `gampad/ads` to
inspect the requested GAM paths, sizes and targeting. An empty GAM response is
enough for a request check; this does not establish campaign delivery or revenue.
Starting manual mode can send real requests and load the saved Prebid SDK when
that package includes it. Automated browser verification intercepts these calls.

The checkbox defaults to off and is locked after a manual start. The active
test displays an artificial-decision warning. The copied report includes
`manualTestConsent.active`, `mode`, `synthetic` and
`publisherConsentVerified: false`. This records a diagnostic exception, never
publisher or user consent.

Use **Restart test** / **Restart document** to clear the choice or recover from
a failed manual start. The choice is not kept in a URL, storage or site setting.
An existing CMP API is not overwritten. The manual React mode does not run the
automated 100-transition exercise; individual route controls remain available.

This option exists only in the isolated test page. Saved `ads.js`, integration
kits, ZIP files and publisher configuration are unchanged. The normal website
and staging integration keep their original CMP checks. The isolated page also
lacks publisher storage; saved identity adapters can report cookie/storage
limitations here. Verify the real CMP, identity, layout and demand on the
publisher's staging site.
