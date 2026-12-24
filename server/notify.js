// Sends queued "ready" notifications. An SMS sender could be added beside push; none is built.
const webpush = require('web-push');
const { tx } = require('./db');
const { tokenFor } = require('./orders');
const configured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);

const push = (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 3600, timeout: 8000, vapidDetails: {
  subject: process.env.VAPID_SUBJECT, publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY } });

// Handles one queued notification. Returns false when nothing is due.
async function runOnce(send = push) {
  return tx(async c => {
    // skip locked: two workers never send the same row at once.
    const n = (await c.query(`select n.id,n.attempts,o.id order_id,o.queue_number,o.status from notification_outbox n join orders o on o.id=n.order_id
      where n.channel='push' and n.status='pending' and n.next_attempt_at<=now() order by n.id limit 1 for update of n skip locked`)).rows[0];
    if (!n) return false;
    const subs = n.status === 'ready' ? (await c.query('select * from push_subscriptions where order_id=$1', [n.order_id])).rows : [];
    const payload = JSON.stringify({ title: `Order ${n.queue_number} is ready`, body: 'Please collect it at the counter.', url: '/track.html#' + tokenFor(n.order_id) });
    let sent = 0, error = null;
    for (const s of subs) {
      try { await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); sent++; }
      catch (e) {
        if ([404, 410].includes(e.statusCode)) await c.query('delete from push_subscriptions where order_id=$1 and endpoint=$2', [n.order_id, s.endpoint]);
        else error = String(e.statusCode || e.message).slice(0, 200);
      }
    }
    const attempts = n.attempts + 1;
    const status = error ? (attempts >= 5 ? 'failed' : 'pending') : sent ? 'sent' : 'skipped';
    await c.query("update notification_outbox set status=$2,attempts=$3,last_error=$4,next_attempt_at=now()+($5*interval '1 second') where id=$1",
      [n.id, status, attempts, error, 15 * 2 ** attempts]);
    return true;
  });
}

function start() {
  if (!configured()) return console.log('Push notifications are off (VAPID settings missing)');
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try { while (await runOnce()); } catch (e) { console.error('notify', e.message); }
    running = false;
  }, 3000);
}
module.exports = { runOnce, start, configured };
