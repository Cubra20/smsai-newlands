// Builds ESC/POS bytes for 58 mm (32 columns) and 80 mm (48 columns) thermal printers.
const { pool } = require('./db');
const { tokenFor } = require('./orders');

// Printers get plain ASCII. This also strips control codes typed into names or notes.
const clean = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/₱/g, 'P').replace(/[^\x20-\x7e]/g, '');
const cmd = (...b) => Buffer.from(b);
function ticket(width) {
  const out = [cmd(0x1b, 0x40)];
  const line = (text = '', { center, bold, size = 0 } = {}) => out.push(cmd(0x1b, 0x61, center ? 1 : 0, 0x1b, 0x45, bold ? 1 : 0, 0x1d, 0x21, size), Buffer.from(clean(text) + '\n'));
  return {
    line, rule: () => line('-'.repeat(width)),
    row: (left, right, o) => { const l = clean(left), r = clean(right); line(l.length + r.length < width ? l + ' '.repeat(width - l.length - r.length) + r : l + '\n' + r.padStart(width), o); },
    qr: text => { const d = Buffer.from(text), n = d.length + 3, k = (...b) => out.push(cmd(0x1d, 0x28, 0x6b, ...b));
      out.push(cmd(0x1b, 0x61, 1)); k(4, 0, 49, 65, 50, 0); k(3, 0, 49, 67, 5); k(3, 0, 49, 69, 49); k(n & 255, n >> 8, 49, 80, 48); out.push(d); k(3, 0, 49, 81, 48); },
    end: () => Buffer.concat([...out, cmd(0x1b, 0x64, 4, 0x1d, 0x56, 0x42, 0)]),
  };
}
const when = (d, tz) => new Date(d).toLocaleString('en-PH', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' });
const php = n => 'P' + Number(n).toFixed(2);

function render(kind, shop, o, items, site) {
  const t = ticket((shop.print_config[kind] || shop.print_config.receipt).width), c = { center: true };
  if (kind === 'drawer') return cmd(0x1b, 0x40);
  if (!o) { t.line('PRINTER TEST', { ...c, bold: true, size: 0x11 }); t.line(`${shop.name} - ${kind}`, c); return t.end(); }
  const type = o.order_type === 'dine_in' ? `DINE-IN${o.point_label ? ' - ' + o.point_label : ''}` : 'PICKUP';
  if (kind === 'kitchen') {
    t.line('** BARISTA TICKET **', { ...c, bold: true }); t.line(o.queue_number, { ...c, bold: true, size: 0x22 }); t.line(type, { ...c, bold: true });
    t.rule(); t.line(`${when(o.created_at, shop.timezone)}  ${o.customer_name || ''}`); t.line(o.paid_at ? 'PAID' : 'UNPAID'); t.rule();
    for (const i of items) { t.line(`[ ] ${i.quantity} ${i.name.toUpperCase()}`, { bold: true }); for (const m of i.options) t.line(`      - ${m}`); if (i.note) t.line(`      * NOTE: ${i.note}`); }
    t.rule(); t.line(`TOTAL ITEMS: ${items.reduce((s, i) => s + i.quantity, 0)}`); t.line('PREPARATION COPY', c);
    return t.end();
  }
  t.line(shop.name.toUpperCase(), { ...c, bold: true }); for (const x of [shop.address, shop.phone]) if (x) t.line(x, c);
  t.rule(); t.line('ORDER QUEUE NUMBER', c); t.line(o.queue_number, { ...c, bold: true, size: 0x22 }); t.rule();
  t.line(`REF    : ${o.id.slice(0, 8).toUpperCase()}`); t.line(`DATE   : ${when(o.created_at, shop.timezone)}`); t.line(`TYPE   : ${type}`);
  t.line(`PAYMENT: ${o.paid_at ? o.payment_method.toUpperCase() + ' - PAID' : 'PAY AT COUNTER - UNPAID'}`); t.rule();
  for (const i of items) { t.row(`${i.quantity} ${i.name}`, php(i.line_total)); if (i.options.length) t.line(`  [${i.options.join(', ')}]`); }
  t.rule(); if (Number(shop.vat_rate) > 0) t.row(`VAT INCLUDED (${Number(shop.vat_rate)}%)`, php(o.total * shop.vat_rate / (100 + Number(shop.vat_rate))));
  if (Number(o.discount) > 0) t.row('DISCOUNT', '-' + php(o.discount));
  t.row('TOTAL AMOUNT', php(o.total), { bold: true }); t.rule();
  if (!o.noqr) { t.qr(`${site}/track.html#${tokenFor(o.id)}`); t.line('Scan to track your order', c); } t.line('THANK YOU!', c); t.line('This is not an official receipt', c);
  return t.end();
}

// Queues one job per printer that is switched on.
const queuePrint = (c, shopId, orderId, kinds = ['receipt', 'kitchen']) => c.query(`insert into print_jobs(shop_id,order_id,kind)
  select s.id,$2,k from shops s, unnest($3::text[]) k where s.id=$1 and (s.print_config->k->>'enabled')::boolean`, [shopId, orderId, kinds]);

// Hands waiting jobs to the print helper. Jobs older than an hour are ignored so old tickets never flood out.
async function claim(site) {
  const jobs = (await pool.query(`update print_jobs set claimed_at=now() where id in(select id from print_jobs where status='pending' and created_at>now()-interval '1 hour'
    and (claimed_at is null or claimed_at<now()-interval '30 seconds') order by id limit 10 for update skip locked) returning *`)).rows.sort((a, b) => a.id - b.id);
  const out = [];
  for (const j of jobs) {
    const shop = (await pool.query('select * from shops where id=$1', [j.shop_id])).rows[0];
    let o = j.order_id && (await pool.query('select * from orders where id=$1', [j.order_id])).rows[0];
    const items = o ? (await pool.query(`select i.name,i.quantity,i.note,i.line_total,array(select name from order_item_modifiers m where m.order_item_id=i.id) options from order_items i where order_id=$1 order by i.id`, [o.id])).rows : [];
    if (j.ticket_id) {
      // A ticket statement lists every order on the ticket as one bill.
      const k = (await pool.query('select * from tickets where id=$1', [j.ticket_id])).rows[0];
      items.push(...(await pool.query(`select i.name,i.quantity,i.note,i.line_total,array(select name from order_item_modifiers m where m.order_item_id=i.id) options from order_items i join orders o on o.id=i.order_id where o.ticket_id=$1 and o.status not in('rejected','cancelled') order by o.created_at,i.id`, [k.id])).rows);
      o = { id: k.id, noqr: true, queue_number: k.number, customer_name: k.name, order_type: 'dine_in', point_label: k.name, created_at: k.created_at, paid_at: k.paid_at, payment_method: k.payment_method, total: items.reduce((s, i) => s + Number(i.line_total), 0), discount: 0 };
    }
    const { type, address } = shop.print_config[j.kind] || shop.print_config.receipt;
    out.push({ id: j.id, type, address, data: Buffer.concat([render(j.kind, shop, o, items, site), j.drawer ? cmd(0x1b, 0x70, 0, 25, 250) : cmd()]).toString('base64') });
  }
  return out;
}
module.exports = { queuePrint, claim };
