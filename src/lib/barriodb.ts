import type { Json } from "./database.types"

import { residentFormKinds } from "./models"

import type {
  CreatedAnnouncement,
  AttachmentLink,
  CustomForm,
  CustomQuestion,
  FormTableInstance,
  ResidentRequest,
  ResidentResponse,
  RequestStatus,
  SessionRecord,
  StaffAccount,
  StaffAuditEvent,
  StaffPermission,
  UserRole,
} from "./models"
import { defaultStaffPermissions, staffPermissionOptions } from "./models"

import { requireSupabase } from "./supabase"

export type AdminData = {
  announcements: CreatedAnnouncement[]

  forms: CustomForm[]

  requests: ResidentRequest[]

  responses: ResidentResponse[]

  sessions: SessionRecord[]

  roles: StaffAccount[]

  tables: FormTableInstance[]

  auditEvents: StaffAuditEvent[]
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

function isStaffPermission(value: string): value is StaffPermission {
  return staffPermissionOptions.some((permission) => permission.code === value)
}

function mapStaffAuditEvent(row: {
  id: number
  actor_user_id: string | null
  actor_username: string
  actor_display_name: string
  action: string
  entity_type: string
  entity_id: string | null
  details: Json
  created_at: string
}): StaffAuditEvent {
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    actorUsername: row.actor_username,
    actorDisplayName: row.actor_display_name,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    details:
      row.details !== null &&
      typeof row.details === "object" &&
      !Array.isArray(row.details)
        ? row.details
        : {},
    createdAt: row.created_at,
  }
}

async function throwIfFunctionUnavailable(
  error: {
    message: string

    name: string

    context?: unknown
  } | null,
  serviceName = "resident visit",
) {
  if (!error) return

  if (error.name === "FunctionsFetchError") {
    throw new Error(
      `Could not reach the ${serviceName} service. Confirm its Edge Function is deployed and available, then try again.`,
    )
  }

  if (
    error.name === "FunctionsHttpError" &&
    error.context instanceof Response
  ) {
    let body: unknown
    try {
      body = await error.context.clone().json()
    } catch {
      body = null
    }
    if (
      body !== null &&
      typeof body === "object" &&
      "error" in body &&
      typeof body.error === "string"
    ) {
      throw new Error(body.error)
    }
  }

  throwIfError(error)
}

function requireData<T>(
  data: T | null,

  error: { message: string } | null,

  message: string,
): T {
  throwIfError(error)

  if (data === null) throw new Error(message)

  return data
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",

    day: "numeric",

    year: "numeric",
  })
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString("en-US", {
    month: "short",

    day: "numeric",

    year: "numeric",

    hour: "numeric",

    minute: "2-digit",
  })
}

function parseQuestions(value: Json): CustomQuestion[] {
  if (!Array.isArray(value)) {
    throw new Error("A saved custom form has an invalid questions payload.")
  }

  return value.map((item) => {
    if (
      item === null ||
      Array.isArray(item) ||
      typeof item !== "object" ||
      typeof item.id !== "number" ||
      typeof item.label !== "string" ||
      (item.type !== "short" &&
        item.type !== "paragraph" &&
        item.type !== "multiple") ||
      !Array.isArray(item.options) ||
      !item.options.every((option) => typeof option === "string") ||
      typeof item.required !== "boolean"
    ) {
      throw new Error("A saved custom form contains an invalid question.")
    }

    return {
      id: item.id,

      label: item.label,

      type: item.type,

      options: item.options,

      required: item.required,
    }
  })
}

function parseAnswers(value: Json): Array<[string, string]> {
  if (
    !Array.isArray(value) ||
    !value.every(
      (item) =>
        Array.isArray(item) &&
        item.length === 2 &&
        typeof item[0] === "string" &&
        typeof item[1] === "string",
    )
  ) {
    throw new Error(
      "A saved resident submission has an invalid answers payload.",
    )
  }

  return value as Array<[string, string]>
}

function mapAnnouncement(row: {
  id: string

  tag: string

  title: string

  body: string

  linked_form_id: string | null

  linked_form_kind: string | null

  external_url: string | null

  image_path: string | null

  published_at: string
}): CreatedAnnouncement {
  const client = requireSupabase()

  return {
    id: row.id,

    date: formatDate(row.published_at),

    tag: row.tag,

    title: row.title,

    body: row.body,

    linkedFormId: row.linked_form_id ?? undefined,

    linkedFormKind: residentFormKinds.find(
      (kind) => kind === row.linked_form_kind,
    ),

    externalUrl: row.external_url ?? undefined,

    image: row.image_path
      ? client.storage.from("announcements").getPublicUrl(row.image_path).data
          .publicUrl
      : undefined,
  }
}

function mapForm(row: {
  id: string

  title: string

  description: string

  questions: Json

  status?: "active" | "disabled" | "trash"
}): CustomForm {
  return {
    id: row.id,

    title: row.title,

    description: row.description,

    questions: parseQuestions(row.questions),

    status: row.status,
  }
}

function mapRequest(row: {
  reference_code: string

  resident: string

  document: string

  copies: number

  details: Json

  attachment_paths: string[]

  status: RequestStatus

  created_at: string
}): ResidentRequest {
  return {
    id: row.reference_code,

    resident: row.resident,

    document: row.document,

    submitted: formatDateTime(row.created_at),

    copies: row.copies,

    status: row.status,

    details: parseAnswers(row.details),

    attachmentPaths: row.attachment_paths,
  }
}

function mapResponse(row: {
  reference_code: string

  submission_table_id: string | null

  form_title: string

  resident: string

  answers: Json

  attachment_paths: string[]

  created_at: string
}): ResidentResponse {
  return {
    id: row.reference_code,

    form: row.form_title,

    resident: row.resident,

    submitted: formatDate(row.created_at),

    answers: parseAnswers(row.answers),

    submissionTableId: row.submission_table_id ?? undefined,

    attachmentPaths: row.attachment_paths,
  }
}

function mapSession(row: {
  id: string

  name: string

  contact: string

  residency: string

  started_at: string

  ended_at: string | null
}): SessionRecord {
  return {
    id: row.id,

    name: row.name,

    contact: row.contact,

    residency: row.residency,

    accessedAt: row.started_at,

    exitedAt: row.ended_at ?? undefined,
  }
}

function mapTable(
  row: {
    id: string

    name: string

    description: string

    version: number

    status: "active" | "disabled" | "trash"

    renewed: boolean

    permanent: boolean

    created_at: string
  },
  responses: ResidentResponse[],
  forms: CustomForm[] = [],
): FormTableInstance {
  const tableResponses = responses.filter(
    (response) => response.submissionTableId === row.id,
  )
  const form = forms.find(
    (candidate) =>
      candidate.title.trim().toLowerCase() === row.name.trim().toLowerCase(),
  )
  const columns = new Set(
    form?.questions.map((question) => question.label) ?? [],
  )
  for (const response of tableResponses) {
    for (const [label] of response.answers) columns.add(label)
  }

  return {
    id: row.id,

    name: row.name,

    description: row.description,

    createdAt: formatDate(row.created_at),

    version: row.version,

    status: row.status,

    responses: tableResponses,

    columns: [...columns],

    renewed: row.renewed,

    permanent: row.permanent,
  }
}

export async function getCurrentSession() {
  const { data, error } = await requireSupabase().auth.getSession()

  throwIfError(error)

  return data.session
}

export async function getUserRole(userId: string) {
  const { data, error } = await requireSupabase()

    .from("user_roles")

    .select("role, display_name, permission_codes")

    .eq("user_id", userId)

    .maybeSingle()

  throwIfError(error)

  return data
    ? {
        role: data.role,
        displayName: data.display_name,
        permissions:
          data.role === "administrator"
            ? defaultStaffPermissions("administrator")
            : data.permission_codes.filter(isStaffPermission),
      }
    : null
}

function authEmailForUsername(username: string) {
  const alias = [...username.trim().toLowerCase()]
    .map((character) => character.charCodeAt(0).toString(16).padStart(2, "0"))
    .join("")
  return `${alias}@users.barrio.invalid`
}

export async function signInAdmin(username: string, password: string) {
  const normalizedUsername = username.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(normalizedUsername)) {
    throw new Error("Enter a valid username.")
  }

  const client = requireSupabase()

  const { data, error } = await client.auth.signInWithPassword({
    email: authEmailForUsername(normalizedUsername),

    password,
  })

  throwIfError(error)

  if (!data.user)
    throw new Error("Supabase did not return an authenticated user.")

  const role = await getUserRole(data.user.id)

  if (!role) {
    const { error: signOutError } = await client.auth.signOut()

    if (signOutError) {
      throw new Error(
        `This account has no administrator access, and signing it out failed: ${signOutError.message}`,
      )
    }

    throw new Error("This account is not authorized for the admin portal.")
  }

  return { userId: data.user.id, ...role }
}

export async function updateStaffAccount(input: {
  targetUserId: string
  username: string
  displayName?: string
  role?: UserRole
  permissions?: StaffPermission[]
  password?: string
}) {
  const { data, error } = await requireSupabase().functions.invoke<{
    success: boolean
    error?: string
  }>("account-settings", { body: input })

  await throwIfFunctionUnavailable(error, "account settings")
  if (!data?.success) {
    throw new Error(data?.error ?? "The staff account could not be updated.")
  }
}

export async function deleteStaffAccount(targetUserId: string) {
  const { data, error } = await requireSupabase().functions.invoke<{
    success: boolean
    error?: string
  }>("delete-staff-account", { body: { targetUserId } })

  await throwIfFunctionUnavailable(error, "staff account deletion")
  if (!data?.success) {
    throw new Error(data?.error ?? "The staff account could not be deleted.")
  }
}

export type StaffActivityAction = "staff.sign_in" | "staff.sign_out" | "navigation.open" | "requests.export" | "records.export" | "sessions.export" | "documents.export" | "document.preview" | "response.preview" | "template.preview"

export async function recordStaffActivity(input: {
  action: StaffActivityAction
  entityType: "staff" | "admin_page" | "resident_requests" | "form_submissions" | "resident_sessions" | "documents"
  entityId?: string
  details?: Record<string, string | number>
}) {
  const { data, error } = await requireSupabase().functions.invoke<{
    success: boolean
    error?: string
  }>("staff-audit", { body: input })

  await throwIfFunctionUnavailable(error, "staff activity logging")
  if (!data?.success) {
    throw new Error(data?.error ?? "The staff activity could not be recorded.")
  }
}

export async function verifyAdminEntryPasscode(passcode: string) {
  const { data, error } = await requireSupabase().functions.invoke<{
    success: boolean
    error?: string
  }>("admin-entry-passcode", {
    body: { action: "verify", passcode },
  })

  await throwIfFunctionUnavailable(error, "admin entry passcode")
  if (!data?.success) {
    throw new Error(
      data?.error ?? "The admin entry passcode could not be verified.",
    )
  }
}

export async function updateAdminEntryPasscode(passcode: string) {
  const { data, error } = await requireSupabase().functions.invoke<{
    success: boolean
    error?: string
  }>("admin-entry-passcode", {
    body: { action: "change", passcode },
  })

  await throwIfFunctionUnavailable(error, "admin entry passcode")
  if (!data?.success) {
    throw new Error(
      data?.error ?? "The admin entry passcode could not be updated.",
    )
  }
}

export async function startResidentSession(profile: {
  name: string

  contact: string

  residency: string
}) {
  const client = requireSupabase()

  const { data, error } = await client.functions.invoke<{
    success: boolean
    visit?: {
      id: string
      started_at: string
    }
    token?: string
    error?: string
  }>("resident-visit", {
    body: {
      action: "start",
      name: profile.name.trim(),
      contact: profile.contact.trim(),
      residency: profile.residency.trim(),
    },
  })
  await throwIfFunctionUnavailable(error)
  if (!data?.success || !data.visit || !data.token) {
    throw new Error(data?.error ?? "Could not record the resident visit.")
  }

  return {
    record: mapSession({
      ...data.visit,
      name: profile.name.trim(),
      contact: profile.contact.trim(),
      residency: profile.residency.trim(),
      ended_at: null,
    }),
    token: data.token,
  }
}

export async function endResidentSession(token: string) {
  const { data, error } = await requireSupabase().functions.invoke<{
    success: boolean
    error?: string
  }>("resident-visit", {
    body: { action: "end", token },
  })
  await throwIfFunctionUnavailable(error)
  if (!data?.success) {
    throw new Error(data?.error ?? "Could not end the resident visit.")
  }
}

export async function loadResidentContent() {
  const client = requireSupabase()
  const [announcements, forms] = await Promise.all([
    client
      .from("announcements")
      .select(
        "id, tag, title, body, linked_form_id, linked_form_kind, external_url, image_path, published_at",
      )
      .order("published_at", { ascending: false }),
    client
      .from("custom_forms")
      .select("id, title, description, questions, status")
      .eq("status", "active")
      .order("created_at", { ascending: false }),
  ])
  throwIfError(announcements.error)
  throwIfError(forms.error)

  return {
    announcements: requireData(
      announcements.data,
      null,
      "Could not load announcements.",
    ).map(mapAnnouncement),
    forms: requireData(forms.data, null, "Could not load forms.").map(mapForm),
  }
}

export async function loadResidentData(userId: string) {
  const client = requireSupabase()

  const [content, requests] = await Promise.all([
    loadResidentContent(),
    client
      .from("resident_requests")
      .select(
        "reference_code, resident, document, copies, details, attachment_paths, status, created_at",
      )
      .eq("auth_user_id", userId)
      .order("created_at", { ascending: false }),
  ])

  throwIfError(requests.error)

  return {
    ...content,

    requests: requireData(
      requests.data,

      null,

      "Could not load resident requests.",
    ).map(mapRequest),
  }
}

export async function loadAdminData(): Promise<AdminData> {
  const client = requireSupabase()

  const [
    announcements,

    forms,

    requests,

    responses,

    sessions,

    roles,

    auditEvents,

    tables,
  ] = await Promise.all([
    client

      .from("announcements")

      .select(
        "id, tag, title, body, linked_form_id, linked_form_kind, external_url, image_path, published_at",
      )

      .order("published_at", { ascending: false }),

    client

      .from("custom_forms")

      .select("id, title, description, questions, status, version, renewed")

      .order("created_at", { ascending: false }),

    client

      .from("resident_requests")

      .select(
        "reference_code, resident, document, copies, details, attachment_paths, status, created_at",
      )

      .order("created_at", { ascending: false }),

    client

      .from("form_submissions")

      .select(
        "reference_code, submission_table_id, form_title, resident, answers, attachment_paths, created_at",
      )

      .order("created_at", { ascending: false }),

    client

      .from("resident_sessions")

      .select(
        "id, auth_user_id, name, contact, residency, started_at, ended_at",
      )

      .order("started_at", { ascending: false }),

    client

      .from("user_roles")

      .select("user_id, display_name, username, role, permission_codes")

      .order("created_at", { ascending: false }),

    client
      .from("staff_audit_logs")
      .select(
        "id, actor_user_id, actor_username, actor_display_name, action, entity_type, entity_id, details, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(500),

    client

      .from("submission_tables")

      .select(
        "id, name, description, version, status, renewed, permanent, created_at",
      )

      .order("created_at", { ascending: false }),
  ])

  for (const result of [
    announcements,

    forms,

    requests,

    responses,

    sessions,

    roles,

    tables,

    auditEvents,
  ]) {
    throwIfError(result.error)
  }

  const mappedResponses = requireData(
    responses.data,

    null,

    "Could not load resident submissions.",
  ).map(mapResponse)
  const mappedForms = requireData(
    forms.data,
    null,
    "Could not load forms.",
  ).map(mapForm)

  return {
    announcements: requireData(
      announcements.data,

      null,

      "Could not load announcements.",
    ).map(mapAnnouncement),

    forms: mappedForms,

    requests: requireData(
      requests.data,

      null,

      "Could not load resident requests.",
    ).map(mapRequest),

    responses: mappedResponses,

    sessions: requireData(sessions.data, null, "Could not load sessions.").map(
      mapSession,
    ),

    roles: requireData(
      roles.data,
      null,
      "Could not load administrator roles.",
    ).map((role) => ({
      userId: role.user_id,

      displayName: role.display_name,

      username: role.username,

      role: role.role,
      permissions:
        role.role === "administrator"
          ? defaultStaffPermissions("administrator")
          : role.permission_codes.filter(isStaffPermission),
    })),

    tables: requireData(tables.data, null, "Could not load form tables.").map(
      (table) => mapTable(table, mappedResponses, mappedForms),
    ),

    auditEvents: requireData(
      auditEvents.data,
      null,
      "Could not load staff activity.",
    ).map(mapStaffAuditEvent),
  }
}

function safeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "upload"
}

export async function createSignedAttachmentLinks(
  paths: string[],
): Promise<AttachmentLink[]> {
  if (paths.length === 0) return []

  const { data, error } = await requireSupabase()
    .storage.from("form-attachments")
    .createSignedUrls(paths, 60 * 60)

  throwIfError(error)
  return requireData(data, null, "Could not create attachment links.").map(
    (item, index) => {
      if (!item.signedUrl) {
        throw new Error(
          item.error ?? `Could not create a link for attachment ${index + 1}.`,
        )
      }
      return {
        name: paths[index].split("/").pop() ?? `Attachment ${index + 1}`,
        url: item.signedUrl,
      }
    },
  )
}

function validateAttachments(files: File[]) {
  const allowedTypes = new Set([
    "application/pdf",

    "image/jpeg",

    "image/png",

    "image/webp",
  ])

  for (const file of files) {
    if (file.size > 10 * 1024 * 1024) {
      throw new Error(`${file.name} exceeds the 10 MB attachment limit.`)
    }

    if (!allowedTypes.has(file.type)) {
      throw new Error(`${file.name} must be a PDF, JPG, PNG, or WebP file.`)
    }
  }
  if (files.length > 5) {
    throw new Error("You can attach up to five files.")
  }
  if (files.reduce((total, file) => total + file.size, 0) > 25 * 1024 * 1024) {
    throw new Error("Attachments must total no more than 25 MB.")
  }
}

export async function createAnnouncement(
  announcement: CreatedAnnouncement,

  userId: string,
) {
  const client = requireSupabase()

  let imagePath: string | null = null

  if (announcement.imageFile) {
    const file = announcement.imageFile

    if (
      file.size > 5 * 1024 * 1024 ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type)
    ) {
      throw new Error(
        "Announcement images must be JPG, PNG, or WebP up to 5 MB.",
      )
    }

    imagePath = `${userId}/${crypto.randomUUID()}-${safeFileName(file.name)}`

    const { error } = await client.storage

      .from("announcements")

      .upload(imagePath, announcement.imageFile, {
        contentType: announcement.imageFile.type,

        upsert: false,
      })

    throwIfError(error)
  }

  const { data, error } = await client

    .from("announcements")

    .insert({
      tag: announcement.tag,

      title: announcement.title,

      body: announcement.body,

      linked_form_id: announcement.linkedFormId ?? null,

      linked_form_kind: announcement.linkedFormKind ?? null,

      external_url: announcement.externalUrl ?? null,

      image_path: imagePath,

      created_by: userId,
    })

    .select(
      "id, tag, title, body, linked_form_id, linked_form_kind, external_url, image_path, published_at",
    )

    .single()

  if (error) {
    if (imagePath) {
      const { error: cleanupError } = await client.storage

        .from("announcements")

        .remove([imagePath])

      if (cleanupError) {
        throw new Error(
          `Could not publish the announcement (${error.message}); its uploaded image could not be removed (${cleanupError.message}).`,
        )
      }
    }

    throw new Error(error.message)
  }

  return mapAnnouncement(data)
}

export async function createCustomForm(form: CustomForm, userId: string) {
  const { data, error } = await requireSupabase()

    .from("custom_forms")

    .insert({
      title: form.title,

      description: form.description,

      questions: form.questions.map((question) => ({
        id: question.id,

        label: question.label,

        type: question.type,

        options: question.options,

        required: question.required,
      })),

      created_by: userId,
    })

    .select("id, title, description, questions, status")

    .single()

  throwIfError(error)

  return mapForm(
    requireData(data, null, "Supabase did not return the created form."),
  )
}

export async function createResidentRequest(
  request: ResidentRequest,

  visitToken: string,
) {
  const attachments = request.attachments ?? []
  validateAttachments(attachments)
  const body = new FormData()
  body.set(
    "payload",
    JSON.stringify({
      action: "request",
      visitToken,
      referenceCode: request.id,
      resident: request.resident,
      document: request.document,
      copies: request.copies,
      details: request.details ?? [],
    }),
  )
  attachments.forEach((file) => body.append("attachments", file, file.name))

  const { data, error } = await requireSupabase().functions.invoke<{
    success: boolean
    error?: string
    submission?: {
      reference_code: string
      resident: string
      document: string
      copies: number
      details: Json
      attachment_paths: string[]
      status: RequestStatus
      created_at: string
    }
  }>("resident-submission", { body })

  await throwIfFunctionUnavailable(error, "resident submission")
  if (!data?.success) {
    throw new Error(data?.error ?? "The request could not be submitted.")
  }
  return mapRequest(
    requireData(data.submission ?? null, null, "The request was not returned."),
  )
}

export async function createFormSubmission(
  response: ResidentResponse,
  visitToken: string | null,
  customFormId?: string,
  turnstileToken?: string,
) {
  const attachments = response.attachments ?? []
  validateAttachments(attachments)
  const title = response.form
  const submissionType =
    title === "Resident Complaint"
      ? "complaint"
      : title === "Ask for Help"
        ? "help"
        : title.toLowerCase().includes("feedback")
          ? "feedback"
          : customFormId
            ? "custom"
            : "application"
  if (submissionType === "help" && !turnstileToken) {
    throw new Error("Complete the security check before sending your request.")
  }
  if (submissionType !== "help" && !visitToken) {
    throw new Error("Start a resident visit before submitting this form.")
  }
  const body = new FormData()
  body.set(
    "payload",
    JSON.stringify({
      action: "form",
      visitToken,
      turnstileToken: submissionType === "help" ? turnstileToken : null,
      referenceCode: response.id,
      submissionType,
      formTitle: title,
      resident: response.resident,
      answers: response.answers,
      customFormId: customFormId ?? null,
    }),
  )
  attachments.forEach((file) => body.append("attachments", file, file.name))

  const { data, error } = await requireSupabase().functions.invoke<{
    success: boolean
    error?: string
    submission?: {
      reference_code: string
      submission_table_id: string | null
      form_title: string
      resident: string
      answers: Json
      attachment_paths: string[]
      created_at: string
    }
  }>("resident-submission", { body })

  await throwIfFunctionUnavailable(error, "resident submission")
  if (!data?.success) {
    throw new Error(data?.error ?? "The form could not be submitted.")
  }
  return mapResponse(
    requireData(
      data.submission ?? null,
      null,
      "The form submission was not returned.",
    ),
  )
}

export async function lookupResidentRequest(
  referenceCode: string,
  visitToken: string,
) {
  const body = new FormData()
  body.set(
    "payload",
    JSON.stringify({ action: "lookup", referenceCode, visitToken }),
  )

  const { data, error } = await requireSupabase().functions.invoke<{
    success: boolean
    error?: string
    request?: {
      reference_code: string
      status: RequestStatus
      resident?: string
      document?: string
      copies?: number
      details?: Json
      created_at?: string
    } | null
  }>("resident-submission", { body })

  await throwIfFunctionUnavailable(error, "resident submission")
  if (!data?.success) {
    throw new Error(data?.error ?? "The request could not be looked up.")
  }
  if (!data.request) return null
  return {
    id: data.request.reference_code,
    status: data.request.status,
    ...(typeof data.request.resident === "string" && {
      resident: data.request.resident,
    }),
    ...(typeof data.request.document === "string" && {
      document: data.request.document,
    }),
    ...(typeof data.request.copies === "number" && {
      copies: data.request.copies,
    }),
    ...(typeof data.request.details !== "undefined" && {
      details: parseAnswers(data.request.details),
    }),
    ...(typeof data.request.created_at === "string" && {
      submitted: formatDateTime(data.request.created_at),
    }),
  }
}

export async function updateRequestStatus(
  referenceCode: string,

  status: RequestStatus,
) {
  const { data, error } = await requireSupabase()

    .from("resident_requests")

    .update({ status })

    .eq("reference_code", referenceCode)

    .select("reference_code")

    .single()

  throwIfError(error)

  if (!data) throw new Error(`Request ${referenceCode} was not updated.`)
}

export async function updateCustomFormStatus(
  id: string,

  status: "active" | "disabled" | "trash",
) {
  const { data, error } = await requireSupabase()

    .from("custom_forms")

    .update({ status })

    .eq("id", id)

    .select("id")

    .single()

  throwIfError(error)

  if (!data) throw new Error("The custom form was not updated.")
}

export async function updateSubmissionTable(
  id: string,

  patch: Partial<Pick<FormTableInstance, "status" | "renewed">>,
) {
  if (patch.status) {
    const { data, error } = await requireSupabase().rpc(
      "set_submission_table_status",

      { table_id: id, next_status: patch.status },
    )

    throwIfError(error)

    if (!data?.length) throw new Error("The form table was not updated.")

    return
  }

  const { data, error } = await requireSupabase()

    .from("submission_tables")

    .update(patch)

    .eq("id", id)

    .select("id")

    .single()

  throwIfError(error)

  if (!data) throw new Error("The form table was not updated.")
}

export async function renewSubmissionTable(
  source: FormTableInstance,

  name: string,

  description: string,
) {
  const { data, error } = await requireSupabase().rpc(
    "renew_submission_table",

    {
      source_id: source.id,

      next_name: name,

      next_description: description,
    },
  )

  throwIfError(error)

  const row = data?.[0]

  if (!row) throw new Error("The new form table was not created.")

  return { ...mapTable(row, []), columns: source.columns }
}

export async function deleteSubmissionTable(id: string) {
  const { data, error } = await requireSupabase().rpc(
    "delete_submission_table",

    { table_id: id },
  )

  throwIfError(error)

  if (data === null) return
}
