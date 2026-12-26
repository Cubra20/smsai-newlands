// Customer menu layout: cards, the desktop order panel and the phone cart bar. Checkout stays in shop.js.
$('#drawer .seg')?.insertAdjacentHTML('afterend', '<label for="onote">Notes for the whole order</label><textarea id="onote" rows="2" maxlength="200" placeholder="Add special instructions…"></textarea>');
renderMenu = () => {
  const q = $('#q').value.trim().toLowerCase();
  $('#tabs').innerHTML = ['All', ...new Set(menu.map(p => p.category))].map(c => `<button data-act="cat" data-v="${esc(c)}" class="${c === cat ? 'on' : ''}">${esc(c)}</button>`).join('');
  $('#items').innerHTML = menu.filter(p => q ? `${p.name} ${p.category}`.toLowerCase().includes(q) : cat === 'All' || p.category === cat).map(p =>
    `<article class="mcard ${p.available ? '' : 'out'}" data-act="${p.available ? 'add' : 'unavail'}" data-id="${p.id}"><div class="ph">${picture(p)}</div><div class="mbody"><h3>${esc(p.name)}</h3><p>${esc(p.description || p.category)}</p>
    <div class="between"><b>${money(p.price)}</b>${p.available ? `<button class="round" data-act="add" data-id="${p.id}" aria-label="Add ${esc(p.name)}">+</button>` : '<span class="soldout">Out of stock</span>'}</div></div></article>`).join('') || '<p>No items found.</p>';
};
const baseCart = renderCart;
renderCart = () => {
  baseCart();
  if (!menu.length) return;
  const total = cart.reduce((s, l) => s + unit(l) * l.quantity, 0), n = cart.reduce((s, l) => s + l.quantity, 0), vat = Number(shop.vatRate) || 0;
  const row = (k, v, c = '') => `<div class="between ${c}"><span>${k}</span><span>${v}</span></div>`, note = $('#onote')?.value || '';
  $('#side').innerHTML = `<h2>Your Order <small>(${n} item${n === 1 ? '' : 's'})</small></h2>` + (cart.map((l, i) => `<div class="sline"><b>${l.quantity}x</b><div><b>${esc(product(l.productId).name)}</b>
      <small>${esc([...chosen(l).map(o => o.name), l.note].filter(Boolean).join(' · '))}</small><div class="between"><span class="qty"><button data-act="dec" data-i="${i}" aria-label="Fewer">−</button>${l.quantity}<button data-act="inc" data-i="${i}" aria-label="More">+</button></span><b>${money(unit(l) * l.quantity)}</b></div></div></div>`).join('') || '<p>Your order is empty. Tap + to add a drink.</p>')
    + `<textarea id="snote" rows="2" maxlength="200" placeholder="Add special instructions / notes…" aria-label="Order notes">${esc(note)}</textarea>`
    + row('Subtotal', money(total)) + (vat ? row(`VAT ${vat}% (included)`, money(total * vat / (100 + vat))) : '') + row('Total', money(total), 'grand')
    + `<button class="checkout" data-act="drawer" ${n ? '' : 'disabled'}>Proceed to Checkout →</button>`;
  const bar = $('#bar'); bar.hidden = !n;
  bar.innerHTML = `<div><b>${n} item${n === 1 ? '' : 's'} · ${money(total)}</b><small>${esc(cart.map(l => `${l.quantity}x ${product(l.productId).name}`).join(', '))}</small></div><button data-act="drawer">View Cart &amp; Checkout →</button>`;
};
segments = () => {
  const html = [...$('#ctype').options].map(o => `<button type="button" data-act="type" data-v="${o.value}" class="${o.selected ? 'on' : ''}" aria-pressed="${o.selected}">${o.textContent}</button>`).join('');
  $('#seg').innerHTML = $('#hseg').innerHTML = html;
};
document.addEventListener('input', e => {
  if (e.target.id === 'snote') $('#onote').value = e.target.value;
  if (e.target.id === 'onote' && $('#snote')) $('#snote').value = e.target.value;
});
const code = load('nl-qr', null);
$('#callbtn').hidden = !code;
$('#callbtn').addEventListener('click', async e => {
  e.target.disabled = true;
  try { await api('/api/shops/1/calls', { qr: code }); notify('success', 'Staff called', 'Someone will come to your table.'); }
  catch (err) { notify('error', 'Could not call staff', err.message); }
  setTimeout(() => e.target.disabled = false, 30000);
});
$('#histbtn').addEventListener('click', () => {
  $('#histlist').innerHTML = load('nl-history', []).map(h => `<p><a href="track.html#${esc(h.token)}">Order ${esc(h.number)} · ${new Date(h.at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}</a></p>`).join('') || '<p>No orders from this phone yet.</p>';
  $('#hist').showModal();
});
