const test = require('node:test'), assert = require('node:assert'), { randomUUID } = require('crypto');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || (() => { throw new Error('Set TEST_DATABASE_URL'); })();
process.env.TOKEN_SECRET = 'test-only';
const { execSync } = require('child_process');
execSync('node server/migrate.js', { env: process.env });
const { pool } = require('../server/db');

test('order flow', async t => {
  await require('../server/seed')();
  const staff = randomUUID();
  await pool.query("insert into users values($1,1,'T',$2,'staff')", [staff, staff + '@x.test']);
  const server = require('../server/app')({ login: async (e, p) => p === 'ok' ? staff : null }).listen(0);
  t.after(() => { server.close(); return pool.end(); });
  const call = async (method, url, body, headers = {}) => {
    const r = await fetch(`http://localhost:${server.address().port}${url}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null), cookie: r.headers.get('set-cookie')?.split(';')[0] };
  };
  const menu = (await call('GET', '/api/shops/1/menu')).body.products;
  assert.equal(menu.length, 50);
  const latte = menu.find(p => p.name === 'Latte'), large = latte.modifierGroups[0].options[1];
  const body = { orderType: 'pickup', items: [{ productId: latte.id, quantity: 1, options: [large.id] }] };
  const order = (b = body, key = randomUUID()) => call('POST', '/api/shops/1/orders', b, { 'Idempotency-Key': key });

  assert.equal((await order({ ...body, total: 1 })).status, 400, 'client total rejected');
  assert.equal((await order({ ...body, items: [{ productId: latte.id, quantity: 1 }] })).status, 400, 'size required');
  const many = await Promise.all(Array.from({ length: 8 }, () => order()));
  assert.equal(new Set(many.map(r => r.body.queueNumber)).size, 8, 'unique queue numbers');
  assert.equal(many[0].body.total, '100.00');
  const key = randomUUID(), [a, b] = await Promise.all([order(body, key), order(body, key)]);
  assert.equal(a.body.token, b.body.token, 'no duplicate order');
  assert.equal((await pool.query('select stock from products where id=$1', [latte.id])).rows[0].stock, 11);
  await pool.query('update products set available=false where id=$1', [latte.id]);
  assert.equal((await order()).status, 409, 'unavailable');

  assert.equal((await call('GET', '/api/staff/orders')).status, 401);
  const cookie = (await call('POST', '/api/staff/login', { email: 'a@b.co', password: 'ok' })).cookie;
  assert.equal((await call('PATCH', `/api/admin/products/${latte.id}`, { price: 1 }, { cookie })).status, 403);
  await pool.query('update products set price=999 where id=$1', [latte.id]);
  const track = () => call('GET', '/api/track', null, { 'X-Tracking-Token': a.body.token });
  assert.equal((await track()).body.items[0].unitPrice, 100, 'history keeps old price');
  assert.equal((await call('GET', '/api/track', null, { 'X-Tracking-Token': 'nope' })).status, 404);
  const oid = (await pool.query('select id from orders where queue_number=$1 order by created_at desc', [a.body.queueNumber])).rows[0].id;
  const to = status => call('PATCH', `/api/staff/orders/${oid}/status`, { status }, { cookie });
  assert.equal((await to('ready')).status, 409, 'invalid jump');
  await to('confirmed'); await to('preparing'); await Promise.all([to('ready'), to('ready')]);
  assert.equal((await pool.query('select count(*)::int n from notification_outbox where order_id=$1', [oid])).rows[0].n, 1);
  assert.equal((await track()).body.status, 'ready');
  assert.equal((await call('GET', '/.env')).status, 404);
  assert.equal((await order({ ...body, qr: 'fake' })).status, 400, 'bad QR');
  await pool.query("update shops set enforce_hours=true, weekday_open='00:00', weekday_close='00:00', weekend_open='00:00', weekend_close='00:00'");
  assert.equal((await order()).status, 409, 'closed');
  assert.equal((await call('GET', '/staff.js')).status, 200);
  assert.equal((await call('GET', '/api/staff/events')).status, 401);
  const live = await fetch(`http://localhost:${server.address().port}/api/staff/events`, { headers: { cookie } });
  const reader = live.body.getReader();
  await to('completed');
  assert.match(Buffer.from((await reader.read()).value).toString(), /changed/);
  await reader.cancel();
});
