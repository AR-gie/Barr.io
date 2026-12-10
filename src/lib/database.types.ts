export type Json = string | number | boolean | null | {
  [key: string]: Json | undefined
} | Json[]

export type AdminRole = "administrator" | "service_desk" | "records_officer"

export type RequestStatus = "Received" | "Cancelled" | "Unavailable" | "Ready to go" | "Pending" | "Processing" | "Requested" | "To be announced" | "Completed"

export type SubmissionType = "application" | "complaint" | "feedback" | "help" | "custom"

type UserRoleRow = {
  user_id: string

  display_name: string

  username: string

  role: AdminRole

  permission_codes: string[]

  created_at: string
}

type StaffAuditLogRow = {
  id: number

  actor_user_id: string | null

  actor_username: string

  actor_display_name: string

  action: string

  entity_type: string

  entity_id: string | null

  details: Json

  created_at: string
}

type ResidentSessionRow = {
  id: string

  auth_user_id: string | null

  name: string

  contact: string

  residency: string

  visitor_token_hash: string | null

  started_at: string

  ended_at: string | null
}

type AnnouncementRow = {
  id: string

  tag: string

  title: string

  body: string

  linked_form_id: string | null

  linked_form_kind: string | null

  external_url: string | null

  image_path: string | null

  status: "active" | "disabled" | "trash"

  published_at: string

  created_by: string
}

type BarangayPageContentRow = {
  id: boolean

  about_text: string

  officials: Json

  updated_at: string
}

type CustomFormRow = {
  id: string

  title: string

  description: string

  questions: Json

  status: "active" | "disabled" | "trash"

  version: number

  renewed: boolean

  created_by: string

  created_at: string

  updated_at: string
}

type ResidentRequestRow = {
  id: string

  reference_code: string

  auth_user_id: string | null

  resident_session_id: string | null

  resident: string

  document: string

  copies: number

  details: Json

  attachment_paths: string[]

  status: RequestStatus

  created_at: string

  updated_at: string
}

type SubmissionTableRow = {
  id: string

  name: string

  description: string

  version: number

  status: "active" | "disabled" | "trash"

  renewed: boolean

  permanent: boolean

  created_at: string
}

type FormSubmissionRow = {
  id: string

  reference_code: string

  auth_user_id: string | null

  resident_session_id: string | null

  submission_table_id: string | null

  custom_form_id: string | null

  submission_type: SubmissionType

  form_title: string

  resident: string

  answers: Json

  attachment_paths: string[]

  created_at: string
}

type Table<Row,
Insert,
Update,> = {
  Row: Row

  Insert: Insert

  Update: Update

  Relationships: []
}

export type Database = {
  public: {
    Tables: {
      user_roles: Table<UserRoleRow, Pick<UserRoleRow, "user_id" | "display_name" | "username" | "role"> & Partial<Pick<UserRoleRow, "permission_codes">>, Partial<Pick<UserRoleRow, "display_name" | "username" | "role" | "permission_codes">>>

      staff_audit_logs: Table<StaffAuditLogRow, Pick<StaffAuditLogRow, "actor_username" | "actor_display_name" | "action" | "entity_type"> & Partial<Pick<StaffAuditLogRow, "actor_user_id" | "entity_id" | "details" | "created_at">>, never>

      resident_sessions: Table<ResidentSessionRow, Pick<ResidentSessionRow, "name" | "contact" | "residency"> & Partial<Pick<ResidentSessionRow, "id" | "auth_user_id" | "visitor_token_hash" | "started_at" | "ended_at">>, Partial<Pick<ResidentSessionRow, "auth_user_id" | "name" | "contact" | "residency" | "visitor_token_hash" | "started_at" | "ended_at">>>

      announcements: Table<AnnouncementRow, Pick<AnnouncementRow, "tag" | "title" | "body" | "created_by"> & Partial<Pick<AnnouncementRow, "id" | "linked_form_id" | "linked_form_kind" | "external_url" | "image_path" | "status" | "published_at">>, Partial<Pick<AnnouncementRow, "tag" | "title" | "body" | "linked_form_id" | "linked_form_kind" | "external_url" | "image_path" | "status" | "published_at">>>

      barangay_page_content: Table<BarangayPageContentRow, Pick<BarangayPageContentRow, "id" | "about_text" | "officials">, Partial<Pick<BarangayPageContentRow, "about_text" | "officials" | "updated_at">>>

      custom_forms: Table<CustomFormRow, Pick<CustomFormRow, "title" | "created_by"> & Partial<Pick<CustomFormRow, "id" | "description" | "questions" | "status" | "version" | "renewed">>, Partial<Pick<CustomFormRow, "title" | "description" | "questions" | "status" | "version" | "renewed">>>

      resident_requests: Table<ResidentRequestRow, Pick<ResidentRequestRow, "reference_code" | "resident" | "document" | "copies"> & Partial<Pick<ResidentRequestRow, "id" | "auth_user_id" | "resident_session_id" | "status" | "details" | "attachment_paths">>, Partial<Pick<ResidentRequestRow, "resident" | "document" | "copies" | "status">>>

      submission_tables: Table<SubmissionTableRow, Pick<SubmissionTableRow, "name"> & Partial<Pick<SubmissionTableRow, "id" | "description" | "version" | "status" | "renewed" | "permanent">>, Partial<Pick<SubmissionTableRow, "name" | "description" | "version" | "status" | "renewed" | "permanent">>>

      form_submissions: Table<FormSubmissionRow, Pick<FormSubmissionRow, "reference_code" | "submission_type" | "form_title" | "resident" | "answers"> & Partial<Pick<FormSubmissionRow, "id" | "auth_user_id" | "resident_session_id" | "submission_table_id" | "custom_form_id" | "attachment_paths">>, never>
    }

    Views: Record<string, never>

    Functions: {
      renew_submission_table: {
        Args: {
          source_id: string

          next_name: string

          next_description: string
        }

        Returns: SubmissionTableRow[]
      }

      set_submission_table_status: {
        Args: {
          table_id: string
          next_status: "active" | "disabled" | "trash"
        }

        Returns: SubmissionTableRow[]
      }

      delete_submission_table: {
        Args: { table_id: string }

        Returns: undefined
      }
    }

    Enums: Record<string, never>

    CompositeTypes: Record<string, never>
  }
}
