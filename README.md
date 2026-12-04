# Barr.io

Barr.io is a React and Vite application for barangay services. Residents can
start a session, request documents, submit forms, and find public contact
information. Staff use the admin portal to manage requests, records, accounts,
and activity logs.

## Requirements

- Node.js 22 (see `.mise.toml`)
- pnpm 10.34.3 (see `.mise.toml`)
- A Supabase project for app data and authentication

If you use [mise](https://mise.jdx.dev/), run `mise install` from the project
folder to install the pinned Node.js and pnpm versions.

## First-time setup

1. Install the project dependencies:

   ```powershell
   pnpm install
   ```

2. Create your local environment file:

   ```powershell
   Copy-Item .env.example .env.local
   ```

   On macOS or Linux, use `cp .env.example .env.local`.

3. Edit `.env.local` and set:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
   VITE_TURNSTILE_SITE_KEY=your-cloudflare-turnstile-site-key
   ```

   The Supabase URL and publishable key are required. The Turnstile site key is
   needed for the public support-request verification. `.env.local` is ignored
   by Git; do not commit it.

   `VITE_` variables are included in browser code. Use only a Supabase
   publishable key (or legacy anon key) here—never a service-role key, secret
   key, or database password.

4. Prepare the Supabase project before using the app:

   - Apply the SQL files in `supabase/migrations/` to the project in filename
     order. For a fresh project, use the Supabase Dashboard SQL Editor or your
     established migration workflow. Do not rerun migrations that have already
     been applied.
   - Deploy the required Edge Functions from `supabase/functions/` and
     configure any server-side secrets they require in Supabase. Keep those
     secrets out of `.env.local` and frontend code.

5. Start the development server:

   ```powershell
   pnpm dev
   ```

   Open the URL printed by Vite. By default, this project uses
   `http://localhost:8443`.

## Running it after setup

Whenever you return to the project:

1. Open a terminal in the project folder.
2. Run `pnpm dev`.
3. Open `http://localhost:8443` (or the URL shown in the terminal).
4. Stop the server with **Ctrl+C** when finished.

Keep `.env.local` in place. Restart Vite after changing environment variables.
If port 8443 is already in use, set `PORT` to another free port before starting
Vite. In PowerShell, for example:

```powershell
$env:PORT = "5173"
pnpm dev
```

## Build and checks

```powershell
pnpm build
pnpm exec tsc --noEmit
pnpm format
```

`pnpm build` creates the production bundle in `dist/`. To serve that bundle
locally after building, run `pnpm preview`. There is currently no test script
configured in `package.json`.

## Project layout

- `src/App.tsx` — resident flows, login, and application routing
- `src/AdminPortal.tsx` — staff and admin portal
- `src/lib/` — Supabase client, data access, and shared models
- `src/LoadingCoin.tsx` — shared branded loading indicator
- `public/` — static public assets
- `supabase/migrations/` — database schema and policy migrations
- `supabase/functions/` — Supabase Edge Functions
- `.env.example` — local environment variable template
