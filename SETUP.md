# Server setup (Phase 2)
Needs Node 22.9 or newer (22.x). See DEPLOY.md for going live.

1. Create a Supabase project. In Authentication settings, turn off new-user sign-ups.
2. `npm install`, copy `.env.example` to `.env`, fill it in. Use the Session pooler connection string and download the database CA certificate.
3. `npm run migrate` then `npm run seed`.
4. In Supabase: Authentication > Users > Add user. Copy its UUID, then `npm run create-admin -- <uuid> <email> "<name>"`.
5. `npm start`, open http://localhost:3000/health

Tests (use an empty throwaway database, never the real one):
`TEST_DATABASE_URL=postgresql://... npm test`

Secrets: never commit `.env`. To rotate, change the database password or keys in Supabase, update `.env`, restart.
Changing TOKEN_SECRET only affects retries of earlier checkouts; existing tracking links keep working.

## Phase 3: customer ordering
Run `npm run migrate`, then `npm run add-qr -- "Counter" https://your-site` and put the printed URL into any QR generator.
Opening-hours blocking is off. To turn it on (Supabase SQL editor): `update shops set enforce_hours=true;`
The hours are in the `shops` table. To test on a phone before deploying, use the computer's network address (same Wi-Fi) instead of localhost.

## Phase 4: staff screen
Open `/manage.html` and sign in with a staff account. Roles: staff handle orders; managers and admins can also cancel and change stock.
Add accounts as in step 4: `npm run create-admin -- <uuid> <email> "<name>" staff`.
Turn sound on after each page load (browsers require a click). The old PIN and `script.js` are no longer used.

## Phase 5: notifications
Run `npm run migrate`. Then `npx web-push generate-vapid-keys`, put both keys and a contact `mailto:` in `.env`, restart.
Browser notifications need HTTPS (localhost also works); over a plain network address only the on-page alert works.
iPhone and iPad offer them only to Home Screen web apps, which this site is not set up as: keep the tracking page open.
Delivery results are in the `notification_outbox` table. "sent" means the push service accepted it, not that it was seen.

## Phase 6: admin portal (/admin.html)
Sign in at `/manage.html` first. Add to `.env`: `SUPABASE_SECRET_KEY` (server only) and `PUBLIC_URL`.
In Supabase Storage, create a **public** bucket named `menu` for product photos.
Shop settings and staff accounts are admin-only. Archive products and categories instead of deleting them.

## Redesign
Run `npm run migrate`. QR ordering: `/order.html`. Counter: `/pos.html` (sign in first). Board: `/manage.html`. Dashboard: `/admin.html`.
Second screen: allow pop-ups, drag the customer window to the second monitor and press F11. It works only for a monitor on the same computer and browser.
GCash and card are recorded only; take those payments on your own terminal.

## Paying and changing site orders
Run `npm run migrate`. On `/pos.html`, pick a site order, change it if asked, then confirm payment.
An order must be paid before "Start preparing", and cannot be edited after payment.
To change a drink's size or add-ons, remove the line and add it again. An edited order uses current menu prices.

## Printing
1. `npm run migrate`. Put a long random `PRINT_AGENT_KEY` in the server's `.env` (or host settings).
2. On the counter computer (Node 22+): copy the `print-agent` folder, copy `.env.example` to `.env`, fill it in, run `node --env-file=.env agent.js`. Keep it running.
3. Network printers: give each a fixed IP in the router. Find them with `node agent.js scan 192.168.1` (use your network's first three numbers).
   USB printers: install and share the printer in Windows, then use `\\localhost\SHARENAME` (Linux: `/dev/usb/lp0`).
4. Admin > Settings: enter each address, tick "Print automatically", Save, then Test print. For counter-only printing, leave the barista printer off.
Printers must support ESC/POS. The peso sign prints as "P".

## SMS alerts (optional, paid)
Create a Semaphore account, set `SEMAPHORE_API_KEY` (and an approved `SEMAPHORE_SENDER`), restart. Customers then see a "Text me" tick box.
