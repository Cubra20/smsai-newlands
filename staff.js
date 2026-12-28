// Staff screen. The server checks every permission; hiding buttons here is only for convenience.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const LABEL = { awaiting_confirmation: 'New', confirmed: 'Confirmed', preparing: 'Preparing', ready: 'Ready', completed: 'Completed', rejected: 'Rejected', cancelled: 'Cancelled' };
const NEXT = { awaiting_confirmation: ['confirmed', 'Confirm'], confirmed: ['preparing', 'Start preparing'], preparing: ['ready', 'Mark ready'], ready: ['completed', 'Complete'] };
let user, orders = [], products = [], seen, events, audio, busy = false;

async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: body && { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && user) signedOut();
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function signedOut() { user = null; seen = null; events?.close(); $('#manage').hidden = true; $('#gate').hidden = false; }
function signedIn(u) {
  user = u; $('#gate').hidden = true; $('#manage').hidden = false;
  $('#who').textContent = `${u.name} · ${u.role}`;
  $('[data-v="stock"]').hidden = u.role === 'staff';
  events = new EventSource('/api/staff/events');
  events.onmessage = events.onopen = refresh;
  refresh();
}
function beep() {
  if (!audio) return;
  const o = audio.createOscillator(); o.frequency.value = 880; o.connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.25);
}

async function refresh() {
  if (!user) return;
  try {
    orders = await api('/api/staff/orders');
    const fresh = orders.filter(o => o.status === 'awaiting_confirmation').map(o => o.id);
    if (seen && fresh.some(i => !seen.has(i))) { beep(); notify('info', 'New order', 'A new order is waiting in the queue'); }
    seen = new Set(fresh);
    const calls = await api('/api/staff/calls');
    for (const c of calls) if (!called.has(c.id)) { called.add(c.id); beep(); notify('warning', `${c.label} is calling`, 'Please assist this table'); }
    $('#calls').innerHTML = calls.map(c => `<button class="ghost" data-act="answered" data-id="${c.id}">🛎 ${esc(c.label)} · Done</button>`).join('');
    $('#net').textContent = ''; $('#conn').textContent = '● Connected'; render();
  } catch (e) { if (!$('#net').textContent) notify('warning', 'Reconnecting…', 'Live updates paused'); $('#conn').textContent = '○ Offline'; $('#net').textContent = 'Not up to date: ' + e.message; }
}

let view = 'all';
const GROUPS = { all: ['All active', 'awaiting_confirmation', 'confirmed', 'preparing', 'ready'], awaiting_confirmation: ['New', 'awaiting_confirmation'], confirmed: ['Confirmed', 'confirmed'],
  preparing: ['Preparing', 'preparing'], ready: ['Ready', 'ready'], done: ['Done', 'completed'], closed: ['Closed', 'rejected', 'cancelled'] };
const mins = o => Math.max(0, Math.floor((Date.now() - new Date(o.createdAt)) / 60000));
const who = o => [o.orderType === 'dine_in' ? 'Dine-in' : 'Pickup', o.point, o.customerName].filter(Boolean).map(esc).join(' · ');
function card(o) {
  const btn = (status, label, cls) => `<button class="${cls}" data-act="status" data-id="${o.id}" data-v="${status}">${label}</button>`;
  const next = NEXT[o.status];
  const main = !next ? '' : !o.paid && ((o.status === 'confirmed' && !o.tab) || o.status === 'ready') ? '<a class="act" href="pos.html">Take payment</a>'
    : btn(next[0], '✓ ' + (o.status === 'ready' ? 'Mark completed' : next[1]), o.status === 'preparing' ? 'act go' : o.status === 'ready' ? 'act plain' : 'act');
  const late = next && o.status !== 'ready' && mins(o) >= 10;
  return `<article class="qc"><div class="between"><h3>${esc(o.queueNumber)}</h3><span class="ago">${mins(o)}m ago ${late ? '<em class="late">● OVERDUE</em>' : ''}</span></div>
    <p>${who(o)} · ${o.paid ? 'Paid' : 'Unpaid'}</p>
    <ul>${o.items.map(i => `<li><div class="between"><b>${i.quantity}x ${esc(i.name)}</b><b>₱${Number(i.lineTotal).toFixed(2)}</b></div><small>${esc(i.options.join(' · '))}</small>${i.note ? `<mark>“${esc(i.note)}”</mark>` : ''}</li>`).join('')}</ul>
    <div class="reprint"><button class="tl" data-act="print" data-id="${o.id}" data-v="receipt">Print receipt</button><button class="tl" data-act="print" data-id="${o.id}" data-v="kitchen">Print ticket</button></div><div class="actions">${main}${o.status === 'awaiting_confirmation' ? btn('rejected', 'Reject', 'act plain') : ''}</div>${next && o.status !== 'awaiting_confirmation' && user.role !== 'staff' ? btn('cancelled', 'Cancel order', 'link') : ''}</article>`;
}
function board() {
  const column = (title, list, ready) => `<section class="${ready ? 'rd' : 'pr'}"><h4>${title} <small>${list.length} orders</small></h4><div>${list.map(o =>
    `<article><h3>${esc(o.queueNumber)}</h3>${ready ? '<b>✓ Please proceed to the counter</b>' : ''}<p>${who(o)}</p><small>${esc(o.items.map(i => i.quantity + 'x ' + i.name).join(', '))}</small></article>`).join('')}</div></section>`;
  return column('PREPARING', orders.filter(o => o.status === 'preparing' || (o.status === 'confirmed' && o.paid)), false) + column('READY FOR PICKUP', orders.filter(o => o.status === 'ready'), true);
}
function render() {
  const tv = document.body.classList.contains('tv'), q = $('#find').value.trim().toLowerCase();
  const inView = (k, o) => GROUPS[k].slice(1).includes(o.status);
  $('#chips').innerHTML = Object.entries(GROUPS).map(([k, [label]]) => `<button data-act="view" data-v="${k}" class="${k === view ? 'on' : ''}">${label}${['done', 'closed'].includes(k) ? '' : ` (${orders.filter(o => inView(k, o)).length})`}</button>`).join('');
  $('#orders').className = tv ? 'status' : view === 'all' ? 'board' : 'cards';
  if (tv) { $('#clock').textContent = new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' }); $('#orders').innerHTML = board(); return; }
  const shown = orders.filter(o => !q || `${o.queueNumber} ${o.customerName || ''}`.toLowerCase().includes(q));
  $('#orders').innerHTML = view === 'all'
    ? [['New', ['awaiting_confirmation', 'confirmed']], ['Preparing', ['preparing']], ['Ready for pickup', ['ready']]].map(([title, states], n) => {
      const list = shown.filter(o => states.includes(o.status));
      return `<section class="col c${n}"><h4>${title} (${list.length})</h4>${list.map(card).join('') || '<p>No orders.</p>'}</section>`; }).join('')
    : shown.filter(o => inView(view, o)).map(card).join('') || '<p>No orders.</p>';
}

async function loadStock() {
  products = (await api('/api/shops/1/menu')).products;
  $('#inv').innerHTML = products.map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.category)}</td><td>${p.available ? 'On sale' : 'Unavailable'}</td>
    <td><button class="ghost" data-act="stock" data-id="${p.id}">Set stock</button> <button class="ghost" data-act="avail" data-id="${p.id}" data-v="true">Show</button> <button class="ghost" data-act="avail" data-id="${p.id}" data-v="false">Sold out</button></td></tr>`).join('');
}
async function loadMessages() {
  const list = await api('/api/staff/messages');
  $('#msgs').innerHTML = list.map(m => `<article><h4>${esc(m.name)} · ${esc(m.email)}</h4><p>${esc(m.body)}</p></article>`).join('') || '<p>No messages.</p>';
}

const called = new Set();
const acts = {
  register() { registerCard(); },
  async answered(b) { await api(`/api/staff/calls/${b.dataset.id}/done`, 'POST', {}); await refresh(); },
  async print(b) { await api(`/api/staff/orders/${b.dataset.id}/print`, 'POST', { kind: b.dataset.v }); },
  view(b) { view = b.dataset.v; render(); },
  async tv(b) {
    const on = document.body.classList.toggle('tv');
    b.textContent = on ? 'Exit TV mode' : 'TV mode';
    render();
    if (on) await document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) await document.exitFullscreen();
  },
  async status(b) {
    const status = b.dataset.v;
    let reason = null;
    if (['rejected', 'cancelled'].includes(status)) { reason = prompt('Reason (the customer will see this):')?.trim(); if (!reason) return; }
    // Show the change at once; put it back if the server refuses.
    const order = orders.find(o => o.id === b.dataset.id), before = order?.status;
    if (order) { order.status = status; render(); }
    try { await api(`/api/staff/orders/${b.dataset.id}/status`, 'PATCH', { status, reason }); }
    catch (e) { if (order) { order.status = before; render(); } throw e; }
    await refresh();
  },
  async tab(b) {
    for (const t of $('#mtabs').children) { t.classList.toggle('on', t === b); $('#tab-' + t.dataset.v).hidden = t !== b; }
    if (b.dataset.v === 'stock') await loadStock();
    if (b.dataset.v === 'msgs') await loadMessages();
  },
  async stock(b) {
    const v = prompt('How many are in stock now?');
    if (v === null) return;
    if (!/^\d{1,5}$/.test(v.trim())) throw new Error('Enter a whole number');
    await api('/api/admin/products/' + b.dataset.id, 'PATCH', { stock: Number(v) });
    await loadStock();
  },
  async avail(b) { await api('/api/admin/products/' + b.dataset.id, 'PATCH', { available: b.dataset.v === 'true' }); await loadStock(); },
  sound() { audio = new AudioContext(); beep(); $('#sound').textContent = 'Sound on'; },
  async logout() { await api('/api/staff/logout', 'POST', {}); signedOut(); }
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b || busy) return;
  busy = true; b.disabled = true;
  try { await acts[b.dataset.act](b); } catch (err) { notify('error', 'Not completed', err.message); await refresh(); }
  busy = false; b.disabled = false;
});
$('#find').addEventListener('input', render);
$('#gform').addEventListener('submit', async e => {
  e.preventDefault(); $('#gerr').textContent = '';
  try { const u = await api('/api/staff/login', 'POST', { email: $('#email').value, password: $('#pass').value }); $('#pass').value = ''; signedIn(u); }
  catch (err) { $('#gerr').textContent = err.message; }
});
// Fallback in case the live connection drops.
setInterval(refresh, 10000);
api('/api/staff/me').then(signedIn, signedOut);
// Sign-in screen helpers. Only the email is remembered, never the password.
try { $('#email').value = localStorage.getItem('nl-email') || ''; $('#remember').checked = !!$('#email').value; } catch {}
$('#gform').addEventListener('submit', () => { try { $('#remember').checked ? localStorage.setItem('nl-email', $('#email').value) : localStorage.removeItem('nl-email'); } catch {} });
$('#peek').addEventListener('click', e => { const show = $('#pass').type === 'password'; $('#pass').type = show ? 'text' : 'password'; e.target.textContent = show ? 'Hide' : 'Show'; e.target.setAttribute('aria-pressed', show); });
$('#forgot').addEventListener('click', () => notify('info', 'Forgot your password?', 'Ask an admin to reset it in Supabase, under Authentication > Users.'));
fetch('/health').then(r => r.ok, () => false).then(ok => $('#status').innerHTML = `<small>${ok ? '● Connected' : '○ Cannot reach the server'}</small>`);
