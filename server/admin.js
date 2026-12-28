const express = require('express');
const QR = require('qrcode');
const { randomBytes, randomUUID } = require('crypto');
const { z } = require('zod');
const { pool } = require('./db');
const { fail } = require('./orders');

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:00)?$/);
const Shop = z.object({ name: z.string().trim().min(1).max(60), queue_prefix: z.string().regex(/^[A-Z]{0,3}$/), pickup_note: z.string().max(200),
  prep_minutes: z.number().int().min(1).max(240).nullable(), enforce_hours: z.boolean(), order_types: z.array(z.enum(['pickup', 'dine_in'])).min(1),
  weekday_open: time, weekday_close: time, weekend_open: time, weekend_close: time,
  pos: z.object({ secondScreen: z.boolean(), celebrations: z.boolean(), autoStatement: z.boolean(), tickets: z.boolean() }).strict(),
  address: z.string().max(120), promo_title: z.string().max(60), promo_text: z.string().max(120),
  payment_methods: z.array(z.enum(['cash', 'gcash', 'card', 'qrpay'])).min(1),
  discounts: z.array(z.object({ id: z.string().min(1).max(40), name: z.string().trim().min(1).max(40), type: z.enum(['percent', 'amount']), value: z.number().positive().max(100000) })
    .strict().refine(d => d.type === 'amount' || d.value <= 100)).max(10), phone: z.string().max(40), vat_rate: z.number().min(0).max(30),
  print_config: z.object({ receipt: z.lazy(() => Printer), kitchen: z.lazy(() => Printer) }).strict() }).partial().strict();
const Printer = z.object({ enabled: z.boolean(), type: z.enum(['network', 'usb']), address: z.string().trim().max(120), width: z.union([z.literal(32), z.literal(48)]) }).strict()
  .refine(p => !p.enabled || (p.type === 'network' ? /^[\w.-]+(:\d{1,5})?$/.test(p.address) : /^(\\\\localhost\\[\w .-]+|\\\\\.\\COM\d+|\/dev\/(usb\/)?lp\d+)$/.test(p.address)));
const role = z.enum(['admin', 'manager', 'staff']);

module.exports = (app, auth, supa) => {
  const boss = auth('admin', 'manager'), admin = auth('admin');
  const q = async (sql, v) => (await pool.query(sql, v)).rows;
  const set = (data, from = 1) => Object.keys(data).map((k, i) => `${k}=$${i + from}`).join();

  app.get('/api/admin/data', boss, async (req, res) => {
    const s = [req.user.shop_id];
    res.json({
      site: process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`, me: { name: req.user.name, role: req.user.role },
      shop: (await q('select * from shops where id=$1', s))[0],
      categories: await q('select * from categories where shop_id=$1 order by position,id', s),
      products: await q(`select p.*,array(select group_id from product_modifier_groups m where m.product_id=p.id) groups
        from products p join categories c on c.id=p.category_id where c.shop_id=$1 order by c.position,p.id`, s),
      groups: await q('select * from modifier_groups where shop_id=$1 order by id', s),
      options: await q('select o.* from modifier_options o join modifier_groups g on g.id=o.group_id where g.shop_id=$1 order by g.id,o.id', s),
      qr: await q('select code,label,active from shop_qr_codes where shop_id=$1 order by label', s),
      users: req.user.role === 'admin' ? await q('select id,name,email,role,active from users where shop_id=$1 order by name', s) : [],
    });
  });

  app.patch('/api/admin/shop', admin, async (req, res) => {
    const d = Shop.parse(req.body);
    if (!Object.keys(d).length) throw fail(400, 'Nothing to change');
    // pg would send a JS array as a Postgres array, so the jsonb column gets text.
    if (d.discounts) d.discounts = JSON.stringify(d.discounts);
    await pool.query(`update shops set ${set(d, 2)} where id=$1`, [req.user.shop_id, ...Object.values(d)]);
    res.json({ ok: true });
  });

  app.post('/api/admin/users', admin, async (req, res) => {
    const u = z.object({ name: z.string().trim().min(1).max(60), email: z.string().email(), password: z.string().min(10).max(72), role }).strict().parse(req.body);
    const r = await supa('/auth/v1/admin/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: u.email, password: u.password, email_confirm: true }) });
    if (!r.ok) throw fail(r.status === 422 ? 409 : 502, r.status === 422 ? 'Supabase refused it: the email may already exist or the password is too weak' : 'Could not create the sign-in account');
    const uid = (await r.json()).id;
    try { await pool.query('insert into users(id,shop_id,name,email,role) values($1,$2,$3,$4,$5)', [uid, req.user.shop_id, u.name, u.email, u.role]); }
    catch (e) { await supa('/auth/v1/admin/users/' + uid, { method: 'DELETE' }); throw e; }
    res.status(201).json({ ok: true });
  });

  app.patch('/api/admin/users/:id', admin, async (req, res) => {
    const uid = z.string().uuid().parse(req.params.id);
    const d = z.object({ name: z.string().trim().min(1).max(60), role, active: z.boolean() }).partial().strict().parse(req.body);
    if (uid === req.user.id && (d.active === false || (d.role && d.role !== 'admin'))) throw fail(400, 'You cannot remove your own admin access');
    if (!Object.keys(d).length) throw fail(400, 'Nothing to change');
    const r = await pool.query(`update users set ${set(d, 3)} where id=$1 and shop_id=$2`, [uid, req.user.shop_id, ...Object.values(d)]);
    if (!r.rowCount) throw fail(404, 'Not found');
    res.json({ ok: true });
  });

  app.delete('/api/admin/products/:id/modifier-groups/:group', boss, async (req, res) => {
    await pool.query(`delete from product_modifier_groups where product_id=$1 and group_id=$2 and group_id in(select id from modifier_groups where shop_id=$3)`,
      [z.coerce.number().int().parse(req.params.id), z.coerce.number().int().parse(req.params.group), req.user.shop_id]);
    res.json({ ok: true });
  });

  app.post('/api/admin/products/:id/image', boss, express.raw({ type: 'image/*', limit: '2mb' }), async (req, res) => {
    const pid = z.coerce.number().int().positive().parse(req.params.id), b = req.body;
    // Check the file's own first bytes, not the name or declared type.
    const type = !Buffer.isBuffer(b) ? null : b.subarray(0, 3).toString('hex') === 'ffd8ff' ? ['jpg', 'image/jpeg']
      : b.subarray(0, 4).toString('hex') === '89504e47' ? ['png', 'image/png'] : b.toString('ascii', 8, 12) === 'WEBP' ? ['webp', 'image/webp'] : null;
    if (!type) throw fail(400, 'Use a JPG, PNG or WEBP picture up to 2 MB');
    if (!(await q('select 1 from products p join categories c on c.id=p.category_id where p.id=$1 and c.shop_id=$2', [pid, req.user.shop_id])).length) throw fail(404, 'Not found');
    const name = `${randomUUID()}.${type[0]}`;
    if (!(await supa('/storage/v1/object/menu/' + name, { method: 'POST', headers: { 'content-type': type[1] }, body: b })).ok) throw fail(502, 'Picture upload failed');
    await pool.query('update products set image_path=$2 where id=$1', [pid, `${process.env.SUPABASE_URL}/storage/v1/object/public/menu/${name}`]);
    res.json({ ok: true });
  });

  app.post('/api/admin/qr', boss, async (req, res) => {
    const { label } = z.object({ label: z.string().trim().min(1).max(40) }).parse(req.body);
    await pool.query('insert into shop_qr_codes values($1,$2,$3)', [randomBytes(9).toString('base64url'), req.user.shop_id, label]);
    res.status(201).json({ ok: true });
  });
  app.patch('/api/admin/qr/:id', boss, async (req, res) => {
    await pool.query('update shop_qr_codes set active=$3 where code=$1 and shop_id=$2', [req.params.id, req.user.shop_id, z.boolean().parse(req.body.active)]);
    res.json({ ok: true });
  });
  app.get('/api/admin/qr/:code/image', boss, async (req, res) => {
    const [row] = await q('select code from shop_qr_codes where code=$1 and shop_id=$2', [req.params.code, req.user.shop_id]);
    if (!row) throw fail(404, 'Not found');
    const site = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    if (req.query.format === 'png') return res.type('png').attachment('qr.png').send(await QR.toBuffer(`${site}/order.html?qr=${row.code}`, { width: 900, margin: 4 }));
    res.type('svg').send(await QR.toString(`${site}/order.html?qr=${row.code}`, { type: 'svg', width: 600, margin: 2, errorCorrectionLevel: 'H' }));
  });

  app.get('/api/admin/overview', boss, async (req, res) => {
    const s = [req.user.shop_id];
    const today = "o.shop_id=$1 and o.business_date=(now() at time zone (select timezone from shops where id=$1))::date";
    res.json({
      stats: (await q(`select count(*)::int orders,coalesce(sum(total) filter(where status='completed' and paid_at is not null),0) sales,
        count(*) filter(where status not in('completed','rejected','cancelled'))::int active,count(*) filter(where status='completed')::int done from orders o where ${today}`, s))[0],
      rating: (await q('select round(avg(rating),1) food,round(avg(shop_rating),1) shop,count(*)::int n from feedback f join orders o on o.id=f.order_id where o.shop_id=$1', s))[0],
      hours: await q(`select extract(hour from o.created_at at time zone (select timezone from shops where id=$1))::int h,count(*)::int n,coalesce(sum(total) filter(where status='completed' and paid_at is not null),0) sales from orders o where ${today} group by 1 order by 1`, s),
      compare: (await q(`with t as (select (now() at time zone timezone)::date d from shops where id=$1)
        select count(*) filter(where business_date=d-1)::int yesterday,coalesce(sum(total) filter(where business_date=d-7 and status='completed'),0) lastweek,
        count(*) filter(where business_date=d and status='awaiting_confirmation')::int waiting,count(*) filter(where business_date=d and status='preparing')::int preparing
        from orders,t where shop_id=$1`, s))[0],
      top: await q(`select i.name,sum(i.line_total) sales,sum(i.quantity)::int n from order_items i join orders o on o.id=i.order_id where o.shop_id=$1 and o.status='completed' and o.paid_at is not null group by 1 order by 2 desc limit 5`, s),
      recent: await q(`select queue_number,status,source,customer_name,order_type,point_label,total,(select string_agg(quantity||'x '||name,', ') from order_items i where i.order_id=o.id) items from orders o where shop_id=$1 order by created_at desc limit 8`, s),
      reviews: await q('select o.queue_number,f.rating,f.shop_rating,f.comment from feedback f join orders o on o.id=f.order_id where o.shop_id=$1 order by f.created_at desc limit 20', s),
    });
  });

  app.get('/api/admin/orders', boss, async (req, res) => {
    const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
    res.json(await q(`select queue_number,status,customer_name,order_type,point_label,total,business_date::text date,(select string_agg(quantity||'x '||name,', ') from order_items i where i.order_id=o.id) items
      from orders o where shop_id=$1 and business_date between $2 and $3 order by created_at desc limit 500`, [req.user.shop_id, day.parse(req.query.from), day.parse(req.query.to)]));
  });

  app.post('/api/admin/print-test', boss, async (req, res) => {
    const kind = z.enum(['receipt', 'kitchen']).parse(req.body.kind);
    if (!(await require('./print').queuePrint(pool, req.user.shop_id, null, [kind])).rowCount) throw fail(409, 'Switch that printer on and save first');
    res.json({ ok: true });
  });

  app.get('/api/admin/reports', boss, async (req, res) => {
    const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
    const v = [req.user.shop_id, day.parse(req.query.from), day.parse(req.query.to)];
    const range = 'o.shop_id=$1 and o.business_date between $2 and $3';
    res.json({
      days: await q(`select business_date::text date,count(*) filter(where status='completed')::int completed,
        count(*) filter(where status in('rejected','cancelled'))::int stopped,coalesce(sum(total) filter(where status='completed' and paid_at is not null),0) sales
        from orders o where ${range} group by 1 order by 1`, v),
      items: await q(`select i.name,sum(i.quantity)::int quantity,sum(i.line_total) sales from order_items i join orders o on o.id=i.order_id
        where ${range} and o.status='completed' and o.paid_at is not null group by 1 order by 2 desc limit 100`, v),
    });
  });
};
