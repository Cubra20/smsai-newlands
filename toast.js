// Toast notifications shared by every screen: notify(type, title, message, { label, run, ms })
(() => {
  const css = `#toasts{position:fixed;inset:calc(12px + env(safe-area-inset-top,0px)) 12px auto auto;margin:0;border:0;padding:0;background:none;overflow:visible;width:min(440px,calc(100vw - 24px));display:flex;flex-direction:column;gap:10px;font-family:Inter,system-ui,sans-serif;z-index:999}
  .tst{--c:#2f9e63;position:relative;overflow:hidden;display:flex;align-items:center;gap:12px;background:#fff;color:#2b1c12;border:1px solid #e9e1d6;border-radius:12px;padding:12px 8px 14px 14px;box-shadow:0 10px 28px -12px #2b1c1255}
  .tst i{flex:none;width:32px;height:32px;border-radius:50%;background:var(--c);color:#fff;display:grid;place-items:center;font:700 17px system-ui}
  .tst>div{flex:1;min-width:0}.tst small{display:block;color:var(--c);font-weight:700;font-size:11px;text-transform:uppercase}.tst b{display:block}.tst p{margin:0;font-size:13px}
  .tst button{background:none;border:0;color:inherit;min-width:36px;min-height:36px;cursor:pointer;font-size:16px}.tst button.tact{color:#a85a17;font-weight:700;font-size:14px}
  .tst u{position:absolute;left:0;bottom:0;height:4px;width:100%;background:var(--c);animation:tst linear forwards}@keyframes tst{to{width:0}}
  .tst.alert{background:#ecf8f0;border-color:#9fd3b3}.tst.info{--c:#3579bd}.tst.warning{--c:#c98220}.tst.error{--c:#bd4040}
  .tst.dark{align-self:center;background:#26180f;color:#fff;padding:6px 8px 6px 16px}`;
  const ICONS = { success: '✓', alert: '🔔', info: 'i', warning: '!', error: '!', dark: '✓' };
  let box;
  window.notify = (type, title, message = '', { label, run, ms = type === 'alert' ? 12000 : 5000 } = {}) => {
    if (!box) {
      document.head.insertAdjacentHTML('beforeend', `<style>${css}</style>`);
      box = document.createElement('div'); box.id = 'toasts'; box.popover = 'manual'; document.body.append(box);
    }
    const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
    // A repeated message replaces its earlier copy; at most four are shown.
    for (const t of [...box.children]) if (t.dataset.key === type + title + message) t.remove();
    while (box.children.length > 3) box.firstChild.remove();
    const t = el('div', 'tst ' + type), body = el('div');
    t.dataset.key = type + title + message;
    t.setAttribute('role', type === 'error' || type === 'alert' ? 'alert' : 'status');
    if (type === 'dark') { t.append(el('span', '', '✓'), el('span', '', title)); }
    else { if (type !== 'info') body.append(el('small', '', type)); else body.append(el('small', '', 'info')); body.append(el('b', '', title), el('p', '', message)); t.append(el('i', '', ICONS[type]), body); }
    if (label) { const a = el('button', 'tact', label); a.onclick = () => { t.remove(); run(); }; t.append(a); }
    const close = el('button', '', '✕'); close.setAttribute('aria-label', 'Dismiss'); close.onclick = () => t.remove(); t.append(close);
    if (type !== 'dark') { const bar = el('u'); bar.style.animationDuration = ms + 'ms'; t.append(bar); }
    box.append(t);
    // Shown in the top layer so it stays above open dialogs.
    try { box.hidePopover(); box.showPopover(); } catch {}
    setTimeout(() => t.remove(), ms);
  };
})();
// Smooth page changes: a cross-fade where the browser supports it, and a gentle fade-in everywhere.
document.head.insertAdjacentHTML('beforeend', '<style>@view-transition{navigation:auto}@media(prefers-reduced-motion:no-preference){main{animation:pagein .35s ease both}@keyframes pagein{from{opacity:0}}}</style>');
// A transition the browser skips (for example into a page without it) is not an error.
addEventListener('unhandledrejection', e => { if (/Transition was aborted/.test(e.reason?.message)) e.preventDefault(); });

// ---- Network handling, save state, skeletons and drafts, shared by every screen ----
(() => {
  const real = window.fetch.bind(window), keys = new Map();
  const ready = fn => document.readyState === 'loading' ? addEventListener('DOMContentLoaded', fn) : fn();
  document.head.insertAdjacentHTML('beforeend', `<style>
  .skel{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,200px),1fr));gap:12px;width:100%;grid-column:1/-1}
  .skel i{height:110px;border-radius:12px;background:linear-gradient(90deg,#eee5d8 25%,#f8f2e9 45%,#eee5d8 65%) 0/300% 100%;animation:skel 1.3s linear infinite}
  @keyframes skel{to{background-position:-300% 0}}@media(prefers-reduced-motion:reduce){.skel i{animation:none}}
  .netpill{position:fixed;left:12px;bottom:12px;z-index:998;background:#26180f;color:#fff;border-radius:99px;padding:6px 14px;font:600 13px system-ui;pointer-events:none;max-width:calc(100vw - 24px)}
  .netpill.bad{background:#a63a2a}</style>`);
  const pill = document.createElement('div'); pill.className = 'netpill'; pill.setAttribute('role', 'status'); pill.hidden = true;
  let timer, writing = 0;
  const say = (text, bad, ms) => ready(() => { if (!pill.isConnected) document.body.append(pill); clearTimeout(timer); pill.textContent = text; pill.classList.toggle('bad', !!bad); pill.hidden = false; if (ms) timer = setTimeout(() => pill.hidden = true, ms); });
  addEventListener('offline', () => say('You are offline. Changes cannot be saved.', true));
  addEventListener('online', () => say('Back online', false, 2500));

  window.fetch = async (input, options = {}) => {
    const url = String(input), method = (options.method || 'GET').toUpperCase(), write = method !== 'GET' && !/celebrate|logout|login/.test(url);
    let id;
    // Pay-ins and manual stamps keep one key until they succeed, so a retry is not counted twice.
    if (write && /\/shift\/move|\/stamps$/.test(url)) {
      id = url + options.body;
      if (!keys.has(id) && crypto.randomUUID) keys.set(id, crypto.randomUUID());
      if (keys.has(id)) options = { ...options, headers: { ...options.headers, 'Idempotency-Key': keys.get(id) } };
    }
    if (write) { writing++; say('Saving…'); }
    const go = () => real(input, { signal: AbortSignal.timeout?.(write ? 30000 : 15000), ...options });
    let r;
    try {
      // Reading is safe to repeat once; writing is never repeated automatically.
      r = method === 'GET' ? await go().then(x => [502, 503, 504].includes(x.status) ? go() : x, () => new Promise(res => setTimeout(res, 800)).then(go)) : await go();
    } catch {
      if (write) { writing--; say('Not saved. Check your connection and try again.', true, 6000); }
      throw new Error(navigator.onLine ? 'The server did not answer. Please try again.' : 'You are offline.');
    }
    if (write) {
      writing--;
      if (r.ok) { if (id) keys.delete(id); document.querySelectorAll('form[data-dirty]').forEach(f => delete f.dataset.dirty); if (!writing) say('Saved ✓', false, 1800); }
      else say('Not saved', true, 4000);
    }
    return r;
  };

  // Placeholders while data loads; if it never arrives, offer to try again.
  window.skeleton = (n = 6) => `<div class="skel" aria-label="Loading" role="status">${'<i></i>'.repeat(n)}</div>`;
  ready(() => {
    for (const el of document.querySelectorAll('#items,#view,#signature,#best,#sellers,#loved,#card,#orders,#pages'))
      if (!el.children.length || /^Loading/.test(el.textContent.trim())) el.innerHTML = skeleton();
    setInterval(() => document.querySelectorAll('.skel').forEach(s => {
      if (s.offsetParent && (s.dataset.age = 1 + Number(s.dataset.age || 0)) >= 15) {
        s.outerHTML = '<p role="alert">This is taking too long. <button type="button" onclick="location.reload()">Try again</button></p>';
      }
    }), 1000);
    // Typed details survive a reload (this tab only; passwords are never kept).
    for (const id of ['cname', 'cmobile', 'onote', 'cn', 'ce', 'cm', 'jn', 'jm', 'je']) {
      const el = document.getElementById(id); if (!el || document.body.dataset.page === 'pos') continue;
      try { el.value ||= sessionStorage.getItem('nl-draft-' + id) || ''; } catch {}
      el.addEventListener('input', () => { try { sessionStorage.setItem('nl-draft-' + id, el.value); } catch {} });
      el.form?.addEventListener('reset', () => { try { sessionStorage.removeItem('nl-draft-' + id); } catch {} });
    }
  });
  // Warn before leaving with unsaved settings.
  addEventListener('input', e => { const f = e.target.closest?.('#settings,#webform,#rules,#cfg'); if (f) f.dataset.dirty = 1; });
  addEventListener('beforeunload', e => { if (document.querySelector('form[data-dirty]') || writing) e.preventDefault(); });
  let warned = 0;
  addEventListener('error', e => { if (e.error && Date.now() - warned > 10000) { warned = Date.now(); notify('error', 'Something went wrong', 'Please reload the page if it stops responding.'); } });
})();
