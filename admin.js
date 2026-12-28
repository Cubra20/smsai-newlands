const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let cat = '', find = '', data, over, tab = 'Dashboard', submit, buttons = [];

async function api(url, method = 'GET', body) {
  const file = body instanceof Blob;
  const r = await fetch('/api/admin' + url, { method, headers: body && { 'content-type': file ? body.type : 'application/json' }, body: body && (file ? body : JSON.stringify(body)) });
  const out = await r.json().catch(() => ({}));
  if (r.status === 401) location.href = 'admin-login.html';
  if (!r.ok) throw new Error(out.error || 'Request failed');
  return out;
}
const run = async fn => { try { await fn(); } catch (e) { notify('error', 'Something went wrong', e.message); } };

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
    // An untouched stock figure is not sent, so sales made while the form was open are not overwritten.
    if (p && body.stock === p.stock) delete body.stock;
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

const money = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const orderTable = list => table(['Queue', 'Customer', 'Type', 'Items', 'Total', 'Status'], list.map(o => [esc(o.queue_number), esc(o.customer_name || 'Guest'),
  esc(o.order_type === 'dine_in' ? 'Dine-in' + (o.point_label ? ` (${o.point_label})` : '') : 'Pickup'), esc(o.items), money(o.total), `<span class="pillst ${o.status}">${o.status.replaceAll('_', ' ')}</span>`]));
const head = (title, note, actions = '') => `<div class="head"><div><h2>${title}</h2><p>${note}</p></div><div>${actions}</div></div>`;
const action = (label, fn, cls) => btn(label, fn).replace('class="ghost"', `class="${cls}"`);
const patch = (path, body) => run(async () => { await api(path, 'PATCH', body); await refresh(); });
function filterRows() {
  for (const r of document.querySelectorAll('#view tbody tr')) {
    const box = r.querySelector('[data-cat]');
    r.dataset.off = box && ((cat && box.dataset.cat !== cat) || !r.textContent.toLowerCase().includes(find)) ? '1' : '';
    r.hidden = !!r.dataset.off;
  }
  for (const b of document.querySelectorAll('[data-chip]')) b.classList.toggle('on', b.dataset.chip === cat);
  for (const t of document.querySelectorAll('#view table')) t.showPage?.(1);
}
let club, web;
const rows = (name, list, cols) => Array.from({ length: list.length + 2 }, (_, i) => `<div class="drow">${cols.map(([k, label]) => `<input data-list="${name}" data-row="${i}" data-key="${k}" placeholder="${label}" aria-label="${label}" value="${esc(list[i]?.[k])}">`).join('')}</div>`).join('');
const readRows = (name, key) => { const out = []; for (const el of document.querySelectorAll(`[data-list="${name}"]`)) (out[el.dataset.row] ||= {})[el.dataset.key] = el.value.trim(); return out.filter(r => r[key]); };
const memberForm = m => edit(m ? 'Edit member' : 'Add member', [['name', 'Name', 'text', m?.name], ['mobile', 'Mobile (09…)', 'text', m?.mobile], ['email', 'Email (optional)', 'email', m?.email], ...(m ? [['active', 'Active', 'select', m.active, yes]] : [])], b => save('/members', m, b));
async function profile(m) {
  const d = await api('/members/' + m.id), stamp = action => { const note = prompt(action === 'add' ? 'Reason for adding a stamp' : 'Note for this redemption')?.trim(); if (note) run(async () => { await api(`/members/${m.id}/stamps`, 'POST', { action, note }); await refresh(); }); };
  $('#profile').innerHTML = `<div class="between"><h3>${esc(m.name)} · ${m.code}</h3>${btn('✕', () => $('#profile').innerHTML = '')}</div><p>${m.tier} member · ${m.stamps}/${club.rules.needed} stamps · ${m.points} pts</p>
    <p>${btn('+ Add stamp', () => stamp('add'))} ${btn('Redeem free brew', () => stamp('redeem'))} ${btn('Edit profile', () => memberForm(m))} ${btn('Copy card link', () => navigator.clipboard.writeText(d.cardUrl).then(() => notify('dark', 'Card link copied')))}</p>
    <h4>Recent activity</h4>${d.events.map(e => `<p><small>${new Date(e.created_at).toLocaleString('en-PH')}</small><br>${e.type} ${e.stamps > 0 ? '+' : ''}${e.stamps} stamp ${esc(e.note)}</p>`).join('') || '<p>No activity yet.</p>'}`;
  $('#profile').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function csv() {
  // A leading apostrophe stops spreadsheet programs from running a name as a formula.
  const cell = v => '"' + String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
  const out = [['ID', 'Name', 'Mobile', 'Email', 'Tier', 'Stamps', 'Points'], ...club.members.map(m => [m.code, m.name, m.mobile, m.email, m.tier, m.stamps, m.points])].map(r => r.map(cell).join(',')).join('\n');
  Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([out], { type: 'text/csv' })), download: 'members.csv' }).click();
}
const views = {
  Loyalty: () => {
    const m = club.members, r = club.rules, n = t => m.filter(x => x.tier === t).length, list = [...r.tiers].sort((a, b) => a.at - b.at), tile = (a, b, c = '') => `<div class="card2"><small>${a}</small><h2>${b}</h2><small>${c}</small></div>`;
    return head('Customers & Loyalty', 'Coffee Club members, stamp cards and rewards', action('+ Add member', () => memberForm(), 'primary') + action('Export CSV', csv, 'ghost'))
      + `<div class="tiles">${tile('Members', m.length)}${tile('Stamps awarded', m.reduce((s, x) => s + x.lifetime, 0))}${tile('Free brews claimed', m.reduce((s, x) => s + x.redeemed, 0))}${tile('Tiers', list.length, list.map(t => `${esc(t.name)} ${n(t.name)}`).join(' · '))}</div>
      <form id="rules" class="card2"><h3>Loyalty rules and tier rewards</h3><div class="cols"><label>Stamps for a free drink<input name="needed" type="number" min="1" max="30" value="${r.needed}"></label><label>Pesos spent per point<input name="pesosPerPoint" type="number" min="1" value="${r.pesosPerPoint}"></label></div>
      <p>One tier must start at 0 points. Clear a name to remove a tier; save to get another empty row. Rewards are one per line and are given by your staff.</p>${[...list, {}].map(t => `<div class="trow"><input name="t_name" maxlength="30" placeholder="New tier name" aria-label="Tier name" value="${esc(t.name)}"><input name="t_at" type="number" min="0" placeholder="Points needed" aria-label="Points needed" value="${t.at ?? ''}">
        <select name="t_style" aria-label="Medal color">${['bronze', 'silver', 'gold', 'other'].map(x => `<option ${t.style === x ? 'selected' : ''}>${x}</option>`).join('')}</select><textarea name="t_perks" rows="3" placeholder="Rewards, one per line" aria-label="Rewards">${esc((t.perks || []).join('\n'))}</textarea></div>`).join('')}
      ${data.me.role === 'admin' ? '<button class="primary">Save rules</button>' : '<p>Only an admin can save.</p>'}</form>
      <input id="psearch" type="search" placeholder="Search by name, ID, mobile, email or tier" aria-label="Search members" value="${esc(find)}"><div class="card2" id="profile"></div><div class="card2">` + table(['Member', 'ID & contact', 'Tier', 'Stamps', 'Points', 'Last visit', ''], m.map(x => [`<b data-cat="">${esc(x.name)}</b>${x.active ? '' : ' (off)'}`, `${x.code}<br><small>${esc(x.mobile)} ${esc(x.email)}</small>`, x.tier,
        `${x.stamps}/${r.needed}<br><progress max="${r.needed}" value="${Math.min(x.stamps, r.needed)}"></progress>`, x.points, x.last_visit ? new Date(x.last_visit).toLocaleDateString('en-PH') : '–', btn('View', () => run(() => profile(x)))])) + '</div>';
  },
  Website: () => {
    const s = web.site, admin = data.me.role === 'admin';
    return head('Website', 'What customers see on the public site. Opening hours are under Settings.') + `<form id="webform" class="card2"><div class="cols"><label>Phone<input name="phone" value="${esc(s.phone)}"></label><label>Email<input name="email" value="${esc(s.email)}"></label><label>Google review link<input name="review_url" value="${esc(web.review_url)}"></label></div>
      <h3>Events</h3>${rows('events', s.events || [], [['date', 'Date and time'], ['title', 'Title'], ['text', 'Description'], ['price', 'Price or Free']])}<h3>Baristas</h3>${rows('team', s.team || [], [['name', 'Name'], ['role', 'Role']])}
      <h3>Questions and answers</h3>${rows('faq', (s.faq || []).map(([q, a]) => ({ q, a })), [['q', 'Question'], ['a', 'Answer']])}<h3>Social links</h3>${rows('social', s.social || [], [['name', 'Name'], ['url', 'https://…']])}
      <p>Clear a row’s first fields to remove it. Save to get more empty rows. Only publish names and photos of students with the school’s permission.</p>${admin ? '<button class="primary">Save website</button>' : '<p>Only an admin can save.</p>'}</form>
      <div class="card2"><h3>Customer screen pictures</h3><p>Shown as a slideshow at the counter. The logo is used when there are none. Up to 10, landscape, 3 MB each.</p><div class="slides">${web.slides.map((u, i) => `<figure><img src="${esc(u)}" alt="Slide ${i + 1}">${btn('Remove', () => run(async () => { await api('/slides/' + i, 'DELETE', {}); await refresh(); }))}</figure>`).join('')}</div>
        <label>Add a picture<input type="file" id="slide" accept="image/jpeg,image/png,image/webp"></label></div>
      <div class="card2"><h3>Customer ratings</h3>${table(['Order', 'Rating', 'Comment', 'Website'], web.feedback.map(f => [esc(f.queue_number), `${f.rating}★${f.shop_rating ? ` / shop ${f.shop_rating}★` : ''}`, esc(f.comment), f.public_ok && f.comment ? btn(f.approved ? 'Shown · hide' : 'Show', () => run(async () => { await api('/feedback/' + f.order_id, 'PATCH', { approved: !f.approved }); await refresh(); })) : '<small>No permission</small>']))}</div>`;
  },
  Dashboard: () => {
    const { stats, compare, hours, top, recent, reviews, rating } = over;
    const delta = (now, before, label) => before > 0 ? `<em class="${now >= before ? 'up' : 'down'}">${now >= before ? '+' : ''}${Math.round((now - before) / before * 100)}%</em> vs ${label}` : `No data for ${label}`;
    const tile = (label, v, note) => `<div class="card2"><small>${label}</small><h2>${v}</h2><small>${note}</small></div>`;
    const first = Math.min(7, ...hours.map(h => h.h)), last = Math.max(19, ...hours.map(h => h.h)), max = Math.max(1, ...hours.map(h => Number(h.sales))), best = Math.max(1, ...top.map(t => t.n));
    const bars = Array.from({ length: last - first + 1 }, (_, i) => first + i).map(h => { const v = Number(hours.find(x => x.h === h)?.sales || 0);
      return `<div title="${money(v)}"><i style="height:${v / max * 100}%"></i><small>${(h % 12 || 12) + (h < 12 ? 'a' : 'p')}</small></div>`; }).join('');
    return head('Dashboard', 'Today at ' + esc(data.shop.name)) + `<div class="tiles">${tile('Today’s orders', stats.orders, delta(stats.orders, compare.yesterday, 'yesterday'))}
      ${tile('Gross sales', money(stats.sales), delta(Number(stats.sales), Number(compare.lastweek), 'last week'))}${tile('Avg order value', money(stats.done ? stats.sales / stats.done : 0), `Based on ${stats.done} completed`)}
      ${tile('Pending orders', stats.active, `${compare.waiting} awaiting · ${compare.preparing} preparing`)}</div>
      <div class="duo wide2"><div class="card2"><h3>Sales trend</h3><small>Completed sales by hour today</small><div class="trend">${bars}</div></div>
      <div class="card2"><h3>Top products</h3><small>All time, completed orders</small>${top.map((t, i) => `<div class="topp"><div class="between"><span>${i + 1}. ${esc(t.name)}</span><small>${t.n} sold · ${money(t.sales)}</small></div><i><b style="width:${t.n / best * 100}%"></b></i></div>`).join('') || '<p>No sales yet.</p>'}</div></div>
      <div class="card2"><div class="between"><h3>Recent orders</h3>${action('View all orders', () => { tab = 'Orders'; render(); }, 'ghost')}</div>${orderTable(recent)}</div>
      <div class="card2"><h3>Customer feedback ${rating.food ? `· ${rating.food} ★ order, ${rating.shop || '–'} ★ shop` : ''}</h3>${table(['Queue', 'Rating', 'Comment'], reviews.map(r => [esc(r.queue_number), r.rating + ' ★', esc(r.comment)]))}</div>`;
  },
  Orders: () => head('Orders & History', 'Search past orders by date') + `<div class="range"><label>From<input id="from" type="date" value="${today()}"></label><label>To<input id="to" type="date" value="${today()}"></label>`
    + action('Show orders', () => run(async () => { $('#history').innerHTML = orderTable(await api(`/orders?from=${$('#from').value}&to=${$('#to').value}`)); }), 'primary') + '</div><div id="history" class="card2">Pick dates, then show orders.</div>',
  Products: () => {
    const live = data.products.filter(p => !p.archived);
    const chip = (id, label, n) => `<button data-chip="${id}" class="${cat === id ? 'on' : ''}">${esc(label)} (${n})</button>`;
    return head('Menu Management', `${live.length} products`, action('Categories', () => { tab = 'Categories'; render(); }, 'ghost') + action('Choices', () => { tab = 'Choices'; render(); }, 'ghost') + action('+ Add product', () => productForm(), 'primary'))
      + `<div class="chips">${chip('', 'All', data.products.length)}${data.categories.map(c => chip(String(c.id), c.name, data.products.filter(p => p.category_id === c.id).length)).join('')}</div>
      <input id="psearch" type="search" placeholder="Search products" aria-label="Search products" value="${esc(find)}"><div class="card2">` + table(['Product', 'Category', 'Price', 'Availability', ''], data.products.map(p =>
        [`<div class="prod" data-cat="${p.category_id}"><span class="thumb">${p.image_path ? `<img src="${esc(p.image_path)}" alt="">` : '☕'}</span><div><b>${esc(p.name)}</b><small>${p.archived ? 'Archived' : p.stock + ' in stock'}</small></div></div>`,
          esc(data.categories.find(c => c.id === p.category_id)?.name), money(p.price),
          action('', () => run(async () => {
            p.available = !p.available; render();
            try { await api('/products/' + p.id, 'PATCH', { available: p.available }); }
            catch (e) { p.available = !p.available; render(); throw e; }
          }), `switch ${p.available ? 'on' : ''}`).replace('<button', `<button role="switch" aria-checked="${p.available}" aria-label="${esc(p.name)} on sale"`) + (p.stock ? '' : ' <span class="soldout">Out of stock</span>'),
          btn('Edit', () => productForm(p))])) + '</div>';
  },
  Categories: () => btn('+ Add category', () => categoryForm()) + table(['Name', 'Order', ''], data.categories.map(c => [esc(c.name) + (c.archived ? ' (archived)' : ''), c.position, btn('Edit', () => categoryForm(c))])),
  Choices: () => btn('+ Add group', () => groupForm()) + btn('+ Add option', () => optionForm()) + data.groups.map(g => `<h3>${esc(g.name)} ${btn('Edit', () => groupForm(g))}</h3>`
    + table(['Option', 'Extra', ''], data.options.filter(o => o.group_id === g.id).map(o => [esc(o.name) + (o.available ? '' : ' (off)'), '₱' + Number(o.price), btn('Edit', () => optionForm(o))]))).join(''),
  Staff: () => btn('+ Add staff', () => simple('Add staff', '/users', null, [['name', 'Name', 'text'], ['email', 'Email', 'email'], ['password', 'Temporary password (10+ characters)', 'password'], ['role', 'Role', 'select', 'staff', roles]]))
    + table(['Name', 'Email', 'Role', 'Active', ''], data.users.map(u => [esc(u.name), esc(u.email), u.role, u.active ? 'Yes' : 'No',
      btn('Edit', () => simple('Edit staff', '/users', u, [['name', 'Name', 'text', u.name], ['role', 'Role', 'select', u.role, roles], ['active', 'Can sign in', 'select', u.active, yes]]))]) .map((r, i) => data.users[i].role === 'staff' ? [...r.slice(0, -1), r.at(-1) + btn('Set PIN', () => edit('POS PIN for ' + data.users[i].name, [['pin', '6 digits (empty removes it)', 'password']], b => api(`/users/${data.users[i].id}/pin`, 'PATCH', b)))] : r)),
  Shop: () => {
    const s = data.shop, ro = data.me.role === 'admin' ? '' : 'disabled';
    const field = (k, label, type = 'text', extra = '') => `<label>${label}<input name="${k}" type="${type}" value="${esc(type === 'time' ? s[k].slice(0, 5) : s[k] ?? '')}" ${ro} ${extra}></label>`;
    const tick = (name, v, label, on) => `<label><input type="checkbox" name="${name}" value="${v}" ${on ? 'checked' : ''} ${ro}>${label}</label>`;
    return head('Shop Settings', ro ? 'Only an admin can change these' : 'Ordering rules and opening hours') + `<form id="settings" class="card2"><div class="cols">${field('name', 'Shop name')}${field('queue_prefix', 'Queue number prefix (resets daily)', 'text', 'maxlength="3"')}
      <label>Currency<input value="${esc(s.currency)}" disabled></label><label>Timezone<input value="${esc(s.timezone)}" disabled></label>
      <fieldset><legend>Order types</legend>${tick('order_types', 'dine_in', 'Dine-in', s.order_types.includes('dine_in'))}${tick('order_types', 'pickup', 'Pickup', s.order_types.includes('pickup'))}</fieldset>
      ${field('prep_minutes', 'Preparation minutes (optional)', 'number', 'min="1" max="240"')}${field('weekday_open', 'Weekdays open', 'time')}${field('weekday_close', 'Weekdays close', 'time')}${field('weekend_open', 'Weekend open', 'time')}${field('weekend_close', 'Weekend close', 'time')}</div>
      ${tick('enforce_hours', 'yes', 'Block orders outside opening hours', s.enforce_hours)}<label>Pickup instructions<textarea name="pickup_note" rows="3" maxlength="200" ${ro}>${esc(s.pickup_note)}</textarea></label>
      <div class="cols">${field('address', 'Address on receipt')}${field('phone', 'Phone on receipt')}${field('vat_rate', 'VAT included in prices (%), 0 hides it', 'number', 'min="0" max="30" step="0.01"')}</div>
      <h3>Payment methods at the counter</h3><div class="cols">${[['cash', 'Cash'], ['card', 'Debit / Credit card'], ['gcash', 'GCash / Maya'], ['qrpay', 'QR Pay']].map(([v, t]) => tick('payment_methods', v, t, s.payment_methods.includes(v))).join('')}</div>
      <h3>Discounts for the POS</h3><p>Clear a name to remove that discount. Save to get more empty rows.</p>${Array.from({ length: Math.min(10, s.discounts.length + 2) }, (_, i) => { const d = s.discounts[i] || {};
        return `<div class="drow"><input type="hidden" name="d_id" value="${esc(d.id || '')}"><input name="d_name" maxlength="40" placeholder="Name, e.g. Staff meal" aria-label="Discount name" value="${esc(d.name)}" ${ro}>
          <select name="d_type" aria-label="Discount type" ${ro}><option value="percent">Percent (%)</option><option value="amount" ${d.type === 'amount' ? 'selected' : ''}>Amount (₱)</option></select>
          <input name="d_value" type="number" min="0.01" step="0.01" aria-label="Discount value" value="${esc(d.value)}" ${ro}></div>`; }).join('')}
      <h3>Customer screen promotion</h3><div class="cols">${field('promo_title', 'Headline (empty hides the panel)', 'text', 'maxlength="60"')}${field('promo_text', 'Details', 'text', 'maxlength="120"')}</div>
      <h3>Receipt printers</h3><div class="cols">${[['receipt', 'Counter printer (customer receipt)'], ['kitchen', 'Barista printer (preparation ticket)']].map(([k, label]) => { const p = s.print_config[k];
        const sel = (name, v, list) => `<select name="${k}_${name}" ${ro}>${list.map(([x, t]) => `<option value="${x}" ${x === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
        return `<fieldset><legend>${label}</legend>${tick(k + '_enabled', 'yes', 'Print automatically', p.enabled)}<label>Connection${sel('type', p.type, [['network', 'Network (LAN or Wi-Fi)'], ['usb', 'USB / shared printer']])}</label>
          <label>Address<input name="${k}_address" value="${esc(p.address)}" placeholder="192.168.1.50 or \\\\localhost\\POS58" ${ro}></label><label>Paper${sel('width', p.width, [[48, '80 mm'], [32, '58 mm']])}</label>
          ${btn('Test print', () => run(async () => { await api('/print-test', 'POST', { kind: k }); notify('info', 'Test sent', 'It prints within a few seconds if the print helper is running.'); })).replace('<button', '<button type="button"')}</fieldset>`; }).join('')}</div>${ro ? '' : '<div class="end"><button type="reset" class="ghost">Cancel</button><button class="primary">Save settings</button></div>'}</form>`;
  },
  'QR codes': () => head('QR Codes', 'Codes for tables and pickup points', action('Print all posters', () => open('poster.html'), 'ghost') + action('+ Generate QR', () => simple('New QR code', '/qr', null, [['label', 'Label, e.g. Table 1', 'text']]), 'primary'))
    + `<div class="qrgrid">${data.qr.map(c => { const img = `/api/admin/qr/${encodeURIComponent(c.code)}/image`; return `<article class="card2 ${c.active ? '' : 'off'}"><div class="between"><h3>${esc(c.label)}</h3><span class="soldout">${c.active ? 'Active' : 'Off'}</span></div>
      <img src="${img}" alt="QR code for ${esc(c.label)}"><small>${esc(data.site)}/order.html?qr=${esc(c.code)}</small>
      <div class="between"><a href="${img}?format=png" download="qr-${esc(c.label)}.png">Download PNG</a>${action('Print poster', () => open('poster.html#' + encodeURIComponent(c.code)), 'tl')}
      ${action(c.active ? 'Turn off' : 'Turn on', () => patch('/qr/' + c.code, { active: !c.active }), 'tl')}</div></article>`; }).join('') || '<p>No QR codes yet. Generate one for each table.</p>'}</div>`,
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

const NAV = [['Dashboard', 'Dashboard'], ['Products', 'Menu Management'], ['Orders', 'Orders & History'], ['Loyalty', 'Customers & Loyalty'], ['Website', 'Website'], ['QR codes', 'QR Codes'], ['Staff', 'Staff & Access'], ['Reports', 'Reports'], ['Shop', 'Settings']];
function render() {
  buttons = [];
  const section = ['Categories', 'Choices'].includes(tab) ? 'Products' : tab, title = NAV.find(n => n[0] === section)[1];
  $('#tabs').innerHTML = NAV.filter(n => n[0] !== 'Staff' || data.me.role === 'admin').map(([k, label]) => `<button data-tab="${k}" class="${k === section ? 'on' : ''}">${label}</button>`).join('');
  $('#branch').textContent = 'Admin Portal / ' + title;
  $('#today').textContent = data.shop.name + ' · ' + new Date().toLocaleDateString('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' });
  $('#me').textContent = `${data.me.name} · ${data.me.role}`;
  $('#view').innerHTML = views[tab]();
  if (tab === 'Products' || tab === 'Loyalty') filterRows();
}
async function refresh() { [data, over, club, web] = await Promise.all([api('/data'), api('/overview'), api('/members'), api('/website')]); render(); }
document.addEventListener('change', e => {
  if (e.target.id === 'slide' && e.target.files[0]) run(async () => { await api('/slides', 'POST', e.target.files[0]); await refresh(); notify('success', 'Picture added'); });
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'rules') return;
  e.preventDefault();
  const f = new FormData(e.target), [names, ats, styles, perks] = ['t_name', 't_at', 't_style', 't_perks'].map(k => f.getAll(k));
  const tiers = names.map((name, i) => ({ name: name.trim(), at: Number(ats[i]), style: styles[i], perks: perks[i].split('\n').map(x => x.trim()).filter(Boolean) })).filter(t => t.name);
  run(async () => { await api('/website', 'PATCH', { loyalty: { needed: Number(f.get('needed')), pesosPerPoint: Number(f.get('pesosPerPoint')), tiers } }); await refresh(); notify('success', 'Loyalty rules saved'); });
});
document.addEventListener('input', e => { if (e.target.id === 'psearch') { find = e.target.value.toLowerCase(); filterRows(); } });
document.addEventListener('submit', e => {
  if (e.target.id === 'webform') {
    e.preventDefault();
    const f = e.target.elements;
    const site = { phone: f.phone.value, email: f.email.value, events: readRows('events', 'title'), team: readRows('team', 'name'), faq: readRows('faq', 'q').map(r => [r.q, r.a]), social: readRows('social', 'name') };
    run(async () => { await api('/website', 'PATCH', { site, review_url: f.review_url.value }); await refresh(); notify('success', 'Website saved'); });
    return;
  }
  if (e.target.id !== 'settings') return;
  e.preventDefault();
  const f = new FormData(e.target), body = Object.fromEntries(f);
  body.print_config = {};
  for (const k of ['receipt', 'kitchen']) {
    body.print_config[k] = { enabled: f.has(k + '_enabled'), type: f.get(k + '_type'), address: f.get(k + '_address'), width: Number(f.get(k + '_width')) };
    for (const x of ['enabled', 'type', 'address', 'width']) delete body[`${k}_${x}`];
  }
  body.vat_rate = Number(body.vat_rate) || 0;
  body.order_types = f.getAll('order_types');
  body.payment_methods = f.getAll('payment_methods');
  const [ids, names, types, values] = ['d_id', 'd_name', 'd_type', 'd_value'].map(k => f.getAll(k));
  body.discounts = names.map((name, i) => ({ id: ids[i] || Date.now().toString(36) + i, name: name.trim(), type: types[i], value: Number(values[i]) })).filter(d => d.name);
  for (const k of ['d_id', 'd_name', 'd_type', 'd_value']) delete body[k]; body.enforce_hours = f.has('enforce_hours'); body.prep_minutes = body.prep_minutes ? Number(body.prep_minutes) : null;
  run(async () => { await api('/shop', 'PATCH', body); await refresh(); notify('success', 'Settings saved', 'The counter screen updates the next time it loads.'); });
});
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) { tab = b.dataset.tab; render(); }
  else if (b.dataset.chip !== undefined) { cat = b.dataset.chip; filterRows(); }
  else if (b.id === 'out') run(async () => { await fetch('/api/staff/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); location.href = 'admin-login.html'; });
  else if (b.dataset.i) buttons[b.dataset.i](b);
});
refresh().catch(e => $('#view').textContent = e.message);

// Pages for every long table (10 rows) and the QR card grid (9 cards).
function paginate(box, items, size) {
  const bar = document.createElement('div');
  bar.className = 'pager'; box.after(bar);
  box.showPage = page => {
    const list = items().filter(x => !x.dataset.off), pages = Math.max(1, Math.ceil(list.length / size));
    page = Math.min(Math.max(1, page), pages);
    list.forEach((x, i) => x.hidden = i < (page - 1) * size || i >= page * size);
    bar.hidden = list.length <= size;
    const near = [...new Set([1, page - 1, page, page + 1, pages])].filter(n => n >= 1 && n <= pages);
    const b = (label, to, on, off) => `<button type="button" data-page="${to}" class="${on ? 'on' : ''}" ${off ? 'disabled' : ''}>${label}</button>`;
    bar.innerHTML = `<small>Showing ${list.length ? (page - 1) * size + 1 : 0}–${Math.min(page * size, list.length)} of ${list.length}</small><span>${b('Previous', page - 1, false, page === 1)}${near.map(n => b(n, n, n === page)).join('')}${b('Next', page + 1, false, page === pages)}</span>`;
  };
  bar.addEventListener('click', e => { const to = e.target.closest('button')?.dataset.page; if (to) { e.stopPropagation(); box.showPage(Number(to)); $('.admin-main').scrollTop = 0; } });
  box.showPage(1);
}
new MutationObserver(() => {
  for (const t of document.querySelectorAll('#view table:not([data-paged])')) { t.dataset.paged = 1; paginate(t, () => [...t.tBodies[0].rows], 10); }
  for (const g of document.querySelectorAll('#view .qrgrid:not([data-paged])')) { g.dataset.paged = 1; paginate(g, () => [...g.children], 9); }
}).observe($('#view'), { childList: true, subtree: true });

// The menu can be hidden to give pages the full width.
const nav = off => { document.body.classList.toggle('nav-off', off); $('#navbtn').setAttribute('aria-expanded', !off); try { localStorage.setItem('nl-admin-nav', off ? '1' : ''); } catch {} };
$('#navbtn').addEventListener('click', () => nav(!document.body.classList.contains('nav-off')));
try { nav(!!localStorage.getItem('nl-admin-nav')); } catch {}
