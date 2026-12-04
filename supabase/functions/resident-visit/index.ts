import { createClient } from "npm:@supabase/supabase-js@2.118.0"
import { corsHeaders } from "npm:@supabase/supabase-js@2.118.0/cors"

type StartVisitRequest = {
  action: "start"

  name: string

  contact: string

  residency: string
}

type EndVisitRequest = {
  action: "end"

  token: string
}

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,

    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function isStartRequest(
  body: Record<string, unknown>,
): body is StartVisitRequest {
  return (
    body.action === "start" &&
    typeof body.name === "string" &&
    body.name.trim().length > 0 &&
    body.name.trim().length <= 100 &&
    typeof body.contact === "string" &&
    body.contact.trim().length > 0 &&
    body.contact.trim().length <= 254 &&
    typeof body.residency === "string" &&
    body.residency.trim().length > 0 &&
    body.residency.trim().length <= 500
  )
}

function isEndRequest(body: Record<string, unknown>): body is EndVisitRequest {
  return (
    body.action === "end" &&
    typeof body.token === "string" &&
    /^[A-Za-z0-9_-]{40,60}$/.test(body.token)
  )
}

function createVisitToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))

  let binary = ""

  for (const byte of bytes) binary += String.fromCharCode(byte)

  return btoa(binary)

    .replace(/\+/g, "-")

    .replace(/\//g, "_")

    .replace(/=+$/g, "")
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",

    new TextEncoder().encode(token),
  )

  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (request.method !== "POST") {
    return jsonResponse(405, { success: false, error: "Method not allowed." })
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(500, {
      success: false,

      error: "The resident visit service is not configured.",
    })
  }

  let input: unknown

  try {
    input = await request.json()
  } catch {
    return jsonResponse(400, {
      success: false,

      error: "Invalid JSON request body.",
    })
  }

  if (!isObject(input)) {
    return jsonResponse(400, { success: false, error: "Invalid request body." })
  }

  const database = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  if (isStartRequest(input)) {
    const token = createVisitToken()

    const { data, error } = await database

      .from("resident_sessions")

      .insert({
        auth_user_id: null,

        name: input.name.trim(),

        contact: input.contact.trim(),

        residency: input.residency.trim(),

        visitor_token_hash: await hashToken(token),
      })

      .select("id, started_at")

      .single()

    if (error) {
      return jsonResponse(500, {
        success: false,

        error: `Could not record the resident visit: ${error.message}`,
      })
    }

    return jsonResponse(200, {
      success: true,

      visit: data,

      token,
    })
  }

  if (isEndRequest(input)) {
    const tokenHash = await hashToken(input.token)
    const { data, error } = await database

      .from("resident_sessions")

      .update({
        ended_at: new Date().toISOString(),
      })
      .eq("visitor_token_hash", tokenHash)
      .is("ended_at", null)
      .select("id")
      .maybeSingle()

    if (error) {
      return jsonResponse(500, {
        success: false,

        error: `Could not end the resident visit: ${error.message}`,
      })
    }

    if (!data) {
      const { data: alreadyEnded, error: lookupError } = await database
        .from("resident_sessions")
        .select("id")
        .eq("visitor_token_hash", tokenHash)
        .not("ended_at", "is", null)
        .maybeSingle()
      if (lookupError) {
        return jsonResponse(500, {
          success: false,
          error: `Could not verify the resident visit: ${lookupError.message}`,
        })
      }
      if (alreadyEnded) {
        return jsonResponse(200, { success: true })
      }
      return jsonResponse(404, {
        success: false,

        error: "The resident visit was already ended or could not be found.",
      })
    }

    return jsonResponse(200, { success: true })
  }

  return jsonResponse(400, {
    success: false,

    error: "Provide valid resident visit details or an active visit token.",
  })
})
