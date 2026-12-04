import { createClient } from "npm:@supabase/supabase-js@2"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",

  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",

  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

      error: "The account deletion service is not configured.",
    })
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0)

  if (contentLength > 4096) {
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

  const targetUserId =
    typeof (input as Record<string, unknown>).targetUserId === "string"
      ? (input as Record<string, string>).targetUserId
      : ""

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

      .test(targetUserId)
  ) {
    return respond(400, {
      success: false,

      error: "Choose a valid staff account.",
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

      error: "Sign in to delete a staff account.",
    })
  }

  const { data: callerRole, error: callerRoleError } = await service

    .from("user_roles")

    .select("role, username, display_name")

    .eq("user_id", callerData.user.id)

    .maybeSingle()

  if (callerRoleError) {
    console.error(
      "Could not verify account deletion access",
      callerRoleError.code,
    )

    return respond(500, {
      success: false,

      error: "Your staff account could not be verified.",
    })
  }

  if (!callerRole || callerRole.role !== "administrator") {
    return respond(403, {
      success: false,

      error: "Administrator access is required to delete staff accounts.",
    })
  }

  const { data: targetRole, error: targetRoleError } = await service

    .from("user_roles")

    .select("username, display_name, role")

    .eq("user_id", targetUserId)

    .maybeSingle()

  if (targetRoleError) {
    console.error(
      "Could not load account deletion target",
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

  if (
    targetRole.role === "administrator" &&
    targetUserId !== callerData.user.id
  ) {
    return respond(409, {
      success: false,
      error: "Administrators cannot delete another administrator's account.",
    })
  }

  if (targetRole.role === "administrator") {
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

        error: "Create another administrator before deleting your account.",
      })
    }
  }

  const { data: auditRow, error: auditError } = await service

    .from("staff_audit_logs")

    .insert({
      actor_user_id: callerData.user.id,

      actor_username: callerRole.username,

      actor_display_name: callerRole.display_name,

      action: "account.delete",

      entity_type: "user_roles",

      entity_id: targetUserId,

      details: {
        username: targetRole.username,

        display_name: targetRole.display_name,

        role: targetRole.role,
      },
    })

    .select("id")

    .single()

  if (auditError) {
    console.error("Could not audit staff account deletion", auditError.code)

    return respond(500, {
      success: false,

      error: "The deletion could not be audited, so no account was removed.",
    })
  }

  const { error: deleteError } =
    await service.auth.admin.deleteUser(targetUserId)

  if (deleteError) {
    const { error: auditUpdateError } = await service

      .from("staff_audit_logs")

      .update({
        action: "account.delete_failed",

        details: { reason: "Auth user deletion failed." },
      })

      .eq("id", auditRow.id)

    console.error(
      "Could not delete staff account",

      deleteError.status,

      auditUpdateError?.code ?? null,
    )

    return respond(500, {
      success: false,

      error: auditUpdateError
        ? "The account could not be deleted and the failure could not be logged."
        : "The account could not be deleted. The failed attempt was logged.",
    })
  }

  return respond(200, { success: true })
})
