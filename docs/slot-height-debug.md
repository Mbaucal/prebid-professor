# Slot height and CSS reservation (MBA-468)

Open a site's **Debug** tab, choose one **Ad unit scope** or **All ad units**,
and search for `height` or `min-height`. Copy **Slot height and CSS reservation**
or download its `.js` file. Run the command in the DevTools Console **top**
context on the publisher page. Bidder selection does not filter layout data.

The report separates the CSS reservation (`min-height`) from the actual slot
border box, iframe bounds and any available previously recorded creative size.
Inline declarations, padding, borders, box sizing and nearby parent elements
help locate spacing outside the creative. Every matching element is measured
when an ID is duplicated; a hidden mobile element remains distinct from the
visible desktop element. An unavailable measurement is not a measured zero.

`min-height` reserves space; it does not limit the creative's maximum height.
A 400px slot is not automatically an error: direct campaigns may intentionally
use 970×400. The report does not inspect or validate GAM Protection or Format
settings. GPT sizes are current configuration, not proof of a past request.
Iframe bounds do not prove the creative dimensions inside a cross-origin frame.

The snapshot works without Prebid or GPT and does not send data, request ads,
refresh slots, alter targeting or change page layout. It installs no listeners
or timers. Run `__PP_DEBUG_SLOT_HEIGHT.snapshot()` again after a natural refresh
or viewport change. The manual `.copy()` and `.download()` helpers export JSON.
Already deployed publisher scripts and saved packages do not need to change.

Validation uses synthetic pages and the actual minified Debug panel, including
copy/download, duplicate IDs, inline CSS precedence, desktop/mobile layout,
missing libraries and clipboard/options error recovery.

```sh
node --test tests/runtime/slot-height-inspect.test.mjs
node scripts/prepare-schain-debug-fixture.mjs
python scripts/verify-slot-height-debug.py
```
