for (const k of ['DATABASE_URL', 'TOKEN_SECRET', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'])
  if (!process.env[k]) throw new Error(`Missing ${k} (see .env.example)`);
require('./notify').start();
const port = process.env.PORT || 3000;
require('./app')().listen(port, () => console.log('Listening on ' + port));
