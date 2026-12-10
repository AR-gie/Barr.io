export type ManagedContentStatus = "active" | "disabled" | "trash"

export type CreatedAnnouncement = {
  id?: string

  date: string

  tag: string

  title: string

  body: string

  linkedFormId?: string

  linkedFormKind?: ResidentFormKind

  externalUrl?: string

  image?: string

  imageFile?: File

  removeImage?: boolean

  status?: ManagedContentStatus
}

export type BarangayOfficial = {
  id: string
  name: string
  position: string
  bio: string
  photoUrl?: string
  photoPath?: string
  photoFile?: File
  signatureUrl?: string
  signaturePath?: string
  signatureFile?: File
  isConciliator?: boolean
  isChairman?: boolean
}

export type BarangayInformation = {
  aboutText: string
  officials: BarangayOfficial[]
}

export const residentFormKinds = [
  "barangay-registry",
  "voter-registry",
  "senior-beneficiary",
  "inclusion-beneficiary",
  "residency",
  "feedback-personal",
  "feedback-private",
] as const

export type ResidentFormKind = typeof residentFormKinds[number]

export type CustomQuestion = {
  id: number

  label: string

  type: "short" | "paragraph" | "multiple"

  options: string[]

  required: boolean

  imagePath?: string

  imageUrl?: string

  imageFile?: File
}

export type CustomForm = {
  id: number | string

  title: string

  description: string

  questions: CustomQuestion[]

  status?: ManagedContentStatus
}

export type RequestStatus = "Received" | "Cancelled" | "Unavailable" | "Ready to go" | "Pending" | "Processing" | "Requested" | "To be announced" | "Completed"

export type ResidentRequest = {
  id: string

  resident: string

  document: string

  submitted: string

  copies: number

  status: RequestStatus

  details?: Array<[string, string]>

  attachments?: File[]

  attachmentPaths?: string[]
}

export type ResidentResponse = {
  id: string

  form: string

  resident: string

  submitted: string

  answers: Array<[string, string]>

  submissionTableId?: string

  attachments?: File[]

  attachmentPaths?: string[]
}

export type SessionRecord = {
  id: string

  name: string

  contact: string

  residency: string

  accessedAt: string

  exitedAt?: string
}

export type FormTableInstance = {
  id: string

  name: string

  description: string

  createdAt: string

  version: number

  status: "active" | "disabled" | "trash"

  responses: ResidentResponse[]

  columns: string[]

  renewed: boolean

  permanent: boolean
}

export type UserRole = "administrator" | "service_desk" | "records_officer"

export const staffPermissionOptions = [
  {
    code: "requests.manage",
    label: "Manage document requests",
    description: "View requests, update statuses, and export request records.",
  },
  {
    code: "announcements.manage",
    label: "Manage announcements and barangay page",
    description:
      "Publish resident announcements and manage public barangay information.",
  },
  {
    code: "forms.manage",
    label: "Manage forms",
    description: "Create, edit, enable, and disable resident forms.",
  },
  {
    code: "records.view",
    label: "View resident submissions",
    description: "View submitted forms, answers, and attachments.",
  },
  {
    code: "records.manage",
    label: "Manage form and registry records",
    description:
      "Manage form and registry tables, archives, and lifecycle controls.",
  },
  {
    code: "sessions.manage",
    label: "Manage resident sessions",
    description: "View, search, and export resident access records.",
  },
] as const

export type StaffPermission = typeof staffPermissionOptions[number]["code"]

export function defaultStaffPermissions(role: UserRole): StaffPermission[] {
  switch (role) {
    case "administrator":
      return staffPermissionOptions.map((permission) => permission.code)
    case "service_desk":
      return ["requests.manage"]
    case "records_officer":
      return ["forms.manage", "records.view", "records.manage"]
  }
}

export type StaffAccount = {
  userId: string
  displayName: string
  username: string
  role: UserRole
  permissions: StaffPermission[]
}

export type StaffAuditEvent = {
  id: number
  actorUserId: string | null
  actorUsername: string
  actorDisplayName: string
  action: string
  entityType: string
  entityId: string | null
  details: Record<string, unknown>
  createdAt: string
}

export type AttachmentLink = {
  name: string

  url: string
}
