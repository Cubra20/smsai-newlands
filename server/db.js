const { Pool } = require('pg');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const local = /localhost|127\.0\.0\.1/.test(url);
// Set DATABASE_CA to Supabase's CA certificate to verify the server certificate.
const ssl = local ? false : process.env.DATABASE_CA ? { ca: process.env.DATABASE_CA } : { rejectUnauthorized: true };
const pool = new Pool({ connectionString: url, ssl, max: Number(process.env.PG_POOL_MAX || 10), connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000, query_timeout: 20000 });
pool.on('error', e => console.error('db', e.message));
// All or nothing. A deadlock or serialization clash rolls back fully, so it is safe to try again.
async function tx(fn, attempt = 1) {
  const c = await pool.connect();
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r; }
  catch (e) {
    await c.query('rollback').catch(() => {});
    if (attempt < 3 && ['40P01', '40001'].includes(e.code)) return tx(fn, attempt + 1);
    throw e;
  } finally { c.release(); }
}
module.exports = { pool, tx };
