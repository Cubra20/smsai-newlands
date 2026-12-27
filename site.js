// Header, footer and the repeating blocks of the public website.
(async () => {
  try { const live = await (await fetch('/api/site')).json(); for (const [k, v] of Object.entries(live)) if (v && !(Array.isArray(v) && !v.length && k === 'faq')) SITE[k] = v; } catch {}
  const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const page = document.body.dataset.page;
  const nav = [['home', 'index.html', 'Home'], ['menu', 'menu.html', 'Menu'], ['story', 'story.html', 'About Us'], ['locations', 'locations.html', 'Locations'], ['events', 'events.html', 'Events'], ['contact', 'contact.html', 'Contact'], ['loyalty', 'loyalty.html', 'Rewards']];
  document.body.insertAdjacentHTML('afterbegin', `<div class="top"><span>📍 Silang, Cavite, Philippines</span>${SITE.phone ? `<span>📞 ${esc(SITE.phone)}</span>` : ''}<span>✉ ${esc(SITE.email)}</span><span class="sp">${SITE.social.map(s => `<a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.name)}</a>`).join(' ')}</span></div>
    <header class="hdr"><a class="logo" href="index.html"><img src="images/logo.png.png" alt="" onerror="this.remove()"><span>NEWLANDS<small>Coffee shop</small></span></a>
    <button class="burger" aria-label="Menu" aria-expanded="false">☰</button><nav>${nav.map(([k, h, t]) => `<a href="${h}" ${k === page ? 'class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
    ${page === 'menu' ? '<button class="btn" data-act="drawer">My Order <b id="count">0</b></button>' : '<a class="btn" href="order.html">Order Online →</a>'}</header>`);
  $('.burger').onclick = e => e.target.setAttribute('aria-expanded', $('.hdr').classList.toggle('open'));
  document.body.insertAdjacentHTML('beforeend', `<section class="loop dark"><h2>Stay in the <em>Coffee Loop!</em></h2><p>Subscribe for offers, new drinks and café events.</p>
    <form id="sub"><input type="email" required placeholder="Enter your email address" aria-label="Email address"><button class="btn" aria-label="Subscribe">→</button></form></section>
    <footer>Newland’s Café · Sisters of Mary School · We keep your email only to send café news; write to us to be removed.</footer>`);
  const send = async (url, body, form, done) => {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw 0;
      form.reset(); notify('success', done, 'Thank you!');
    } catch { notify('error', 'Not sent', 'Please try again in a moment.'); }
  };
  $('#sub').onsubmit = e => { e.preventDefault(); send('/api/subscribe', { email: e.target[0].value }, e.target, 'Subscribed'); };
  if ($('#cform')) $('#cform').onsubmit = e => { e.preventDefault(); send('/api/messages', { name: $('#cn').value, email: $('#ce').value, body: `[${$('#cs').value}] ${$('#cm').value}` }, e.target, 'Message sent'); };

  const tag = x => x.sample ? '<span class="sample">Sample</span>' : '';
  const fill = (id, list, html, empty) => { const el = $(id); if (el) el.innerHTML = list.map(html).join('') || `<p>${empty}</p>`; };
  const maps = 'https://maps.google.com/maps?cid=6719475948120727028';
  fill('#branches', SITE.locations, l => `<article class="card"><div class="ph" data-photo="${esc(l.photo)}"></div><div class="body"><h3>${esc(l.name)}</h3><p>${esc(SITE.address)}</p><p>🕒 ${esc(SITE.hours)}</p><p>${l.tags.map(t => `<span class="chip">${esc(t)}</span>`).join(' ')}</p><div class="row"><a class="btn alt" href="${maps}" target="_blank" rel="noopener">Get Directions</a><a class="btn" href="order.html">Order Here →</a></div></div></article>`, 'Locations coming soon.');
  fill('#team', SITE.team, m => `<article class="card"><div class="ph" data-photo="barista"></div><div class="body">${tag(m)}<h3>${esc(m.name)}</h3><p>${esc(m.role)}</p></div></article>`, 'Meet our student baristas at the counter.');
  fill('#events', SITE.events, v => `<article class="card"><div class="ph" data-photo="events"></div><div class="body"><span class="chip">${esc(v.date)}</span> ${tag(v)}<h3>${esc(v.title)}</h3><p>${esc(v.text)}</p><p>📍 Silang · ${esc(v.price)}</p><a class="btn" href="contact.html">Learn More →</a></div></article>`, 'New events will be announced soon.');
  fill('#quotes', SITE.reviews || [], t => `<blockquote class="card body">${'★'.repeat(t.rating)}<br>“${esc(t.quote)}”<br><b>${esc(t.name)}</b></blockquote>`, 'Visited us? Rate your order to tell us what you think.');
  const rate = $('#rating');
  if (rate && SITE.rating?.count) rate.innerHTML = `<p><b>★ ${SITE.rating.avg}</b> from ${SITE.rating.count} online order rating${SITE.rating.count > 1 ? 's' : ''} · <a href="${esc(SITE.reviewUrl)}" target="_blank" rel="noopener">Review us on Google</a></p>`;
  fill('#sellers', SITE.best || [], x => `<article class="card body"><b>🔥 ${esc(x.name)}</b><p>Best seller</p></article>`, 'Best sellers appear after a few completed orders.');
  fill('#loved', SITE.loved || [], x => `<article class="card body"><b>♥ ${esc(x.name)}</b><p>★ ${x.rating} in ${x.ratings} rated orders</p></article>`, 'Favourites appear once items have at least three ratings.');
  fill('#faq', SITE.faq, ([q, a]) => `<details class="card"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`, '');
  fill('#info', [['📞 Phone', SITE.phone], ['✉ Email', SITE.email], ['📍 Address', SITE.address], ['🕒 Opening hours', SITE.hours]].filter(x => x[1]), ([k, v]) => `<p><small>${k}</small><br><b>${esc(v)}</b></p>`, '');
  // Home page drinks and food come from the live menu, so prices and names are never made up.
  if ($('#signature')) fetch('/api/shops/1/menu').then(r => r.json()).then(({ products }) => {
    const card = p => `<article class="card"><div class="ph" ${p.image_path ? `style="background-image:url('${encodeURI(p.image_path)}')"` : ''}></div><div class="body row"><b>${esc(p.name)}</b><a class="btn round" href="menu.html" aria-label="See ${esc(p.name)}">→</a></div></article>`;
    const pick = names => names.map(n => products.find(p => p.name.toLowerCase() === n.toLowerCase())).filter(Boolean);
    const drinks = pick(['Cappuccino', 'Caramel Macchiato', 'Matcha Latte', 'Spanish Latte', 'Latte']);
    fill('#signature', drinks.length ? drinks : products.slice(0, 5), card, '');
    fill('#best', products.filter(p => p.category === 'Meals').slice(0, 3), card, '');
  }).catch(() => fill('#signature', [], String, 'See our menu.'));
  // Photos: put images/site/<name>.jpg in the project. A warm gradient shows until then.
  for (const el of document.querySelectorAll('[data-photo]')) el.style.backgroundImage = `url('images/site/${el.dataset.photo}.jpg'), linear-gradient(135deg,#d9a066,#4a2815)`;
})();
