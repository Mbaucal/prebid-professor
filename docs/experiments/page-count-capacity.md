# Page-count capacity and cost model

Reviewed on 1 December 2026. These are engineering estimates, not an account
invoice, measured D1 billing or a guaranteed spending limit.

## Existing collection and retention

The current counted A/B package registers a collection for at most 30 days.
Its frozen loader stops sending when that saved window ends. It does not provide
continuous analytics for a normal site script, and a saved ZIP cannot be extended
in place. Collection lifetime is separate from retention:

- Document nonce rows: 24 hours, for deduplication and cumulative outcomes.
- Daily original-assignment A/B aggregates: 90 days.
- A missing receipt is unknown; received counts do not establish full traffic.

Overview and Measurement use one selected saved package. They must not add
overlapping collections into a total for the site. The private summary returns
at most 184 daily rows. Switching the 7/30-day chart period filters those rows in
the browser and sends no new publisher events. The existing summary reader can
perform bounded expiry cleanup; a read-only dashboard is not a promise of zero
database writes.

## Storage sample

A synthetic SQLite database using the current `ab-page-count-schema.mjs`,
including its indexes, used approximately 20.21 MB for 50,000 document rows
(about 404 bytes each). At evenly distributed traffic this gives approximately:

| Received documents per month | Raw rows retained for 24 hours |
| --- | ---: |
| 1 million | 13.5 MB |
| 10 million | 135 MB |

A separate sample of 100 sites, 90 dates and two assignment rows per date used
about 6.08 MB for the daily aggregates. A year of the same daily rows would be
about 25 MB, before collection metadata, fragmentation and cleanup backlog.
Actual storage depends on the number of collections and distribution of traffic.
Changing retention requires an explicit new retention/archive design; these
estimates do not change the existing 24-hour/90-day contract or restore history.

The browser and Worker read bounded aggregates rather than all raw rows. RAM
does not need to grow with the historical number of page openings.

## Intake operations dominate the cost

The frozen loader normally sends two or three POSTs per document, depending on
acknowledgment timing and outcome coalescing. Its eight-attempt client bound is
not a server-side cost guarantee for arbitrary traffic. A received POST performs
schema/scope checks and a six-statement batch; raw-row updates trigger daily
updates. Initial inserts and eventual cleanup also update indexes. Duplicate
receipts do not duplicate the page count, but currently can still run an UPDATE.

An illustrative model uses 11–13 billed written rows per document, including
indexes and later expiry deletion. This must be checked against real D1
`meta.rows_written`; local SQLite does not reproduce Cloudflare billing.

Current public rates:

- [Workers Standard](https://developers.cloudflare.com/workers/platform/pricing/):
  $5/account-month minimum; 10 million requests and 30 million CPU milliseconds
  included; then $0.30/million requests and $0.02/million CPU milliseconds.
- [D1 Paid](https://developers.cloudflare.com/d1/platform/pricing/): 50 million
  written rows and 25 billion read rows included per month; then $1/million
  written rows and $0.001/million read rows. Five GB are included, then
  $0.75/GB-month. Index writes and DELETE operations are billed.

Assuming otherwise unused included account quotas, two or three POSTs per page,
11–13 written rows per page and an **assumed, unmeasured** 7 ms CPU per POST:

| Received documents per month, all included sites together | Modelled account cost |
| --- | ---: |
| 1 million | About $5 minimum; possibly no incremental bill if already paid |
| 10 million | About $70–95 |

For example, 10 million documents with two POSTs and 11 written rows each give
$5 base + $60 D1 writes + $3 Worker requests + $2.20 CPU = $70.20. At three POSTs
and 13 written rows the same formula gives $94.60. Read and storage usage in
these examples stays within the assumed included account allowances.

These amounts exclude shared quota consumption by other applications, extra
retries or abuse, observability, taxes and existing platform costs. They are not
per-publisher subscriptions. Observability has its own
[pricing](https://developers.cloudflare.com/observability/pricing/), using the
GB ingestion/storage model from 1 December 2026.

## Next capacity work

Before broad continuous collection, measure requests, CPU, D1 reads/writes and
peak throughput in a controlled pilot. Evaluate fewer redundant outcome writes,
no-op updates and the collection lifecycle after 30 days while retaining correct
deduplication, original assignment and error reporting. Analytics availability
must not hold up ads. Keep any aggregate archive separate from raw page retention.

Tracked by MBA-474. The independent GAM reporting feasibility work is MBA-473;
a GAM first-request marker would count documents reaching GAM, not all received
or assigned page openings.
