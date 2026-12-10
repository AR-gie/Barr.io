import type { Json } from "./database.types"

import { residentFormKinds } from "./models"

import type {
  BarangayInformation,
  BarangayOfficial,
  CreatedAnnouncement,
  AttachmentLink,
  CustomForm,
  CustomQuestion,
  FormTableInstance,
  ManagedContentStatus,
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

  barangayInformation: BarangayInformation

  forms: CustomForm[]

  requests: ResidentRequest[]

  responses: ResidentResponse[]

  sessions: SessionRecord[]

  roles: StaffAccount[]

  tables: FormTableInstance[]

  auditEvents: StaffAuditEvent[]
}

type PersistedCustomForm = {
  id: string
  title: string
  description: string
  questions: Json
  status: ManagedContentStatus
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

function mapBarangayInformation(row: {
  about_text: string
  officials: Json
}): BarangayInformation {
  if (!Array.isArray(row.officials)) {
    throw new Error("The saved barangay officials data has an invalid format.")
  }

  const officials = row.officials.map((value): BarangayOfficial => {
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      typeof value.id !== "string" ||
      typeof value.name !== "string" ||
      typeof value.position !== "string" ||
      typeof value.bio !== "string" ||
      (value.photoUrl !== undefined && typeof value.photoUrl !== "string") ||
      (value.photoPath !== undefined && typeof value.photoPath !== "string") ||
      (value.signatureUrl !== undefined &&
        typeof value.signatureUrl !== "string") ||
      (value.signaturePath !== undefined &&
        typeof value.signaturePath !== "string") ||
      (value.isConciliator !== undefined &&
        typeof value.isConciliator !== "boolean") ||
      (value.isChairman !== undefined && typeof value.isChairman !== "boolean")
    ) {
      throw new Error(
        "The saved barangay officials data has an invalid profile.",
      )
    }

    const photoPath = value.photoPath
    const signaturePath = value.signaturePath
    return {
      id: value.id,
      name: value.name,
      position: value.position,
      bio: value.bio,
      photoPath,
      photoUrl:
        typeof photoPath === "string"
          ? requireSupabase().storage.from("announcements").getPublicUrl(
              photoPath,
            ).data.publicUrl
          : value.photoUrl,
      signaturePath,
      signatureUrl:
        typeof signaturePath === "string"
          ? requireSupabase().storage.from("announcements").getPublicUrl(
              signaturePath,
            ).data.publicUrl
          : value.signatureUrl,
      isConciliator: value.isConciliator === true,
      isChairman: value.isChairman === true,
    }
  })

  return { aboutText: row.about_text, officials }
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

  const client = requireSupabase()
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
    if (item.image_path !== undefined && typeof item.image_path !== "string") {
      throw new Error("A saved custom form contains an invalid question image.")
    }

    const imagePath = item.image_path as string | undefined

    return {
      id: item.id,

      label: item.label,

      type: item.type,

      options: item.options,

      required: item.required,

      imagePath,

      imageUrl: imagePath
        ? client.storage.from("form-question-images").getPublicUrl(imagePath).data
            .publicUrl
        : undefined,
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

  status: ManagedContentStatus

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

    status: row.status,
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
        "id, tag, title, body, linked_form_id, linked_form_kind, external_url, image_path, status, published_at",
      )
      .neq("status", "trash")
      .order("published_at", { ascending: false }),
    client
      .from("custom_forms")
      .select("id, title, description, questions, status")
      .in("status", ["active", "disabled"])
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

export async function loadBarangayInformation() {
  const { data, error } = await requireSupabase()
    .from("barangay_page_content")
    .select("about_text, officials")
    .eq("id", true)
    .single()

  throwIfError(error)
  return mapBarangayInformation(
    requireData(data, null, "Could not load barangay information."),
  )
}

export async function loadPublicBarangayAnnouncements() {
  const { data, error } = await requireSupabase()
    .from("announcements")
    .select(
      "id, tag, title, body, linked_form_id, linked_form_kind, external_url, image_path, status, published_at",
    )
    .neq("status", "trash")
    .order("published_at", { ascending: false })

  throwIfError(error)
  return requireData(
    data,
    null,
    "Could not load barangay page announcements.",
  ).map(mapAnnouncement)
}

export async function saveBarangayInformation(
  information: BarangayInformation,
  userId: string,
) {
  const client = requireSupabase()
  const { data: currentData, error: currentError } = await client
    .from("barangay_page_content")
    .select("about_text, officials")
    .eq("id", true)
    .single()

  throwIfError(currentError)
  const currentInformation = mapBarangayInformation(
    requireData(currentData, null, "Could not load current barangay content."),
  )
  const uploadedPaths: string[] = []
  let savedData: NonNullable<typeof currentData>

  try {
    const officials: BarangayOfficial[] = []
    for (const official of information.officials) {
      let savedOfficial: BarangayOfficial = {
        ...official,
        photoFile: undefined,
        signatureFile: undefined,
      }

      if (official.photoFile) {
        validatePublicImage(official.photoFile, "Official photos")
        const photoPath = `${userId}/officials/${official.id}-${crypto.randomUUID()}-${safeFileName(official.photoFile.name)}`
        const { error } = await client.storage
          .from("announcements")
          .upload(photoPath, official.photoFile, {
            contentType: official.photoFile.type,
            upsert: false,
          })
        throwIfError(error)
        uploadedPaths.push(photoPath)
        savedOfficial = {
          ...savedOfficial,
          photoPath,
          photoUrl: client.storage.from("announcements").getPublicUrl(photoPath)
            .data.publicUrl,
        }
      }

      if (official.signatureFile) {
        validatePublicImage(official.signatureFile, "Official signatures")
        const signaturePath = `${userId}/officials/${official.id}-signature-${crypto.randomUUID()}-${safeFileName(official.signatureFile.name)}`
        const { error } = await client.storage
          .from("announcements")
          .upload(signaturePath, official.signatureFile, {
            contentType: official.signatureFile.type,
            upsert: false,
          })
        throwIfError(error)
        uploadedPaths.push(signaturePath)
        savedOfficial = {
          ...savedOfficial,
          signaturePath,
          signatureUrl: client.storage
            .from("announcements")
            .getPublicUrl(signaturePath).data.publicUrl,
        }
      }

      officials.push(savedOfficial)
    }

    const persistedOfficials = officials.map((official) => ({
      id: official.id,
      name: official.name,
      position: official.position,
      bio: official.bio,
      ...(official.isConciliator ? { isConciliator: true } : {}),
      ...(official.isChairman ? { isChairman: true } : {}),
      ...(official.photoPath
        ? { photoPath: official.photoPath }
        : official.photoUrl
          ? { photoUrl: official.photoUrl }
          : {}),
      ...(official.signaturePath
        ? { signaturePath: official.signaturePath }
        : official.signatureUrl
          ? { signatureUrl: official.signatureUrl }
          : {}),
    }))
    const { data, error } = await client
      .from("barangay_page_content")
      .update({
        about_text: information.aboutText,
        officials: persistedOfficials,
      })
      .eq("id", true)
      .select("about_text, officials")
      .single()

    throwIfError(error)
    savedData = requireData(data, null, "Could not save barangay information.")
  } catch (error) {
    if (uploadedPaths.length > 0) {
      const { error: cleanupError } = await client.storage
        .from("announcements")
        .remove(uploadedPaths)
      if (cleanupError) {
        throw new Error(
          `Could not save barangay information (${error instanceof Error ? error.message : "unknown error"}); uploaded photos could not be removed (${cleanupError.message}).`,
        )
      }
    }
    throw error
  }

  const savedInformation = mapBarangayInformation(savedData)
  const savedPaths = new Set(
    savedInformation.officials.flatMap((official) => [
      ...(official.photoPath ? [official.photoPath] : []),
      ...(official.signaturePath ? [official.signaturePath] : []),
    ]),
  )
  const removedPaths = currentInformation.officials.flatMap((official) =>
    [
      ...(official.photoPath && !savedPaths.has(official.photoPath)
        ? [official.photoPath]
        : []),
      ...(official.signaturePath && !savedPaths.has(official.signaturePath)
        ? [official.signaturePath]
        : []),
    ],
  )

  if (removedPaths.length > 0) {
    const { error } = await client.storage
      .from("announcements")
      .remove(removedPaths)
    if (error) {
      throw new Error(
        `Barangay information was saved, but old profile photos could not be removed (${error.message}).`,
      )
    }
  }

  return savedInformation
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

    barangayInformation,
  ] = await Promise.all([
    client

      .from("announcements")

      .select(
        "id, tag, title, body, linked_form_id, linked_form_kind, external_url, image_path, status, published_at",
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

    client
      .from("barangay_page_content")
      .select("about_text, officials")
      .eq("id", true)
      .single(),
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

    barangayInformation,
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

    barangayInformation: mapBarangayInformation(
      requireData(
        barangayInformation.data,
        null,
        "Could not load barangay information.",
      ),
    ),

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

function validatePublicImage(file: File, label: string) {
  if (
    file.size > 5 * 1024 * 1024 ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type)
  ) {
    throw new Error(`${label} must be JPG, PNG, or WebP up to 5 MB.`)
  }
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
    validatePublicImage(announcement.imageFile, "Announcement images")

    imagePath = `${userId}/${crypto.randomUUID()}-${safeFileName(announcement.imageFile.name)}`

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
      "id, tag, title, body, linked_form_id, linked_form_kind, external_url, image_path, status, published_at",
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

export async function updateAnnouncement(
  announcement: CreatedAnnouncement,
  userId: string,
): Promise<{ announcement: CreatedAnnouncement; warning?: string }> {
  if (!announcement.id) {
    throw new Error("Choose an announcement to edit.")
  }

  const client = requireSupabase()
  const { data: current, error: currentError } = await client
    .from("announcements")
    .select("image_path")
    .eq("id", announcement.id)
    .single()
  throwIfError(currentError)
  const currentAnnouncement = requireData(
    current,
    null,
    "Could not load the announcement to edit.",
  )

  const oldImagePath = currentAnnouncement.image_path
  let newImagePath = announcement.removeImage ? null : oldImagePath
  let uploadedPath: string | null = null

  if (announcement.imageFile) {
    validatePublicImage(announcement.imageFile, "Announcement images")
    uploadedPath = `${userId}/${crypto.randomUUID()}-${safeFileName(announcement.imageFile.name)}`
    const { error } = await client.storage
      .from("announcements")
      .upload(uploadedPath, announcement.imageFile, {
        contentType: announcement.imageFile.type,
        upsert: false,
      })
    throwIfError(error)
    newImagePath = uploadedPath
  }

  const { data, error } = await client
    .from("announcements")
    .update({
      tag: announcement.tag,
      title: announcement.title,
      body: announcement.body,
      linked_form_id: announcement.linkedFormId ?? null,
      linked_form_kind: announcement.linkedFormKind ?? null,
      external_url: announcement.externalUrl ?? null,
      image_path: newImagePath,
    })
    .eq("id", announcement.id)
    .neq("status", "trash")
    .select(
      "id, tag, title, body, linked_form_id, linked_form_kind, external_url, image_path, status, published_at",
    )
    .single()

  if (error) {
    if (uploadedPath) {
      const { error: cleanupError } = await client.storage
        .from("announcements")
        .remove([uploadedPath])
      if (cleanupError) {
        throw new Error(
          `Could not update the announcement (${error.message}); its uploaded image could not be removed (${cleanupError.message}).`,
        )
      }
    }
    throw new Error(error.message)
  }

  let warning: string | undefined
  if (oldImagePath && oldImagePath !== newImagePath) {
    const { error: cleanupError } = await client.storage
      .from("announcements")
      .remove([oldImagePath])
    if (cleanupError) {
      warning = `Announcement was updated, but its previous image could not be removed (${cleanupError.message}).`
    }
  }

  return { announcement: mapAnnouncement(data), warning }
}

export async function deleteAnnouncement(id: string): Promise<string | undefined> {
  const client = requireSupabase()
  const { data, error } = await client
    .from("announcements")
    .delete()
    .eq("id", id)
    .eq("status", "trash")
    .select("image_path")
    .maybeSingle()
  throwIfError(error)
  if (!data) {
    throw new Error("Only announcements in Trash can be deleted.")
  }

  if (data.image_path) {
    const { error: cleanupError } = await client.storage
      .from("announcements")
      .remove([data.image_path])
    if (cleanupError) {
      return `Announcement was deleted, but its image could not be deleted (${cleanupError.message}).`
    }
  }
}

export async function updateAnnouncementStatus(
  id: string,
  status: ManagedContentStatus,
) {
  const { data, error } = await requireSupabase()
    .from("announcements")
    .update({ status })
    .eq("id", id)
    .neq("status", "trash")
    .select("id")
    .single()
  throwIfError(error)
  if (!data) {
    throw new Error("The announcement was not updated.")
  }
}

async function prepareCustomFormQuestions(
  questions: CustomQuestion[],
  userId: string,
) {
  const client = requireSupabase()
  const uploadedPaths: string[] = []
  for (const question of questions) {
    if (question.imageFile) {
      validatePublicImage(question.imageFile, "Question images")
    }
  }

  try {
    const persistedQuestions = []
    for (const question of questions) {
      let imagePath = question.imagePath
      if (question.imageFile) {
        imagePath = `${userId}/${crypto.randomUUID()}-${safeFileName(question.imageFile.name)}`
        const { error: uploadError } = await client.storage
          .from("form-question-images")
          .upload(imagePath, question.imageFile, {
            cacheControl: "3600",
            contentType: question.imageFile.type,
            upsert: false,
          })
        throwIfError(uploadError)
        uploadedPaths.push(imagePath)
      }

      persistedQuestions.push({
        id: question.id,
        label: question.label,
        type: question.type,
        options: question.options,
        required: question.required,
        ...(imagePath ? { image_path: imagePath } : {}),
      })
    }
    return { questions: persistedQuestions, uploadedPaths }
  } catch (error) {
    if (uploadedPaths.length > 0) {
      const { error: cleanupError } = await client.storage
        .from("form-question-images")
        .remove(uploadedPaths)
      if (cleanupError) {
        throw new Error(
          `${error instanceof Error ? error.message : "Could not prepare question images."} Uploaded question images could not be cleaned up: ${cleanupError.message}`,
        )
      }
    }
    throw error
  }
}

async function cleanUpFormQuestionImages(paths: string[]) {
  if (paths.length === 0) return undefined
  const { error } = await requireSupabase()
    .storage.from("form-question-images")
    .remove(paths)
  return error
}

export async function createCustomForm(form: CustomForm, userId: string) {
  const client = requireSupabase()
  const prepared = await prepareCustomFormQuestions(form.questions, userId)
  let savedData: PersistedCustomForm | null = null

  try {
    const { data, error } = await client
      .from("custom_forms")
      .insert({
        title: form.title,
        description: form.description,
        questions: prepared.questions,
        created_by: userId,
      })
      .select("id, title, description, questions, status")
      .single()

    throwIfError(error)
    if (!data) {
      throw new Error("Supabase did not return the created form.")
    }
    savedData = data
  } catch (error) {
    const cleanupError = await cleanUpFormQuestionImages(
      prepared.uploadedPaths,
    )
    if (cleanupError) {
      throw new Error(
        `${error instanceof Error ? error.message : "Could not publish form."} Uploaded question images could not be cleaned up: ${cleanupError.message}`,
      )
    }
    throw error
  }
  return mapForm(
    requireData(savedData, null, "Supabase did not return the created form."),
  )
}

export async function updateCustomForm(
  form: CustomForm,
  userId: string,
): Promise<{ form: CustomForm; warning?: string }> {
  const id = String(form.id)
  const client = requireSupabase()
  const { data: current, error: currentError } = await client
    .from("custom_forms")
    .select("questions, status")
    .eq("id", id)
    .single()
  throwIfError(currentError)
  const currentForm = requireData(
    current,
    null,
    "Could not load the form to edit.",
  )
  if (currentForm.status === "trash") {
    throw new Error("Forms in Trash cannot be edited.")
  }

  const oldImagePaths = parseQuestions(currentForm.questions)
    .map((question) => question.imagePath)
    .filter((path): path is string => Boolean(path))
  const oldImagePathSet = new Set(oldImagePaths)
  for (const question of form.questions) {
    if (
      question.imagePath &&
      !oldImagePathSet.has(question.imagePath) &&
      !question.imageFile
    ) {
      throw new Error("A question image does not belong to this form.")
    }
  }

  const prepared = await prepareCustomFormQuestions(form.questions, userId)
  let savedData: PersistedCustomForm | null = null
  try {
    const { data, error } = await client
      .from("custom_forms")
      .update({
        title: form.title,
        description: form.description,
        questions: prepared.questions,
      })
      .eq("id", id)
      .neq("status", "trash")
      .select("id, title, description, questions, status")
      .single()

    throwIfError(error)
    savedData = requireData(
      data,
      null,
      "Supabase did not return the updated form.",
    )
  } catch (error) {
    const cleanupError = await cleanUpFormQuestionImages(
      prepared.uploadedPaths,
    )
    if (cleanupError) {
      throw new Error(
        `${error instanceof Error ? error.message : "Could not update form."} Uploaded question images could not be cleaned up: ${cleanupError.message}`,
      )
    }
    throw error
  }

  const savedForm = mapForm(
    requireData(savedData, null, "Supabase did not return the updated form."),
  )
  const nextImagePaths = new Set(
    savedForm.questions
      .map((question) => question.imagePath)
      .filter((path): path is string => Boolean(path)),
  )
  const removedPaths = oldImagePaths.filter((path) => !nextImagePaths.has(path))
  const cleanupError = await cleanUpFormQuestionImages(removedPaths)
  const warning = cleanupError
    ? `Form was updated, but removed question images could not be deleted (${cleanupError.message}).`
    : undefined
  return { form: savedForm, warning }
}

export async function updateCustomFormStatus(
  id: string,
  status: ManagedContentStatus,
) {
  const { data, error } = await requireSupabase()
    .from("custom_forms")
    .update({ status })
    .eq("id", id)
    .neq("status", "trash")
    .select("id")
    .single()
  throwIfError(error)
  if (!data) {
    throw new Error("The form was not updated.")
  }
}

export async function deleteCustomForm(id: string): Promise<string | undefined> {
  const client = requireSupabase()
  const { data: current, error: currentError } = await client
    .from("custom_forms")
    .select("questions")
    .eq("id", id)
    .eq("status", "trash")
    .maybeSingle()
  throwIfError(currentError)
  if (!current) {
    throw new Error("Only forms in Trash can be deleted.")
  }
  const imagePaths = parseQuestions(current.questions)
    .map((question) => question.imagePath)
    .filter((path): path is string => Boolean(path))

  const { data, error } = await client
    .from("custom_forms")
    .delete()
    .eq("id", id)
    .eq("status", "trash")
    .select("id")
    .maybeSingle()
  throwIfError(error)
  if (!data) {
    throw new Error("Only forms in Trash can be deleted.")
  }

  const cleanupError = await cleanUpFormQuestionImages(imagePaths)
  if (cleanupError) {
    return `Form was deleted, but its question images could not be deleted (${cleanupError.message}).`
  }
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
