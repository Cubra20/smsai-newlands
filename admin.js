const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let data, over, tab = 'Dashboard', submit, buttons = [];

async function api(url, method = 'GET', body) {
  const file = body instanceof Blob;
  const r = await fetch('/api/admin' + url, { method, headers: body && { 'content-type': file ? body.type : 'application/json' }, body: body && (file ? body : JSON.stringify(body)) });
  const out = await r.json().catch(() => ({}));
  if (r.status === 401) location.href = 'manage.html';
  if (!r.ok) throw new Error(out.error || 'Request failed');
  return out;
}
const run = async fn => { try { await fn(); } catch (e) { alert(e.message); } };

// One dialog for every form. A field is [key, label, type, value, choices].
function edit(title, fields, save) {
  $('#title').textContent = title;
  $('#fields').innerHTML = fields.map(([k, label, type, v, list]) => {
    if (type === 'checks') return `<label>${label}</label>` + list.map(([id, n]) => `<label><input type="checkbox" name="${k}" value="${esc(id)}" ${v?.includes(id) ? 'checked' : ''}>${esc(n)}</label>`).join('');
    if (type === 'select') return `<label>${label}<select name="${k}">${list.map(([id, n]) => `<option value="${esc(id)}" ${id === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
    const extra = type === 'file' ? 'accept="image/jpeg,image/png,image/webp"' : type === 'number' ? 'step="0.01" min="0"' : '';
    return `<label>${label}<input name="${k}" type="${type}" value="${esc(v)}" ${extra}></label>`;
  }).join('');
  submit = async () => {
    const out = {};
    for (const [k, , type, , list] of fields) {
      const el = $('#form').elements[k];
      if (type === 'checks') out[k] = list.filter(([id]) => [...$('#form').querySelectorAll(`[name="${k}"]:checked`)].some(x => x.value === String(id))).map(x => x[0]);
      else if (type === 'file') out[k] = el.files[0];
      else if (type === 'number') out[k] = el.value === '' ? null : Number(el.value);
      else if (type === 'select') out[k] = list[el.selectedIndex][0];
      else out[k] = el.value;
    }
    await save(out);
  };
  $('#dlg').returnValue = ''; $('#dlg').showModal();
}
$('#dlg').addEventListener('close', () => { if ($('#dlg').returnValue === 'ok') run(async () => { try { await submit(); } finally { await refresh(); } }); });

const yes = [[true, 'Yes'], [false, 'No']], roles = ['staff', 'manager', 'admin'].map(r => [r, r]);
const btn = (label, fn) => `<button class="ghost" data-i="${buttons.push(fn) - 1}">${label}</button>`;
const table = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const save = (path, row, body) => api(path + (row ? '/' + row.id : ''), row ? 'PATCH' : 'POST', body);

function productForm(p) {
  edit(p ? 'Edit product' : 'Add product', [['name', 'Name', 'text', p?.name], ['category_id', 'Category', 'select', p?.category_id, data.categories.map(c => [c.id, c.name])],
    ['description', 'Description', 'text', p?.description], ['price', 'Price (₱)', 'number', p && Number(p.price)], ['stock', 'Stock', 'number', p?.stock ?? 0],
    ['available', 'On sale', 'select', p?.available ?? true, yes], ['archived', 'Archived (hidden)', 'select', p?.archived ?? false, yes],
    ['groups', 'Choices offered', 'checks', p?.groups, data.groups.map(g => [g.id, g.name])], ['photo', 'New photo (up to 2 MB)', 'file']],
  async ({ groups, photo, ...body }) => {
    const id = (await save('/products', p, body))?.id ?? p.id, old = p?.groups || [];
    for (const g of groups.filter(x => !old.includes(x))) await api(`/products/${id}/modifier-groups/${g}`, 'PUT', {});
    for (const g of old.filter(x => !groups.includes(x))) await api(`/products/${id}/modifier-groups/${g}`, 'DELETE', {});
    if (photo) await api(`/products/${id}/image`, 'POST', photo);
  });
}
const simple = (title, path, row, fields) => edit(title, fields, body => save(path, row, body));
const categoryForm = c => simple('Category', '/categories', c, [['name', 'Name', 'text', c?.name], ['position', 'Order', 'number', c?.position ?? 0], ['archived', 'Archived', 'select', c?.archived ?? false, yes]]);
const groupForm = g => simple('Choice group', '/modifier_groups', g, [['name', 'Name', 'text', g?.name], ['min_select', 'Minimum picks', 'number', g?.min_select ?? 0], ['max_select', 'Maximum picks', 'number', g?.max_select ?? 1]]);
const optionForm = o => simple('Option', '/modifier_options', o, [['group_id', 'Group', 'select', o?.group_id, data.groups.map(g => [g.id, g.name])], ['name', 'Name', 'text', o?.name], ['price', 'Extra price (₱)', 'number', Number(o?.price ?? 0)], ['available', 'Available', 'select', o?.available ?? true, yes]]);

const views = {
  Dashboard: () => {
    const { stats, rating, hours, top, recent, reviews } = over, max = Math.max(1, ...hours.map(h => h.n));
    const tile = (label, v) => `<div class="card2"><small>${label}</small><h2>${v}</h2></div>`;
    return `<div class="tiles">${tile('Orders today', stats.orders)}${tile('Sales today', '₱' + Number(stats.sales).toLocaleString('en-PH'))}${tile('Active now', stats.active)}${tile('Order rating', rating.food ? rating.food + ' ★' : 'None yet')}${tile('Shop rating', rating.shop ? rating.shop + ' ★' : 'None yet')}</div>
      <div class="duo"><div class="card2"><h3>Orders by hour today</h3><div class="bars">${hours.map(h => `<div><b>${h.n}</b><i style="height:${h.n / max * 120}px"></i><small>${h.h}:00</small></div>`).join('') || '<p>No orders yet.</p>'}</div></div>
      <div class="card2"><h3>Top sellers</h3>${table(['Item', 'Sold'], top.map(t => [esc(t.name), t.n]))}</div></div>
      <div class="card2"><h3>Recent orders</h3>${table(['Queue', 'From', 'Status', 'Total'], recent.map(o => [esc(o.queue_number), o.source === 'counter' ? 'Walk-in' : 'QR', o.status.replaceAll('_', ' '), '₱' + Number(o.total)]))}</div>
      <div class="card2"><h3>Customer feedback</h3>${table(['Queue', 'Order', 'Shop', 'Comment'], reviews.map(r => [esc(r.queue_number), r.rating + ' ★', r.shop_rating ? r.shop_rating + ' ★' : '', esc(r.comment)]))}</div>`;
  },
  Products: () => btn('+ Add product', () => productForm()) + table(['Item', 'Price', 'Stock', 'Status', ''], data.products.map(p =>
    [esc(p.name), '₱' + Number(p.price), p.stock, p.archived ? 'Archived' : p.available ? 'On sale' : 'Unavailable', btn('Edit', () => productForm(p))])),
  Categories: () => btn('+ Add category', () => categoryForm()) + table(['Name', 'Order', ''], data.categories.map(c => [esc(c.name) + (c.archived ? ' (archived)' : ''), c.position, btn('Edit', () => categoryForm(c))])),
  Choices: () => btn('+ Add group', () => groupForm()) + btn('+ Add option', () => optionForm()) + data.groups.map(g => `<h3>${esc(g.name)} ${btn('Edit', () => groupForm(g))}</h3>`
    + table(['Option', 'Extra', ''], data.options.filter(o => o.group_id === g.id).map(o => [esc(o.name) + (o.available ? '' : ' (off)'), '₱' + Number(o.price), btn('Edit', () => optionForm(o))]))).join(''),
  Staff: () => btn('+ Add staff', () => simple('Add staff', '/users', null, [['name', 'Name', 'text'], ['email', 'Email', 'email'], ['password', 'Temporary password (10+ characters)', 'password'], ['role', 'Role', 'select', 'staff', roles]]))
    + table(['Name', 'Email', 'Role', 'Active', ''], data.users.map(u => [esc(u.name), esc(u.email), u.role, u.active ? 'Yes' : 'No',
      btn('Edit', () => simple('Edit staff', '/users', u, [['name', 'Name', 'text', u.name], ['role', 'Role', 'select', u.role, roles], ['active', 'Can sign in', 'select', u.active, yes]]))])),
  Shop: () => btn('Edit shop settings', () => {
    const s = data.shop, t = (k, label) => [k, label, 'time', s[k].slice(0, 5)];
    edit('Shop settings', [['name', 'Name', 'text', s.name], ['queue_prefix', 'Queue prefix', 'text', s.queue_prefix], ['pickup_note', 'Pickup instructions', 'text', s.pickup_note],
      ['prep_minutes', 'Preparation minutes (optional)', 'number', s.prep_minutes], ['order_types', 'Order types', 'checks', s.order_types, [['pickup', 'Pickup'], ['dine_in', 'Dine in']]],
      ['enforce_hours', 'Block orders outside opening hours', 'select', s.enforce_hours, yes], t('weekday_open', 'Weekdays open'), t('weekday_close', 'Weekdays close'), t('weekend_open', 'Weekend open'), t('weekend_close', 'Weekend close')],
    body => api('/shop', 'PATCH', body));
  }) + table(['Setting', 'Value'], Object.entries(data.shop).filter(([k]) => k !== 'id').map(([k, v]) => [k.replaceAll('_', ' '), esc(v)])),
  'QR codes': () => btn('+ Add QR code', () => simple('New QR code', '/qr', null, [['label', 'Label, e.g. Table 1', 'text']])) + table(['Label', 'Code', ''], data.qr.map(c => [esc(c.label),
    `<a href="/api/admin/qr/${esc(c.code)}/image" download="qr-${esc(c.label)}.svg">Download</a>`,
    btn(c.active ? 'Turn off' : 'Turn on', () => run(async () => { await api('/qr/' + c.code, 'PATCH', { active: !c.active }); await refresh(); }))])),
  Reports: () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    return `<label>From<input id="from" type="date" value="${today}"></label><label>To<input id="to" type="date" value="${today}"></label>` + btn('Show report', () => run(async () => {
      const r = await api(`/reports?from=${$('#from').value}&to=${$('#to').value}`);
      const total = r.days.reduce((s, d) => s + Number(d.sales), 0);
      $('#report').innerHTML = `<h3>Completed sales: ₱${total.toLocaleString('en-PH')}</h3>` + table(['Date', 'Completed', 'Rejected/cancelled', 'Sales'], r.days.map(d => [d.date, d.completed, d.stopped, '₱' + Number(d.sales)]))
        + table(['Item', 'Sold', 'Sales'], r.items.map(i => [esc(i.name), i.quantity, '₱' + Number(i.sales)]));
    })) + '<div id="report"></div>';
  },
};

function render() {
  buttons = [];
  $('#tabs').innerHTML = Object.keys(views).filter(v => v !== 'Staff' || data.users.length).map(v => `<button data-tab="${v}" class="${v === tab ? 'on' : ''}">${v}</button>`).join('');
  $('#view').innerHTML = views[tab]();
}
async function refresh() { [data, over] = await Promise.all([api('/data'), api('/overview')]); render(); }
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b?.dataset.tab) { tab = b.dataset.tab; render(); }
  else if (b?.dataset.i) buttons[b.dataset.i]();
});
refresh().catch(e => $('#view').textContent = e.message);
