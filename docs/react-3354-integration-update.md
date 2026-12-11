# React integration update — 3.35.4

The full managed runtime keeps the existing HTML and React integration kit. The saved ZIP contains the provider, slot component, shared loader, types and examples. The host application supplies React. Use one installation owner per document and follow that ZIP's loading order: GPT, the matching Prebid build when enabled, then the ad runtime. Changing the hosted script takes effect on a new document.

For an ordinary GAM/AdX display pilot, 3.34.1 remains a smaller supported option. Version 3.35.4 retains the full engine, including configured Sticky, TakeOver, Interstitial, country rules and optional Prebid/cache. Neither choice changes a publisher's saved settings automatically.

## When a display request can start

The libraries must be ready, the current business decision must explicitly be ready, the existing CMP policy must allow continuation, and the active document must be visible. The individual position must also have an eligible layout, supported sizes and satisfy its lazy-load policy.

An ordinary position inside a CSS-hidden ancestor or without an eligible layout waits for that condition to change. Hiding a position while its auction or native GPT submission is pending retires the obsolete slot instance. A later reveal uses a fresh valid instance. A request already sent over the network cannot be recalled.

Use conditional mounting to remove an ad position in React. The configured Sticky format owns its initially hidden and empty presentation; it can request a fill or retry an empty response before showing the ad. Publisher-hidden parents and explicit inline hiding still block it. Its owned presentation is distinct from hiding a route with publisher CSS.

Keep one provider above the routed content and derive its page key from a real content transition. React Activity and SSR/hydration use the supplied components. Let the component assign the native element ID while it owns the position. An AdSlot outside its provider throws during rendering; use the normal application error boundary for integration mistakes.

## Signals and status

Pass a complete, nonprivate keyword snapshot. A later update replaces the previous snapshot. Keep `signalsReady=false` until the site knows its business decision; a missing decision or elapsed timer does not select a policy. Business readiness and CMP readiness are separate conditions.

`onStatus` receives the initial snapshot and meaningful changes, including a newly stalled wait and its recovery. It is not a heartbeat. `waitingMs` is a sample for the reported phase; use your own display timer if you want an animated waiting duration. A `ready` phase is diagnostic and does not acknowledge an impression or creative render.

The existing `aq_consent_wait` GAM label measures the eligible initial CMP-gate interval, excluding unrelated business, library or later bidder waiting. At the effective configured deadline it becomes `timeout` on the first permitted request. That label never grants permission. No new GAM key or paid page counter is introduced.

## Staging checks

Use a newly generated saved package and its **Open test page → Open React test** link. The default simulation blocks external ad traffic. Native integration and synthetic preview results have different scopes.

Before a client rollout, connect the actual router, CMS decision and CMP on staging. Check initial load, back/forward navigation, unmount/remount, hidden/revealed containers, a background tab, pending→promo→normal signals, an empty Sticky response when configured, and changes during a pending request. Confirm the actual GAM paths, sizes, refresh rules and outgoing targeting.

Automated browser evidence uses the pinned Chromium/React environment and locally intercepted responses. It does not replace staging with the customer's React version, CMP and supported browsers, or prove real video-player behavior or revenue. The existing country-service policy and wider GPT targeting API migration are outside this correction.
