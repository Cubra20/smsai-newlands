// Offline cash sales: kept on this device, then sent with the same key so none is recorded twice.
(() => {
  const open = () => new Promise((ok, no) => { const r = indexedDB.open('nl-pos', 1); r.onupgradeneeded = () => r.result.createObjectStore('sales', { keyPath: 'key' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, fn) => { const db = await open(); return new Promise((ok, no) => { const t = db.transaction('sales', mode), req = fn(t.objectStore('sales')); t.oncomplete = () => ok(req.result); t.onerror = () => no(t.error); }); };
  const all = () => run('readonly', s => s.getAll());
  const badge = document.createElement('button');
  badge.id = 'offq'; badge.type = 'button'; badge.className = 'sec'; badge.hidden = true;
  $('.pbar').append(badge);
  async function count() {
    const list = await all(), stuck = list.filter(x => x.error).length;
    badge.hidden = !list.length;
    badge.textContent = `${list.length} unsent sale${list.length === 1 ? '' : 's'}${stuck ? ` · ${stuck} need attention` : ''}`;
  }
  const net = window.fetch;
  window.fetch = async (url, options = {}) => {
    if (url !== '/api/staff/pos' || options.method !== 'POST') return net(url, options);
    const body = JSON.parse(options.body);
    let response;
    try { response = await net(url, options); if (![502, 503, 504].includes(response.status)) return response; }
    catch (e) { response = e; }
    // Only plain cash sales can wait: card checks, tickets and rewards need the server.
    if (body.payment !== 'cash' || body.hold || body.redeem) { if (response instanceof Error) throw response; return response; }
    const key = options.headers['Idempotency-Key'], total = due();
    await run('readwrite', s => s.put({ key, body: options.body, total, at: Date.now() }));
    await count();
    notify('warning', 'Saved on this device', 'Nothing printed: tell the barista the order now.');
    return new Response(JSON.stringify({ queueNumber: 'OFF-' + key.slice(0, 4).toUpperCase(), total: total.toFixed(2), qrSvg: '' }), { status: 201 });
  };
  let sending = false;
  async function sync() {
    if (sending || !navigator.onLine) return;
    sending = true;
    try {
      for (const x of (await all()).sort((a, b) => a.at - b.at)) {
        const r = await net('/api/staff/pos', { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': x.key }, body: x.body });
        if (r.status === 401 || r.status >= 500 || r.status === 429) break; // try again later
        const out = await r.json().catch(() => ({}));
        if (r.ok) {
          await run('readwrite', s => s.delete(x.key));
          if (Number(out.total) !== x.total) notify('warning', `${out.queueNumber}: total differs`, `Collected ${money(x.total)}, system total ${money(out.total)}`);
          else notify('success', 'Offline sale sent', 'Queue number ' + out.queueNumber);
        } else await run('readwrite', s => s.put({ ...x, error: out.error || 'Refused' }));
      }
    } catch {} finally { sending = false; count(); }
  }
  badge.addEventListener('click', async () => {
    for (const x of (await all()).filter(x => x.error))
      if (confirm(`Sale of ${money(x.total)} at ${new Date(x.at).toLocaleTimeString()} was refused: ${x.error}\nWrite it down first. Remove it from this device?`)) await run('readwrite', s => s.delete(x.key));
    await sync(); count();
  });
  addEventListener('online', sync); setInterval(sync, 10000); count(); sync();
  // Install button: Chrome and Edge offer a prompt; iPad and iPhone use Share > Add to Home Screen.
  const install = document.createElement('button');
  install.type = 'button'; install.textContent = 'Install POS'; install.hidden = true;
  $('#side .me').prepend(install);
  let offer;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; install.hidden = false; });
  addEventListener('appinstalled', () => install.hidden = true);
  const ios = /iPad|iPhone/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !navigator.standalone) install.hidden = false;
  install.addEventListener('click', () => offer ? offer.prompt() : notify('info', 'Install on iPad or iPhone', 'Tap Share, then Add to Home Screen.'));
  navigator.serviceWorker?.register('sw.js').catch(() => {});
})();
