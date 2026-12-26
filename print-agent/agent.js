// Runs on the counter computer (Node 22+, no packages). Fetches print jobs and sends them to the printers.
//   node --env-file=.env agent.js          start printing
//   node agent.js scan 192.168.1           look for network printers on your Wi-Fi/LAN
const net = require('net'), fs = require('fs/promises');
const probe = (host, port, data, ms = 5000) => new Promise((done, fail) => {
  const s = net.connect({ host, port }, () => data ? s.end(data, done) : (s.destroy(), done()));
  s.setTimeout(ms, () => { s.destroy(); fail(new Error('Printer did not answer')); });
  s.on('error', fail);
});
async function send(job) {
  const data = Buffer.from(job.data, 'base64');
  if (job.type === 'network') { const [host, port = 9100] = job.address.split(':'); return probe(host, Number(port), data); }
  return fs.writeFile(job.address, data); // USB: a shared Windows printer (\\localhost\NAME) or /dev/usb/lp0
}
async function api(path, body) {
  const r = await fetch(process.env.SERVER_URL + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + process.env.PRINT_AGENT_KEY, 'content-type': 'application/json' },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('Server answered ' + r.status);
  return r.json();
}
async function run() {
  if (process.argv[2] === 'scan') {
    const hosts = Array.from({ length: 254 }, (_, i) => `${process.argv[3]}.${i + 1}`);
    const found = await Promise.all(hosts.map(h => probe(h, 9100, null, 1500).then(() => h, () => null)));
    return console.log(found.filter(Boolean).join('\n') || 'No printer found on port 9100');
  }
  console.log('Print helper running');
  for (;;) {
    try {
      for (const job of await api('/api/print/jobs')) {
        const error = await send(job).then(() => null, e => e.message.slice(0, 200));
        if (error) console.error(new Date().toLocaleTimeString(), job.address, error);
        await api('/api/print/jobs/' + job.id, { error });
      }
    } catch (e) { console.error(new Date().toLocaleTimeString(), e.message); }
    await new Promise(r => setTimeout(r, 2000));
  }
}
run();
