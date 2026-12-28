const crypto = require('crypto');
const { tx } = require('./db');
const loyalty = () => require('./loyalty');
const queuePrint = (...a) => require('./print').queuePrint(...a);
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });
const cents = v => Math.round(Number(v) * 100);
// Derived, so a retried checkout gets the same link without the token being stored.
const tokenFor = id => crypto.createHmac('sha256', process.env.TOKEN_SECRET).update(id).digest('base64url');

// Prices the items from the database and takes them out of stock.
async function takeItems(c, shopId, items) {
    const lines = []; let total = 0;
    // Sorted so two orders always lock products in the same order.
    for (const it of [...items].sort((a, b) => (a.productId || 0) - (b.productId || 0))) {
      if (it.custom) { const unit = cents(it.custom.price); total += unit * it.quantity; lines.push({ id: null, name: it.custom.name, unit, qty: it.quantity, chosen: [], note: it.note || '' }); continue; }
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
    return { lines, total };
}
async function saveItems(c, id, lines) {
    for (const l of lines) {
      const item = (await c.query('insert into order_items(order_id,product_id,name,unit_price,quantity,line_total,note) values($1,$2,$3,$4,$5,$6,$7) returning id',
        [id, l.id, l.name, l.unit / 100, l.qty, l.unit * l.qty / 100, l.note])).rows[0];
      for (const o of l.chosen) await c.query('insert into order_item_modifiers(order_item_id,name,price) values($1,$2,$3)', [item.id, o.name, o.price]);
    }
}

const restock = (c, id) => c.query(`update products p set stock=p.stock+x.q from (select product_id,sum(quantity)::int q from order_items where order_id=$1 group by product_id) x where p.id=x.product_id`, [id]);

// Staff may change or take payment for an order only while it is unpaid and not yet being made.
// A counter discount. Who gave it and why is kept in the order history.
async function discount(c, user, id, key) {
  if (!key) return 0;
  const o = (await c.query('select o.total,o.status,s.discounts from orders o join shops s on s.id=o.shop_id where o.id=$1', [id])).rows[0];
  const d = o.discounts.find(x => x.id === key);
  if (!d) throw fail(409, 'That discount is no longer available');
  const amount = d.type === 'percent' ? Math.round(cents(o.total) * d.value / 100) : cents(d.value);
  if (amount > cents(o.total)) throw fail(400, 'The discount is more than the total');
  await c.query('update orders set discount=$2,discount_reason=$3,total=total-$2 where id=$1', [id, amount / 100, d.name]);
  await c.query('insert into order_status_history(order_id,status,actor,reason) values($1,$2,$3,$4)', [id, o.status, user, `Discount ${amount / 100}: ${d.name}`]);
  return amount;
}
const drawer = (c, id) => c.query("update print_jobs set drawer=true where order_id=$1 and kind='receipt' and status='pending'", [id]);

async function openOrder(c, user, id, revision) {
  const o = (await c.query('select status,paid_at,revision,total,tab,ticket_id from orders where id=$1 and shop_id=$2 for update', [id, user.shop_id])).rows[0];
  if (!o) throw fail(404, 'Order not found');
  if (o.paid_at || !['awaiting_confirmation', 'confirmed', ...(o.tab ? ['preparing', 'ready'] : [])].includes(o.status)) throw fail(409, 'This order is already paid or being made');
  if (o.ticket_id) throw fail(409, 'This order belongs to a ticket. Settle the ticket instead.');
  if (o.revision !== revision) throw fail(409, 'Someone else changed this order. Open it again.');
  return o;
}

async function editOrder(user, id, revision, items) {
  return tx(async c => {
    const o = await openOrder(c, user, id, revision);
    await restock(c, id);
    await c.query('delete from order_item_modifiers where order_item_id in(select id from order_items where order_id=$1)', [id]);
    await c.query('delete from order_items where order_id=$1', [id]);
    const { lines, total } = await takeItems(c, user.shop_id, items);
    await saveItems(c, id, lines);
    // Items added to a ready ticket send it back to the barista.
    await c.query("update orders set total=$2,revision=revision+1,status=case when tab and status='ready' then 'preparing' else status end where id=$1", [id, total / 100]);
    if (o.tab) await queuePrint(c, user.shop_id, id, ['kitchen']);
    await c.query("insert into order_status_history(order_id,status,actor,reason) values($1,$2,$3,$4)", [id, o.status, user.id, `Edited: total ${o.total} to ${(total / 100).toFixed(2)}`]);
    return { total: (total / 100).toFixed(2), revision: revision + 1 };
  });
}

async function payOrder(user, id, revision, payment, cash, off, member, redeem) {
  return tx(async c => {
    const o = await openOrder(c, user, id, revision);
    const less = await discount(c, user.id, id, off);
    o.total = ((cents(o.total) - less - await loyalty().attach(c, user, id, member, redeem)) / 100).toFixed(2);
    if (payment === 'cash' && !(cents(cash) >= cents(o.total))) throw fail(400, `Cash received is less than ${o.total}`);
    const q = (await c.query("update orders set paid_at=now(),payment_method=$2,status=case when status='awaiting_confirmation' then 'confirmed' else status end,revision=revision+1 where id=$1 returning queue_number", [id, payment])).rows[0];
    await c.query("insert into order_status_history(order_id,status,actor,reason) values($1,'confirmed',$2,$3)", [id, user.id, 'Paid: ' + payment]);
    await queuePrint(c, user.shop_id, id, o.tab ? ['receipt'] : ['receipt', 'kitchen']);
    if (payment === 'cash') await drawer(c, id);
    return { queueNumber: q.queue_number, total: o.total, change: payment === 'cash' ? (cents(cash) - cents(o.total)) / 100 : null, token: tokenFor(id) };
  });
}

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
    const { lines, total } = await takeItems(c, shopId, body.items);
    const number = shop.queue_prefix + String(q.n).padStart(3, '0');
    const id = crypto.randomUUID(), token = tokenFor(id);
    await c.query(`insert into orders(id,shop_id,business_date,queue_number,customer_name,mobile,order_type,note,total,token_hash,idempotency_key,request_hash,point_label)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [id, shopId, q.d, number, body.name, body.mobile, body.orderType, body.note, total / 100, sha(token), key, hash, point?.label]);
    await saveItems(c, id, lines);
    // A counter order is already accepted and paid to the person who keyed it in.
    const status = counter && !counter.hold ? 'confirmed' : 'awaiting_confirmation';
    if (counter && !counter.hold) await c.query("update orders set source='counter',status=$2,payment_method=$3,paid_at=now() where id=$1", [id, status, counter.payment]);
    await c.query('insert into order_status_history(order_id,status,actor) values($1,$2,$3)', [id, status, counter?.userId]);
    if (body.smsOptIn && body.mobile) await c.query('update orders set sms_opt_in=true where id=$1', [id]);
    let off = 0;
    if (counter?.hold) {
      const [cfg] = (await c.query('select pos from shops where id=$1', [shopId])).rows;
      if (!cfg.pos.tickets) throw fail(409, 'Pay-later tickets are switched off');
      let ticketId = counter.ticketId;
      if (ticketId) {
        const t = (await c.query('select status from tickets where id=$1 and shop_id=$2 for update', [ticketId, shopId])).rows[0];
        if (t?.status !== 'open') throw fail(409, 'That ticket is closed');
      } else {
        ticketId = crypto.randomUUID();
        await c.query('insert into tickets(id,shop_id,name,point) values($1,$2,$3,$4)', [ticketId, shopId, body.name, point?.label]);
      }
      await c.query("update orders set source='counter',tab=true,status='confirmed',ticket_id=$2 where id=$1", [id, ticketId]);
      if (cfg.pos.autoStatement) await c.query("insert into print_jobs(shop_id,ticket_id,kind) select id,$2,'receipt' from shops where id=$1 and (print_config->'receipt'->>'enabled')::boolean", [shopId, ticketId]);
      await c.query("insert into order_status_history(order_id,status,actor,reason) values($1,'confirmed',$2,'Ticket opened')", [id, counter.userId]);
      await queuePrint(c, shopId, id, ['kitchen']);
    }
    if (body.memberToken) await c.query('update orders set member_id=(select id from members where token_hash=$2 and shop_id=$3 and active) where id=$1', [id, sha(body.memberToken), shopId]);
    if (counter && !counter.hold) {
      off = await discount(c, counter.userId, id, counter.discount);
      off += await loyalty().attach(c, { id: counter.userId, shop_id: shopId }, id, counter.member, counter.redeem);
      await queuePrint(c, shopId, id);
      if (counter.payment === 'cash') await drawer(c, id);
    }
    return { queueNumber: number, total: ((total - off) / 100).toFixed(2), token };
  });
}

const NEXT = { awaiting_confirmation: ['confirmed', 'rejected', 'cancelled'], confirmed: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'], ready: ['completed', 'cancelled'] };

async function setStatus(user, id, status, reason) {
  return tx(async c => {
    const o = (await c.query('select status,paid_at,tab from orders where id=$1 and shop_id=$2 for update', [id, user.shop_id])).rows[0];
    if (!o) throw fail(404, 'Order not found');
    if (o.status === status) return { status, unchanged: true };
    if (!NEXT[o.status]?.includes(status)) throw fail(409, `Cannot change ${o.status} to ${status}`);
    if (!o.paid_at && (status === 'preparing' || status === 'completed') && !o.tab) throw fail(409, 'Take payment at the counter first');
    if (status === 'cancelled' && user.role === 'staff') throw fail(403, 'Only a manager or admin can cancel');
    if (['rejected', 'cancelled'].includes(status)) {
      if (!reason) throw fail(400, 'A reason is required');
      await c.query(`update products p set stock=p.stock+x.q from (select product_id,sum(quantity)::int q from order_items where order_id=$1 group by product_id) x where p.id=x.product_id`, [id]);
    }
    if (status === 'completed') await loyalty().earn(c, id);
    if (['rejected', 'cancelled'].includes(status)) await loyalty().giveBack(c, id);
    await c.query('update orders set status=$2 where id=$1', [id, status]);
    await c.query('insert into order_status_history(order_id,status,actor,reason) values($1,$2,$3,$4)', [id, status, user.id, reason]);
    if (status === 'ready') await c.query("insert into notification_outbox(order_id,event,channel) values($1,'ready_for_pickup','push') on conflict do nothing", [id]);
    if (status === 'ready' && process.env.SEMAPHORE_API_KEY) await c.query("insert into notification_outbox(order_id,event,channel) select id,'ready_for_pickup','sms' from orders where id=$1 and sms_opt_in and mobile is not null on conflict do nothing", [id]);
    return { status };
  });
}

const ITEMS = `(select json_agg(json_build_object('productId',i.product_id,'price',i.unit_price,'name',i.name,'quantity',i.quantity,'unitPrice',i.unit_price,'lineTotal',i.line_total,'note',i.note,
  'options',(select coalesce(json_agg(m.name),'[]') from order_item_modifiers m where m.order_item_id=i.id))) from order_items i where i.order_id=o.id) items`;
module.exports = { createOrder, setStatus, ITEMS, sha, fail, tokenFor, editOrder, payOrder };
