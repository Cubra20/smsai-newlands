// Counter screen: walk-in sales and unpaid site orders. The server recalculates every amount.
let credit = null, editing = null, waiting = [], till = { methods: ['cash'], discounts: [] }, off = null, working = false, vat = 0, me;
const sig = () => JSON.stringify(cart);
const info = l => l.custom ? { name: l.custom.name, price: l.custom.price, options: [] }
  : { name: product(l.productId).name, price: unit(l), options: chosen(l).map(o => o.name + (Number(o.price) ? ` (+${peso(o.price)})` : '')) };
const subtotal = () => editing && sig() === editing.sig ? editing.total : cart.reduce((s, l) => s + Number(info(l).price) * l.quantity, 0);
const offAmount = () => !off ? 0 : off.type === 'percent' ? Math.round(Math.round(subtotal() * 100) * off.value / 100) / 100 : Math.min(off.value, subtotal());
const due = () => Math.max(0, Math.round((subtotal() - offAmount()) * 100) / 100);

$('#drawer').innerHTML = `<h3 id="title">New order</h3>
  <div class="who"><select id="ctype" aria-label="Order type"></select><input id="cname" maxlength="40" placeholder="Customer name" aria-label="Customer name"></div>
  <div class="who"><input id="mcode" placeholder="Scan or type member ID" aria-label="Member ID"><button type="button" class="tl" data-act="register">+ New card</button><label id="rlab" hidden><input type="checkbox" id="redeem"> Free brew</label></div>
  <div id="cart"></div>
  <div class="tools"><select id="disc" aria-label="Discount"></select><button data-act="custom">+ Custom item</button><button data-act="void">Void ticket</button></div>
  <dl id="sums"></dl>
  <div class="quick" id="quick"></div>
  <input id="cash" type="number" min="0" placeholder="Cash received" aria-label="Cash received"><b id="change"></b>
  <div class="methods"></div>
  <input type="hidden" id="pay" value="cash">
  <div class="go"><button data-act="bill" id="bill">Print bill</button><button data-act="place" id="place"></button></div>
  <button data-act="hold" id="hold">Save as ticket (pay later)</button>
  <p id="editbar"><button class="tl" data-act="saveEdit">Save changes</button><button class="tl" data-act="closeEdit">Close site order</button></p>`;

document.body.insertAdjacentHTML('beforeend', '<button id="jump">View ticket</button>');
$('#jump').addEventListener('click', () => $('#drawer').scrollIntoView({ behavior: 'smooth' }));
renderMenu = () => {
  const q = $('#q').value.trim().toLowerCase();
  const cats = [...new Set(menu.map(p => p.category))];
  $('#tabs').innerHTML = ['All', ...cats].map(c => `<button data-act="cat" data-v="${esc(c)}" class="${c === cat ? 'on' : ''}">${esc(c)}${c === 'All' ? ` (${menu.length})` : ''}</button>`).join('');
  $('#items').innerHTML = menu.filter(p => q ? `${p.name} ${p.category}`.toLowerCase().includes(q) : cat === 'All' || p.category === cat).map(p =>
    `<article class="tile ${p.available ? '' : 'out'}" ${p.available ? `data-act="add" data-id="${p.id}"` : ''}><div class="ph">${picture(p)}${p.available ? '' : '<em>Out of stock</em>'}</div><b>${esc(p.name)}</b><span>${money(p.price)}</span>
    ${p.available ? `<button data-act="quick" data-id="${p.id}" aria-label="Quick add ${esc(p.name)}">+ Quick add</button>` : ''}</article>`).join('') || '<p>No products found.</p>';
};
renderCart = () => {
  if (!menu.length) return;
  $('#cart').innerHTML = cart.map((l, i) => { const x = info(l); return `<div class="pline"><div><div class="between"><b>${l.quantity}x ${esc(x.name)}</b><b>${money(x.price * l.quantity)}</b></div>
    <small>${esc([...x.options, l.note && 'Note: ' + l.note].filter(Boolean).join(', '))}</small></div>
    <span class="qty"><button data-act="dec" data-i="${i}" aria-label="Fewer">−</button>${l.quantity}<button data-act="inc" data-i="${i}" aria-label="More">+</button></span><button data-act="removeLine" data-i="${i}" aria-label="Remove ${esc(x.name)}">🗑</button></div>`; }).join('') || '<p class="empty">Tap a product to start an order.</p>';
  const total = due(), row = (k, v, c = '') => `<div class="${c}"><dt>${k}</dt><dd>${v}</dd></div>`;
  $('#title').textContent = editing ? `Current order · Queue ${editing.number}` : 'New walk-in order';
  $('#sums').innerHTML = row('Subtotal', money(subtotal())) + (vat ? row(`VAT ${vat}% (included)`, money(total * vat / (100 + vat))) : '') + row('Service charge', money(0))
    + row('Discount' + (off ? ` (${esc(off.name)})` : ''), '−' + money(offAmount())) + row('TOTAL AMOUNT', money(total), 'grand');
  $('#quick').innerHTML = [...new Set([total, 500, 1000])].filter(v => v >= total && v > 0).map(v => `<button data-act="tender" data-v="${v}">${money(v)}${v === total ? ' exact' : ''}</button>`).join('');
  $('#place').textContent = `Pay ${money(total)} & print receipt`; $('#place').disabled = !cart.length;
  $('#bill').disabled = !editing;
  $('#bill').title = editing ? '' : 'Bills can be printed for saved site orders';
  $('#hold').hidden = !!editing; $('#hold').textContent = credit ? `Credit to ${credit.number} (${credit.name})` : 'Save as Ticket (Pay Later)';
  $('#place').hidden = !!credit; $('#hold').disabled = !cart.length;
  $('#cname').disabled = $('#ctype').disabled = !!editing; $('#editbar').hidden = !editing;
  const names = { cash: '💵 Cash', card: '💳 Card', gcash: '📱 GCash / Maya', qrpay: '▦ QR Pay' };
  $('.methods').innerHTML = till.methods.map(v => `<button data-act="method" data-v="${v}" class="${v === $('#pay').value ? 'on' : ''}">${names[v]}</button>`).join('');
  $('#disc').innerHTML = '<option value="">No discount</option>' + till.discounts.map(d => `<option value="${esc(d.id)}" ${off?.id === d.id ? 'selected' : ''}>${esc(d.name)} (${d.type === 'percent' ? d.value + '%' : peso(d.value)})</option>`).join('');
  if (!editing) keep(CART, cart);
  $('#jump').textContent = `View ticket (${cart.length}) · ${money(total)} ↓`;
  if (cart.length || lastShown.type === 'cart') show({ type: 'cart', total, subtotal: subtotal(), discount: offAmount(), ...context(),
    lines: cart.map(l => ({ name: info(l).name, options: info(l).options, note: l.note, img: l.custom ? '' : picture(product(l.productId)), quantity: l.quantity, amount: info(l).price * l.quantity })) });
  change();
};
change = () => {
  const cash = $('#pay').value === 'cash', got = Number($('#cash').value);
  $('#cash').hidden = $('#quick').hidden = !cash;
  $('#change').textContent = cash && cart.length && $('#cash').value && got >= due() ? 'Change: ' + money(got - due()) : '';
};
$('#cash').addEventListener('input', () => change());
$('#disc').addEventListener('change', e => { off = till.discounts.find(d => d.id === e.target.value) || null; renderCart(); });
async function loadTill() {
  till = await api('/api/staff/till');
  if (!till.methods.includes($('#pay').value)) $('#pay').value = till.methods[0];
  off = till.discounts.find(d => d.id === off?.id) || null;
  renderCart();
}

const context = () => ({ orderType: $('#ctype').value, point: editing?.point || '', number: editing?.number || '', qrSvg: editing?.qrSvg || '' });
$('#ctype').addEventListener('change', () => renderCart());
const card = () => ({ member: member?.code || null, redeem: !!member && $('#redeem').checked });
let member = null;
async function lookup() {
  const code = $('#mcode').value.trim().toUpperCase(); member = null; $('#rlab').hidden = true; $('#redeem').checked = false;
  if (!code) return;
  try {
    member = { ...await api('/api/staff/members/' + encodeURIComponent(code)), code };
    $('#rlab').hidden = member.stamps < member.needed;
    congratulate(code);
    notify('success', member.name, `${member.stamps} of ${member.needed} stamps${member.stamps >= member.needed ? ' · free brew available' : ''}`);
  } catch (e) { notify('error', 'Member not found', e.message); }
}
$('#mcode').addEventListener('change', lookup);
$('#redeem').addEventListener('change', () => notify('info', $('#redeem').checked ? 'Free brew will be applied' : 'Free brew removed', 'The most expensive drink is taken off when you pay.'));
const clearPanel = () => { member = null; $('#mcode').value = ''; $('#rlab').hidden = true; $('#redeem').checked = false; off = null; $('#cash').value = $('#cname').value = ''; $('#pay').value = till.methods[0]; };
function closeEdit() { if (!editing) return; cart = editing.walkIn; editing = null; clearPanel(); renderCart(); drawQueue(); }
function openOrder(id) {
  const o = waiting.find(x => x.id === id);
  if (!o || !menu.length) return;
  const walkIn = editing ? editing.walkIn : cart;
  clearPanel(); $('#cname').value = o.customerName || ''; $('#ctype').value = o.orderType;
  const lines = o.items.map(i => !i.productId ? { custom: { name: i.name, price: Number(i.price) }, quantity: i.quantity, note: i.note }
    : product(i.productId) && { productId: i.productId, quantity: i.quantity, note: i.note, options: product(i.productId).modifierGroups.flatMap(g => g.options).filter(x => i.options.includes(x.name)).map(x => x.id) }).filter(Boolean);
  if (lines.length < o.items.length) toast('An item is no longer on the menu and was left out');
  cart = lines;
  editing = { id, walkIn, point: o.point, number: o.queueNumber, revision: o.revision, total: Number(o.total), sig: lines.length < o.items.length ? '' : sig() };
  renderCart(); drawQueue();
  api(`/api/staff/orders/${id}/qr`).then(r => { if (editing?.id === id) { editing.qrSvg = r.qrSvg; renderCart(); } }).catch(() => {});
}
async function saveEdit() {
  if (!editing || sig() === editing.sig) return;
  if (!cart.length) throw new Error('The order is empty. Cancel it on the order board instead.');
  const out = await api(`/api/staff/orders/${editing.id}/edit`, { revision: editing.revision, items: cart });
  Object.assign(editing, { revision: out.revision, total: Number(out.total), sig: sig() });
  renderCart(); notify('success', 'Changes saved', 'Order ' + editing.number);
}
async function pay() {
  if (!cart.length) return;
  const payment = $('#pay').value, cash = Number($('#cash').value);
  if (card().redeem && !confirm(`Free brew for ${member.name}. Check this is the customer, then continue.`)) return;
  if (payment === 'cash' && !card().redeem && !(cash >= due())) throw new Error('Enter the cash received: at least ' + money(due()));
  if (payment !== 'cash' && !confirm(`Has the ${money(due())} payment been received on your terminal or phone?`)) return;
  const where = context();
  let out;
  if (editing) {
    await saveEdit();
    out = await api(`/api/staff/orders/${editing.id}/pay`, { revision: editing.revision, payment, cash: payment === 'cash' ? cash : 0, discount: off?.id || null, ...card() });
    closeEdit();
  } else {
    const body = { name: $('#cname').value.trim() || null, orderType: $('#ctype').value, items: cart, payment, discount: off?.id || null, ...card() };
    // Retrying the same sale keeps the same key, so it cannot be charged twice.
    let p = load('nl-pending', {});
    if (p.body !== JSON.stringify(body)) p = { body: JSON.stringify(body), key: crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ Math.random() * 16 >> c / 4).toString(16)) };
    keep('nl-pending', p);
    out = await api('/api/staff/pos', body, { 'Idempotency-Key': p.key });
    out.change = payment === 'cash' ? cash - Number(out.total) : null;
    keep('nl-pending', {}); cart = []; clearPanel(); renderCart();
  }
  show({ type: 'done', ...where, number: out.queueNumber, total: out.total, change: out.change, qrSvg: out.qrSvg });
  notify('success', `Order ${out.queueNumber} paid`, out.change != null ? 'Change ' + money(out.change) : money(out.total));
  await loadQueue();
}
async function hold() {
  if (!cart.length) return;
  if (!credit && !$('#cname').value.trim()) { $('#cname').focus(); throw new Error('Enter the customer name for the ticket'); }
  const body = { name: credit?.name || $('#cname').value.trim(), orderType: $('#ctype').value, items: cart, hold: true, ticketId: credit?.id || null, member: card().member };
  let p = load('nl-pending', {});
  if (p.body !== JSON.stringify(body)) p = { body: JSON.stringify(body), key: crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ Math.random() * 16 >> c / 4).toString(16)) };
  keep('nl-pending', p);
  const out = await api('/api/staff/pos', body, { 'Idempotency-Key': p.key });
  keep('nl-pending', {}); cart = []; clearPanel(); renderCart();
  notify('success', credit ? `Added to ${credit.number}` : 'Ticket opened', `Order ${out.queueNumber} sent to the barista`);
  if (credit) { const id = credit.id; credit = null; renderCart(); location.hash = 'ticket/' + id; }
  await loadQueue();
}
// Shows the congratulations on the customer screen. Automatic ones wait until no order is on it.
async function congratulate(code) {
  if (!code && cart.length) return;
  if (window.posCfg && !posCfg.celebrations) return;
  const c = await api('/api/staff/celebrate', { code: code || null }).catch(() => null);
  if (c) { screen2.postMessage({ type: 'tier', ...c }); notify('alert', `${c.name} reached ${c.tier.name}`, 'Shown on the customer screen'); }
}
// One action at a time, so a double tap cannot send twice.
const guard = fn => async b => {
  if (working) return;
  working = true;
  try { await fn(b); } catch (e) { notify('error', 'Not completed', e.message); await loadTill().catch(() => {}); await loadQueue(); }
  working = false;
};
const ask = (label, check) => { const v = prompt(label)?.trim(); return v && check(v) ? v : null; };
Object.assign(acts, {
  register: () => registerCard(),
  place: guard(pay), hold: guard(hold), saveEdit: guard(saveEdit), closeEdit, openOrder: b => openOrder(b.dataset.id),
  quick: b => {
    const p = product(+b.dataset.id);
    cart.push({ productId: p.id, quantity: 1, note: '', options: p.modifierGroups.flatMap(g => g.options.slice(0, g.min).map(o => o.id)) });
    renderCart();
  },
  method: b => { $('#pay').value = b.dataset.v; renderCart(); },
  tender: b => { $('#cash').value = b.dataset.v; change(); },
  custom: () => {
    const name = ask('Item name', x => x.length <= 40), price = name && ask('Price for one (₱)', x => /^\d{1,5}(\.\d{1,2})?$/.test(x));
    if (price) { cart.push({ custom: { name, price: Number(price) }, quantity: 1, note: '' }); renderCart(); }
  },
  void: () => {
    if (credit) { credit = null; cart = []; clearPanel(); return renderCart(); }
    if (editing) return closeEdit();
    if (cart.length && confirm('Clear this ticket?')) { cart = []; clearPanel(); renderCart(); }
  },
  bill: guard(async () => { await saveEdit(); await api(`/api/staff/orders/${editing.id}/print`, { kind: 'receipt' }); notify('info', 'Bill sent', 'Sent to the counter printer'); }),
});

function drawQueue() {
  $('#queue').innerHTML = waiting.length ? `<div class="sites"><b>Site orders to pay (${waiting.length})</b><div>${waiting.map(o =>
    `<button class="${editing?.id === o.id ? 'on' : ''}" data-act="openOrder" data-id="${esc(o.id)}"><b>${esc(o.queueNumber)}</b> · ${money(o.total)}<small>${esc([o.point, o.customerName].filter(Boolean).join(' · ') || (o.tab ? 'Ticket' : 'QR order'))}</small></button>`).join('')}</div></div>` : '';
}
async function loadQueue() {
  try {
    waiting = (await api('/api/staff/orders')).filter(o => !o.paid && !o.ticketId && ['awaiting_confirmation', 'confirmed', ...(o.tab ? ['preparing', 'ready'] : [])].includes(o.status));
    congratulate();
    if (editing && !waiting.some(o => o.id === editing.id)) { toast(`Order ${editing.number} was handled elsewhere`); closeEdit(); }
    drawQueue();
    const p = await api('/api/staff/print-status');
    $('#printer').textContent = p.stuck ? `▲ ${p.stuck} not printed` : '● Connected';
    $('#printer').className = p.stuck ? 'bad' : ''; $('#printer').title = p.error || '';
  } catch (e) { if (e.status === 401) location.href = 'pos-login.html'; else { $('#printer').textContent = '○ Offline'; $('#printer').className = 'bad'; } }
}
$('#q').addEventListener('keydown', e => {
  const o = e.key === 'Enter' && waiting.find(x => x.queueNumber.toLowerCase() === $('#q').value.trim().toLowerCase());
  if (o) { $('#q').value = ''; openOrder(o.id); renderMenu(); }
});
const clock = () => $('#time').textContent = new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
clock(); setInterval(clock, 15000);
// shop.js loads the menu; finish setting up once it has arrived.
const ready = setInterval(() => {
  if (!menu.length) return;
  clearInterval(ready); cat = 'All'; vat = Number(shop.vatRate) || 0; loadTill(); $('#shopname').textContent = 'Register · ' + shop.name; renderMenu(); renderCart();
}, 100);
const live = new EventSource('/api/staff/events');
live.onmessage = live.onopen = loadQueue;
setInterval(loadQueue, 10000);
loadQueue();
