# Supabase setup

Resident visit login and recording do not use Supabase Auth. Resident requests,
resident forms, and attachments are submitted through the
`resident-submission` Edge Function using the active visit token. The public
“Ask for Help” form can be used before a visit, but requires Cloudflare
Turnstile verification. Residents do not need Auth accounts.

## Configure the project

1. Create a Supabase project and copy its **Project URL** and **publishable key**.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY`. These are the browser-safe project URL and
   publishable key, not a database connection string or service-role key.
   Create a Cloudflare Turnstile widget restricted to the app's hostnames and
   set its site key as `VITE_TURNSTILE_SITE_KEY`.
3. Apply the database migrations. For a new, empty project, the Supabase CLI
   applies all migration files in timestamp order:

   ```powershell
   supabase login
   supabase link --project-ref tfbfwrwvivmkzuvdsoav
   supabase db push
   ```

   The migrations create the application tables, RLS policies, storage
   buckets, visit-token submissions, sessionless Turnstile-protected Help
   submissions, username-based administrator roles, and a protected admin
   entry-passcode verifier. Review them before applying them to an existing
   project with application objects or data. The username migration
   intentionally stops if `user_roles` already contains accounts. If it does,
   do not apply that migration until those staff accounts have been safely
   migrated to username-based Auth aliases.

   You can instead run the migration files in the Supabase SQL Editor, in
   timestamp order. If only the first two migrations were applied manually,
   record them before pushing the new migration:

   ```powershell
   supabase migration repair --status applied 20261018090000 --linked
   supabase migration repair --status applied 20261019000000 --linked
   supabase db push
   ```

   If you applied migrations manually, record every previously applied version
   before running `supabase db push`; otherwise the CLI may try to apply them
   again.

   The admin entry-passcode migration is applied to the linked project through
   the SQL Editor. If the earlier migrations are already recorded in CLI
   history, record this migration before the next `db push`:

   ```powershell
   supabase migration repair --status applied 20261021000000 --linked
   ```

   The announcement-form link migration (`20261022000000`) adds an optional
   foreign key from announcements to custom resident forms. Apply it after the
   earlier migrations; if applying it manually in the SQL Editor, record it
   before a future `db push`:

   ```powershell
   supabase migration repair --status applied 20261022000000 --linked
   ```

   Announcement external links are added by migration `20261023000000`. After
   applying it manually in the SQL Editor, record it before a future `db push`:

   ```powershell
   supabase migration repair --status applied 20261023000000 --linked
   ```

   Migration `20261024000000` adds links to the built-in Forms & registration
   page forms. Record it after applying manually:

   ```powershell
   supabase migration repair --status applied 20261024000000 --linked
   ```

   If earlier migrations were also applied manually, record those versions as
   well before pushing.

4. In **Authentication → Sign In / Providers**, leave password-based Email
   authentication enabled. Staff only enter usernames in the app; Supabase
   Auth requires an email identifier internally, so the server creates a
   non-routable `@users.barrio.invalid` alias for each username. These aliases
   are not real contact addresses, are not shown to staff, and are never sent
   mail. No SMTP setup, official email address, or email invitation is needed.
5. Install the Supabase CLI, authenticate, link this project, and deploy the
   resident visit Edge Function:

   ```powershell
   supabase functions deploy resident-visit
   ```

   The function records the entry form's name, contact information, and
   residency without creating an Auth account. It uses a random visit token to
   close only that visit; only the token's hash is stored in the database. The
   service-role key stays in Supabase's function environment.
   `supabase/config.toml` disables gateway JWT verification only for this
   function; it accepts validated visit start/end actions and does not expose
   database reads.
6. If you applied the `20261020000000` migration in the Dashboard SQL Editor,
   record it in migration history before a future `db push`:

   ```powershell
   supabase migration repair --status applied 20261020000000 --linked
   ```

   Do not grant public table insert or read access. The migration permits
   sessionless form rows only for `help`; resident requests and other forms
   still require an active resident visit.

7. Set `TURNSTILE_SECRET_KEY` in Supabase **Edge Function Secrets**, then
   deploy the resident submission function:

   ```powershell
   supabase functions deploy resident-submission
   ```

   The function validates the active visit token, request fields, custom form
   status, and attachment type/size limits. It uses the service-role key only
   server-side, enforces a per-visit submission limit, and writes submitted
   records with the resident session ID. Anonymous Sign-Ins are not required.
   For pre-visit “Ask for Help” submissions, the function validates the
   one-use Turnstile response with Cloudflare and accepts no attachments. The
   secret must stay server-side; never use a `VITE_` variable for it.
   Redeploy this function after changing its request-lookup response so
   residents can see full request details and start a prefilled resubmission.

8. Create the first administrator from the Supabase Dashboard after the
   username migration is applied:

   - In **Authentication → Users**, create a confirmed user with the internal
     alias for the chosen username. The alias is the lowercase username's
     UTF-8 bytes encoded as lowercase hexadecimal, followed by
     `@users.barrio.invalid`; it is not a real email address and must not
     receive mail. For example, username `admin` maps to
     `61646d696e@users.barrio.invalid`.
   - Copy the new Auth user's UUID, then add the role in **SQL Editor**:

     ```sql
     insert into public.user_roles (user_id, display_name, username, role)
     values ('<auth-user-uuid>', '<display-name>', '<username>', 'administrator');
     ```

   Keep the password private and communicate it to the administrator through
   a secure channel. Do not use a real email address.

## Create staff accounts

After the first administrator account is created, deploy the staff-account
Edge Function:

```powershell
supabase functions deploy invite-admin
```

Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to deployed
Edge Functions. Staff creation verifies the caller is an administrator and
creates an Auth account and role without sending email. Administrators assign
an initial password and must communicate credentials through a secure,
private channel. The resident visit function uses the service role only for
the validated session write. Do not add the service-role key to `.env.local`,
Vite variables, browser code, or source control.

Deploy the account-settings function to enable username and password changes:

```powershell
supabase functions deploy account-settings
```

Signed-in staff can update their own username and password. The designated IT
administrator can also select and update any staff account. The function
validates the caller and target account server-side and keeps the service-role
key within the Edge Function environment.

Deploy the admin entry-passcode function after applying the migration:

```powershell
supabase functions deploy admin-entry-passcode
```

The initial admin entry passcode is provided separately to the IT
administrator. Staff must enter it before the username/password login. The IT
administrator can change it under **Creation → Profile creation → Admin entry
passcode**. The function stores only a salted PBKDF2 verifier and authorizes
passcode changes against the IT administrator's signed-in account. This extra
gate does not replace staff username/password authentication.

## Credential hygiene

Never use the Postgres database password or a direct Postgres connection string
in this frontend. If a database password has been shared in chat, rotate it in
the Supabase dashboard before connecting administrative tools.
