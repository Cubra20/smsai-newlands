const { Pool } = require('pg');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const local = /localhost|127\.0\.0\.1/.test(url);
// Set DATABASE_CA to Supabase's CA certificate to verify the server certificate.
const ssl = local ? false : process.env.DATABASE_CA ? { ca: process.env.DATABASE_CA } : { rejectUnauthorized: true };
const pool = new Pool({ connectionString: url, ssl });
pool.on('error', e => console.error('db', e.message));
async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r; }
  catch (e) { await c.query('rollback'); throw e; }
  finally { c.release(); }
}
module.exports = { pool, tx };
