# Publisher integration 3.37.1 (MBA-495)

This explicitly selected GAM/AdX-only preview retains the publisher integration
settings and behavior documented in `publisher-compatibility-337.md`. It adds two
corrections found during the final review before publication.

Physical container IDs are independent of GAM ad unit codes. A saved custom DOM
ID must not be rejected by GAM-code validation during Generate; the saved
logical inventory code and any custom GAM destination keep their existing
validation. Publisher IDs, classes and styles remain in place.

When publisher keywords arrive or change after initialization, the existing
page-type derivation updates `page_type` as well as the original `pageType`
targeting. The early poll and the actual request boundary use the current
keywords without generating extra requests.

Select 3.37.1 in Config → Script setup → Script version when preparing a new
package. Saving publisher integration mappings is a separate action and does
not switch a site's script or publish its ads. The release is additive: frozen
3.37.0 sources, release metadata, previously saved ZIPs and current publisher
selections remain unchanged.

For Novosti, keep the original network 34670701, the eight original size maps,
Adhesion → Sticky mapping, Citulje path and publisher targeting. Use the saved
30-second refresh, 60% visibility and 20-refresh cap, with Branding and Citulje
refresh disabled. Keep the existing approved CMP and GPT setup; replace the old
wrapper when the publisher migration is approved. No changes to the existing
placement HTML or additional CSS link are required.

Verification uses synthetic GPT/CMP and isolated local resources. Publication of
the Tessera generator does not establish live GAM fill, campaign matching or
revenue, and does not install the generated script on the publisher.

The new source is pinned to commit
`b536a0363198dee1327961cdfd774431aa31cbc4`, SHA-256
`b42cb94fca20348d1dc76bd88b4c800187cb7e61278cb1a9351da85cf8f7b2a6`.
The reviewed closure has 269 source files plus the reference component. Existing
3.37.0 remains `7d124d681df72b29dcc44779edbf53491c94b6df34ce8ab25bd9ca2968e84c90`.

Local qualification includes 22 focused readable/minified VM tests, exact
save/reopen/delivery and tamper controls, all 28 Novosti maps across 17 viewport
widths, strict typecheck and the production build. The existing CI job separately
runs 36 native Novosti cases for each exact profile, the new native DOM and late
targeting checks, and the desktop/narrow actual publisher form. Local Chromium
was unavailable, so local VM results are not described as native browser proof.
