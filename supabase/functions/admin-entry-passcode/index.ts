import { createClient } from "npm:@supabase/supabase-js@2.118.0"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",

  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",

  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const IT_ADMIN_USER_ID = "a8c635b5-6e91-4972-83fe-0dd3c7d7462c"

const PASSCODE_ITERATIONS = 310000

type PasscodeRow = {
  salt: string

  passcode_hash: string

  iterations: number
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

function isPasscodeRow(value: unknown): value is PasscodeRow {
  return (
    isObject(value) &&
    typeof value.salt === "string" &&
    typeof value.passcode_hash === "string" &&
    typeof value.iterations === "number"
  )
}

function isPasscode(value: unknown): value is string {
  return typeof value === "string" && /^\d{4,8}$/.test(value)
}

function encodeBase64(bytes: Uint8Array) {
  let binary = ""

  for (const byte of bytes) binary += String.fromCharCode(byte)

  return btoa(binary)
}

function decodeBase64(value: string) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0))
}

async function hashPasscode(passcode: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey(
    "raw",

    new TextEncoder().encode(passcode),

    "PBKDF2",

    false,

    ["deriveBits"],
  )
  const saltBuffer = new ArrayBuffer(salt.byteLength)
  new Uint8Array(saltBuffer).set(salt)
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBuffer,

      iterations: PASSCODE_ITERATIONS,

      hash: "SHA-256",
    },

    key,

    256,
  )

  return new Uint8Array(bits)
}

function matchesHash(actual: Uint8Array, expected: Uint8Array) {
  if (actual.length !== expected.length) return false

  let difference = 0

  for (let index = 0; index < actual.length; index += 1) {
    difference |= actual[index] ^ expected[index]
  }

  return difference === 0
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (request.method !== "POST") {
    return respond(405, { success: false, error: "Method not allowed." })
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0)

  if (contentLength > 1024) {
    return respond(413, { success: false, error: "The request is too large." })
  }

  let body: unknown

  try {
    body = await request.json()
  } catch {
    return respond(400, { success: false, error: "Invalid JSON request body." })
  }

  if (
    !isObject(body) ||
    (body.action !== "verify" && body.action !== "change") ||
    !isPasscode(body.passcode)
  ) {
    return respond(400, {
      success: false,

      error: "Passcodes must contain 4 to 8 numbers.",
    })
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")

  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(500, {
      success: false,

      error: "The admin entry passcode service is not configured.",
    })
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  if (body.action === "change") {
    const authorization = request.headers.get("Authorization")

    if (!authorization) {
      return respond(401, {
        success: false,

        error: "Sign in as the IT administrator to change this passcode.",
      })
    }

    const caller = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },

      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data: callerData, error: callerError } = await caller.auth.getUser()

    if (callerError || !callerData.user) {
      return respond(401, {
        success: false,

        error: "Sign in as the IT administrator to change this passcode.",
      })
    }

    if (callerData.user.id !== IT_ADMIN_USER_ID) {
      return respond(403, {
        success: false,

        error: "Only the IT administrator can change the admin entry passcode.",
      })
    }

    const { data: staffAccount, error: staffAccountError } = await service

      .from("user_roles")

      .select("user_id")

      .eq("user_id", callerData.user.id)

      .maybeSingle()

    if (staffAccountError) {
      console.error(
        "Could not verify IT administrator staff access",

        staffAccountError.code,
      )

      return respond(500, {
        success: false,

        error: "Your IT administrator account could not be verified.",
      })
    }

    if (!staffAccount) {
      return respond(403, {
        success: false,

        error: "Only an active IT administrator can change this passcode.",
      })
    }

    const salt = crypto.getRandomValues(new Uint8Array(16))

    const passcodeHash = await hashPasscode(body.passcode, salt)

    const { error } = await service.from("admin_entry_passcodes").upsert(
      {
        id: true,

        salt: encodeBase64(salt),

        passcode_hash: encodeBase64(passcodeHash),

        iterations: PASSCODE_ITERATIONS,

        updated_at: new Date().toISOString(),
      },

      { onConflict: "id" },
    )

    if (error) {
      console.error("Could not update admin entry passcode", error.code)

      return respond(500, {
        success: false,

        error: "The admin entry passcode could not be updated.",
      })
    }

    return respond(200, { success: true })
  }

  const { data, error } = await service

    .from("admin_entry_passcodes")

    .select("salt, passcode_hash, iterations")

    .eq("id", true)

    .maybeSingle()

  if (error || !isPasscodeRow(data)) {
    console.error(
      "Could not load admin entry passcode",

      error?.code ?? "missing_row",
    )

    return respond(500, {
      success: false,

      error: "The admin entry passcode could not be verified.",
    })
  }

  if (data.iterations !== PASSCODE_ITERATIONS) {
    console.error("Admin entry passcode uses an unsupported hash setting.")

    return respond(500, {
      success: false,

      error: "The admin entry passcode could not be verified.",
    })
  }

  let salt: Uint8Array

  let expectedHash: Uint8Array

  try {
    salt = decodeBase64(data.salt)

    expectedHash = decodeBase64(data.passcode_hash)
  } catch {
    console.error("Admin entry passcode hash is malformed.")

    return respond(500, {
      success: false,

      error: "The admin entry passcode could not be verified.",
    })
  }

  const actualHash = await hashPasscode(body.passcode, salt)

  if (!matchesHash(actualHash, expectedHash)) {
    return respond(401, {
      success: false,

      error: "That passcode is incorrect.",
    })
  }

  return respond(200, { success: true })
})
