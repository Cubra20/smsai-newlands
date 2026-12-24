// Usage: npm run create-admin -- <Auth user UUID> <email> <name> [admin|manager|staff]
const { pool } = require('./db');
const [uid, email, name, role = 'admin'] = process.argv.slice(2);
pool.query('insert into users(id,shop_id,name,email,role) values($1,1,$2,$3,$4)', [uid, name, email, role])
  .then(() => console.log('Added', role, email), e => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
