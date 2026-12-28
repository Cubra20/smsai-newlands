# Deploying Newland’s Café

## Before you start
- Finish SETUP.md (Supabase project in the Singapore region, `menu` storage bucket, `.env`).
- Add your `images/` folder to the project. Check that `.env` is NOT committed.
- From your computer, once, against the real database: `npm run migrate`, `npm run seed`, `npm run create-admin -- ...`

## Render
1. Push this project to your GitHub repository.
2. Render dashboard > New > Blueprint > pick the repository. It reads `render.yaml`.
3. Enter the values it asks for. PUBLIC_URL is your https address with no trailing slash.
4. Open `/health`; it should show {"ok":true}.

## Launch checklist (on real phones)
- [ ] Set real stock counts, prices, opening hours and phone number
- [ ] Order from a QR code on Android and on iPhone
- [ ] Staff: new order appears, sound works, confirm > preparing > ready > complete
- [ ] Customer sees "Ready"; browser notification arrives (Android or desktop)
- [ ] Reject an order: customer sees the reason, stock returns
- [ ] Add a staff account and a product photo
- [ ] Turn Wi-Fi off and on: screens recover
- [ ] Print QR codes only after the final address works
- [ ] Agree on a paper fallback if the internet goes down

## Care
- Supabase Free has no backups and pauses idle projects. For real use choose Pro, or export regularly:
  `pg_dump "$DATABASE_URL" -n public > backup.sql` (keep it private: it holds customer details; photos and sign-in accounts are not in it).
- Customer names and mobile numbers are kept until removed. To remove those older than 90 days:
  `update orders set customer_name=null, mobile=null where created_at < now() - interval '90 days';`
- Updates: `npm audit`, `npm test`, then push. To undo a bad release use Render's rollback; database migrations are not undone by it.

## Two deployments, one database
`render.yaml` creates **newlands-web** (website, QR ordering, tracking) and **newlands-staff** (queue, POS, admin, customer screen).
- Give both the same `DATABASE_URL`, `TOKEN_SECRET`, Supabase and VAPID values.
- On **both**, set `PUBLIC_URL` to the website's address, so QR codes and tracking links point there.
- The print helper's `SERVER_URL` is the staff address.
- Migrations run from the web service; deploy it first.
- On Supabase use the Session pooler (needed for live staff updates). Two services means two paid instances.

## Website content
Edit `content.js` (contact details, events, team, FAQ). Put photos in `images/site/`: hero, cafe, barista, beans, events, event-featured, contact (.jpg).

## Scaling
More than one instance of each service is safe: order numbers, stock, queues and live updates go through the database.
Rate limits and the 5-second menu cache are kept per instance, so limits grow with the number of instances.
Set `PG_POOL_MAX` so that all instances together stay under your Supabase pooler limit. Hosts balance load automatically.
