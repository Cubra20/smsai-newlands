const crypto = require('crypto');
const QR = require('qrcode');
const { z } = require('zod');
const { pool, tx } = require('./db');
const fail = (status, message) => Object.assign(new Error(message), { status });
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
// The card link is derived from the member id, so staff can show it again without it being stored.
const cardToken = id => crypto.createHmac('sha256', process.env.TOKEN_SECRET).update('card:' + id).digest('base64url');
// Tiers are reached by points. The first one in the sorted list is where everyone starts.
const tiers = r => [...r.tiers].sort((a, b) => a.at - b.at);
const standing = (m, r) => { const list = tiers(r), i = Math.max(0, list.findLastIndex(t => m.points >= t.at)); return { tier: list[i], next: list[i + 1] ? { name: list[i + 1].name, at: list[i + 1].at } : null }; };
const tier = (m, r) => standing(m, r).tier.name;
const rules = async (c, shop) => (await c.query('select loyalty from shops where id=$1', [shop])).rows[0].loyalty;
const Join = z.object({ name: z.string().trim().min(1).max(60), mobile: z.string().regex(/^(\+63|0)9\d{9}$/).transform(v => v.replace('+63', '0')), email: z.union([z.string().email().max(120), z.literal('')]).default('') });

async function create(shop, b) {
  const id = crypto.randomUUID(), n = () => crypto.randomInt(1000, 10000);
  const code = `NL-${n()}-${n()}`;
  const r = await pool.query('insert into members(id,shop_id,code,name,mobile,email,token_hash) values($1,$2,$3,$4,$5,$6,$7) on conflict(shop_id,mobile) do nothing', [id, shop, code, b.name, b.mobile, b.email, sha(cardToken(id))]);
  if (!r.rowCount) throw fail(409, 'That number is already a member. Ask at the counter for your card link.');
  return { id, code, token: cardToken(id) };
}
const find = async (c, shop, code, lock) => (await c.query(`select * from members where shop_id=$1 and code=upper($2) and active${lock ? ' for update' : ''}`, [shop, code])).rows[0];

// One stamp for each completed order. The unique key stops a second stamp for the same order.
async function earn(c, orderId) {
  const o = (await c.query('select o.member_id,o.total,o.reward,s.loyalty from orders o join shops s on s.id=o.shop_id where o.id=$1 and o.paid_at is not null', [orderId])).rows[0];
  if (!o) return;
  if (!o.member_id || o.reward || Number(o.total) <= 0) return;
  const r = await c.query("insert into loyalty_events(member_id,order_id,type,stamps) values($1,$2,'earn',1) on conflict do nothing", [o.member_id, orderId]);
  if (r.rowCount) await c.query('update members set stamps=stamps+1,lifetime=lifetime+1,points=points+$2,last_visit=now() where id=$1', [o.member_id, Math.floor(o.total / o.loyalty.pesosPerPoint)]);
}
// Attaches a member at the counter and, if asked, takes the free brew off the most expensive drink.
async function attach(c, user, orderId, code, redeem) {
  if (!code) return 0;
  const m = await find(c, user.shop_id, code, true);
  if (!m) throw fail(404, 'No active member with that ID');
  await c.query('update orders set member_id=$2 where id=$1', [orderId, m.id]);
  if (!redeem) return 0;
  const need = (await rules(c, user.shop_id)).needed;
  if (m.stamps < need) throw fail(409, `${m.name} has ${m.stamps} of ${need} stamps`);
  const line = (await c.query(`select i.unit_price,o.total from order_items i join orders o on o.id=i.order_id join products p on p.id=i.product_id join categories g on g.id=p.category_id
    where i.order_id=$1 and g.name<>'Meals' order by i.unit_price desc limit 1`, [orderId])).rows[0];
  if (!line) throw fail(409, 'Add a drink to use the free brew');
  const off = Math.min(Number(line.unit_price), Number(line.total));
  await c.query("update orders set reward=true,total=total-$2,discount=discount+$2,discount_reason=concat_ws(', ',discount_reason,'Free brew reward') where id=$1", [orderId, off]);
  await c.query('update members set stamps=stamps-$2,redeemed=redeemed+1 where id=$1', [m.id, need]);
  await c.query("insert into loyalty_events(member_id,order_id,type,stamps,actor,note) values($1,$2,'redeem',$3,$4,'Free brew')", [m.id, orderId, -need, user.id]);
  return Math.round(off * 100);
}
// A cancelled reward order gives the stamps back.
async function giveBack(c, orderId) {
  const e = (await c.query("select member_id,-stamps n from loyalty_events where order_id=$1 and type='redeem'", [orderId])).rows[0];
  if (!e) return;
  const r = await c.query("insert into loyalty_events(member_id,order_id,type,stamps,note) values($1,$2,'return',$3,'Order cancelled') on conflict do nothing", [e.member_id, orderId, e.n]);
  if (r.rowCount) await c.query('update members set stamps=stamps+$2,redeemed=redeemed-1 where id=$1', [e.member_id, e.n]);
}

function routes(app, auth, limit, supa) {
  const boss = auth('admin', 'manager'), uuid = z.string().uuid();
  app.post('/api/loyalty/join', limit(10, 10), async (req, res) => res.status(201).json({ token: (await create(1, Join.parse(req.body))).token }));
  app.get('/api/loyalty/card', limit(300, 10), async (req, res) => {
    const m = (await pool.query('select * from members where token_hash=$1 and active', [sha(req.get('X-Card-Token') || '')])).rows[0];
    if (!m) throw fail(404, 'Card not found');
    const r = await rules(pool, m.shop_id);
    res.json({ name: m.name, code: m.code, stamps: m.stamps, needed: r.needed, points: m.points, ...standing(m, r), qrSvg: await QR.toString(m.code, { type: 'svg', margin: 1 }) });
  });
  app.post('/api/staff/members', auth(), async (req, res) => {
    const m = await create(req.user.shop_id, Join.parse(req.body));
    const url = `${process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`}/loyalty.html#${m.token}`;
    res.status(201).json({ code: m.code, cardUrl: url, qrSvg: await QR.toString(url, { type: 'svg', margin: 1 }) });
  });
  // Opening a card with the registered number only. Rate limited; staff check the name before a free drink.
  app.post('/api/loyalty/find', limit(10, 10), async (req, res) => {
    const { mobile } = Join.pick({ mobile: true }).parse(req.body);
    const m = (await pool.query('select id from members where shop_id=1 and mobile=$1 and active', [mobile])).rows[0];
    if (!m) throw fail(404, 'No card found for that number');
    res.json({ token: cardToken(m.id) });
  });
  app.get('/api/staff/members/:code', auth(), async (req, res) => {
    const m = await find(pool, req.user.shop_id, req.params.code);
    if (!m) throw fail(404, 'No active member with that ID');
    res.json({ name: m.name, stamps: m.stamps, needed: (await rules(pool, req.user.shop_id)).needed });
  });
  // Who should be congratulated on the second screen: the member just looked up, or one whose order was just completed.
  app.post('/api/staff/celebrate', auth(), async (req, res) => {
    const code = z.string().max(20).nullable().default(null).parse(req.body.code);
    const r = await rules(pool, req.user.shop_id);
    const list = (await pool.query(code ? 'select * from members where shop_id=$1 and code=upper($2) and active' : "select * from members where shop_id=$1 and active and $2::text is null and last_visit>now()-interval '2 minutes' order by last_visit desc limit 10", [req.user.shop_id, code])).rows;
    for (const m of list) {
      const s = standing(m, r);
      if (s.tier.at <= m.screen_at) continue;
      // Claimed in one statement, so two counter screens cannot both show it.
      const got = await pool.query('update members set screen_at=$2 where id=$1 and screen_at<$2', [m.id, s.tier.at]);
      if (got.rowCount) return res.json({ ...s, name: m.name.split(' ')[0] });
    }
    res.json(null);
  });
  app.get('/api/admin/members', boss, async (req, res) => {
    const r = await rules(pool, req.user.shop_id);
    const list = (await pool.query('select id,code,name,mobile,email,stamps,points,lifetime,redeemed,active,last_visit from members where shop_id=$1 order by last_visit desc nulls last,created_at desc limit 1000', [req.user.shop_id])).rows;
    res.json({ rules: r, members: list.map(m => ({ ...m, tier: tier(m, r) })) });
  });
  app.post('/api/admin/members', boss, async (req, res) => { await create(req.user.shop_id, Join.parse(req.body)); res.status(201).json({ ok: true }); });
  const one = async req => {
    const m = (await pool.query('select * from members where id=$1 and shop_id=$2', [uuid.parse(req.params.id), req.user.shop_id])).rows[0];
    if (!m) throw fail(404, 'Member not found');
    return m;
  };
  app.get('/api/admin/members/:id', boss, async (req, res) => {
    const m = await one(req);
    res.json({ cardUrl: `${process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`}/loyalty.html#${cardToken(m.id)}`,
      events: (await pool.query('select type,stamps,note,created_at from loyalty_events where member_id=$1 order by id desc limit 15', [m.id])).rows });
  });
  app.patch('/api/admin/members/:id', boss, async (req, res) => {
    const m = await one(req), b = Join.extend({ active: z.boolean() }).parse(req.body);
    await pool.query('update members set name=$2,mobile=$3,email=$4,active=$5 where id=$1', [m.id, b.name, b.mobile, b.email, b.active]);
    res.json({ ok: true });
  });
  // Manual stamp or redemption. A reason is kept with the staff member's name.
  app.post('/api/admin/members/:id/stamps', boss, async (req, res) => {
    const { action, note } = z.object({ action: z.enum(['add', 'redeem']), note: z.string().trim().min(1).max(80) }).parse(req.body);
    const m = await one(req), need = (await rules(pool, req.user.shop_id)).needed, n = action === 'add' ? 1 : -need;
    const key = uuid.optional().parse(req.get('Idempotency-Key'));
    await tx(async c => {
      await c.query('select 1 from members where id=$1 for update', [m.id]);
      if (key && (await c.query('select 1 from loyalty_events where idem=$1', [key])).rowCount) return;
      const r = await c.query('update members set stamps=stamps+$2,lifetime=lifetime+greatest($2,0),redeemed=redeemed+$3 where id=$1 and stamps+$2>=0', [m.id, n, action === 'redeem' ? 1 : 0]);
      if (!r.rowCount) throw fail(409, 'Not enough stamps yet');
      await c.query('insert into loyalty_events(member_id,type,stamps,note,actor,idem) values($1,$2,$3,$4,$5,$6)', [m.id, action === 'add' ? 'adjust' : 'redeem', n, note, req.user.id, key]);
    });
    res.json({ ok: true });
  });

  // Everything the public website shows that the admin controls.
  app.get('/api/site', async (req, res) => {
    const s = (await pool.query('select * from shops where id=1')).rows[0];
    const rating = (await pool.query('select round(avg(coalesce(shop_rating,rating)),1) avg,count(*)::int count from feedback')).rows[0];
    const reviews = (await pool.query(`select coalesce(split_part(o.customer_name,' ',1),'Guest') name,coalesce(f.shop_rating,f.rating) rating,f.comment quote from feedback f join orders o on o.id=f.order_id
      where f.approved and f.public_ok and f.comment<>'' order by f.created_at desc limit 6`)).rows;
    const best = (await pool.query(`select i.name,sum(i.quantity)::int sold from order_items i join orders o on o.id=i.order_id where o.status='completed' and i.product_id is not null and o.created_at>now()-interval '90 days' group by 1 order by 2 desc limit 4`)).rows;
    // Customers rate a whole order, so an item's score is the average of rated orders that included it.
    const loved = (await pool.query(`select name,round(avg(rating),1) rating,count(*)::int ratings from (select distinct i.name,f.order_id,f.rating from feedback f join order_items i on i.order_id=f.order_id where i.product_id is not null) x
      group by name having count(*)>=3 and avg(rating)>=4 order by avg(rating) desc,count(*) desc limit 4`)).rows;
    const t = v => new Date('2000-01-01T' + v).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    res.json({ ...s.site, address: s.address, hours: `Mon–Fri ${t(s.weekday_open)}–${t(s.weekday_close)} · Sat–Sun ${t(s.weekend_open)}–${t(s.weekend_close)}`, reviewUrl: s.review_url, rating, reviews, best, loved });
  });
  app.get('/api/admin/website', boss, async (req, res) => {
    const s = (await pool.query('select site,review_url,loyalty,slides from shops where id=$1', [req.user.shop_id])).rows[0];
    res.json({ ...s, feedback: (await pool.query('select f.order_id,f.rating,f.shop_rating,f.comment,f.public_ok,f.approved,o.queue_number from feedback f join orders o on o.id=f.order_id where o.shop_id=$1 order by f.created_at desc limit 50', [req.user.shop_id])).rows });
  });
  const text = n => z.string().trim().max(n);
  app.patch('/api/admin/website', auth('admin'), async (req, res) => {
    const b = z.object({ review_url: z.string().url().startsWith('https://').max(300),
      loyalty: z.object({ needed: z.number().int().min(1).max(30), pesosPerPoint: z.number().int().min(1), tiers: z.array(z.object({ name: text(30).min(1), at: z.number().int().min(0).max(10000000), style: z.enum(['bronze', 'silver', 'gold', 'other']), perks: z.array(text(80)).max(8) }).strict()).min(1).max(12)
        .refine(t => t.some(x => x.at === 0) && new Set(t.map(x => x.at)).size === t.length, 'One tier must start at 0 and no two may share a number') }),
      site: z.object({ phone: text(40), email: text(120), events: z.array(z.object({ date: text(40), title: text(80), text: text(200), price: text(30) })).max(20),
        team: z.array(z.object({ name: text(60), role: text(60) })).max(30), faq: z.array(z.tuple([text(120), text(400)])).max(20),
        social: z.array(z.object({ name: text(30), url: z.string().url().startsWith('https://').max(200) })).max(8) }) }).partial().strict().parse(req.body);
    await tx(async c => { for (const [k, v] of Object.entries(b)) await c.query(`update shops set ${k}=$2 where id=$1`, [req.user.shop_id, typeof v === 'string' ? v : JSON.stringify(v)]); });
    res.json({ ok: true });
  });
  app.post('/api/admin/slides', boss, require('express').raw({ type: 'image/*', limit: '3mb' }), async (req, res) => {
    const b = req.body, type = !Buffer.isBuffer(b) ? null : b.subarray(0, 3).toString('hex') === 'ffd8ff' ? ['jpg', 'image/jpeg'] : b.subarray(0, 4).toString('hex') === '89504e47' ? ['png', 'image/png'] : b.toString('ascii', 8, 12) === 'WEBP' ? ['webp', 'image/webp'] : null;
    if (!type) throw fail(400, 'Use a JPG, PNG or WEBP picture up to 3 MB');
    const name = `slide-${crypto.randomUUID()}.${type[0]}`;
    if (!(await supa('/storage/v1/object/menu/' + name, { method: 'POST', headers: { 'content-type': type[1] }, body: b })).ok) throw fail(502, 'Picture upload failed');
    const r = await pool.query("update shops set slides=slides||to_jsonb($2::text) where id=$1 and jsonb_array_length(slides)<10", [req.user.shop_id, `${process.env.SUPABASE_URL}/storage/v1/object/public/menu/${name}`]);
    if (!r.rowCount) throw fail(409, 'Ten pictures is the limit');
    res.status(201).json({ ok: true });
  });
  app.delete('/api/admin/slides/:i', boss, async (req, res) => {
    await pool.query('update shops set slides=slides-$2::int where id=$1', [req.user.shop_id, z.coerce.number().int().min(0).max(9).parse(req.params.i)]);
    res.json({ ok: true });
  });
  // "Scan to join or earn" code for the second screen.
  app.get('/api/join-qr', async (req, res) => res.type('svg').send(await QR.toString(`${process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`}/loyalty.html`, { type: 'svg', margin: 2 })));
  app.patch('/api/admin/feedback/:id', boss, async (req, res) => {
    await pool.query('update feedback f set approved=$2 from orders o where o.id=f.order_id and f.order_id=$1 and o.shop_id=$3', [uuid.parse(req.params.id), z.boolean().parse(req.body.approved), req.user.shop_id]);
    res.json({ ok: true });
  });
}
module.exports = { routes, earn, attach, giveBack, sha };
