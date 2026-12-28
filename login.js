// Separate sign-in pages for the POS register and the Admin portal.
const $ = s => document.querySelector(s), admin = document.body.dataset.page === 'admin-login';
const next = admin ? 'admin.html' : 'pos.html';
async function send(url, body) {
  const r = await fetch(url, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || 'Could not sign in');
  return out;
}
async function enter(user) {
  if (admin && user.role === 'staff') { await send('/api/staff/logout', {}); throw new Error('This account is for the POS register, not the Admin portal.'); }
  location.href = next;
}
const fail = e => $('#gerr').textContent = e.message;
$('#gform').addEventListener('submit', async e => {
  e.preventDefault(); fail({ message: '' });
  try {
    const usingPin = $('#pinbox') && !$('#pinbox').hidden;
    try { admin && ($('#remember').checked ? localStorage.setItem('nl-email', $('#email').value) : localStorage.removeItem('nl-email')); } catch {}
    await enter(await send(usingPin ? '/api/staff/pin-login' : '/api/staff/login', usingPin ? { pin: $('#pin').value } : { email: $('#email').value, password: $('#pass').value }));
  } catch (err) { fail(err); if ($('#pin')) $('#pin').value = ''; }
});
$('#peek').addEventListener('click', e => { const show = $('#pass').type === 'password'; $('#pass').type = show ? 'text' : 'password'; e.target.textContent = show ? 'Hide' : 'Show'; });
$('#keys')?.addEventListener('click', e => {
  const k = e.target.dataset.k; if (!k) return;
  $('#pin').value = k === 'clear' ? '' : k === 'back' ? $('#pin').value.slice(0, -1) : ($('#pin').value + k).slice(0, 6);
});
$('#mode')?.addEventListener('click', e => {
  const email = $('#pinbox').hidden === false;
  $('#pinbox').hidden = email; $('#emailbox').hidden = !email;
  for (const x of $('#emailbox').querySelectorAll('input')) x.required = email;
  e.target.textContent = email ? 'Use my PIN instead' : 'Sign in with email instead';
});
$('#forgot')?.addEventListener('click', () => fail({ message: 'Ask an admin to reset your password in Supabase, under Authentication > Users.' }));
try { if (admin) { $('#email').value = localStorage.getItem('nl-email') || ''; $('#remember').checked = !!$('#email').value; } } catch {}
const clock = () => $('#time').textContent = new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
clock(); setInterval(clock, 15000);
send('/health').then(() => $('#online').textContent = 'System online', () => $('#online').textContent = 'Cannot reach the server');
send('/api/staff/me').then(u => { if (!admin || u.role !== 'staff') location.href = next; }).catch(() => {});
