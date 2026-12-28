const fs = require('fs'), path = require('path');
const { pool, tx } = require('./db');
(async () => {
  const dir = path.join(__dirname, '../supabase/migrations');
  // Two deploys at once must not run migrations together.
  const lock = await pool.connect();
  await lock.query('select pg_advisory_lock(7421)');
  await pool.query('create table if not exists schema_migrations(name text primary key); alter table schema_migrations enable row level security');
  for (const f of fs.readdirSync(dir).sort()) await tx(async c => {
    if ((await c.query('select 1 from schema_migrations where name=$1', [f])).rowCount) return;
    await c.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    await c.query('insert into schema_migrations values($1)', [f]);
    console.log('applied', f);
  });
  await lock.query('select pg_advisory_unlock(7421)');
  lock.release();
  await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
