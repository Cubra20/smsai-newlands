// Hourly tidy-up so the queues and sessions do not grow for ever. Safe to run on several instances.
const { pool } = require('./db');
async function tidy() {
  await pool.query("delete from staff_sessions where expires_at<now()");
  await pool.query("update print_jobs set status='failed',error='Expired before it could print' where status='pending' and created_at<now()-interval '1 hour'");
  await pool.query("delete from print_jobs where created_at<now()-interval '7 days'");
}
module.exports = () => { const run = () => tidy().catch(e => console.error('tidy', e.message)); run(); setInterval(run, 3600000).unref(); };
