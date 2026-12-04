# Running the app

## First-time setup

### Prerequisites

- Node.js 20.19+ or 22.12+
- pnpm 10+

From PowerShell, open the project folder and install dependencies:

```powershell
Set-Location C:\path\to\Barr.io
pnpm install
```

Create the local environment file from the example if it does not already
exist:

```powershell
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

Set these browser-safe values in `.env.local`:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_TURNSTILE_SITE_KEY` (needed for the pre-visit Ask for Help form)

Do not put a Supabase service-role key or database password in `.env.local`.
For the Supabase project, database migrations, Edge Functions, and administrator
setup, follow [SUPABASE_SETUP.md](./SUPABASE_SETUP.md).

### Start the development server

```powershell
pnpm dev --host 0.0.0.0 --port 8443
```

Open [http://localhost:8443](http://localhost:8443). Keep the terminal open
while using the app; press `Ctrl+C` there to stop the server.

## Run it again later

1. Open PowerShell in the project folder.
2. Start the server:

   ```powershell
   pnpm dev --host 0.0.0.0 --port 8443
   ```

3. Open [http://localhost:8443](http://localhost:8443).

You do not need to reinstall dependencies each time. Run `pnpm install` again
only after dependencies change or when `node_modules` is missing. Keep `.env.local`
in place; Vite reads it when the server starts, so restart the server after
changing environment values.

## Production build check

To confirm the app can be built:

```powershell
pnpm build
```

To serve that build locally instead of using the development server:

```powershell
pnpm preview --host 0.0.0.0 --port 8443
```
