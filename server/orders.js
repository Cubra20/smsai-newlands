const crypto = require('crypto');
const { tx } = require('./db');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });
const cents = v => Math.round(Number(v) * 100);
// Derived, so a retried checkout gets the same link without the token being stored.
const tokenFor = id => crypto.createHmac('sha256', process.env.TOKEN_SECRET).update(id).digest('base64url');

async function createOrder(shopId, key, body, counter) {
  const hash = sha(JSON.stringify(body));
  return tx(async c => {
    const shop = (await c.query(`select *, (now() at time zone timezone)::time between
      case when extract(isodow from now() at time zone timezone)<6 then weekday_open else weekend_open end and
      case when extract(isodow from now() at time zone timezone)<6 then weekday_close else weekend_close end as is_open from shops where id=$1`, [shopId])).rows[0];
    if (!shop) throw fail(404, 'Shop not found');
    // This row lock makes orders for one shop and day queue up, so numbers and retries are race-free.
    const q = (await c.query(`insert into queue_counters values($1,(now() at time zone $2)::date,1)
      on conflict(shop_id,business_date) do update set last_no=queue_counters.last_no+1 returning business_date::text d,last_no n`, [shopId, shop.timezone])).rows[0];
    const old = (await c.query('select id,queue_number,total,request_hash from orders where shop_id=$1 and idempotency_key=$2', [shopId, key])).rows[0];
    if (old) {
      if (old.request_hash !== hash) throw fail(409, 'This checkout key was already used for a different order');
      await c.query('update queue_counters set last_no=last_no-1 where shop_id=$1 and business_date=$2', [shopId, q.d]);
      return { queueNumber: old.queue_number, total: old.total, token: tokenFor(old.id), duplicate: true };
    }
    if (!counter && shop.enforce_hours && !shop.is_open) throw fail(409, 'The shop is closed right now');
    if (!shop.order_types.includes(body.orderType)) throw fail(400, 'That order type is not offered');
    const point = body.qr && (await c.query('select label from shop_qr_codes where code=$1 and shop_id=$2 and active', [body.qr, shopId])).rows[0];
    if (body.qr && !point) throw fail(400, 'This QR code is no longer valid. Please ask at the counter.');
    const lines = []; let total = 0;
    // Sorted so two orders always lock products in the same order.
    for (const it of [...body.items].sort((a, b) => a.productId - b.productId)) {
      const p = (await c.query(`update products p set stock=stock-$2 from categories g where p.id=$1 and g.id=p.category_id and g.shop_id=$3
        and p.available and not p.archived and not g.archived and p.stock>=$2 returning p.name,p.price`, [it.productId, it.quantity, shopId])).rows[0];
      if (!p) throw fail(409, 'An item is unavailable or has too little stock');
      const opts = (await c.query(`select o.id,o.name,o.price,o.available,g.id gid,g.name gname,g.min_select,g.max_select
        from product_modifier_groups pg join modifier_groups g on g.id=pg.group_id join modifier_options o on o.group_id=g.id where pg.product_id=$1`, [it.productId])).rows;
      const chosen = [...new Set(it.options)].map(id => opts.find(o => o.id === id && o.available));
      if (chosen.includes(undefined)) throw fail(400, `An option is not available for ${p.name}`);
      for (const g of opts) {
        const n = chosen.filter(o => o.gid === g.gid).length;
        if (n < g.min_select || n > g.max_select) throw fail(400, `Check the "${g.gname}" choice for ${p.name}`);
      }
      const unit = cents(p.price) + chosen.reduce((s, o) => s + cents(o.price), 0);
      total += unit * it.quantity;
      lines.push({ id: it.productId, name: p.name, unit, qty: it.quantity, chosen, note: it.note });
    }
    const number = shop.queue_prefix + String(q.n).padStart(3, '0');
    const id = crypto.randomUUID(), token = tokenFor(id);
    await c.query(`insert into orders(id,shop_id,business_date,queue_number,customer_name,mobile,order_type,note,total,token_hash,idempotency_key,request_hash,point_label)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [id, shopId, q.d, number, body.name, body.mobile, body.orderType, body.note, total / 100, sha(token), key, hash, point?.label]);
    for (const l of lines) {
      const item = (await c.query('insert into order_items(order_id,product_id,name,unit_price,quantity,line_total,note) values($1,$2,$3,$4,$5,$6,$7) returning id',
        [id, l.id, l.name, l.unit / 100, l.qty, l.unit * l.qty / 100, l.note])).rows[0];
      for (const o of l.chosen) await c.query('insert into order_item_modifiers(order_item_id,name,price) values($1,$2,$3)', [item.id, o.name, o.price]);
    }
    // A counter order is already accepted and paid to the person who keyed it in.
    const status = counter ? 'confirmed' : 'awaiting_confirmation';
    if (counter) await c.query("update orders set source='counter',status=$2,payment_method=$3 where id=$1", [id, status, counter.payment]);
    await c.query('insert into order_status_history(order_id,status,actor) values($1,$2,$3)', [id, status, counter?.userId]);
    return { queueNumber: number, total: (total / 100).toFixed(2), token };
  });
}

const NEXT = { awaiting_confirmation: ['confirmed', 'rejected', 'cancelled'], confirmed: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'], ready: ['completed', 'cancelled'] };

async function setStatus(user, id, status, reason) {
  return tx(async c => {
    const o = (await c.query('select status from orders where id=$1 and shop_id=$2 for update', [id, user.shop_id])).rows[0];
    if (!o) throw fail(404, 'Order not found');
    if (o.status === status) return { status, unchanged: true };
    if (!NEXT[o.status]?.includes(status)) throw fail(409, `Cannot change ${o.status} to ${status}`);
    if (status === 'cancelled' && user.role === 'staff') throw fail(403, 'Only a manager or admin can cancel');
    if (['rejected', 'cancelled'].includes(status)) {
      if (!reason) throw fail(400, 'A reason is required');
      await c.query(`update products p set stock=p.stock+x.q from (select product_id,sum(quantity)::int q from order_items where order_id=$1 group by product_id) x where p.id=x.product_id`, [id]);
    }
    await c.query('update orders set status=$2 where id=$1', [id, status]);
    await c.query('insert into order_status_history(order_id,status,actor,reason) values($1,$2,$3,$4)', [id, status, user.id, reason]);
    if (status === 'ready') await c.query("insert into notification_outbox(order_id,event,channel) values($1,'ready_for_pickup','push') on conflict do nothing", [id]);
    return { status };
  });
}

const ITEMS = `(select json_agg(json_build_object('name',i.name,'quantity',i.quantity,'unitPrice',i.unit_price,'lineTotal',i.line_total,'note',i.note,
  'options',(select coalesce(json_agg(m.name),'[]') from order_item_modifiers m where m.order_item_id=i.id))) from order_items i where i.order_id=o.id) items`;
module.exports = { createOrder, setStatus, ITEMS, sha, fail, tokenFor };
