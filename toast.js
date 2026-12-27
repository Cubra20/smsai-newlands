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
