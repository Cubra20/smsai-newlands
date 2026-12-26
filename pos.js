// Unpaid orders from the site: open, change if the customer wants, then confirm payment.
let editing = null, waiting = [];
const sig = () => JSON.stringify(cart);
const due = () => editing && sig() === editing.sig ? editing.total : cart.reduce((s, l) => s + unit(l) * l.quantity, 0);
const drawCart = renderCart;
renderCart = () => {
  drawCart();
  if (editing) keep(CART, editing.walkIn); // never turn a site order into a saved walk-in cart
  $('#ctotal').textContent = peso(due()); change();
  $('#drawer h3').textContent = editing ? 'Order ' + editing.number : 'Walk-in order';
  $('#place').textContent = editing ? 'Confirm payment' : 'Charge and send';
  $('#cname').disabled = $('#ctype').disabled = !!editing;
  $('#editbar').hidden = !editing;
};
change = () => {
  const got = Number($('#cash').value);
  $('#change').textContent = $('#pay').value === 'cash' && cart.length && got >= due() ? 'Change: ' + peso(got - due()) : '';
};
$('#place').insertAdjacentHTML('afterend', '<p id="editbar" hidden><button class="ghost" data-act="saveEdit">Save changes</button> <button class="ghost" data-act="closeEdit">Close</button></p>');

function closeEdit() {
  if (!editing) return;
  cart = editing.walkIn; editing = null; $('#cash').value = ''; renderCart(); drawQueue();
}
function openOrder(id) {
  const o = waiting.find(x => x.id === id);
  if (!o || !menu.length) return;
  const walkIn = editing ? editing.walkIn : cart;
  const lines = o.items.filter(i => product(i.productId)).map(i => ({ productId: i.productId, quantity: i.quantity, note: i.note,
    options: product(i.productId).modifierGroups.flatMap(g => g.options).filter(x => i.options.includes(x.name)).map(x => x.id) }));
  if (lines.length < o.items.length) toast('An item is no longer on the menu and was left out');
  cart = lines;
  editing = { id, walkIn, number: o.queueNumber, revision: o.revision, total: Number(o.total), sig: lines.length < o.items.length ? '' : sig() };
  renderCart(); drawQueue();
}
async function saveEdit() {
  if (!editing || sig() === editing.sig) return;
  if (!cart.length) throw new Error('The order is empty. Reject or cancel it on the order board instead.');
  const out = await api(`/api/staff/orders/${editing.id}/edit`, { revision: editing.revision, items: cart });
  Object.assign(editing, { revision: out.revision, total: Number(out.total), sig: sig() });
  renderCart(); toast('Changes saved. New total ' + peso(out.total));
}
async function pay() {
  await saveEdit();
  const payment = $('#pay').value, cash = Number($('#cash').value);
  if (payment === 'cash' && cash < editing.total) throw new Error('Enter the cash received: at least ' + peso(editing.total));
  const out = await api(`/api/staff/orders/${editing.id}/pay`, { revision: editing.revision, payment, cash });
  closeEdit();
  show({ type: 'done', number: out.queueNumber, total: out.total, change: out.change, qrSvg: out.qrSvg });
  toast(`Order ${out.queueNumber} paid` + (out.change != null ? ` · change ${peso(out.change)}` : ''));
  await loadQueue();
}
// One action at a time, so a double tap cannot send twice.
let working = false;
const guard = fn => async b => {
  if (working) return;
  working = true;
  try { await fn(b); } catch (e) { toast(e.message); await loadQueue(); }
  working = false;
};
const walkInSale = acts.place;
acts.place = () => editing ? guard(pay)() : walkInSale();
acts.saveEdit = guard(saveEdit);
acts.closeEdit = closeEdit;
acts.openOrder = b => openOrder(b.dataset.id);

function drawQueue() {
  $('#queue').innerHTML = `<div class="card2 sites"><b>Site orders to pay (${waiting.length})</b><div>${waiting.map(o =>
    `<button class="ghost ${editing?.id === o.id ? 'on' : ''}" data-act="openOrder" data-id="${esc(o.id)}"><b>${esc(o.queueNumber)}</b> · ${peso(o.total)}<br><small>${esc([o.customerName, o.point].filter(Boolean).join(' · '))} ${esc(o.items.map(i => i.quantity + '× ' + i.name).join(', '))}</small></button>`).join('') || '<small>None waiting.</small>'}</div></div>`;
}
async function loadQueue() {
  try {
    waiting = (await api('/api/staff/orders')).filter(o => !o.paid && ['awaiting_confirmation', 'confirmed'].includes(o.status));
    if (editing && !waiting.some(o => o.id === editing.id)) { toast(`Order ${editing.number} was handled elsewhere`); closeEdit(); }
    drawQueue();
    const p = await api('/api/staff/print-status');
    if (p.stuck) $('#queue').insertAdjacentHTML('afterbegin', `<div class="card2 err" role="alert">${p.stuck} print job(s) not printed. ${esc(p.error || 'Check that the print helper is running.')}</div>`);
  } catch (e) { if (e.status === 401) location.href = 'manage.html'; else $('#queue').textContent = 'Site orders are not updating. Retrying…'; }
}
const live = new EventSource('/api/staff/events');
live.onmessage = live.onopen = loadQueue;
setInterval(loadQueue, 10000);
loadQueue();
