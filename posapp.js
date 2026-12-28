// The POS pages beside the register: tickets, queue, history, customers, drawer, reports, settings.
let posCfg = { secondScreen: true, celebrations: true, tickets: true }, settings, user;
const pane = $('#page');
async function call(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: body && { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const out = await r.json().catch(() => null);
  if (r.status === 401) location.href = 'pos-login.html';
  if (!r.ok) throw new Error(out?.error || 'Request failed');
  return out;
}
const time = d => new Date(d).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
const head = (t, s, actions = '') => `<div class="phd"><div><h1>${t}</h1><p>${s}</p></div><div>${actions}</div></div>`;
const tile = (a, b, c = '') => `<div class="tl2"><small>${a}</small><h2>${b}</h2><small>${c}</small></div>`;
const b = (label, act, data = '', cls = 'sec') => `<button class="${cls}" data-p="${act}" ${data}>${label}</button>`;
let rows = [], columns = [], pageNo = 1, filter = 'all', search = '', draw = () => {};
// A searchable table with ten rows per pane.
function grid() {
  const list = rows.filter(r => r.text.toLowerCase().includes(search) && (filter === 'all' || r.tags.includes(filter)));
  const pages = Math.max(1, Math.ceil(list.length / 10)); pageNo = Math.min(pageNo, pages);
  $('#grid').innerHTML = `<div class="scroll"><table><thead><tr>${columns.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${list.slice((pageNo - 1) * 10, pageNo * 10).map(r => `<tr>${r.cells.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${columns.length}">Nothing to show.</td></tr>`}</tbody></table></div>
    <div class="between"><small>Showing ${list.length ? (pageNo - 1) * 10 + 1 : 0}–${Math.min(pageNo * 10, list.length)} of ${list.length}</small><span>${b('Previous', 'pg', `data-n="${pageNo - 1}" ${pageNo < 2 ? 'disabled' : ''}`)} ${pageNo} / ${pages} ${b('Next', 'pg', `data-n="${pageNo + 1}" ${pageNo >= pages ? 'disabled' : ''}`)}</span></div>`;
}
const toolbar = (hint, chips) => `<div class="bar2"><input id="find2" type="search" placeholder="${hint}" aria-label="${hint}" value="${esc(search)}"><div>${chips.map(([v, t]) => b(t, 'filter', `data-v="${esc(v)}"`, filter === v ? 'chip on' : 'chip')).join('')}</div></div><div id="grid" class="tl2"></div>`;

const views = {
  async tickets() {
    const list = await call('/api/staff/tickets');
    return head('Tickets (Pay Later)', 'Open tabs. Add orders as customers ask, then settle once.', b('+ New ticket', 'new', '', 'pri'))
      + `<div class="cards">${list.map(t => `<a class="tl2" href="#ticket/${t.id}"><small>${t.number} · ${time(t.createdAt)}</small><h3>${esc(t.name)}</h3><p>${t.orders} order${t.orders === 1 ? '' : 's'}</p><h2>${money(t.total)}</h2></a>`).join('') || '<p>No open tickets.</p>'}</div>`;
  },
  async ticket(id) {
    const t = await call('/api/staff/tickets/' + id), methods = till.methods, open = t.status === 'open', vat = Number(settings.vatRate) || 0;
    const live = t.orders.filter(o => !['rejected', 'cancelled'].includes(o.status));
    return `<a href="#tickets">← Back to Open Tickets</a>` + head(`Ticket ${t.number} · ${esc(t.name)}`, open ? 'Unpaid · credit tab' : `Paid by ${t.payment_method} · ${time(t.paid_at)}`, open ? b('+ Add Order to Ticket', 'credit', `data-id="${t.id}" data-num="${t.number}" data-name="${esc(t.name)}"`, 'pri') : '')
      + `<div class="split"><div class="tl2"><h3>Ticket order history (${live.length})</h3>${t.orders.map(o => `<details class="ord ${live.includes(o) ? '' : 'void'}"><summary><span><b>Order ${o.queueNumber} · ${time(o.createdAt)}</b><br>${esc(o.items.map(i => `${i.quantity}x ${i.name}`).join(', '))}</span><span><b>${money(o.total)}</b><br><small>${o.status.replace('_', ' ')}</small></span></summary>${o.items.map(i => `<div class="between"><span>${i.quantity}x ${esc([i.name, ...i.options, i.note].filter(Boolean).join(' · '))}</span><span>${money(i.lineTotal)}</span></div>`).join('')}</details>`).join('')}
        ${open ? b(`+ Credit another order to ${t.number}`, 'credit', `data-id="${t.id}" data-num="${t.number}" data-name="${esc(t.name)}"`, 'dash') : ''}</div>
      <div class="tl2"><h3>Ticket summary</h3><div class="between"><span>Orders credited</span><b>${live.length}</b></div><div class="between"><span>Subtotal</span><b>${money(t.total)}</b></div>${vat ? `<div class="between"><span>VAT ${vat}% (included)</span><b>${money(t.total * vat / (100 + vat))}</b></div>` : ''}
        <p>Total amount ${open ? 'to pay' : 'paid'}</p><h2>${money(t.total)}</h2>${open ? `<label>Payment<select id="tpay">${methods.map(m => `<option value="${m}">${{ cash: 'Cash', card: 'Card', gcash: 'GCash / Maya', qrpay: 'QR Pay' }[m]}</option>`).join('')}</select></label><label>Cash received<input id="tcash" type="number" min="0" placeholder="For cash only"></label>` : ''}
        ${b('Print Statement', 'statement', `data-id="${t.id}"`, 'wide2 sec')}${open ? b(`PAY TOTAL ${money(t.total)}`, 'settle', `data-id="${t.id}" data-total="${t.total}" ${t.total ? '' : 'disabled'}`, 'wide2 pri') : ''}</div></div>`;
  },
  async queue() {
    const list = await call('/api/staff/orders');
    const next = { awaiting_confirmation: ['confirmed', 'Confirm'], confirmed: ['preparing', 'Start preparing'], preparing: ['ready', 'Mark ready'], ready: ['completed', 'Complete'] };
    const card = o => { const n = next[o.status], needsPay = !o.paid && !o.tab && ['confirmed', 'ready'].includes(o.status);
      return `<article class="tl2"><div class="between"><b>${o.queueNumber} · ${esc(o.customerName || 'Guest')}</b><span class="tag2">${o.orderType === 'dine_in' ? 'Dine-in' : 'Takeout'}${o.point ? ' · ' + esc(o.point) : ''}</span></div>
      <p>${esc(o.items.map(i => `${i.quantity}x ${i.name}`).join(', '))}</p><small>${Math.floor((Date.now() - new Date(o.createdAt)) / 60000)} min ago${o.paid ? '' : ' · unpaid'}</small>
      ${needsPay ? '<a class="pri wide2" href="#register">Take payment</a>' : n ? b(n[1], 'status', `data-id="${o.id}" data-v="${n[0]}"`, 'pri wide2') : ''}</article>`; };
    const cols = [['Preparing', ['awaiting_confirmation', 'confirmed', 'preparing']], ['Ready for Pickup', ['ready']], ['Completed / Served', ['completed']]];
    return head('Order Queue', 'Active dine-in, takeout and barista orders', '<span class="ok">● Live</span>')
      + `<div class="cols3">${cols.map(([t, st]) => { const l = list.filter(o => st.includes(o.status)); return `<section><h3>${t} (${l.length})</h3>${l.map(card).join('') || '<p>No orders.</p>'}</section>`; }).join('')}</div>`;
  },
  async history() {
    const list = await call('/api/staff/history?days=7'), today = new Date().toDateString();
    columns = ['Order #', 'Date & time', 'Customer / type', 'Items', 'Payment', 'Total', 'Status', ''];
    rows = list.map(o => { const state = ['rejected', 'cancelled'].includes(o.status) ? 'Cancelled' : o.paid ? 'Paid' : o.ticket ? 'Credited' : 'Unpaid';
      return { text: [o.queueNumber, o.customerName, o.items, o.ticket].join(' '), tags: [state, new Date(o.createdAt).toDateString() === today && 'today', o.ticket && o.paid && 'settled'],
        csv: [o.queueNumber, time(o.createdAt), o.customerName || 'Walk-in', o.items, o.payment || o.ticket || '', o.total, state],
        cells: [o.queueNumber, time(o.createdAt), `${esc(o.customerName || 'Walk-in')} · ${o.orderType === 'dine_in' ? 'Dine-in' : 'Takeout'}`, esc(o.items), esc(o.paid ? o.payment : o.ticket || '–'), money(o.total), `<span class="st ${state}">${state}</span>`, b('Receipt', 'receipt', `data-id="${o.id}"`)] }; });
    return head('Orders & History', 'Sales and ticket settlements from the last 7 days', b('Export CSV', 'csv', '', 'pri')) + toolbar('Search order #, customer or ticket', [['all', 'All'], ['today', 'Today'], ['Paid', 'Paid'], ['settled', 'Ticket settled'], ['Cancelled', 'Cancelled']]);
  },
  async customers() {
    const d = await call('/api/staff/customers'), top = d.tiers.at(-1).name;
    columns = ['Customer', 'Tier', 'Stamps / points', 'Open ticket balance', 'Visits', ''];
    rows = d.members.map(m => ({ text: [m.name, m.mobile, m.code].join(' '), tags: [m.tier], cells: [`<b>${esc(m.name)}</b><br><small>${esc(m.mobile)} · ${m.code}</small>`, `<span class="tag2">${esc(m.tier)}</span>`,
      `${m.points} pts · ${m.stamps}/${d.needed}${m.stamps >= d.needed ? ' · Reward ready' : ''}<br><progress max="${d.needed}" value="${Math.min(m.stamps, d.needed)}"></progress>`, money(m.balance), m.visits, b(m.stamps >= d.needed ? 'Redeem' : 'Use', 'member', `data-code="${m.code}"`, m.stamps >= d.needed ? 'pri' : 'sec')] }));
    return head('Customers & Loyalty', 'Coffee Club members, tiers, stamps and open tabs', b('+ Add Customer', 'add', '', 'pri'))
      + `<div class="tiles2">${tile('Total members', d.members.length)}${tile(esc(top) + ' tier members', d.members.filter(m => m.tier === top).length, 'Top tier')}${tile('Active rewards', d.members.filter(m => m.stamps >= d.needed).length, 'Ready to claim')}</div>`
      + toolbar('Search name, phone or ID', [['all', 'All'], ...d.tiers.map(t => [t.name, esc(t.name)])]);
  },
  async drawer() {
    const s = await call('/api/staff/shift');
    if (!s) return head('Cash Drawer', 'No shift is open') + `<div class="tl2 narrow2"><label>Starting cash (opening float)<input id="opening" type="number" min="0" step="0.01"></label>${b('Start shift', 'start', '', 'pri wide2')}</div>`;
    return head('Cash Drawer', `Shift opened by ${esc(s.cashier)} at ${time(s.opened_at)}`, b('Open Drawer', 'kick', '', 'pri') + b('End Shift', 'end'))
      + `<div class="tiles2">${tile('Starting cash', money(s.opening))}${tile('Cash sales', money(s.sales))}${tile('Cash in / out', money(s.moves))}${tile('Expected cash', money(s.expected), 'Should be in the drawer')}</div>
      <div class="split"><div class="tl2 scroll"><h3>Drawer activity</h3><table><tbody>${s.log.map(l => `<tr><td>${time(l.at)}</td><td>${esc(l.what)}</td><td>${money(l.amount)}</td><td>${esc(l.who)}</td></tr>`).join('') || '<tr><td>No activity yet.</td></tr>'}</tbody></table></div>
      <div class="tl2"><h3>Quick cash actions</h3>${b('+ Pay In', 'move', 'data-sign="1"', 'pri wide2')}${b('− Pay Out', 'move', 'data-sign="-1"', 'sec wide2')}</div></div>`;
  },
  async reports() {
    const r = await call('/api/staff/report'), max = Math.max(1, ...r.hours.map(h => Number(h.sales)));
    return head('Reports & Analytics', 'Today’s sales, hourly trend and top products', b('Export PDF', 'print', '', 'pri'))
      + `<div class="tiles2">${tile('Gross sales', money(r.sales))}${tile('Total orders', r.completed + r.open, `${r.completed} completed · ${r.open} open`)}${tile('Avg. order value', money(r.completed ? r.sales / r.completed : 0))}${tile('Open ticket value', money(r.tickets.value), `${r.tickets.n} active tickets`)}</div>
      <div class="split"><div class="tl2"><h3>Hourly sales</h3><div class="bars2">${r.hours.map(h => `<div><small>${money(h.sales)}</small><i style="height:${h.sales / max * 140}px"></i><small>${h.h}:00 · ${h.n}</small></div>`).join('') || '<p>No sales yet today.</p>'}</div></div>
      <div class="tl2"><h3>Top selling items</h3>${r.top.map((t, i) => `<div class="between line2"><span>${i + 1}. ${esc(t.name)}<br><small>${t.n} sold</small></span><b>${money(t.sales)}</b></div>`).join('') || '<p>No sales yet today.</p>'}</div></div>`;
  },
  async settings() {
    const admin = user.role === 'admin', sw = (k, t, d) => `<label class="sw"><span><b>${t}</b><br><small>${d}</small></span><input type="checkbox" name="${k}" ${posCfg[k] ? 'checked' : ''} ${admin ? '' : 'disabled'}></label>`;
    return head('Settings', 'Store profile, customer display and tickets', admin ? b('Save Changes', 'save', '', 'pri') : '')
      + `<div class="split rev"><div class="tl2 menu2"><a href="#settings">General Store</a><a href="admin.html">Receipt Printer ↗</a><a href="#drawer">Cash Drawer</a><a href="admin.html">Payment Methods ↗</a><a href="admin.html">Loyalty &amp; Tiers ↗</a><a href="admin.html">Staff &amp; Roles ↗</a></div>
      <form class="tl2" id="cfg"><h3>General store &amp; second screen</h3><label>Branch name<input name="name" value="${esc(settings.name)}" ${admin ? '' : 'disabled'}></label><label>Currency<input value="${esc(settings.currency)}" disabled></label><label>VAT included in prices (%)<input name="vat" type="number" min="0" max="30" step="0.01" value="${Number(settings.vatRate)}" ${admin ? '' : 'disabled'}></label>
        ${sw('secondScreen', 'Enable customer second screen', 'Opens on the first tap at the register')}${sw('celebrations', 'Show tier celebrations', 'Congratulate members on the second screen')}${sw('autoStatement', 'Auto-print ticket statements', 'Print the bill when an order is added to a ticket')}${sw('tickets', 'Allow pay-later tickets', 'Save and settle open tickets')}
        ${admin ? '' : '<p>Only an admin can change these.</p>'}</form></div>`;
  },
};

let current = '';
async function route() {
  const [name, id] = (location.hash.slice(1) || 'register').split('/'), reg = name === 'register' || !views[name];
  document.body.classList.toggle('register', reg); pane.hidden = reg;
  for (const a of $('#side').querySelectorAll('a')) a.classList.toggle('on', a.hash === '#' + (name === 'ticket' ? 'tickets' : reg ? 'register' : name));
  if (current !== name) { pageNo = 1; filter = 'all'; search = ''; current = name; }
  if (innerWidth < 900) document.body.classList.add('nav-off');
  if (reg) return renderCart();
  try {
    if (!settings) await boot();
    if (!pane.dataset.view || pane.dataset.view !== name + id) { pane.innerHTML = skeleton(); pane.dataset.view = name + id; }
    pane.innerHTML = await views[name](id);
    if ($('#grid')) grid();
  } catch (e) { pane.innerHTML = `<p>${esc(e.message)}</p>`; }
}
async function boot() {
  [settings, user, till] = await Promise.all([call('/api/staff/pos-settings'), call('/api/staff/me'), call('/api/staff/till')]);
  posCfg = window.posCfg = settings.pos;
  $('#cashier').textContent = `Cashier: ${user.name}`;
  $('#hold').hidden = !posCfg.tickets;
}
async function badge() {
  const list = await call('/api/staff/tickets').catch(() => null);
  if (list) $('#tcount').textContent = $('#tbadge').textContent = list.length;
}
const prompted = q => { const v = prompt(q)?.trim(); return v || null; };
const amount = q => { const v = prompted(q); if (v === null) return null; if (!/^\d{1,7}(\.\d{1,2})?$/.test(v)) throw new Error('Enter an amount like 500'); return Number(v); };
const does = {
  pg: el => { pageNo = Number(el.dataset.n); grid(); },
  filter: el => { filter = el.dataset.v; pageNo = 1; for (const x of el.parentElement.children) x.classList.toggle('on', x === el); grid(); },
  new: () => { credit = null; location.hash = 'register'; notify('info', 'New ticket', 'Add items, enter a name, then tap Save as Ticket.'); },
  credit: el => { closeEdit(); cart = []; clearPanel(); credit = { id: el.dataset.id, number: el.dataset.num, name: el.dataset.name }; $('#cname').value = credit.name; location.hash = 'register'; },
  async settle(el) {
    const payment = $('#tpay').value, total = Number(el.dataset.total), cash = Number($('#tcash').value);
    if (payment === 'cash' && cash < total) throw new Error('Enter the cash received: at least ' + money(total));
    if (!confirm(payment === 'cash' ? `Settle ${money(total)} in cash?` : `Has ${money(total)} been received on your terminal or phone?`)) return;
    const out = await call(`/api/staff/tickets/${el.dataset.id}/pay`, 'POST', { payment, cash: payment === 'cash' ? cash : 0, expected: total });
    notify('success', `${out.number} paid`, out.change != null ? 'Change ' + money(out.change) : money(out.total));
    screen2.postMessage({ type: 'done', number: out.number, total: out.total, change: out.change, qrSvg: '' });
    await route();
  },
  async statement(el) { await call(`/api/staff/tickets/${el.dataset.id}/print`, 'POST', {}); notify('info', 'Statement sent', 'Printing on the counter printer'); },
  async status(el) {
    const card = el.closest('article'), column = card.closest('section'), to = el.dataset.v;
    el.textContent = 'Saving…'; el.disabled = true;
    if (to === 'ready' || to === 'completed') { el.hidden = true; column.nextElementSibling?.append(card); }
    try { await call(`/api/staff/orders/${el.dataset.id}/status`, 'PATCH', { status: to }); } finally { await route(); }
  },
  async receipt(el) { await call(`/api/staff/orders/${el.dataset.id}/print`, 'POST', { kind: 'receipt' }); notify('info', 'Receipt sent', 'Printing on the counter printer'); },
  csv() {
    const cell = v => '"' + String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
    const text = [['Order', 'Date', 'Customer', 'Items', 'Payment', 'Total', 'Status'], ...rows.map(r => r.csv)].map(r => r.map(cell).join(',')).join('\n');
    Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: 'orders.csv' }).click();
  },
  member: el => { location.hash = 'register'; $('#mcode').value = el.dataset.code; lookup(); },
  add: () => registerCard(),
  async start() { const v = $('#opening').value; if (v === '') throw new Error('Enter the starting cash'); await call('/api/staff/shift', 'POST', { opening: Number(v) }); await route(); },
  async kick() { await call('/api/staff/drawer', 'POST', {}); notify('info', 'Opening drawer', 'This is recorded in the drawer log'); await route(); },
  async move(el) { const v = amount('Amount (₱)'); if (!v) return; const note = prompted('What is it for?'); if (!note) return; await call('/api/staff/shift/move', 'POST', { amount: v * Number(el.dataset.sign), note }); await route(); },
  async end() { const v = amount('Count the drawer. How much cash is in it? (₱)'); if (v === null) return; const out = await call('/api/staff/shift/end', 'POST', { counted: v });
    alert(`Shift closed.\nExpected ${money(out.expected)}\nDifference ${money(out.difference)}`); await route(); },
  print: () => print(),
  async save() {
    const f = new FormData($('#cfg'));
    await call('/api/admin/shop', 'PATCH', { name: f.get('name'), vat_rate: Number(f.get('vat')) || 0, pos: Object.fromEntries(['secondScreen', 'celebrations', 'autoStatement', 'tickets'].map(k => [k, f.has(k)])) });
    await boot(); notify('success', 'Settings saved', 'Customer display and ticket options updated'); await route();
  },
};
let busy = false;
pane.addEventListener('click', async e => {
  const el = e.target.closest('[data-p]');
  if (!el || busy) return;
  busy = true;
  try { await does[el.dataset.p](el); await badge(); } catch (err) { notify('error', 'Not completed', err.message); }
  busy = false;
});
pane.addEventListener('input', e => { if (e.target.id === 'find2') { search = e.target.value.toLowerCase(); pageNo = 1; grid(); } });
const nav = off => { document.body.classList.toggle('nav-off', off); $('#navbtn').setAttribute('aria-expanded', !off); try { localStorage.setItem('nl-pos-nav', off ? '1' : ''); } catch {} };
$('#navbtn').addEventListener('click', () => nav(!document.body.classList.contains('nav-off')));
const leave = async () => { await call('/api/staff/logout', 'POST', {}).catch(() => {}); await window.caches?.delete('nl-pos-v1'); location.href = 'pos-login.html'; };
$('#lock').addEventListener('click', leave); $('#signout').addEventListener('click', leave);
addEventListener('hashchange', route);
// Refresh the queue and ticket list while they are open.
setInterval(() => { badge(); if (['queue', 'tickets'].includes(current) && !busy) route(); }, 8000);
try { nav(innerWidth < 900 || !!localStorage.getItem('nl-pos-nav')); } catch {}
boot().catch(() => {}).finally(() => { badge(); route(); });
