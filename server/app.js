const express = require('express');
const crypto = require('crypto');
const path = require('path');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { pool } = require('./db');
const { createOrder, setStatus, ITEMS, sha, fail, editOrder, payOrder, tokenFor } = require('./orders');

const id = z.coerce.number().int().positive().max(2147483647);
const text = max => z.string().trim().min(1).max(max);
const Order = z.object({ memberToken: z.string().max(60).nullable().default(null), smsOptIn: z.boolean().default(false), qr: z.string().max(40).nullable().default(null), name: text(40).nullable().default(null), mobile: z.string().regex(/^(\+63|0)9\d{9}$/).nullable().default(null),
  orderType: z.enum(['pickup', 'dine_in']), note: z.string().trim().max(200).default(''),
  items: z.array(z.object({ productId: id, quantity: z.number().int().min(1).max(20), options: z.array(id).max(10).default([]), note: z.string().trim().max(100).default('') }).strict()).min(1).max(20) }).strict();
const money = z.number().min(0).max(100000).multipleOf(0.01);
const count = z.number().int().min(0).max(100000);
// Tables managers may edit. Only the listed columns can be written.
const EDIT = {
  products: z.object({ category_id: id, name: text(60), description: z.string().max(300), price: money, stock: count, available: z.boolean(), archived: z.boolean() }),
  categories: z.object({ name: text(40), position: count, archived: z.boolean() }),
  modifier_groups: z.object({ name: text(40), min_select: count, max_select: count }),
  modifier_options: z.object({ group_id: id, name: text(40), price: money, available: z.boolean() }),
};
// A referenced row must belong to the signed-in user's shop.
const SCOPE = { categories: 'shop_id=$S', modifier_groups: 'shop_id=$S',
  products: 'category_id in(select id from categories where shop_id=$S)', modifier_options: 'group_id in(select id from modifier_groups where shop_id=$S)' };
const owns = async (table, rowId, shop) => {
  if (!(await pool.query(`select 1 from ${table} where id=$1 and ${SCOPE[table].replace('$S', '$2')}`, [rowId, shop])).rowCount) throw fail(404, 'Not found');
};

// Server-side password check against Supabase Auth.
async function supabaseLogin(email, password) {
  const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: 'POST',
    headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  if (r.status >= 500) throw fail(503, 'Sign-in service is unavailable');
  return r.ok ? (await r.json()).user.id : null;
}

// Secret-key calls (server only). New-style keys go in the apikey header alone.
const supabase = (url, o = {}) => {
  if (!process.env.SUPABASE_SECRET_KEY) throw fail(503, 'SUPABASE_SECRET_KEY is not set on the server');
  return fetch(process.env.SUPABASE_URL + url, { ...o, headers: { ...o.headers, apikey: process.env.SUPABASE_SECRET_KEY }, signal: AbortSignal.timeout(15000) });
};

// Only signed-in staff may add an open-price item or a discount.
const StaffItems = z.array(z.union([Order.shape.items.element,
  z.object({ custom: z.object({ name: text(40), price: money }).strict(), quantity: z.number().int().min(1).max(20), note: z.string().max(100).default('') }).strict()])).min(1).max(30);
const Discount = z.string().max(40).nullable().default(null);
const Method = z.enum(['cash', 'gcash', 'card', 'qrpay']);
const till = async shop => (await pool.query('select payment_methods methods,discounts from shops where id=$1', [shop])).rows[0];
const accepted = async (shop, method) => { if (!(await till(shop)).methods.includes(method)) throw fail(400, 'That payment method is switched off'); return method; };

module.exports = function createApp({ login = supabaseLogin, supa = supabase, mode = process.env.APP_MODE || 'all' } = {}) {
  const app = express();
  // Live staff updates. Held in memory, so run one server instance; screens also poll as a fallback.
  const screens = new Set();
  const changed = shop => pool.query("select pg_notify('orders',$1)", [String(shop)]).catch(e => console.error('notify', e.message));
  // Postgres carries the news between the website and the staff app. Connected only while a staff screen is open.
  let listener;
  const listen = () => listener ||= (async () => {
    const c = new (require('pg').Client)(pool.options);
    c.on('notification', n => screens.forEach(s => String(s.shop) === n.payload && s.res.write('data: changed\n\n')));
    c.on('error', () => { listener = null; });
    await c.connect(); await c.query('listen orders'); return c;
  })().catch(e => { listener = null; console.error('listen', e.message); });
  const unlisten = () => { if (!screens.size && listener) { listener.then(c => c?.end()); listener = null; } };
  app.set('trust proxy', Number(process.env.TRUST_PROXY || 0));
  app.disable('x-powered-by');
  // Plain-HTTP visitors are sent to HTTPS in production (the host's proxy says which was used).
  app.use((req, res, next) => process.env.NODE_ENV === 'production' && req.get('x-forwarded-proto') === 'http' ? res.redirect(308, `https://${req.get('host')}${req.originalUrl}`) : next());
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" });
    if (process.env.NODE_ENV === 'production') res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.use(express.json({ limit: '20kb' }));
  // The public website never exposes staff routes, and the staff app takes no public orders.
  const STAFF_API = /^\/api\/(staff|admin|print)(\/|$)/i, PUBLIC_API = /^\/api\/(track|messages|subscribe|loyalty|site)(\/|$)|^\/api\/shops\/[^/]+\/(orders|calls)/i;
  app.use((req, res, next) => next((mode === 'web' && STAFF_API.test(req.path)) || (mode === 'staff' && PUBLIC_API.test(req.path)) ? fail(404, 'Not found') : undefined));
  const limit = (max, minutes, more) => rateLimit({ windowMs: minutes * 60000, limit: max, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please wait a moment.' }, ...more });
  // A generous ceiling per address: a whole café shares one, and staff screens poll.
  app.use('/api', limit(3000, 1, { skip: req => req.path.startsWith('/print') }));
  // The menu and website data are read far more than they change: kept for 5 seconds, dropped on any write.
  const cache = new Map();
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET') { cache.clear(); res.on('finish', () => cache.clear()); return next(); }
    if (!/^\/(site|shops\/\d+\/menu)$/.test(req.path)) return next();
    const hit = cache.get(req.path);
    if (hit && hit.until > Date.now()) return res.set({ 'Cache-Control': 'no-store', 'X-Cache': 'hit' }).type('json').send(hit.body);
    const send = res.json.bind(res);
    res.json = body => { if (res.statusCode === 200 && cache.size < 50) cache.set(req.path, { body: JSON.stringify(body), until: Date.now() + 5000 }); return send(body); };
    next();
  });
  // CSRF defence in addition to the SameSite cookie.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method) && !req.is(['application/json', 'image/jpeg', 'image/png', 'image/webp'])) return next(fail(415, 'Send JSON'));
    next();
  });
  const auth = (...roles) => async (req, res, next) => {
    const sid = /(?:^|; )sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
    req.user = sid && (await pool.query(`select u.id,u.shop_id,u.name,u.role from staff_sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.expires_at>now() and u.active`, [sha(sid)])).rows[0];
    if (!req.user) return next(fail(401, 'Please sign in'));
    next(roles.length && !roles.includes(req.user.role) ? fail(403, 'Not allowed') : undefined);
  };

  app.get('/health', async (req, res) => { await pool.query('select 1'); res.json({ ok: true }); });

  app.get('/api/shops/:shop/menu', async (req, res) => {
    const shop = id.parse(req.params.shop);
    const info = (await pool.query(`select name,currency,order_types "orderTypes",pickup_note "pickupNote",prep_minutes "prepMinutes",vat_rate "vatRate",address,promo_title "promoTitle",promo_text "promoText",payment_methods "paymentMethods",slides,(loyalty->>'needed')::int needed from shops where id=$1`, [shop])).rows[0];
    if (!info) throw fail(404, 'Shop not found');
    const { rows } = await pool.query(`select p.id,c.name category,p.name,p.description,p.price,p.image_path,(p.available and p.stock>0) available,
      (select coalesce(json_agg(json_build_object('id',g.id,'name',g.name,'min',g.min_select,'max',g.max_select,'options',
        (select coalesce(json_agg(json_build_object('id',o.id,'name',o.name,'price',o.price) order by o.id),'[]') from modifier_options o where o.group_id=g.id and o.available)) order by g.id),'[]')
        from product_modifier_groups pg join modifier_groups g on g.id=pg.group_id where pg.product_id=p.id) "modifierGroups"
      from products p join categories c on c.id=p.category_id where c.shop_id=$1 and not p.archived and not c.archived order by c.position,p.id`, [shop]);
    res.json({ shop: { ...info, smsEnabled: !!process.env.SEMAPHORE_API_KEY }, products: rows });
  });

  app.get('/api/shops/:shop/qr/:code', async (req, res) => {
    const r = (await pool.query('select label from shop_qr_codes where shop_id=$1 and code=$2 and active', [id.parse(req.params.shop), req.params.code])).rows[0];
    if (!r) throw fail(404, 'Unknown code');
    res.json(r);
  });

  // "Call staff" works only with a real table code.
  app.post('/api/shops/:shop/calls', limit(30, 10), async (req, res) => {
    const shop = id.parse(req.params.shop), qr = z.string().max(40).parse(req.body.qr);
    const point = (await pool.query('select label from shop_qr_codes where shop_id=$1 and code=$2 and active', [shop, qr])).rows[0];
    if (!point) throw fail(404, 'Scan the QR code on your table first');
    await pool.query('insert into staff_calls(shop_id,label) values($1,$2) on conflict do nothing', [shop, point.label]);
    changed(shop);
    res.status(201).json({ ok: true });
  });
  app.get('/api/staff/calls', auth(), async (req, res) => res.json((await pool.query("select id,label from staff_calls where shop_id=$1 and not done and created_at>now()-interval '2 hours' order by id", [req.user.shop_id])).rows));
  app.post('/api/staff/calls/:id/done', auth(), async (req, res) => {
    await pool.query('update staff_calls set done=true where id=$1 and shop_id=$2', [id.parse(req.params.id), req.user.shop_id]);
    changed(req.user.shop_id);
    res.json({ ok: true });
  });

  app.post('/api/shops/:shop/orders', limit(150, 10), async (req, res) => {
    const key = z.string().uuid().parse(req.get('Idempotency-Key'));
    const shopId = id.parse(req.params.shop);
    const out = await createOrder(shopId, key, Order.parse(req.body));
    if (!out.duplicate) changed(shopId);
    res.status(out.duplicate ? 200 : 201).json(out);
  });

  // The token travels in a header so it does not end up in server access logs.
  app.get('/api/track', limit(3000, 1), limit(30, 1, { keyGenerator: req => sha(req.get('X-Tracking-Token') || '') }), async (req, res) => {
    const o = (await pool.query(`select queue_number "queueNumber",(select name from shops s where s.id=o.shop_id) "shopName",point_label "point",(select pickup_note from shops s where s.id=o.shop_id) "pickupNote",status,order_type "orderType",total,created_at "createdAt",
      paid_at is not null paid, (select json_object_agg(status,at) from (select status,min(created_at) at from order_status_history h where h.order_id=o.id group by status) t) times, exists(select 1 from feedback f where f.order_id=o.id) rated, (select reason from order_status_history h where h.order_id=o.id and h.status in('rejected','cancelled') limit 1) reason, ${ITEMS}
      from orders o where token_hash=$1`, [sha(req.get('X-Tracking-Token') || '')])).rows[0];
    if (!o) throw fail(404, 'Order not found');
    res.json(o);
  });

  app.get('/api/push-key', (req, res) => res.json({ key: require('./notify').configured() ? process.env.VAPID_PUBLIC_KEY : null }));
  // The server will POST to this address, so only real browser push services are accepted.
  const PUSH_HOST = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.push\.apple\.com|[\w-]+\.notify\.windows\.com)$/;
  app.post('/api/track/push', limit(20, 10), async (req, res) => {
    const s = z.object({ endpoint: z.string().url().max(1000).refine(u => { const x = new URL(u); return x.protocol === 'https:' && !x.port && PUSH_HOST.test(x.hostname); }),
      keys: z.object({ p256dh: text(200), auth: text(100) }) }).parse(req.body);
    const o = (await pool.query('select id from orders where token_hash=$1', [sha(req.get('X-Tracking-Token') || '')])).rows[0];
    if (!o) throw fail(404, 'Order not found');
    if ((await pool.query('select count(*)::int n from push_subscriptions where order_id=$1 and endpoint<>$2', [o.id, s.endpoint])).rows[0].n >= 3) throw fail(409, 'Too many devices for this order');
    await pool.query('insert into push_subscriptions values($1,$2,$3,$4) on conflict(order_id,endpoint) do update set p256dh=$3,auth=$4', [o.id, s.endpoint, s.keys.p256dh, s.keys.auth]);
    res.status(201).json({ ok: true });
  });

  app.post('/api/track/feedback', limit(100, 10), async (req, res) => {
    const stars = z.number().int().min(1).max(5);
    const f = z.object({ rating: stars, shopRating: stars.nullable().default(null), comment: z.string().trim().max(400).default(''), publicOk: z.boolean().default(false) }).strict().parse(req.body);
    const o = (await pool.query("select id from orders where token_hash=$1 and status='completed'", [sha(req.get('X-Tracking-Token') || '')])).rows[0];
    if (!o) throw fail(409, 'You can rate an order after it is completed');
    await pool.query('insert into feedback(order_id,rating,shop_rating,comment,public_ok) values($1,$2,$3,$4,$5) on conflict do nothing', [o.id, f.rating, f.shopRating, f.comment, f.publicOk]);
    res.status(201).json({ ok: true, reviewUrl: (await pool.query('select review_url from shops where id=1')).rows[0].review_url });
  });

  app.post('/api/staff/pos', auth(), async (req, res) => {
    const { payment, discount, items, member, redeem, hold, ticketId, ...rest } = req.body;
    const card = { member: z.string().max(20).nullable().default(null).parse(member), redeem: redeem === true, hold: hold === true, ticketId: z.string().uuid().nullable().default(null).parse(ticketId) };
    if (card.hold && !String(rest.name || '').trim()) throw fail(400, 'Enter a name for the ticket');
    const order = { ...Order.omit({ items: true }).parse(rest), items: StaffItems.parse(items) };
    const out = await createOrder(req.user.shop_id, z.string().uuid().parse(req.get('Idempotency-Key')), order,
      { userId: req.user.id, payment: card.hold ? null : await accepted(req.user.shop_id, Method.parse(payment)), discount: Discount.parse(discount), ...card });
    if (!out.duplicate) changed(req.user.shop_id);
    const site = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    res.status(201).json({ ...out, qrSvg: await require('qrcode').toString(`${site}/track.html#${out.token}`, { type: 'svg', margin: 2 }) });
  });

  const orderId = req => z.string().uuid().parse(req.params.id);
  app.post('/api/staff/orders/:id/edit', auth(), async (req, res) => {
    const b = z.object({ revision: z.number().int(), items: StaffItems }).strict().parse(req.body);
    const out = await editOrder(req.user, orderId(req), b.revision, b.items);
    changed(req.user.shop_id);
    res.json(out);
  });
  app.post('/api/staff/orders/:id/pay', auth(), async (req, res) => {
    const b = z.object({ revision: z.number().int(), payment: Method, discount: Discount, member: z.string().max(20).nullable().default(null), redeem: z.boolean().default(false), cash: z.number().min(0).max(1000000).default(0) }).strict().parse(req.body);
    await accepted(req.user.shop_id, b.payment);
    const out = await payOrder(req.user, orderId(req), b.revision, b.payment, b.cash, b.discount, b.member, b.redeem);
    changed(req.user.shop_id);
    const site = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    res.json({ ...out, qrSvg: await require('qrcode').toString(`${site}/track.html#${out.token}`, { type: 'svg', margin: 2 }) });
  });

  // The print helper signs in with its own key, not a staff session.
  const agent = (req, res, next) => {
    const want = process.env.PRINT_AGENT_KEY, got = req.get('authorization') || '';
    next(want && want.length >= 16 && crypto.timingSafeEqual(Buffer.from(sha(got)), Buffer.from(sha('Bearer ' + want))) ? undefined : fail(401, 'Bad print key'));
  };
  app.get('/api/print/jobs', agent, async (req, res) => res.json(await require('./print').claim(process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`)));
  app.post('/api/print/jobs/:id', agent, async (req, res) => {
    const error = z.string().max(200).nullable().parse(req.body.error);
    await pool.query(`update print_jobs set attempts=attempts+1,error=$2,status=case when $2::text is null then 'sent' when attempts>=4 then 'failed' else 'pending' end where id=$1`, [id.parse(req.params.id), error]);
    res.json({ ok: true });
  });
  app.post('/api/staff/orders/:id/print', auth(), async (req, res) => {
    const kind = z.enum(['receipt', 'kitchen']).parse(req.body.kind), oid = z.string().uuid().parse(req.params.id);
    if (!(await pool.query('select 1 from orders where id=$1 and shop_id=$2', [oid, req.user.shop_id])).rowCount) throw fail(404, 'Order not found');
    if (!(await require('./print').queuePrint(pool, req.user.shop_id, oid, [kind])).rowCount) throw fail(409, 'That printer is switched off in Settings');
    res.json({ ok: true });
  });
  // Tracking QR for the customer screen while a site order is being paid.
  app.get('/api/staff/orders/:id/qr', auth(), async (req, res) => {
    const oid = z.string().uuid().parse(req.params.id);
    if (!(await pool.query('select 1 from orders where id=$1 and shop_id=$2', [oid, req.user.shop_id])).rowCount) throw fail(404, 'Order not found');
    const site = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    res.json({ qrSvg: await require('qrcode').toString(`${site}/track.html#${tokenFor(oid)}`, { type: 'svg', margin: 1 }) });
  });

  app.get('/api/staff/till', auth(), async (req, res) => res.json(await till(req.user.shop_id)));

  app.get('/api/staff/print-status', auth(), async (req, res) => res.json((await pool.query(`select count(*)::int stuck,max(error) error from print_jobs where shop_id=$1
    and created_at>now()-interval '10 minutes' and (status='failed' or (status='pending' and created_at<now()-interval '20 seconds'))`, [req.user.shop_id])).rows[0]));

  require('./loyalty').routes(app, auth, limit, supa);
  app.post('/api/subscribe', limit(5, 10), async (req, res) => {
    const { email } = z.object({ email: z.string().email().max(120) }).strict().parse(req.body);
    await pool.query('insert into subscribers(email) values(lower($1)) on conflict do nothing', [email]);
    res.status(201).json({ ok: true });
  });

  app.post('/api/messages', limit(5, 10), async (req, res) => {
    const m = z.object({ name: text(40), email: z.string().email().max(120), body: text(400) }).strict().parse(req.body);
    await pool.query('insert into messages(shop_id,name,email,body) values(1,$1,$2,$3)', [m.name, m.email, m.body]);
    res.status(201).json({ ok: true });
  });

  app.post('/api/staff/login', limit(10, 15, { skipSuccessfulRequests: true }), async (req, res) => {
    const b = z.object({ email: z.string().email(), password: z.string().min(1).max(200) }).parse(req.body);
    const uid = await login(b.email, b.password);
    const u = uid && (await pool.query('select id,name,role from users where id=$1 and active', [uid])).rows[0];
    if (!u) throw fail(401, 'Wrong email or password');
    const sid = crypto.randomBytes(32).toString('base64url');
    await pool.query('delete from staff_sessions where expires_at<now()');
    await pool.query("insert into staff_sessions values($1,$2,now()+interval '10 hours')", [sha(sid), u.id]);
    const opts = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' };
    res.cookie('sid', sid, { ...opts, maxAge: 36e6 });
    // Marks this device as a shop counter, which allows PIN sign-in on it.
    if (u.role !== 'staff') res.cookie('term', require('./pos').hmac('terminal:1'), { ...opts, maxAge: 180 * 864e5 });
    res.json({ name: u.name, role: u.role });
  });
  app.post('/api/staff/logout', auth(), async (req, res) => {
    await pool.query('delete from staff_sessions where token_hash=$1', [sha(/sid=([\w-]+)/.exec(req.headers.cookie)[1])]);
    res.clearCookie('sid').json({ ok: true });
  });
  app.get('/api/staff/me', auth(), (req, res) => res.json({ name: req.user.name, role: req.user.role }));
  app.get('/api/staff/orders', auth(), async (req, res) => {
    const { rows } = await pool.query(`select id,queue_number "queueNumber",customer_name "customerName",point_label "point",source,payment_method "payment",revision,tab,ticket_id "ticketId",paid_at is not null paid,order_type "orderType",note,total,status,created_at "createdAt", ${ITEMS}
      from orders o where shop_id=$1 and (status not in('completed','rejected','cancelled') or created_at>now()-interval '24 hours') order by created_at limit 300`, [req.user.shop_id]);
    res.json(rows);
  });
  app.patch('/api/staff/orders/:id/status', auth(), async (req, res) => {
    const b = z.object({ status: z.enum(['confirmed', 'preparing', 'ready', 'completed', 'rejected', 'cancelled']), reason: text(200).nullable().default(null) }).parse(req.body);
    const out = await setStatus(req.user, z.string().uuid().parse(req.params.id), b.status, b.reason);
    changed(req.user.shop_id);
    res.json(out);
  });
  app.get('/api/staff/messages', auth(), async (req, res) =>
    res.json((await pool.query('select * from messages where shop_id=$1 order by id desc limit 200', [req.user.shop_id])).rows));

  app.get('/api/staff/events', auth(), async (req, res) => {
    await listen();
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' }).flushHeaders();
    const screen = { shop: req.user.shop_id, res };
    screens.add(screen);
    // Closed every few minutes so the browser reconnects and the session is checked again.
    const ping = setInterval(() => res.write(': ping\n\n'), 25000), end = setTimeout(() => res.end(), 300000);
    res.on('close', () => { clearInterval(ping); clearTimeout(end); screens.delete(screen); unlisten(); });
  });

  const boss = auth('admin', 'manager');
  const save = async (req, res) => {
    const table = req.params.table, rowId = req.params.id && id.parse(req.params.id), shop = req.user.shop_id;
    if (!Object.hasOwn(EDIT, table)) throw fail(404, 'Not found');
    const data = (rowId ? EDIT[table].partial() : EDIT[table].partial({ description: true, stock: true, available: true, archived: true, position: true, min_select: true, max_select: true }))
      .strict().parse(req.body);
    if (rowId) await owns(table, rowId, shop);
    if (data.category_id) await owns('categories', data.category_id, shop);
    if (data.group_id) await owns('modifier_groups', data.group_id, shop);
    if (!rowId && ['categories', 'modifier_groups'].includes(table)) data.shop_id = shop;
    const cols = Object.keys(data), vals = Object.values(data);
    if (!cols.length) throw fail(400, 'Nothing to change');
    const sql = rowId ? `update ${table} set ${cols.map((c, i) => `${c}=$${i + 1}`)} where id=$${cols.length + 1} returning *`
      : `insert into ${table}(${cols}) values(${cols.map((_, i) => '$' + (i + 1))}) returning *`;
    res.status(rowId ? 200 : 201).json((await pool.query(sql, rowId ? [...vals, rowId] : vals)).rows[0]);
  };
  require('./pos').routes(app, auth, limit, changed);
  require('./admin')(app, auth, supa);
  app.post('/api/admin/:table', boss, save);
  app.patch('/api/admin/:table/:id', boss, save);
  app.put('/api/admin/products/:id/modifier-groups/:group', boss, async (req, res) => {
    const p = id.parse(req.params.id), g = id.parse(req.params.group);
    await owns('products', p, req.user.shop_id); await owns('modifier_groups', g, req.user.shop_id);
    await pool.query('insert into product_modifier_groups values($1,$2) on conflict do nothing', [p, g]);
    res.json({ ok: true });
  });

  // Serve only the website's own files, never the project folder.
  const root = path.join(__dirname, '..');
  const WEB = ['index.html', 'menu.html', 'story.html', 'locations.html', 'events.html', 'contact.html', 'loyalty.html', 'splash.js', 'order.html', 'order.js', 'order.css', 'track.html', 'site.css', 'site.js', 'content.js', 'sw.js', 'manifest.webmanifest'];
  const STAFF = ['manage.html', 'admin.html', 'pos.html', 'display.html', 'staff.js', 'admin.js', 'pos.js', 'register.js', 'poster.html', 'posapp.js', 'pos-login.html', 'admin-login.html', 'login.js', 'login.css', 'offline.js', 'manifest-pos.webmanifest', 'icons/pos-192.png', 'icons/pos-512.png'];
  const BOTH = ['style.css', 'app.css', 'theme.css', 'ui.css', 'toast.js', 'celebrate.js', 'shop.js'];
  if (mode === 'staff') app.get(['/', '/index.html'], (req, res) => res.redirect('/pos-login.html'));
  for (const f of [...BOTH, ...(mode !== 'staff' ? WEB : []), ...(mode !== 'web' ? STAFF : [])])
    app.get(f === 'index.html' ? ['/', '/index.html'] : '/' + f, (req, res) => res.sendFile(path.join(root, f)));
  // The photo folder may be spelled Images or images: hosted servers treat those as different.
  app.use('/images', express.static(path.join(root, 'Images'), { maxAge: '1d' }), express.static(path.join(root, 'images'), { maxAge: '1d' }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, req, res, next) => {
    const zod = err instanceof z.ZodError, database = /^23/.test(err.code);
    const status = zod ? 400 : err.status || (database ? 400 : 500);
    const ref = status >= 500 ? crypto.randomBytes(4).toString('hex') : undefined;
    if (ref) console.error(JSON.stringify({ at: new Date(), ref, method: req.method, path: req.path, error: err.message }));
    if (res.headersSent) return res.end();
    res.status(status).json({ ref, error: zod ? 'Please check the details you entered' : status >= 500 ? `Service unavailable, please try again (ref ${ref})`
      : status === 413 ? 'That file or request is too large' : err.type === 'entity.parse.failed' ? 'Invalid request' : database ? 'Invalid data' : err.message });
  });
  return app;
};
