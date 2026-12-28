# Migration to the NEWLANDS specification

Rule: each step ships working software; no big-bang rewrite.

| Step | Work | State |
|---|---|---|
| 0 | One API and database, server pricing, idempotent orders, RBAC, printing, loyalty, tickets | Already built |
| 1 | packages/shared (TypeScript), installable POS, offline cash sales | This step |
| 2 | Multi-branch: branches table, branch_id on data and queries, per-branch stock and queues, branch_manager/cashier/barista roles | Next |
| 3 | API to TypeScript in services/api; schemas and types move to packages/shared; routes /public /pos /tickets /admin | |
| 4 | apps/pos in React + Vite + Tailwind + vite-plugin-pwa; second screen over Supabase Realtime | |
| 5 | apps/admin and apps/web-menu in React; partial ticket payments (ticket_payments) | |

## Kept differences from the spec (decide before step 2)
- Statuses: awaiting_confirmation (spec "pending") and confirmed stay, plus rejected.
- Queue numbers keep the shop prefix (N001); set the prefix to empty in Settings for 001.
- order_type values are pickup and dine_in (spec "takeout" = pickup).
