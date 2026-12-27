// Staff register a customer's loyalty card at the counter or from the order board.
(() => {
  document.body.insertAdjacentHTML('beforeend', `<dialog id="reg" aria-label="Register loyalty card"><form id="regform"><h3>Register loyalty card</h3><div id="regbody"></div>
    <div class="acts"><button type="button" class="ghost" id="regclose">Close</button><button class="pill dark" id="regsave">Create card</button></div></form></dialog>`);
  const q = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  window.registerCard = () => {
    q('regbody').innerHTML = `<label>Customer name<input id="rn" required maxlength="60"></label><label>Mobile number<input id="rm" type="tel" required placeholder="09171234567"></label><label>Email (optional)<input id="re" type="email"></label>
      <label class="opt"><input type="checkbox" required> The customer agrees that the café keeps these details for the loyalty card</label>`;
    q('regsave').hidden = false; q('reg').showModal();
  };
  q('regclose').onclick = () => q('reg').close();
  q('regform').addEventListener('submit', async e => {
    e.preventDefault(); q('regsave').disabled = true;
    const r = await fetch('/api/staff/members', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: q('rn').value, mobile: q('rm').value.replace(/[\s-]/g, ''), email: q('re').value }) }).catch(() => null);
    const out = await r?.json().catch(() => ({}));
    q('regsave').disabled = false;
    if (!r?.ok) return notify('error', 'Not registered', out?.error || 'Please try again.');
    q('regbody').innerHTML = `<p style="text-align:center"><b>${esc(out.code)}</b><br>Ask the customer to scan this to open their card.</p><div style="width:220px;margin:auto">${out.qrSvg}</div>`;
    q('regsave').hidden = true;
    const field = document.getElementById('mcode');
    if (field) { field.value = out.code; field.dispatchEvent(new Event('change')); }
  });
})();
