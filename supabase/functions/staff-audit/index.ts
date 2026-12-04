import { createClient } from "npm:@supabase/supabase-js@2"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",

  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",

  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const allowedActions = new Set([
  "staff.sign_in",

  "staff.sign_out",

  "navigation.open",

  "requests.export",

  "records.export",

  "sessions.export",

  "documents.export",

  "document.preview",

  "response.preview",

  "template.preview",
])

const allowedEntities = new Set([
  "staff",

  "admin_page",

  "resident_requests",

  "form_submissions",

  "resident_sessions",

  "documents",
])

const allowedDetails = new Set([
  "page",

  "count",

  "reference_code",

  "document",

  "role",
])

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

      error: "The staff activity service is not configured.",
    })
  }

  if (Number(request.headers.get("content-length") ?? 0) > 4096) {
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

  const action = typeof body.action === "string" ? body.action : ""

  const entityType = typeof body.entityType === "string" ? body.entityType : ""

  const entityId = typeof body.entityId === "string" ? body.entityId : null

  if (
    !allowedActions.has(action) ||
    !allowedEntities.has(entityType) ||
    (entityId !== null &&
      (entityId.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(entityId)))
  ) {
    return respond(400, {
      success: false,

      error: "The activity event is not valid.",
    })
  }

  const details: Record<string, string | number> = {}

  if (body.details !== undefined) {
    if (
      body.details === null ||
      typeof body.details !== "object" ||
      Array.isArray(body.details)
    ) {
      return respond(400, {
        success: false,

        error: "Activity details must be an object.",
      })
    }

    for (const [key, value] of Object.entries(body.details)) {
      if (!allowedDetails.has(key)) continue

      if (typeof value === "string" && value.length <= 128) {
        details[key] = value
      } else if (typeof value === "number" && Number.isFinite(value)) {
        details[key] = value
      }
    }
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

      error: "Sign in to record staff activity.",
    })
  }

  const { data: staff, error: staffError } = await service

    .from("user_roles")

    .select("username, display_name")

    .eq("user_id", callerData.user.id)

    .maybeSingle()

  if (staffError) {
    console.error("Could not verify staff activity actor", staffError.code)

    return respond(500, {
      success: false,

      error: "Your staff account could not be verified.",
    })
  }

  if (!staff) {
    return respond(403, {
      success: false,

      error: "Only staff activity can be recorded.",
    })
  }

  const { error: insertError } = await service.from("staff_audit_logs").insert({
    actor_user_id: callerData.user.id,

    actor_username: staff.username,

    actor_display_name: staff.display_name,

    action,

    entity_type: entityType,

    entity_id: entityId,

    details,
  })

  if (insertError) {
    console.error("Could not write staff activity event", insertError.code)

    return respond(500, {
      success: false,

      error: "The staff activity event could not be recorded.",
    })
  }

  return respond(200, { success: true })
})
