// Opening screen, shown once per visit (and once per table code).
(() => {
  const qr = new URLSearchParams(location.search).get('qr'), key = 'nl-splash' + (qr || '');
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch {}
  const menuPage = /order\.html$/.test(location.pathname);
  document.body.insertAdjacentHTML('beforeend', `<style>
  #splash{position:fixed;inset:0;z-index:90;overflow:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.7rem;text-align:center;padding:1.2rem;background:radial-gradient(circle at 50% 35%,#fff6e6,#faf6ef 60%);color:#35190c;font-family:Inter,system-ui,sans-serif;transition:opacity .5s,transform .5s}
  #splash.bye{opacity:0;transform:scale(1.04);pointer-events:none}
  #splash img{height:min(32vh,240px);max-width:70vw;object-fit:contain;animation:rise .9s ease both,float 3s ease-in-out 1s infinite}
  #splash h1{font:600 clamp(2rem,9vw,3rem)/1.1 'Playfair Display',Georgia,serif;margin:0;animation:rise .9s .15s ease both}
  #splash p{margin:0;animation:rise .9s .3s ease both} #splash .t{border:1px solid #e3cdb0;border-radius:99px;padding:.3rem 1rem;font-weight:600}
  #splash .bar{width:min(320px,75vw);height:10px;border-radius:9px;background:#efe3d3;overflow:hidden} #splash .bar i{display:block;height:100%;background:#8a4b28;animation:fill 1.4s ease both}
  #splash button{min-height:52px;padding:0 2.2rem;border:0;border-radius:99px;background:#8a4b28;color:#fff;font:700 1rem Inter,sans-serif;cursor:pointer;animation:rise .6s 1.2s ease both}
  @keyframes rise{from{opacity:0;transform:translateY(18px)}} @keyframes float{50%{transform:translateY(-8px)}} @keyframes fill{from{width:0}}
  @media(prefers-reduced-motion:reduce){#splash,#splash *{animation:none!important;transition:none!important}}</style>
  <div id="splash" role="dialog" aria-label="Welcome"><p class="t" id="stable" hidden></p><img src="images/logo.png.png" alt="Newland’s Café logo" onerror="this.remove()">
  <h1>NEWLANDS</h1><p>${menuPage ? 'QR Ordering &amp; Table Service' : 'A school-based coffee shop with a mission'}</p><p>Every cup helps a student learn.</p>
  <div class="bar" aria-hidden="true"><i></i></div><button type="button">${menuPage ? 'Explore Menu' : 'Come In'} →</button></div>`);
  const box = document.getElementById('splash'), leave = () => { box.classList.add('bye'); setTimeout(() => box.remove(), 500); };
  box.querySelector('button').addEventListener('click', leave);
  box.querySelector('button').focus();
  if (!menuPage) setTimeout(leave, 2600);
  if (qr) fetch('/api/shops/1/qr/' + encodeURIComponent(qr)).then(r => r.ok && r.json()).then(t => { if (t) Object.assign(document.getElementById('stable'), { textContent: '✓ ' + t.label, hidden: false }); }).catch(() => {});
})();
