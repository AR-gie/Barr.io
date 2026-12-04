import { createClient } from "npm:@supabase/supabase-js@2"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",

  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",

  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const IT_ADMIN_USER_ID = "a8c635b5-6e91-4972-83fe-0dd3c7d7462c"
const roles = ["administrator", "service_desk", "records_officer"] as const
type UserRole = typeof roles[number]
const permissions = [
  "requests.manage",
  "announcements.manage",
  "forms.manage",
  "records.view",
  "records.manage",
  "sessions.manage",
] as const
type StaffPermission = typeof permissions[number]

function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && roles.some((role) => role === value)
}

function defaultPermissions(role: UserRole): StaffPermission[] {
  if (role === "administrator") return [...permissions]
  if (role === "service_desk") return ["requests.manage"]
  return ["forms.manage", "records.view", "records.manage"]
}

function isPermissionList(value: unknown): value is StaffPermission[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === "string" &&
        permissions.some((permission) => permission === item),
    ) &&
    new Set(value).size === value.length &&
    (!value.includes("records.manage") || value.includes("forms.manage"))
  )
}

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,

    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function authEmailForUsername(username: string) {
  const alias = [...username]

    .map((character) => character.charCodeAt(0).toString(16).padStart(2, "0"))

    .join("")

  return `${alias}@users.barrio.invalid`
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (request.method !== "POST") {
    return respond(405, { success: false, error: "Method not allowed." })
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0)

  if (contentLength > 16 * 1024) {
    return respond(413, { success: false, error: "The request is too large." })
  }

  const authorization = request.headers.get("Authorization")

  const supabaseUrl = Deno.env.get("SUPABASE_URL")

  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

  if (!authorization || !supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(500, {
      success: false,

      error: "The account settings service is not configured.",
    })
  }

  let body: unknown

  try {
    body = await request.json()
  } catch {
    return respond(400, { success: false, error: "Invalid JSON request body." })
  }

  if (!isObject(body)) {
    return respond(400, { success: false, error: "Invalid request body." })
  }

  const targetUserId =
    typeof body.targetUserId === "string" ? body.targetUserId : ""

  const username =
    typeof body.username === "string" ? body.username.trim().toLowerCase() : ""
  const displayName =
    typeof body.displayName === "string" ? body.displayName.trim() : undefined
  const hasRole = Object.prototype.hasOwnProperty.call(body, "role")
  const role = body.role
  const hasPermissions = Object.prototype.hasOwnProperty.call(
    body,
    "permissions",
  )
  const requestedPermissions = body.permissions

  if (body.password !== undefined && typeof body.password !== "string") {
    return respond(400, {
      success: false,

      error: "The new password must be text.",
    })
  }

  const password = typeof body.password === "string" ? body.password : ""

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      targetUserId,
    )
  ) {
    return respond(400, {
      success: false,

      error: "Choose a valid staff account.",
    })
  }

  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
    return respond(400, {
      success: false,

      error:
        "Username must be 3-32 characters, start with a letter or number, and use only letters, numbers, dots, underscores, or hyphens.",
    })
  }

  if (
    (displayName !== undefined &&
      (displayName.length < 1 || displayName.length > 100)) ||
    (body.displayName !== undefined && typeof body.displayName !== "string") ||
    (hasRole && !isUserRole(role)) ||
    (hasPermissions && !isPermissionList(requestedPermissions))
  ) {
    return respond(400, {
      success: false,
      error: "Provide a valid display name, role, or permission selection.",
    })
  }

  if (password.length > 0 && (password.length < 12 || password.length > 128)) {
    return respond(400, {
      success: false,

      error: "New passwords must contain between 12 and 128 characters.",
    })
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },

    auth: { persistSession: false, autoRefreshToken: false },
  })

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: callerData, error: callerError } = await caller.auth.getUser()

  if (callerError || !callerData.user) {
    return respond(401, {
      success: false,

      error: "Sign in to update account settings.",
    })
  }

  const { data: callerRole, error: callerRoleError } = await service

    .from("user_roles")

    .select("user_id, role, username, display_name")

    .eq("user_id", callerData.user.id)

    .maybeSingle()

  if (callerRoleError) {
    console.error(
      "Could not verify account settings access",
      callerRoleError.code,
    )

    return respond(500, {
      success: false,

      error: "Your staff account could not be verified.",
    })
  }

  if (!callerRole) {
    return respond(403, {
      success: false,

      error: "Only signed-in staff can update account settings.",
    })
  }

  const isAdministrator = callerRole.role === "administrator"
  const isOwnAccount = callerData.user.id === targetUserId

  if (!isAdministrator && !isOwnAccount) {
    return respond(403, {
      success: false,

      error: "You can only update your own account.",
    })
  }

  if (!isAdministrator && (hasRole || hasPermissions)) {
    return respond(403, {
      success: false,
      error: "Only administrators can change roles or permissions.",
    })
  }

  if (targetUserId !== IT_ADMIN_USER_ID && username === "it-admin") {
    return respond(409, {
      success: false,

      error: "That username is reserved for the IT administrator.",
    })
  }

  const { data: targetRole, error: targetRoleError } = await service

    .from("user_roles")

    .select("username, display_name, role, permission_codes")

    .eq("user_id", targetUserId)

    .maybeSingle()

  if (targetRoleError) {
    console.error(
      "Could not load account settings target",
      targetRoleError.code,
    )

    return respond(500, {
      success: false,

      error: "The selected staff account could not be loaded.",
    })
  }

  if (!targetRole) {
    return respond(404, {
      success: false,

      error: "The selected staff account no longer exists.",
    })
  }

  const nextRole = hasRole ? role as UserRole : targetRole.role as UserRole
  const nextPermissions = nextRole === "administrator"
    ? defaultPermissions("administrator")
    : hasPermissions
      ? requestedPermissions as StaffPermission[]
      : hasRole && nextRole !== targetRole.role
        ? defaultPermissions(nextRole)
        : targetRole.permission_codes as StaffPermission[]
  const nextDisplayName = displayName ?? targetRole.display_name

  if (targetRole.role === "administrator" && nextRole !== "administrator") {
    const { count, error: countError } = await service
      .from("user_roles")
      .select("user_id", { count: "exact", head: true })
      .eq("role", "administrator")
    if (countError) {
      console.error(
        "Could not verify remaining administrators",
        countError.code,
      )
      return respond(500, {
        success: false,
        error: "The remaining administrator accounts could not be verified.",
      })
    }
    if ((count ?? 0) <= 1) {
      return respond(409, {
        success: false,
        error: "At least one administrator account must remain active.",
      })
    }
  }

  const roleChanges = {
    username,
    display_name: nextDisplayName,
    role: nextRole,
    permission_codes: nextPermissions,
  }

  const { error: roleUpdateError } = await service

    .from("user_roles")

    .update(roleChanges)

    .eq("user_id", targetUserId)

  if (roleUpdateError) {
    console.error("Could not update staff username", roleUpdateError.code)

    return respond(roleUpdateError.code === "23505" ? 409 : 500, {
      success: false,

      error:
        roleUpdateError.code === "23505"
          ? "That username is already in use."
          : "The username could not be updated.",
    })
  }

  const { data: auditRow, error: auditError } = await service
    .from("staff_audit_logs")
    .insert({
      actor_user_id: callerData.user.id,
      actor_username: callerRole.username,
      actor_display_name: callerRole.display_name,
      action: "account.update",
      entity_type: "user_roles",
      entity_id: targetUserId,
      details: {
        changed_fields: [
          ...(username !== targetRole.username ? ["username"] : []),
          ...(nextDisplayName !== targetRole.display_name
            ? ["display_name"]
            : []),
          ...(nextRole !== targetRole.role ? ["role"] : []),
          ...(JSON.stringify(nextPermissions) !==
          JSON.stringify(targetRole.permission_codes)
            ? ["permission_codes"]
            : []),
          ...(password ? ["password"] : []),
        ],
        username,
        display_name: nextDisplayName,
        role: nextRole,
        permission_codes: nextPermissions,
      },
    })
    .select("id")
    .single()

  if (auditError) {
    const { error: rollbackError } = await service
      .from("user_roles")
      .update({
        username: targetRole.username,
        display_name: targetRole.display_name,
        role: targetRole.role,
        permission_codes: targetRole.permission_codes,
      })
      .eq("user_id", targetUserId)

    console.error("Could not audit staff account update", auditError.code)
    return respond(500, {
      success: false,
      error: rollbackError
        ? "The audit record failed and account changes could not be rolled back. Contact the project administrator."
        : "The audit record failed, so account changes were rolled back.",
    })
  }

  const authUpdate: {
    email: string
    user_metadata: { display_name: string }
    password?: string
  } = {
    email: authEmailForUsername(username),
    user_metadata: { display_name: nextDisplayName },
  }

  if (password) authUpdate.password = password

  const { error: authUpdateError } = await service.auth.admin.updateUserById(
    targetUserId,

    authUpdate,
  )

  if (authUpdateError) {
    const { error: rollbackError } = await service

      .from("user_roles")

      .update({
        username: targetRole.username,
        display_name: targetRole.display_name,
        role: targetRole.role,
        permission_codes: targetRole.permission_codes,
      })

      .eq("user_id", targetUserId)

    const { error: auditUpdateError } = await service
      .from("staff_audit_logs")
      .update({
        action: "account.update_failed",
        details: { reason: "Auth credentials were not updated." },
      })
      .eq("id", auditRow.id)

    console.error(
      "Could not update staff Auth credentials",

      authUpdateError.status,

      rollbackError?.code ?? auditUpdateError?.code ?? null,
    )

    return respond(500, {
      success: false,

      error:
        rollbackError || auditUpdateError
          ? "Auth credentials could not be updated; account rollback or failure logging also failed. Contact the project administrator."
          : "Auth credentials could not be updated; the account changes were rolled back.",
    })
  }

  return respond(200, { success: true })
})
