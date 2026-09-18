# Deploy deltas — <slug>

Env changes the code needs, one row per step with a non-`none` Deploy delta. Appended by the
`integrator` at merge; statuses advanced by `/promote`. Types: **codified** (repo config),
**scripted** (a CLI line a human runs — verbatim), **manual** (console action — runbook line; ≤ 2
per promotion). `promote-check` refuses a window with any `pending` row.

| Step | Type | What | How to apply | Status |
|---|---|---|---|---|
| S0 | codified | staging/preview environment manifest `<file>` | deploy pipeline | applied-staging(<run id>) |
| S3 | scripted | secret `STRIPE_WEBHOOK_SECRET` | `wrangler secret put STRIPE_WEBHOOK_SECRET --env staging` | pending |
| S5 | manual | enable "webhooks v2" toggle in <console> | Console → Settings → Webhooks → v2 | pending |

Status values: `pending` → `applied-staging(<run id>)` → `applied-prod(<tag>)`.
