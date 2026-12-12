# Aaron and Electra's private space...

A private two-person writing tracker for logging writing progress, viewing charts, and syncing entries through a Neon PostgreSQL database.

## Documentation

- [Project Overview](docs/README.md) - product goals, design philosophy, and stack
- [Architecture & Technical Guide](docs/ARCHITECTURE.md) - data model, API contract, and environment

## Environment

Runtime variables (see `.env.example`):

- `SESSION_SECRET` - **required in every deployed environment** (Vercel Production and Preview). At least 32 random characters used to sign session cookies; generate one with `openssl rand -base64 48`. The API refuses to create sessions without it. Local dev falls back to a random per-process secret.
- `PASSCODE` - shared lock-screen passcode. Defaults to `5947`. A passcode saved in Settings > Security is also accepted.
- `DATABASE_URL` - Neon PostgreSQL pooled connection string (`POSTGRES_URL` is accepted as a fallback for Vercel/Neon integrations). TLS certificates are verified; TLS is skipped only for `localhost` or `sslmode=disable`.

## Development

- `npm run dev` - Start the Vite dev server with an in-memory mock API (`dev/mockApi.ts`)
- `npm run build` - Build the frontend for production
- `npm test` - Run unit tests (auth, settings validation, API handlers)
- `npm run lint` - Type-check the project
- `npm run db:push` - Push the Drizzle schema to Neon

## Deployment

The app is deployed on Vercel as a Vite static frontend plus one serverless function per file in `api/` (`@vercel/node`). Data is stored in Neon PostgreSQL through Drizzle ORM and `node-postgres`. Sessions are HttpOnly, `SameSite=Lax` JWT cookies; mutating endpoints only accept `application/json`. Static assets, favicon, Apple touch icon, and PWA icons are generated from `public/smeemo.png`.

## Passcode easter egg

After 3 wrong passcodes, Smeemo offers a hint and auto-types the passcode from `GET /api/passcode/helper` (and `POST /api/session/bypass` lets you in with `{"attempts": 3}`). This is intentional: the lock screen is a playful gate, not strong protection. Failed attempts are rate limited (10 per client per 15 minutes).
