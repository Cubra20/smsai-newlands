for (const k of ['DATABASE_URL', 'TOKEN_SECRET', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'])
  if (!process.env[k]) throw new Error(`Missing ${k} (see .env.example)`);
const { pool } = require('./db');
// Only the staff app sends notifications and tidies the queues.
if (process.env.APP_MODE !== 'web') { require('./notify').start(); require('./maintenance')(); }
const port = process.env.PORT || 3000;
const server = require('./app')().listen(port, () => console.log('Listening on ' + port));
// Longer than the load balancer's idle time, so it never reuses a connection we just closed.
server.keepAliveTimeout = 65000; server.headersTimeout = 66000;
process.on('unhandledRejection', e => console.error('unhandled', e?.message || e));
// On a deploy or scale-down: stop taking requests, let current ones finish, then leave.
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => {
  server.close(() => pool.end().finally(() => process.exit(0)));
  server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), 8000).unref();
  setTimeout(() => process.exit(0), 12000).unref();
});
