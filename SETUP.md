# Server setup (Phase 2)
Needs Node 22+. The website pages still use localStorage until Phases 3, 4 and 6 connect them to this API.

1. Create a Supabase project. In Authentication settings, turn off new-user sign-ups.
2. `npm install`, copy `.env.example` to `.env`, fill it in. Use the Session pooler connection string and download the database CA certificate.
3. `npm run migrate` then `npm run seed`.
4. In Supabase: Authentication > Users > Add user. Copy its UUID, then `npm run create-admin -- <uuid> <email> "<name>"`.
5. `npm start`, open http://localhost:3000/health

Tests (use an empty throwaway database, never the real one):
`TEST_DATABASE_URL=postgresql://... npm test`

Secrets: never commit `.env`. To rotate, change the database password or keys in Supabase, update `.env`, restart.
Changing TOKEN_SECRET only affects retries of earlier checkouts; existing tracking links keep working.
