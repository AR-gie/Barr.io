import { createClient } from "npm:@supabase/supabase-js@2.118.0"

import { corsHeaders } from "npm:@supabase/supabase-js@2.118.0/cors"
import { getMissingRequiredRequestDetailKeys } from "../../../src/lib/requestDocumentTemplate.ts"

const allowedAttachmentTypes = new Set([
  "application/pdf",

  "image/jpeg",

  "image/png",

  "image/webp",
])

const maxAttachmentSize = 10 * 1024 * 1024

const maxTotalAttachmentSize = 25 * 1024 * 1024

const maxAttachments = 5

const maxSubmissionsPerVisit = 40

type ResidentRequestInput = {
  action: "request"

  visitToken: string

  referenceCode: string

  resident: string

  document: string

  copies: number

  details: Array<[string, string]>
}

type FormSubmissionInput = {
  action: "form"

  visitToken: string | null

  turnstileToken: string | null

  referenceCode: string

  submissionType: "application" | "complaint" | "feedback" | "help" | "custom"

  formTitle: string

  resident: string

  answers: Array<[string, string]>

  customFormId: string | null
}

type SubmissionInput = ResidentRequestInput | FormSubmissionInput

type LookupInput = {
  action: "lookup"

  visitToken: string

  referenceCode: string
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

function isText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= maxLength
  )
}

function isTextPairs(value: unknown): value is Array<[string, string]> {
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    value.every(
      (pair) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        isText(pair[0], 200) &&
        typeof pair[1] === "string" &&
        pair[1].length <= 5000,
    )
  )
}

function hasRequiredRequestDetails(document: string, value: unknown) {
  if (!isTextPairs(value)) return false

  return getMissingRequiredRequestDetailKeys(document, value).length === 0
}

function isVisitToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{40,60}$/.test(value)
}

function isReferenceCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9-]{5,60}$/.test(value)
}

function isSubmissionInput(value: unknown): value is SubmissionInput {
  if (!isObject(value)) return false

  if (
    value.action === "request" &&
    isVisitToken(value.visitToken) &&
    isReferenceCode(value.referenceCode) &&
    isText(value.resident, 120) &&
    isText(value.document, 200) &&
    Number.isInteger(value.copies) &&
    Number(value.copies) > 0 &&
    Number(value.copies) <= 50 &&
    hasRequiredRequestDetails(value.document, value.details)
  ) {
    return true
  }

  if (value.action !== "form") return false

  const hasVisitToken = isVisitToken(value.visitToken)
  const isPreVisitHelp =
    value.submissionType === "help" && value.visitToken === null
  const validTurnstileToken =
    value.submissionType === "help"
      ? isText(value.turnstileToken, 2048)
      : value.turnstileToken === null || value.turnstileToken === undefined

  return (
    (hasVisitToken || isPreVisitHelp) &&
    isReferenceCode(value.referenceCode) &&
    ["application", "complaint", "feedback", "help", "custom"].includes(
      String(value.submissionType),
    ) &&
    isText(value.formTitle, 200) &&
    isText(value.resident, 120) &&
    isTextPairs(value.answers) &&
    validTurnstileToken &&
    (value.customFormId === null ||
      (typeof value.customFormId === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          value.customFormId,
        )))
  )
}

function hasValidHelpAnswers(answers: Array<[string, string]>) {
  const fields = new Map(answers)
  const name = fields.get("Full name") ?? ""
  const contact = fields.get("Phone or email") ?? ""
  const topic = fields.get("Concern type") ?? ""
  const message = fields.get("How can we help?") ?? ""
  return (
    isText(name, 120) &&
    isText(contact, 200) &&
    [
      "Login assistance",
      "Document request",
      "Form or registration",
      "Technical issue",
      "Other",
    ].includes(topic) &&
    isText(message, 3000)
  )
}

async function verifyHelpTurnstile(token: string) {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY")
  if (!secret) return "unavailable"

  let response: Response
  try {
    response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret,
          response: token,
        }),
      },
    )
  } catch (error) {
    console.error("Could not reach Turnstile verification", error)
    return "unavailable"
  }

  if (!response.ok) {
    console.error(
      "Turnstile verification returned an HTTP error",
      response.status,
    )
    return "unavailable"
  }

  let result: unknown
  try {
    result = await response.json()
  } catch (error) {
    console.error("Turnstile verification returned invalid JSON", error)
    return "unavailable"
  }

  if (!isObject(result)) return "unavailable"
  return result.success === true && result.action === "public_help"
    ? "valid"
    : "invalid"
}

function isSubmissionType(
  value: unknown,
): value is FormSubmissionInput["submissionType"] {
  return (
    typeof value === "string" &&
    ["application", "complaint", "feedback", "help", "custom"].includes(value)
  )
}

function isLookupInput(value: unknown): value is LookupInput {
  return (
    isObject(value) &&
    value.action === "lookup" &&
    isVisitToken(value.visitToken) &&
    isReferenceCode(value.referenceCode)
  )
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

function safeFileName(name: string) {
  return (
    name

      .replace(/[^A-Za-z0-9._-]+/g, "_")

      .replace(/^\.+/, "")

      .slice(-100) || "attachment"
  )
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (request.method !== "POST") {
    return jsonResponse(405, { success: false, error: "Method not allowed." })
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0)

  if (contentLength > maxTotalAttachmentSize + 1024 * 1024) {
    return jsonResponse(413, {
      success: false,

      error: "The submission and attachments exceed the size limit.",
    })
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(500, {
      success: false,

      error: "The resident submission service is not configured.",
    })
  }

  let formData: FormData

  try {
    formData = await request.formData()
  } catch {
    return jsonResponse(400, {
      success: false,

      error: "The submission payload could not be read.",
    })
  }

  const rawPayload = formData.get("payload")

  if (typeof rawPayload !== "string") {
    return jsonResponse(400, {
      success: false,

      error: "The submission payload is missing.",
    })
  }

  let payload: unknown

  try {
    payload = JSON.parse(rawPayload)
  } catch {
    return jsonResponse(400, {
      success: false,

      error: "The submission payload is not valid JSON.",
    })
  }

  if (!isSubmissionInput(payload) && !isLookupInput(payload)) {
    return jsonResponse(400, {
      success: false,

      error: "The submission details are incomplete or invalid.",
    })
  }

  const fileParts = formData.getAll("attachments")

  if (fileParts.some((part) => typeof part === "string")) {
    return jsonResponse(400, {
      success: false,

      error: "An attachment was not provided as a file.",
    })
  }

  const files = fileParts as File[]

  if (payload.action === "lookup" && files.length > 0) {
    return jsonResponse(400, {
      success: false,

      error: "A request lookup cannot include attachments.",
    })
  }

  if (payload.action === "request" && files.length === 0) {
    return jsonResponse(400, {
      success: false,
      error: "Attach at least one of the listed requirements.",
    })
  }

  if (
    files.length > maxAttachments ||
    files.some(
      (file) =>
        file.size > maxAttachmentSize || !allowedAttachmentTypes.has(file.type),
    ) ||
    files.reduce((total, file) => total + file.size, 0) > maxTotalAttachmentSize
  ) {
    return jsonResponse(400, {
      success: false,

      error:
        "Attach up to five PDF, JPG, PNG, or WebP files, with a 10 MB per-file and 25 MB total limit.",
    })
  }

  const database = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const isHelpSubmission =
    payload.action === "form" && payload.submissionType === "help"
  const isPreVisitHelp = isHelpSubmission && payload.visitToken === null

  if (payload.action === "form" && payload.submissionType === "help") {
    const answers = payload.answers
    if (
      payload.formTitle.trim() !== "Ask for Help" ||
      payload.customFormId !== null ||
      !hasValidHelpAnswers(answers) ||
      payload.resident.trim() !==
        (new Map(answers).get("Full name") ?? "").trim()
    ) {
      return jsonResponse(400, {
        success: false,
        error: "The support request details are incomplete or invalid.",
      })
    }

    if (!payload.turnstileToken) {
      return jsonResponse(403, {
        success: false,
        error: "Complete the security check before sending your request.",
      })
    }
    const verification = await verifyHelpTurnstile(payload.turnstileToken)
    if (verification === "unavailable") {
      return jsonResponse(503, {
        success: false,
        error:
          "Security verification is temporarily unavailable. Try again later.",
      })
    }
    if (verification !== "valid") {
      return jsonResponse(403, {
        success: false,
        error: "The security check expired or was not completed. Try again.",
      })
    }
  }

  if (isPreVisitHelp && files.length > 0) {
    return jsonResponse(400, {
      success: false,
      error: "Pre-visit support requests cannot include attachments.",
    })
  }

  let visitId: string | null = null
  if (payload.visitToken) {
    const tokenHash = await hashToken(payload.visitToken)
    const { data: visit, error: visitError } = await database
      .from("resident_sessions")
      .select("id")
      .eq("visitor_token_hash", tokenHash)
      .is("ended_at", null)
      .gte(
        "started_at",
        new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
      )
      .maybeSingle()

    if (visitError) {
      console.error("Could not validate the resident visit", visitError.code)
      return jsonResponse(500, {
        success: false,
        error: "The resident visit could not be verified. Please try again.",
      })
    }
    visitId = visit?.id ?? null
  }

  if (!visitId && !isPreVisitHelp) {
    return jsonResponse(401, {
      success: false,
      error: "This resident visit has ended. Start a new visit to submit.",
    })
  }

  if (payload.action === "lookup") {
    if (!visitId) {
      return jsonResponse(401, {
        success: false,
        error:
          "This resident visit has ended. Start a new visit to look up a request.",
      })
    }
    const { data: requestRecord, error } = await database

      .from("resident_requests")

      .select(
        "reference_code, status, resident, document, copies, details, created_at",
      )

      .eq("resident_session_id", visitId)

      .eq("reference_code", payload.referenceCode.toUpperCase())

      .maybeSingle()

    if (error) {
      console.error("Could not look up resident request", error.code)

      return jsonResponse(500, {
        success: false,

        error: "The request could not be looked up. Please try again.",
      })
    }

    return jsonResponse(200, { success: true, request: requestRecord })
  }

  if (visitId) {
    const [requestCount, formCount] = await Promise.all([
      database
        .from("resident_requests")
        .select("id", { count: "exact", head: true })
        .eq("resident_session_id", visitId),
      database
        .from("form_submissions")
        .select("id", { count: "exact", head: true })
        .eq("resident_session_id", visitId),
    ])

    if (requestCount.error || formCount.error) {
      console.error(
        "Could not check resident submission limits",
        requestCount.error?.code ?? formCount.error?.code,
      )
      return jsonResponse(500, {
        success: false,
        error: "The submission limit could not be checked. Please try again.",
      })
    }

    if (
      (requestCount.count ?? 0) + (formCount.count ?? 0) >=
      maxSubmissionsPerVisit
    ) {
      return jsonResponse(429, {
        success: false,
        error: "This visit has reached its submission limit.",
      })
    }
  }

  if (payload.action === "form") {
    if (!isSubmissionType(payload.submissionType)) {
      return jsonResponse(400, {
        success: false,

        error: "The selected form type is invalid.",
      })
    }

    if (payload.submissionType === "custom") {
      if (!payload.customFormId) {
        return jsonResponse(400, {
          success: false,

          error: "The selected custom form is invalid.",
        })
      }

      const { data: customForm, error: customFormError } = await database

        .from("custom_forms")

        .select("id, title, status")

        .eq("id", payload.customFormId)

        .eq("title", payload.formTitle.trim())

        .maybeSingle()

      if (customFormError) {
        console.error(
          "Could not validate the selected custom form",

          customFormError.code,
        )

        return jsonResponse(500, {
          success: false,

          error: "The selected form could not be verified. Please try again.",
        })
      }

      if (!customForm || customForm.status !== "active") {
        return jsonResponse(400, {
          success: false,

          error: "This form is no longer accepting submissions.",
        })
      }
    } else if (payload.customFormId !== null) {
      return jsonResponse(400, {
        success: false,

        error: "The selected form details are invalid.",
      })
    }
  }

  const attachmentPaths: string[] = []

  for (const file of files) {
    const path =
      "resident-submissions/" +
      (visitId ?? "public-help") +
      "/" +
      payload.referenceCode +
      "/" +
      crypto.randomUUID() +
      "-" +
      safeFileName(file.name)

    const { error } = await database.storage

      .from("form-attachments")

      .upload(path, file, { contentType: file.type, upsert: false })

    if (error) {
      console.error("Could not store resident attachment", error.name)
      const { error: cleanupError } =
        attachmentPaths.length > 0
          ? await database.storage
              .from("form-attachments")
              .remove(attachmentPaths)
          : { error: null }

      return jsonResponse(500, {
        success: false,

        error: cleanupError
          ? "An attachment could not be stored, and temporary files could not be removed. Contact the barangay office."
          : "An attachment could not be stored. Please try again.",
      })
    }

    attachmentPaths.push(path)
  }

  const result =
    payload.action === "request"
      ? await database

          .from("resident_requests")

          .insert({
            reference_code: payload.referenceCode.toUpperCase(),

            auth_user_id: null,

            resident_session_id: visitId,

            resident: payload.resident.trim(),

            document: payload.document.trim(),

            copies: payload.copies,

            details: payload.details,

            attachment_paths: attachmentPaths,

            status: "Requested",
          })

          .select(
            "reference_code, resident, document, copies, details, attachment_paths, status, created_at",
          )

          .single()
      : await database

          .from("form_submissions")

          .insert({
            reference_code: payload.referenceCode.toUpperCase(),

            auth_user_id: null,

            resident_session_id: visitId,

            custom_form_id: payload.customFormId,

            submission_type: payload.submissionType,

            form_title: payload.formTitle.trim(),

            resident: payload.resident.trim(),

            answers: payload.answers,

            attachment_paths: attachmentPaths,
          })

          .select(
            "reference_code, submission_table_id, form_title, resident, answers, attachment_paths, created_at",
          )

          .single()

  if (result.error) {
    console.error("Could not save resident submission", result.error.code)
    const { error: cleanupError } =
      attachmentPaths.length > 0
        ? await database.storage
            .from("form-attachments")
            .remove(attachmentPaths)
        : { error: null }

    const message =
      result.error.code === "23505"
        ? "That reference code is already in use. Please submit again."
        : cleanupError
          ? "The submission could not be saved, and temporary attachments could not be removed. Contact the barangay office."
          : "The submission could not be saved. Please try again."

    return jsonResponse(result.error.code === "23505" ? 409 : 500, {
      success: false,

      error: message,
    })
  }

  return jsonResponse(200, { success: true, submission: result.data })
})
