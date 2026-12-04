import { createClient } from "npm:@supabase/supabase-js@2"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",

  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",

  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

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

function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && roles.some((role) => role === value)
}

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,

    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (request.method !== "POST") {
    return respond(405, { success: false, error: "Method not allowed." })
  }

  const authorization = request.headers.get("Authorization")

  const supabaseUrl = Deno.env.get("SUPABASE_URL")

  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

  if (!authorization || !supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(500, {
      success: false,

      error: "The staff account service is not configured.",
    })
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0)

  if (contentLength > 16 * 1024) {
    return respond(413, { success: false, error: "The request is too large." })
  }

  let input: unknown

  try {
    input = await request.json()
  } catch {
    return respond(400, { success: false, error: "Invalid JSON request body." })
  }

  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return respond(400, { success: false, error: "Invalid request body." })
  }

  const body = input as Record<string, unknown>

  const displayName =
    typeof body.displayName === "string" ? body.displayName.trim() : ""

  const username =
    typeof body.username === "string" ? body.username.trim().toLowerCase() : ""

  const password = typeof body.password === "string" ? body.password : ""

  const role = body.role
  const requestedPermissions =
    body.permissions === undefined
      ? isUserRole(role)
        ? defaultPermissions(role)
        : []
      : body.permissions

  if (
    displayName.length < 1 ||
    displayName.length > 100 ||
    username.length < 3 ||
    username.length > 32 ||
    !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username) ||
    password.length < 12 ||
    password.length > 128 ||
    !isUserRole(role) ||
    !isPermissionList(requestedPermissions)
  ) {
    return respond(400, {
      success: false,

      error: "Provide a valid name, username, password, and staff role.",
    })
  }

  const accountPermissions = role === "administrator"
    ? defaultPermissions("administrator")
    : requestedPermissions as StaffPermission[]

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
      error: "Sign in to create a staff account.",
    })
  }

  const { data: callerRole, error: roleError } = await service

    .from("user_roles")

    .select("role, username, display_name")

    .eq("user_id", callerData.user.id)

    .maybeSingle()

  if (roleError) {
    return respond(500, {
      success: false,

      error: `Could not verify administrator access: ${roleError.message}`,
    })
  }

  if (!callerRole || callerRole.role !== "administrator") {
    return respond(403, {
      success: false,

      error: "Administrator access is required to create staff accounts.",
    })
  }

  const authAlias = [...username]
    .map((character) => character.charCodeAt(0).toString(16).padStart(2, "0"))
    .join("")

  const { data: userData, error: userError } =
    await service.auth.admin.createUser({
      email: `${authAlias}@users.barrio.invalid`,
      password,
      email_confirm: true,
      user_metadata: { display_name: displayName },
    })

  if (userError || !userData.user) {
    console.error(
      "Could not create staff account",
      userError?.status ?? "missing-user",
    )
    return respond(400, {
      success: false,

      error:
        "The account could not be created. Check the username and password.",
    })
  }

  const { error: insertError } = await service.from("user_roles").insert({
    user_id: userData.user.id,

    display_name: displayName,

    username,

    role,

    permission_codes: accountPermissions,
  })

  if (insertError) {
    const { error: cleanupError } = await service.auth.admin.deleteUser(
      userData.user.id,
    )

    console.error(
      "Could not assign staff account role",
      insertError.code,
      cleanupError?.status ?? null,
    )
    return respond(500, {
      success: false,

      error: cleanupError
        ? "The staff role could not be saved and the new account could not be removed. Contact the project administrator."
        : "The staff role could not be saved; the new account was rolled back.",
    })
  }

  const { error: auditError } = await service.from("staff_audit_logs").insert({
    actor_user_id: callerData.user.id,
    actor_username: callerRole.username,
    actor_display_name: callerRole.display_name,
    action: "account.create",
    entity_type: "user_roles",
    entity_id: userData.user.id,
    details: {
      username,
      role,
      permission_codes: accountPermissions,
    },
  })

  if (auditError) {
    const { error: cleanupError } = await service.auth.admin.deleteUser(
      userData.user.id,
    )
    console.error("Could not audit staff account creation", auditError.code)
    return respond(500, {
      success: false,
      error: cleanupError
        ? "The account was created, but its audit record failed and rollback also failed. Contact the project administrator."
        : "The account could not be audited, so it was rolled back.",
    })
  }

  return respond(200, {
    success: true,
    message: "The staff account is ready to use.",
  })
})
