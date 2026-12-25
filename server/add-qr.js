// Usage: npm run add-qr -- "Table 1" https://your-site.example
const { pool } = require('./db');
const [label, site = 'http://localhost:3000'] = process.argv.slice(2);
const code = require('crypto').randomBytes(9).toString('base64url');
pool.query('insert into shop_qr_codes values($1,1,$2)', [code, label])
  .then(() => console.log(`${site}/order.html?qr=${code}`), e => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
