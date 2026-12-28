const crypto = require('crypto');
const { z } = require('zod');
const { pool, tx } = require('./db');
const { fail, sha, ITEMS } = require('./orders');
const money = z.number().min(0).max(1000000).multipleOf(0.01);
const uuid = z.string().uuid();
const hmac = s => crypto.createHmac('sha256', process.env.TOKEN_SECRET).update(s).digest('base64url');
const LIVE = "o.status not in('rejected','cancelled')";

function routes(app, auth, limit, changed) {
  const boss = auth('admin', 'manager');
  const q = async (sql, v, c = pool) => (await c.query(sql, v)).rows;
  const ticket = async (c, id, shop, lock) => {
    const [t] = await q(`select * from tickets where id=$1 and shop_id=$2${lock ? ' for update' : ''}`, [uuid.parse(id), shop], c);
    if (!t) throw fail(404, 'Ticket not found');
    return t;
  };

  // Pay-later tickets: every visit to the counter adds an order; one payment settles them all.
  app.get('/api/staff/tickets', auth(), async (req, res) => res.json(await q(`select t.id,t.number,t.name,t.point,t.created_at "createdAt",count(o.id)::int orders,coalesce(sum(o.total),0) total
    from tickets t left join orders o on o.ticket_id=t.id and ${LIVE} where t.shop_id=$1 and t.status='open' group by t.id order by t.created_at`, [req.user.shop_id])));
  app.get('/api/staff/tickets/:id', auth(), async (req, res) => {
    const t = await ticket(pool, req.params.id, req.user.shop_id);
    const orders = await q(`select o.id,queue_number "queueNumber",total,status,created_at "createdAt",${ITEMS} from orders o where ticket_id=$1 order by created_at`, [t.id]);
    res.json({ ...t, orders, total: orders.filter(o => !['rejected', 'cancelled'].includes(o.status)).reduce((s, o) => s + Math.round(o.total * 100), 0) / 100 });
  });
  app.post('/api/staff/tickets/:id/pay', auth(), async (req, res) => {
    const b = z.object({ payment: z.enum(['cash', 'gcash', 'card', 'qrpay']), cash: money.default(0), expected: money }).strict().parse(req.body);
    const [s] = await q('select payment_methods from shops where id=$1', [req.user.shop_id]);
    if (!s.payment_methods.includes(b.payment)) throw fail(400, 'That payment method is switched off');
    const out = await tx(async c => {
      const t = await ticket(c, req.params.id, req.user.shop_id, true);
      if (t.status === 'paid') throw fail(409, 'This ticket is already paid');
      const list = await q(`select id,total,status from orders o where ticket_id=$1 and paid_at is null and ${LIVE} for update`, [t.id], c);
      const total = list.reduce((n, o) => n + Math.round(o.total * 100), 0);
      // The cashier confirms the amount on screen, so a newly added order is never charged unseen.
      if (total !== Math.round(b.expected * 100)) throw fail(409, 'The ticket changed. Check the new total.');
      if (b.payment === 'cash' && Math.round(b.cash * 100) < total) throw fail(400, 'Cash received is less than the total');
      for (const o of list) {
        await c.query('update orders set paid_at=now(),payment_method=$2,revision=revision+1 where id=$1', [o.id, b.payment]);
        if (o.status === 'completed') await require('./loyalty').earn(c, o.id);
      }
      await c.query("update tickets set status='paid',paid_at=now(),payment_method=$2 where id=$1", [t.id, b.payment]);
      await statement(c, req.user.shop_id, t.id, b.payment === 'cash');
      return { number: t.number, total: total / 100, change: b.payment === 'cash' ? (Math.round(b.cash * 100) - total) / 100 : null };
    });
    changed(req.user.shop_id);
    res.json(out);
  });
  const statement = (c, shop, id, drawer = false) => c.query(`insert into print_jobs(shop_id,ticket_id,kind,drawer) select id,$2,'receipt',$3 from shops where id=$1 and (print_config->'receipt'->>'enabled')::boolean`, [shop, id, drawer]);
  app.post('/api/staff/tickets/:id/print', auth(), async (req, res) => {
    const t = await ticket(pool, req.params.id, req.user.shop_id);
    if (!(await statement(pool, req.user.shop_id, t.id)).rowCount) throw fail(409, 'The receipt printer is switched off in Settings');
    res.json({ ok: true });
  });

  app.get('/api/staff/history', auth(), async (req, res) => {
    const days = z.coerce.number().int().min(1).max(31).default(1).parse(req.query.days);
    res.json(await q(`select o.id,queue_number "queueNumber",customer_name "customerName",order_type "orderType",point_label "point",o.total,o.status,o.payment_method "payment",o.paid_at is not null paid,
      t.number ticket,o.created_at "createdAt",(select string_agg(quantity||'x '||name,', ') from order_items i where i.order_id=o.id) items from orders o left join tickets t on t.id=o.ticket_id
      where o.shop_id=$1 and o.created_at>now()-($2*interval '1 day') order by o.created_at desc limit 1000`, [req.user.shop_id, days]));
  });
  app.get('/api/staff/customers', auth(), async (req, res) => {
    const [s] = await q('select loyalty from shops where id=$1', [req.user.shop_id]);
    const tiers = [...s.loyalty.tiers].sort((a, b) => a.at - b.at);
    const list = await q(`select m.code,m.name,m.mobile,m.stamps,m.points,(select count(*)::int from orders o where o.member_id=m.id and o.status='completed') visits,
      (select coalesce(sum(total),0) from orders o where o.member_id=m.id and o.paid_at is null and o.ticket_id is not null and ${LIVE}) balance
      from members m where m.shop_id=$1 and m.active order by m.name limit 2000`, [req.user.shop_id]);
    // Baristas see only the last four digits of a phone number.
    res.json({ needed: s.loyalty.needed, tiers, members: list.map(m => ({ ...m, mobile: req.user.role === 'staff' ? '•••• ' + m.mobile.slice(-4) : m.mobile, tier: (tiers.findLast(t => m.points >= t.at) || tiers[0]).name })) });
  });

  // Cash drawer: one open shift at a time.
  const shift = async (shop, c = pool) => (await q(`select s.*,u.name cashier,
    coalesce((select sum(total) from orders o where o.shop_id=s.shop_id and o.payment_method='cash' and o.paid_at>=s.opened_at and ${LIVE}),0) sales,
    coalesce((select sum(amount) from cash_moves m where m.shift_id=s.id),0) moves from shifts s join users u on u.id=s.opened_by where s.shop_id=$1 and s.closed_at is null`, [shop], c))[0];
  const expected = s => Math.round((Number(s.opening) + Number(s.sales) + Number(s.moves)) * 100) / 100;
  app.get('/api/staff/shift', auth(), async (req, res) => {
    const s = await shift(req.user.shop_id);
    if (!s) return res.json(null);
    const log = await q(`select at,what,amount,who from (select m.created_at at,m.note what,m.amount,u.name who from cash_moves m join users u on u.id=m.actor where m.shift_id=$1
      union all select o.paid_at,'Order '||o.queue_number||' cash sale',o.total,'' from orders o where o.shop_id=$2 and o.payment_method='cash' and o.paid_at>=$3 and ${LIVE}) x order by at desc limit 200`, [s.id, req.user.shop_id, s.opened_at]);
    res.json({ ...s, expected: expected(s), log });
  });
  app.post('/api/staff/shift', auth(), async (req, res) => {
    const { opening } = z.object({ opening: money }).parse(req.body);
    const r = await pool.query('insert into shifts(shop_id,opened_by,opening) values($1,$2,$3) on conflict do nothing', [req.user.shop_id, req.user.id, opening]);
    if (!r.rowCount) throw fail(409, 'A shift is already open');
    res.status(201).json({ ok: true });
  });
  // Holding the open shift's row stops money being added while another screen closes it.
  const openShift = async (c, shop) => {
    const [s] = await q('select id from shifts where shop_id=$1 and closed_at is null for update', [shop], c);
    if (!s) throw fail(409, 'Start a shift first');
    return s.id;
  };
  app.post('/api/staff/shift/move', auth(), async (req, res) => {
    const b = z.object({ amount: z.number().min(-1000000).max(1000000).multipleOf(0.01), note: z.string().trim().min(1).max(80) }).parse(req.body);
    const key = uuid.optional().parse(req.get('Idempotency-Key'));
    await tx(async c => c.query('insert into cash_moves(shift_id,amount,note,actor,idem) values($1,$2,$3,$4,$5) on conflict(idem) do nothing', [await openShift(c, req.user.shop_id), b.amount, b.note, req.user.id, key]));
    res.status(201).json({ ok: true });
  });
  app.post('/api/staff/shift/end', auth(), async (req, res) => {
    const { counted } = z.object({ counted: money }).parse(req.body);
    const out = await tx(async c => {
      await openShift(c, req.user.shop_id);
      const s = await shift(req.user.shop_id, c);
      await c.query('update shifts set closed_at=now(),counted=$2,expected=$3 where id=$1 and closed_at is null', [s.id, counted, expected(s)]);
      return { expected: expected(s), difference: Math.round((counted - expected(s)) * 100) / 100 };
    });
    res.json(out);
  });
  app.post('/api/staff/drawer', auth(), async (req, res) => {
    const s = await shift(req.user.shop_id);
    if (!s) throw fail(409, 'Start a shift first');
    const r = await pool.query(`insert into print_jobs(shop_id,kind,drawer) select id,'drawer',true from shops where id=$1 and (print_config->'receipt'->>'enabled')::boolean`, [req.user.shop_id]);
    if (!r.rowCount) throw fail(409, 'The receipt printer is switched off in Settings');
    await pool.query("insert into cash_moves(shift_id,amount,note,actor) values($1,0,'Drawer opened without a sale',$2)", [s.id, req.user.id]);
    res.json({ ok: true });
  });

  app.get('/api/staff/report', boss, async (req, res) => {
    const v = [req.user.shop_id], tz = '(select timezone from shops where id=$1)';
    const today = `o.shop_id=$1 and o.business_date=(now() at time zone ${tz})::date`, sold = "o.status='completed' and o.paid_at is not null";
    res.json({
      ...(await q(`select coalesce(sum(total) filter(where ${sold}),0) sales,count(*) filter(where ${sold})::int completed,count(*) filter(where ${LIVE} and o.status<>'completed')::int open from orders o where ${today}`, v))[0],
      tickets: (await q(`select coalesce(sum(o.total),0) value,count(distinct o.ticket_id)::int n from orders o where o.shop_id=$1 and o.ticket_id is not null and o.paid_at is null and ${LIVE}`, v))[0],
      hours: await q(`select extract(hour from o.created_at at time zone ${tz})::int h,sum(total) sales,count(*)::int n from orders o where ${today} and ${sold} group by 1 order by 1`, v),
      top: await q(`select i.name,sum(i.quantity)::int n,sum(i.line_total) sales from order_items i join orders o on o.id=i.order_id where ${today} and ${sold} group by 1 order by 2 desc limit 5`, v),
    });
  });
  app.get('/api/staff/pos-settings', auth(), async (req, res) => res.json((await q('select name,currency,vat_rate "vatRate",pos from shops where id=$1', [req.user.shop_id]))[0]));

  // PIN sign-in works only on a counter device that a manager or admin has signed in on before.
  const pinHash = (shop, pin) => hmac(`pin:${shop}:${pin}`);
  app.patch('/api/admin/users/:id/pin', auth('admin'), async (req, res) => {
    const { pin } = z.object({ pin: z.string().regex(/^(\d{6})?$/, 'Use 6 digits') }).parse(req.body);
    if (/^(\d)\1{5}$|^123456$|^654321$/.test(pin)) throw fail(400, 'That PIN is too easy to guess');
    const r = await pool.query("update users set pin_hash=$3 where id=$1 and shop_id=$2 and role='staff'", [uuid.parse(req.params.id), req.user.shop_id, pin ? pinHash(req.user.shop_id, pin) : null])
      .catch(e => { throw e.code === '23505' ? fail(409, 'Choose a different PIN') : e; });
    if (!r.rowCount) throw fail(400, 'PINs are for staff accounts only');
    res.json({ ok: true });
  });
  app.post('/api/staff/pin-login', limit(10, 15, { skipSuccessfulRequests: true }), async (req, res) => {
    const term = /(?:^|; )term=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
    if (term !== hmac('terminal:1')) throw fail(403, 'This device is not set up for PINs. A manager must sign in here once with email.');
    const { pin } = z.object({ pin: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const [u] = await q("select id,name,role from users where pin_hash=$1 and active and role='staff'", [pinHash(1, pin)]);
    if (!u) throw fail(401, 'Wrong PIN');
    const sid = crypto.randomBytes(32).toString('base64url');
    await pool.query("insert into staff_sessions values($1,$2,now()+interval '10 hours')", [sha(sid), u.id]);
    res.cookie('sid', sid, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 36e6 });
    res.json({ name: u.name, role: u.role });
  });
}
module.exports = { routes, hmac };
