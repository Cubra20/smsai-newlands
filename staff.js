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
    if (seen && fresh.some(i => !seen.has(i))) beep();
    seen = new Set(fresh);
    $('#net').textContent = ''; render();
  } catch (e) { $('#net').textContent = 'Not up to date: ' + e.message; }
}

function render() {
  const n = s => orders.filter(o => o.status === s).length;
  $('#stats').innerHTML = ['awaiting_confirmation', 'confirmed', 'preparing', 'ready'].map(s => `<div><b>${n(s)}</b> ${LABEL[s]}</div>`).join('');
  const q = $('#find').value.trim().toLowerCase();
  const btn = (o, status, label, cls = 'ghost') => `<button class="${cls}" data-act="status" data-id="${o.id}" data-v="${status}">${label}</button>`;
  const card = o => `<article class="ticket s-${o.status}">
    <header><h3>${esc(o.queueNumber)}</h3><span class="tag">${o.source === 'counter' ? 'Walk-in' : 'QR'}</span><span class="tag st">${LABEL[o.status]}</span></header>
    <p>${[o.customerName, o.orderType === 'dine_in' ? 'Dine in' : 'Pickup', o.point, new Date(o.createdAt).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })].filter(Boolean).map(esc).join(' · ')}</p>
    <ul>${o.items.map(i => `<li><b>${i.quantity} × ${esc(i.name)}</b><br>${i.options.map(x => `<span class="chip">${esc(x)}</span>`).join('')}${i.note ? `<em>Note: ${esc(i.note)}</em>` : ''}</li>`).join('')}</ul>
    <p>Total <b>₱${Number(o.total)}</b> · ${o.paid ? 'paid ' + esc(o.payment) : '<b>UNPAID</b>'}</p>
    <footer>${o.status === 'awaiting_confirmation' ? btn(o, 'rejected', 'Reject') : ''}${NEXT[o.status] && user.role !== 'staff' ? btn(o, 'cancelled', 'Cancel') : ''}${o.status === 'confirmed' && !o.paid ? '<a class="pill dark" href="pos.html">Take payment</a>' : NEXT[o.status] ? btn(o, ...NEXT[o.status], 'pill dark') : ''}</footer></article>`;
  $('#orders').innerHTML = [['New QR orders', ['awaiting_confirmation']], ['Now', ['confirmed', 'preparing']], ['Ready / Done', ['ready', 'completed']]].map(([title, states]) => {
    const list = orders.filter(o => states.includes(o.status) && (!q || `${o.queueNumber} ${o.customerName || ''}`.toLowerCase().includes(q)));
    if (title.startsWith('Ready')) list.sort((a, b) => (a.status !== 'ready') - (b.status !== 'ready'));
    return `<section class="col"><h4>${title}<b>${list.length}</b></h4>${list.map(card).join('') || '<p>No orders.</p>'}</section>`;
  }).join('');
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

const acts = {
  async status(b) {
    const status = b.dataset.v;
    let reason = null;
    if (['rejected', 'cancelled'].includes(status)) { reason = prompt('Reason (the customer will see this):')?.trim(); if (!reason) return; }
    await api(`/api/staff/orders/${b.dataset.id}/status`, 'PATCH', { status, reason });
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
  sound() { audio = new AudioContext(); beep(); $('#sound').textContent = 'Sound is on'; },
  async logout() { await api('/api/staff/logout', 'POST', {}); signedOut(); }
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b || busy) return;
  busy = true; b.disabled = true;
  try { await acts[b.dataset.act](b); } catch (err) { alert(err.message); await refresh(); }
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
