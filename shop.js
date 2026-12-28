// Customer pages: menu, My Order, checkout and contact form. Prices shown here are estimates; the server decides.
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const peso = n => '₱' + Number(n).toLocaleString('en-PH');
const money = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const page = document.body.dataset.page, POS = page === 'pos', CART = POS ? 'nl-pos-cart' : 'nl-cart';
// Old printed codes point at menu.html: send them to the ordering page.
if (page === 'menu' && new URLSearchParams(location.search).has('qr')) location.replace('order.html' + location.search);
// The counter screen tells the customer screen what to show.
const screen2 = POS ? new BroadcastChannel('nl-pos') : null;
let lastShown = { type: 'cart', lines: [], total: 0 };
const show = m => { lastShown = m; screen2?.postMessage(m); };
if (screen2) screen2.onmessage = e => { if (e.data === 'hello') screen2.postMessage(lastShown); };
const qr = new URLSearchParams(location.search).get('qr');
if (qr) keep('nl-qr', qr);
let menu = [], shop = {}, cart = load(CART, []), cat = '', full = page === 'order' || page === 'menu' || POS, adding, sending = false, timer;

function toast(msg, type = 'warning', title = 'Please check') { notify(type, title, msg); }
async function api(url, body, headers = {}) {
  const r = await fetch(url, body && { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: r.status });
  return data;
}

const product = id => menu.find(p => p.id === id);
const chosen = l => product(l.productId).modifierGroups.flatMap(g => g.options).filter(o => l.options.includes(o.id));
const unit = l => Number(product(l.productId).price) + chosen(l).reduce((s, o) => s + Number(o.price), 0);

function picture(p) {
  const dir = `images/${p.category === 'Meals' ? 'meal' : p.category.toLowerCase()} collections/`, name = p.name.toLowerCase();
  const names = [...new Set([name, name.replace(/ (latte|frappe|fizz)$/, '')])];
  const list = names.flatMap(n => ['jpg', 'png', 'jpeg', 'webp'].flatMap(x => [`${n}.${x}`, `${n}.${x}.${x}`])).map(f => encodeURI(dir + f));
  if (p.image_path) list.unshift(p.image_path);
  return `<img src="${esc(list[0])}" data-next="${esc(JSON.stringify(list.slice(1)))}" alt="${esc(p.name)}">`;
}
// A missing picture tries the next file name, then the logo.
document.addEventListener('error', e => {
  const im = e.target; if (!im.dataset?.next) return;
  const list = JSON.parse(im.dataset.next), next = list.shift();
  if (next) im.dataset.next = JSON.stringify(list); else { delete im.dataset.next; im.className = 'none'; }
  if (next) im.src = next;
}, true);

function renderCart() {
  $('#count').textContent = cart.reduce((s, l) => s + l.quantity, 0);
  $('#cart').innerHTML = cart.map((l, i) => `<div class="line"><div>${esc(product(l.productId).name)}<small>${esc([...chosen(l).map(o => o.name), l.note].filter(Boolean).join(', '))} · ${peso(unit(l))}</small></div>
    <div class="qty"><button data-act="dec" data-i="${i}" aria-label="Fewer">−</button>${l.quantity}<button data-act="inc" data-i="${i}" aria-label="More">+</button></div></div>`).join('') || '<p><small>Your order is empty.</small></p>';
  $('#ctotal').textContent = peso(cart.reduce((s, l) => s + unit(l) * l.quantity, 0));
  if (page === 'order') {
    $('#cart').innerHTML = `<h5>Your items (${cart.length})</h5>` + (cart.map((l, i) => { const p = product(l.productId);
      return `<div class="citem"><div class="ph">${picture(p)}</div><div><div class="between"><b>${l.quantity}x ${esc(p.name)}</b><b>${money(unit(l) * l.quantity)}</b></div><small>${esc([...chosen(l).map(o => o.name), l.note].filter(Boolean).join(' · '))}</small>
        <div><button class="tl" data-act="editLine" data-i="${i}">Edit</button><button class="tl" data-act="removeLine" data-i="${i}">Remove</button></div></div></div>`; }).join('') || '<p>Your cart is empty.</p>');
    const total = money(cart.reduce((s, l) => s + unit(l) * l.quantity, 0));
    $('#ctotal').textContent = total; $('#place').textContent = 'Place Order · ' + total; $('#place').disabled = !cart.length;
  }
  keep(CART, cart);
  if (POS && menu.length && (cart.length || lastShown.type === 'cart')) show({ type: 'cart', total: cart.reduce((s, l) => s + unit(l) * l.quantity, 0),
    lines: cart.map(l => ({ name: product(l.productId).name, options: chosen(l).map(o => o.name).join(', '), quantity: l.quantity, amount: unit(l) * l.quantity })) });
  if (POS) change();
  const bar = $('#bar');
  if (bar) { bar.hidden = !cart.length; bar.textContent = `View cart (${$('#count').textContent}) · ${$('#ctotal').textContent}`; }
}
function change() {
  const due = cart.reduce((s, l) => s + unit(l) * l.quantity, 0), got = Number($('#cash').value);
  $('#change').textContent = $('#pay').value === 'cash' && got >= due && cart.length ? 'Change: ' + peso(got - due) : '';
}

function renderMenu() {
  if (!$('#items')) return;
  const q = $('#q').value.trim().toLowerCase();
  const list = menu.filter(p => q ? `${p.name} ${p.category}`.toLowerCase().includes(q) : cat === 'All' || p.category === cat);
  $('#items').classList.toggle('grid', full || !!q);
  $('#tabs').innerHTML = [...(page === 'order' || page === 'menu' ? ['All'] : []), ...new Set(menu.map(p => p.category))].map(c => `<button data-act="cat" data-v="${esc(c)}" class="${!q && c === cat ? 'on' : ''}">${esc(c)}</button>`).join('');
  if (page === 'order') {
    const row = p => `<article class="row ${p.available ? '' : 'out'}" data-act="${p.available ? 'add' : 'unavail'}" data-id="${p.id}"><div class="ph">${picture(p)}</div><div><h4>${esc(p.name)}</h4><p>${esc(p.description || p.category)}</p>
      <div><b>${money(p.price)}</b>${p.available ? '' : '<span class="soldout">Out of stock</span>'}<button class="add" data-act="add" data-id="${p.id}" aria-label="Add ${esc(p.name)}" ${p.available ? '' : 'disabled'}>+</button></div></div></article>`;
    $('#items').innerHTML = [...new Set(list.map(p => p.category))].map(c => { const g = list.filter(p => p.category === c);
      return `<h3 class="sec">${esc(c)}<small>(${g.length})</small></h3>` + g.map(row).join(''); }).join('') || '<p>No items found.</p>';
    return;
  }
  $('#items').innerHTML = list.map(p => `<article class="card ${p.available ? '' : 'out'}">${picture(p)}${p.available ? '' : '<span class="badge">Sold out</span>'}
    <div class="glass"><small>${esc(p.category)}</small><h4>${esc(p.name)}</h4><small>${esc(p.description)}</small><span>${peso(p.price)}</span>
    <button class="plus" data-act="add" data-id="${p.id}" aria-label="Add ${esc(p.name)}" ${p.available ? '' : 'disabled'}>+</button></div></article>`).join('') || '<p class="note">No items found.</p>';
}

let editAt = -1;
function sheetTotal() {
  const extra = [...$('#db').querySelectorAll('input:checked')].reduce((s, x) => s + Number(x.dataset.price), 0);
  $('#dlg button[value=ok]').textContent = `${editAt < 0 ? 'Add to Cart' : 'Update item'} · ${money((Number(adding.price) + extra) * $('#iq').value)}`;
  $('#icount').textContent = $('#in').value.length + ' / 100';
}
function openAdd(p, at = -1) {
  adding = p; editAt = at; const line = cart[at];
  $('#dt').textContent = p.name;
  $('#db').innerHTML = `<div class="phead"><div class="ph">${picture(p)}</div><div><p>${esc(p.description || p.category)}</p><b>${money(p.price)}</b></div></div>` + p.modifierGroups.map(g => {
    const one = g.min === 1 && g.max === 1;
    return `<fieldset><legend>${esc(g.name.replace(/ \(.*\)/, ''))}<span>${g.min ? 'Required' : 'Optional'}</span></legend><div class="opts">` + g.options.map((o, i) => `<label class="opt"><input type="${one ? 'radio' : 'checkbox'}" name="g${g.id}" value="${o.id}" data-price="${o.price}" ${(line ? line.options.includes(o.id) : one && !i) ? 'checked' : ''}>${esc(o.name)}${Number(o.price) ? ' (+' + peso(o.price) + ')' : ''}</label>`).join('') + '</div></fieldset>';
  }).join('') + `<label for="in">Special instructions</label><input id="in" maxlength="100" placeholder="Less ice, no straw…" value="${esc(line?.note || '')}"><small id="icount"></small>
    <div class="stepper"><button type="button" data-act="less" aria-label="Fewer">−</button><input id="iq" readonly aria-label="Quantity" value="${line?.quantity || 1}"><button type="button" data-act="more" aria-label="More">+</button></div>`;
  sheetTotal(); $('#dlg').showModal();
}

async function place() {
  if (sending) return;
  if (!cart.length) return toast('Add something to your order first');
  const mobile = $('#cmobile').value.replace(/[\s-]/g, '');
  if (mobile && !/^(\+63|0)9\d{9}$/.test(mobile)) return toast('Enter a mobile number like 09171234567, or leave it empty');
  let card = null; try { card = localStorage.getItem('nl-card'); } catch {}
  const body = { memberToken: POS ? null : card, qr: POS ? null : load('nl-qr', null), name: $('#cname').value.trim() || null, mobile: mobile || null, smsOptIn: !POS && !!$('#smsok')?.checked, orderType: $('#ctype').value, note: $('#onote')?.value.trim() || '', items: cart };
  if (POS) {
    body.payment = $('#pay').value;
    const due = cart.reduce((s, l) => s + unit(l) * l.quantity, 0);
    if (body.payment === 'cash' && !(Number($('#cash').value) >= due)) return toast('Enter the cash received');
  }
  // The same order keeps the same key, so a retry cannot create a second order.
  let pending = load('nl-pending', {});
  if (pending.body !== JSON.stringify(body)) pending = { key: crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)), body: JSON.stringify(body) };
  keep('nl-pending', pending);
  sending = true; $('#place').disabled = true;
  try {
    const out = await api(POS ? '/api/staff/pos' : '/api/shops/1/orders', body, { 'Idempotency-Key': pending.key });
    cart = []; keep(CART, cart); keep('nl-pending', {});
    if (POS) {
      const change = body.payment === 'cash' ? Number($('#cash').value) - Number(out.total) : null;
      show({ type: 'done', number: out.queueNumber, total: out.total, change, qrSvg: out.qrSvg });
      $('#cash').value = $('#cname').value = ''; renderCart(); sending = false; $('#place').disabled = false;
      return toast(`Order ${out.queueNumber} sent to the board` + (change != null ? ` · change ${peso(change)}` : ''));
    }
    keep('nl-last', out.token);
    keep('nl-history', [{ token: out.token, number: out.queueNumber, at: Date.now() }, ...load('nl-history', [])].slice(0, 20));
    location.href = 'track.html#' + out.token;
  } catch (e) { if (/QR code/.test(e.message)) keep('nl-qr', null); toast(e.message, 'error', 'Order not placed'); sending = false; $('#place').disabled = false; }
}

document.body.insertAdjacentHTML('beforeend', `<div id="scrim" data-act="drawer"></div>
  <aside id="drawer" aria-label="My order"><div class="dh"><h3>My Order</h3><button class="ghost" data-act="drawer">Close</button></div><div id="cart"></div>
  <label for="cname">Name (optional)</label><input id="cname" maxlength="40"><label for="cmobile">Mobile (optional)</label><input id="cmobile" type="tel" maxlength="16">
  <label for="ctype">Order type</label><select id="ctype"></select><p><small id="terms"></small></p>
  <div class="total"><span>Estimated total</span><span id="ctotal"></span></div><button id="place" class="pill dark wide" data-act="place">Place order</button>
  ${load('nl-last') ? `<p><a href="track.html#${esc(load('nl-last'))}">View my last order</a></p>` : ''}</aside>`);

if (POS) {
  $('#ctotal').parentElement.insertAdjacentHTML('afterend', '<label for="pay">Payment</label><select id="pay"><option value="cash">Cash</option><option value="gcash">GCash</option><option value="card">Card</option></select><label for="cash">Cash received</label><input id="cash" type="number" min="0"><h3 id="change"></h3>');
  $('#place').textContent = 'Charge and send';
  $('#cash').addEventListener('input', change); $('#pay').addEventListener('change', change);
  // Browsers only open a window after a click, so the customer screen opens on the first one.
  let opened = false;
  const openScreen = () => { opened = !!window.open('display.html', 'nl-display', 'width=900,height=700'); if (!opened) toast('Allow pop-ups to open the customer screen'); };
  document.addEventListener('click', e => { if (e.target.closest('#screenbtn') || (!opened && window.posCfg?.secondScreen)) openScreen(); });
  fetch('/api/staff/me').then(r => { if (!r.ok) location.href = 'pos-login.html'; });
}
if (page === 'order') {
  $('#drawer .dh').innerHTML = '<button class="tl" data-act="drawer" aria-label="Back to menu">←</button><h3>Your Order</h3><button class="tl" data-act="clear">Clear cart</button>';
  $('label[for="ctype"]').textContent = 'Order type';
  $('#ctype').insertAdjacentHTML('afterend', '<div class="seg" id="seg"></div><p id="where"></p>');
  $('#terms').parentElement.insertAdjacentHTML('beforebegin', '<div class="pay"><div class="between"><b>Pay at the counter</b><span>UNPAID</span></div><small id="paynote">Pay when you give your queue number.</small></div>');
  $('#place').insertAdjacentHTML('afterend', '<p><small>You get your queue number after placing the order. Totals are checked again by the shop.</small></p>');
}
function segments() {
  if ($('#seg')) $('#seg').innerHTML = [...$('#ctype').options].map(o => `<button type="button" data-act="type" data-v="${o.value}" class="${o.selected ? 'on' : ''}" aria-pressed="${o.selected}">${o.textContent}</button>`).join('');
}
const acts = {
  unavail: b => toast(product(+b.dataset.id).name + ' is currently out of stock', 'error', 'Item Unavailable'),
  type: b => { $('#ctype').value = b.dataset.v; segments(); },
  clear: () => { if (confirm('Remove everything from your cart?')) { cart = []; renderCart(); } },
  editLine: b => openAdd(product(cart[b.dataset.i].productId), Number(b.dataset.i)),
  removeLine: b => { cart.splice(b.dataset.i, 1); renderCart(); },
  less: () => { $('#iq').value = Math.max(1, $('#iq').value - 1); sheetTotal(); },
  more: () => { $('#iq').value = Math.min(20, Number($('#iq').value) + 1); sheetTotal(); },
  drawer: () => document.body.classList.toggle('drawer-open'),
  inc: b => { const l = cart[b.dataset.i]; if (l.quantity < 20) l.quantity++; renderCart(); },
  dec: b => { if (!--cart[b.dataset.i].quantity) cart.splice(b.dataset.i, 1); renderCart(); },
  cat: b => { cat = b.dataset.v; $('#q').value = ''; renderMenu(); },
  add: b => openAdd(product(+b.dataset.id)),
  full: b => { full = !full; b.textContent = full ? 'Show less' : 'View Full Menu'; renderMenu(); },
  prev: () => $('#items').scrollBy({ left: -460, behavior: 'smooth' }),
  next: () => $('#items').scrollBy({ left: 460, behavior: 'smooth' }),
  place
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) acts[b.dataset.act]?.(b); });
$('#q')?.addEventListener('input', renderMenu);
$('#dlg')?.addEventListener('input', sheetTotal);
$('#dlg')?.addEventListener('close', () => {
  if ($('#dlg').returnValue !== 'ok') return;
  const options = [...$('#db').querySelectorAll('input:checked')].map(x => +x.value);
  const quantity = Math.min(20, Math.max(1, Math.floor(+$('#iq').value) || 1));
  const line = { productId: adding.id, quantity, options, note: $('#in').value.trim() };
  if (editAt < 0) cart.push(line); else cart[editAt] = line;
  $('#dlg').returnValue = ''; renderCart(); if (editAt < 0) notify('success', 'Added to Cart', `${line.quantity}x ${adding.name} · ${money(unit(line) * line.quantity)}`, POS ? {} : { label: 'View Cart', run: () => document.body.classList.add('drawer-open') });
});
$('#cform')?.addEventListener('submit', async e => {
  e.preventDefault();
  try { await api('/api/messages', { name: $('#cn').value, email: $('#ce').value, body: $('#cm').value }); e.target.reset(); toast('Thank you!', 'success', 'Message sent'); }
  catch (err) { toast(err.message, 'error', 'Not sent'); }
});
if (document.body.dataset.page === 'home') {
  const solid = () => $('#nav').classList.toggle('solid', scrollY > 40);
  addEventListener('scroll', solid, { passive: true }); solid();
}

api('/api/shops/1/menu').then(d => {
  menu = d.products; shop = d.shop; cat = page === 'order' || page === 'menu' ? 'All' : menu[0]?.category;
  if (page === 'order') {
    $('#branch').textContent = '☕ ' + shop.name;
    const code = load('nl-qr', null);
    if (code) api('/api/shops/1/qr/' + encodeURIComponent(code)).then(r => { $('#table').textContent = r.label; if ($('#where')) $('#where').textContent = 'Ordering from: ' + r.label; }).catch(() => {});
  }
  cart = cart.filter(l => l.custom || product(l.productId));
  $('#ctype').innerHTML = shop.orderTypes.map(t => `<option value="${t}">${t === 'dine_in' ? 'Dine in' : 'Pickup'}</option>`).join('');
  $('#terms').textContent = shop.pickupNote + (shop.prepMinutes ? ` About ${shop.prepMinutes} minutes.` : '');
  renderCart(); renderMenu(); segments();
  if (page === 'order' && shop.smsEnabled) $('#cmobile').insertAdjacentHTML('afterend', '<label><input type="checkbox" id="smsok">Text me when my order is ready (enter your number above)</label>');
}).catch(() => {
  $('#place').disabled = true;
  if ($('#items')) $('#items').innerHTML = '<p class="note">The menu is unavailable right now. Please reload or order at the counter.</p>';
});
