// Tier congratulations, shared by the customer's phone and the counter's second screen.
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  document.head.insertAdjacentHTML('beforeend', `<style>
  .cele{--c:#b9783f;--l:#f3d3b0;position:fixed;inset:0;z-index:80;overflow:auto;background:#faf6ef;display:grid;place-items:center;padding:1rem;font-family:Inter,system-ui,sans-serif;color:#35190c;animation:cin .5s ease both}
  .cele.silver{--c:#8d949c;--l:#e3e7eb}.cele.gold{--c:#c29527;--l:#f7e3a1}.cele.other{--c:#8a4b28;--l:#efd9c4}
  .cele .box{width:min(460px,100%);background:#fff;border:3px solid var(--c);border-radius:20px;padding:1.4rem;text-align:center;display:grid;gap:1rem;justify-items:center}
  .cele .medal{position:relative;width:min(230px,55vw);aspect-ratio:1;display:grid;place-items:center;border-radius:50%;background:repeating-conic-gradient(var(--l) 0 8deg,#fff 8deg 20deg)}
  .cele .coin{width:68%;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,var(--l) 30%,var(--c));display:grid;place-items:center;font-size:3.6rem;animation:pop .7s .2s cubic-bezier(.2,1.6,.4,1) both}
  .cele .rib{position:absolute;bottom:8%;background:var(--c);color:#fff;font-weight:700;padding:.3rem 1.2rem;border-radius:6px;text-transform:uppercase;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
  .cele h2{font:700 clamp(2rem,8vw,2.8rem)/1.1 'Playfair Display',Georgia,serif;margin:0}.cele p{margin:.3rem 0}
  .cele ul{list-style:none;margin:.8rem 0;padding:.9rem 1.2rem;border:1px solid var(--l);border-radius:12px;text-align:left}.cele li::before{content:'✓ ';color:var(--c);font-weight:700}
  .cele .next{display:inline-block;background:var(--l);border-radius:99px;padding:.3rem 1rem;font-weight:600}
  .cele button{min-height:48px;width:100%;border:0;border-radius:99px;background:#8a4b28;color:#fff;font:600 1rem Inter,sans-serif;cursor:pointer;margin-top:.8rem}
  @media(min-width:900px) and (orientation:landscape){.cele .box{width:min(1200px,94vw);grid-template-columns:1fr 1fr;align-items:center;text-align:left;padding:2.5rem;font-size:1.3rem}.cele .medal{width:min(440px,100%)}.cele .coin{font-size:7rem}.cele h2{font-size:clamp(2.4rem,4.5vw,4rem)}}
  @keyframes cin{from{opacity:0}}@keyframes pop{from{transform:scale(.3);opacity:0}}@media(prefers-reduced-motion:reduce){.cele,.cele *{animation:none!important}}</style>`);
  // data: { tier: {name, style, perks}, next: {name, at}, name }
  window.celebrate = (data, { button, ms } = {}) => {
    document.querySelector('.cele')?.remove();
    const t = data.tier, el = Object.assign(document.createElement('div'), { className: 'cele ' + t.style });
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', `${t.name} tier reached`);
    el.innerHTML = `<div class="box"><div class="medal"><div class="coin">☕</div><span class="rib">${esc(t.name)} tier</span></div><div><h2>Congratulations!</h2>
      <p>${data.name ? esc(data.name) + ', you’ve' : 'You’ve'} reached ${esc(t.name)} Member status</p>${t.perks.length ? `<ul>${t.perks.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      <span class="next">${data.next ? `Next: ${esc(data.next.name)} Tier · ${data.next.at.toLocaleString('en-PH')} pts` : '★ Highest tier unlocked'}</span>${button ? `<button type="button">${button}</button>` : ''}</div></div>`;
    document.body.append(el);
    el.querySelector('button')?.addEventListener('click', () => el.remove());
    el.querySelector('button')?.focus();
    if (ms) setTimeout(() => el.remove(), ms);
  };
})();
