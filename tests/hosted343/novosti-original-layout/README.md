# Original Novosti layout captures for 3.37.2

Four public HTML pages and their original stylesheet order were fetched by HTTP
without running publisher JavaScript. Exact URLs, raw hashes, byte counts and
capture time are in `manifest.json`. This is a bounded offline layout fixture,
not a copy of the live publisher's runtime or evidence of live GAM delivery.

Read each `htmlGzip` with gzip, inject the shared `cssGzip` **before** starting the
wrapper, and use the exact generated/downloaded `ads.js` or `ads.min.js` unchanged.
The page keeps original ad IDs, classes, ancestor markup, inline layout styles
and responsive CSS. Editorial text is neutralized while keeping whitespace and
word lengths. Navigation, scripts and remote assets are disabled; images are
blank SVGs, font faces/imports are removed. Exact original editorial glyph/image
layout is not claimed. All remaining requests must be blocked in the runner.

Only original jQuery and Owl Carousel 2.3.4 are included as local script assets.
`publisher-layout.js` exposes four exact layout excerpts from the captured
publisher `main.js`, whose full hash is recorded:

- `pruneInitialCopies()` applies the original once-only mobile/desktop removal.
  Run it before wrapper startup in faithful captured-page cases.
- `initializeCarousel()` uses the original `loop:false`, `autoWidth:true`,
  `margin:24` configuration. It does not create Owl clones. Run after wrapper
  startup when testing late carousel visibility; move its ad item into view to
  test intersection/clipping behavior.
- `positionPage()` applies the original header/main offsets. Run once before
  wrapper startup for faithful captured-page geometry.
- `resizeBranding()` applies the original gutter positioning, width and delayed
  fade-in. The parent otherwise starts at zero width and clips overflow. A
  480px Branding creative intentionally extends beyond a narrower gutter;
  compare intended visible gutter geometry, not a whole-creative-fit assertion.

The supplied QA case hides both P copies at 992px. The captured Bootstrap rules
start desktop display at 992px, but the publisher also hides `.aside-inner`
through 992px and removes the mobile copy at that width. Native checks confirm
the same P gap on the captured homepage. Assertions must derive eligibility from
present DOM, all ancestor visibility and current size map; no page is expected
to contain all 28 units.

The homepage includes Citulje and P1–12 mobile/P1–7 desktop; no InText nodes.
The short article has two direct body paragraphs and no InText. The long article
has InText_1–5. `articleParagraphs` counts all paragraphs in the original content
section, including embedded recommendations, not only direct article prose.

Fixtures are deterministic gzip files (mtime=0). Their compressed and decoded
hashes are checked by the runner; generator sources and downloaded package bytes
are not patched or given reference min-width CSS by this fixture.
