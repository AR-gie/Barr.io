# Barr.io Security Review

**Review date:** 2026-10-18  
**Scope:** Source/configuration review of the Barr.io application in this workspace  
**Overall result:** One high-severity access-control vulnerability identified

## Findings

### 1. Staff role privilege escalation

- **Severity:** HIGH
- **Confidence:** 10/10
- **Category:** Broken access control
- **Location:** [`supabase/migrations/20261018090000_initial_schema.sql`](../supabase/migrations/20261018090000_initial_schema.sql), lines 130 and 382–385

The `private.is_admin()` predicate treats `administrator`, `service_desk`, and
`records_officer` as equally privileged. The `user_roles` table grants
authenticated users `INSERT`, `UPDATE`, and `DELETE` privileges, while its
“Admins can manage user roles” policy relies on that broad predicate. A
`service_desk` or `records_officer` account can therefore satisfy the policy to
manage staff roles, including assigning itself or another account the
`administrator` role. The same broad predicate also grants those roles
administrator-level access to sensitive data and operations protected by it.

This is a database/API authorization issue: a lower-privileged authenticated
staff member may bypass application UI restrictions by issuing direct requests
to the Supabase Data API.

**Recommended remediation:**

- Separate administrator-only checks from general staff checks.
- Restrict `user_roles` insertion, update, and deletion to the intended
  administrator authority (and, if required by policy, the designated IT
  administrator).
- Prevent ordinary staff from changing their own or another user's role
  assignments.
- Review every policy and database operation using `private.is_admin()` and
  apply least-privilege, role-specific authorization.
- Add policy tests proving lower-privileged staff cannot grant roles, alter
  role assignments, or access administrator-only data.

## Controls that appeared reasonable

- The reviewed frontend uses a Supabase publishable key; no service-role key
  was found in the reviewed client source.
- Application tables have RLS enabled, with ownership and staff policies
  defined in the reviewed migrations.
- Staff-account creation and account-settings changes perform server-side
  identity and authorization checks in their Edge Functions.
- Resident visit tokens are generated using cryptographic randomness, stored
  as hashes, and checked for active, recent visits by the submission function.
- The pre-visit help form verifies Turnstile server-side. Attachment handling
  applies type and size restrictions, and the migration configures its bucket
  as private.
- User text is rendered through normal React JSX in the reviewed source; no
  unsafe HTML-rendering sink was identified. CSV exports escape
  formula-prefixed cells.
- Dependency manifests and lockfiles are present. No dependency advisory scan
  was performed.

## Scope and limitations

- This was a source/configuration review, not a live-project assessment.
  Deployed policies, Edge Functions, secrets, Auth settings, Storage policies,
  and production deployment headers were not queried or tested.
- Migration and setup files describe intended configuration and may differ
  from deployed settings.
- No remote systems were probed and no destructive tests were run.
- Workspace Git metadata resolves to `C:\` and no commit history was available,
  so a reliable branch diff could not be established. The review covers the
  application files present in the workspace.
- This report does not certify that the system is secure. Address the
  high-severity finding and verify the fix against the deployed database
  policies before relying on role separation.
