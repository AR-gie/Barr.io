import { FormEvent, useEffect, useMemo, useRef, useState } from "react"
import LoadingCoin from "./LoadingCoin"
import SessionConfirmModal from "./SessionConfirmModal"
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
  ResidentFormKind,
  RequestStatus,
  SessionRecord,
  StaffAccount,
  StaffAuditEvent,
  StaffPermission,
  UserRole,
} from "./lib/models"
import { defaultStaffPermissions, staffPermissionOptions } from "./lib/models"
import {
  createSignedAttachmentLinks,
  recordStaffActivity,
  deleteSubmissionTable,
  loadAdminData,
  renewSubmissionTable,
  updateRequestStatus,
  updateSubmissionTable,
} from "./lib/barriodb"
import {
  downloadCsv,
  downloadRequestPdf,
  downloadResponsePdf,
  downloadTemplatePdf,
} from "./lib/exports"
import {
  getRequestDocumentModel,
  splitDocumentText,
} from "./lib/requestDocumentTemplate"
import { IT_ADMIN_USER_ID } from "./lib/adminIdentity"
import "./admin.css"

export type {
  CreatedAnnouncement,
  CustomForm,
  ResidentRequest,
  ResidentResponse,
  SessionRecord,
} from "./lib/models"

const assets = "/assets"
const announcementResidentForms: Array<{
  kind: ResidentFormKind
  title: string
}> = [
  { kind: "barangay-registry", title: "Barangay Registry Form" },
  { kind: "voter-registry", title: "Voter’s Registry Form" },
  { kind: "senior-beneficiary", title: "Senior Citizen Registration" },
  { kind: "inclusion-beneficiary", title: "Inclusion Program Registration" },
  { kind: "residency", title: "Residency List" },
  { kind: "feedback-personal", title: "Personal Feedback" },
  { kind: "feedback-private", title: "Private Feedback" },
]

type AdminPage = "home" | "documents" | "creation"
type AdminSubview = "sessions" | "activity-log"
type RequestItem = ResidentRequest
type ResponseItem = ResidentResponse

const statuses: RequestStatus[] = [
  "Received",
  "Cancelled",
  "Unavailable",
  "Ready to go",
  "Pending",
  "Processing",
  "Requested",
  "To be announced",
  "Completed",
]

type RequestGroupKey = "active" | "ready" | "inactive" | "completed"

const requestGroups: Array<{
  key: RequestGroupKey
  title: string
}> = [
  { key: "active", title: "Active" },
  { key: "ready", title: "Ready to go" },
  { key: "inactive", title: "Inactive" },
  { key: "completed", title: "Already done" },
]

function getRequestGroup(status: RequestStatus): RequestGroupKey {
  if (status === "Ready to go") return "ready"
  if (status === "Completed") return "completed"
  if (
    status === "Cancelled" ||
    status === "Unavailable" ||
    status === "To be announced"
  ) {
    return "inactive"
  }
  return "active"
}

function togglePermission(
  current: StaffPermission[],
  permission: StaffPermission,
  enabled: boolean,
): StaffPermission[] {
  const next = new Set(current)
  if (enabled) next.add(permission)
  else next.delete(permission)

  if (permission === "records.manage" && enabled) {
    next.add("forms.manage")
  }
  if (permission === "forms.manage" && !enabled) {
    next.delete("records.manage")
  }

  return staffPermissionOptions
    .map((option) => option.code)
    .filter((code) => next.has(code))
}

function recordStaffActivityWithoutBlocking(
  input: Parameters<typeof recordStaffActivity>[0],
) {
  void recordStaffActivity(input).catch((error: unknown) =>
    console.error("Could not record staff activity", error),
  )
}

function exportRequests(
  requests: RequestItem[],
  filename = "document-requests",
) {
  downloadCsv(
    filename,
    [
      "Reference",
      "Resident",
      "Document",
      "Submitted",
      "Copies",
      "Status",
      "Details",
    ],
    requests.map((request) => [
      request.id,
      request.resident,
      request.document,
      request.submitted,
      request.copies,
      request.status,
      request.details
        ?.map(([label, value]) => `${label}: ${value}`)
        .join(" | "),
    ]),
  )
  recordStaffActivityWithoutBlocking({
    action: "requests.export",
    entityType: "resident_requests",
    details: { count: requests.length },
  })
}

function getResponseColumns(items: ResponseItem[], configured: string[] = []) {
  return [
    ...new Set([
      ...configured,
      ...items.flatMap((item) => item.answers.map(([label]) => label)),
    ]),
  ]
}

function exportResponses(
  items: ResponseItem[],
  filename: string,
  configuredColumns: string[] = [],
) {
  const answerLabels = getResponseColumns(items, configuredColumns)
  downloadCsv(
    filename,
    ["Reference", "Form / Registry", "Resident", "Submitted", ...answerLabels],
    items.map((item) => {
      const answers = new Map(item.answers)
      return [
        item.id,
        item.form,
        item.resident,
        item.submitted,
        ...answerLabels.map((label) => answers.get(label) ?? ""),
      ]
    }),
  )
  recordStaffActivityWithoutBlocking({
    action: "records.export",
    entityType: "form_submissions",
    details: { count: items.length },
  })
}

function getExportDateKey(value: string | undefined) {
  if (!value) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-")
}

function DateRangeExportButton<T>({
  items,
  getDate,
  onExport,
  label = "Export CSV",
}: {
  items: T[]
  getDate: (item: T) => string | undefined
  onExport: (items: T[]) => void
  label?: string
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [startDate, setStartDate] = useState("")
  const [endDate, setEndDate] = useState("")
  const [error, setError] = useState("")
  const invalidRange = Boolean(startDate && endDate && startDate > endDate)
  const filteredItems = items.filter((item) => {
    if (!startDate && !endDate) return true
    const dateKey = getExportDateKey(getDate(item))
    if (!dateKey) return false
    return (
      (!startDate || dateKey >= startDate) && (!endDate || dateKey <= endDate)
    )
  })

  useEffect(() => {
    if (!isOpen) return
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false)
    }
    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [isOpen])

  function exportSelectedItems() {
    if (invalidRange || filteredItems.length === 0) return
    setError("")
    try {
      onExport(filteredItems)
      setIsOpen(false)
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not export records.",
      )
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={items.length === 0}
        onClick={() => {
          setError("")
          setIsOpen(true)
        }}
      >
        {label}
      </button>
      {isOpen && (
        <div
          className="export-date-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsOpen(false)
          }}
        >
          <section
            className="export-date-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-date-title"
          >
            <h2 id="export-date-title">Choose export date range</h2>
            <p>
              {items.length} {items.length === 1 ? "record is" : "records are"}{" "}
              available. Leave both dates blank to export all.
            </p>
            <div className="export-date-fields">
              <label>
                Start date
                <input
                  type="date"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                  autoFocus
                />
              </label>
              <label>
                End date
                <input
                  type="date"
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                />
              </label>
            </div>
            {invalidRange ? (
              <p className="export-date-error" role="alert">
                The start date must be on or before the end date.
              </p>
            ) : (
              <p className="export-date-count" aria-live="polite">
                {filteredItems.length}{" "}
                {filteredItems.length === 1 ? "record" : "records"} will be
                exported.
              </p>
            )}
            {error && (
              <p className="export-date-error" role="alert">
                {error}
              </p>
            )}
            <div className="export-date-actions">
              <button type="button" onClick={() => setIsOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                disabled={invalidRange || filteredItems.length === 0}
                onClick={exportSelectedItems}
              >
                Export {filteredItems.length}{" "}
                {filteredItems.length === 1 ? "record" : "records"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}

function exportSessions(sessions: SessionRecord[], filename: string) {
  downloadCsv(
    filename,
    ["Name", "Contact", "Residency", "Date", "Access", "Exit", "Duration"],
    sessions.map((session) => [
      session.name,
      session.contact,
      session.residency,
      new Date(session.accessedAt).toLocaleDateString(),
      formatSessionTime(session.accessedAt),
      formatSessionTime(session.exitedAt),
      getSessionDuration(session),
    ]),
  )
  recordStaffActivityWithoutBlocking({
    action: "sessions.export",
    entityType: "resident_sessions",
    details: { count: sessions.length },
  })
}

const templates = [
  ["CERTIFICATION OF AMICABLE SETTLEMENT", "607d3.png"],
  ["BARANGAY IDENTIFICATION CARD TEMPLATE", "c1663.png"],
  ["CERTIFICATE OF GUARDIANSHIP", "2efec.png"],
  ["BARANGAY CLEARANCE", "f44f8.png"],
  ["CERTIFICATE OF RESIDENCY", "2be4f.png"],
  ["CERTIFICATE OF INDIGENCY", "693b8.png"],
  ["CERTIFICATE OF GOOD MORAL CHARACTER", "5364c.png"],
  ["FIRST-TIME JOBSEEKER CERTIFICATION", "61fa4.png"],
  ["BARANGAY BUSINESS CLEARANCE", "5af76.png"],
  ["CERTIFICATE OF NO OBJECTION", "717e7.png"],
] as const

function getRequestTemplate(request: RequestItem) {
  const requestedName = request.document.toLowerCase().replace(/[^a-z0-9]/g, "")
  return templates.find(([name]) => {
    const templateName = name.toLowerCase().replace(/[^a-z0-9]/g, "")
    return (
      requestedName === templateName ||
      requestedName === templateName.replace(/template$/, "") ||
      templateName.startsWith(requestedName)
    )
  })
}

function formatRequestFieldName(label: string) {
  return label
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase())
}

function AdminBrand() {
  return (
    <div className="admin-brand">
      <img src={`${assets}/8b159.svg`} alt="" />
      <span>
        ARR
        <br />
        .IO
      </span>
      <b>ADMIN</b>
    </div>
  )
}

function AdminHeader({
  dark,
  onTheme,
  onExit,
}: {
  dark: boolean
  onTheme: () => void
  onExit: () => void
}) {
  return (
    <header className="admin-topbar">
      <button
        className="admin-round-button"
        onClick={onTheme}
        aria-label="Toggle theme"
      >
        <img src={`${assets}/${dark ? "e78e5.svg" : "ce74c.svg"}`} alt="" />
      </button>
      <AdminBrand />
      <button
        className="admin-round-button"
        onClick={onExit}
        aria-label="Exit admin portal"
      >
        <img src={`${assets}/f5cb5.png`} alt="" />
      </button>
    </header>
  )
}

function AdminNav({
  page,
  setPage,
  availablePages,
}: {
  page: AdminPage
  setPage: (page: AdminPage) => void
  availablePages: AdminPage[]
}) {
  const navItems: Array<{
    page: AdminPage
    label: string
  }> = [
    { page: "home", label: "HOME" },
    { page: "documents", label: "DOCUMENTS" },
    { page: "creation", label: "CREATION" },
  ]

  return (
    <nav className="admin-bottom-nav" aria-label="Admin navigation">
      {navItems
        .filter((item) => availablePages.includes(item.page))
        .map((item) => (
          <button
            key={item.page}
            className={page === item.page ? "active" : ""}
            onClick={() => setPage(item.page)}
          >
            {item.label}
          </button>
        ))}
    </nav>
  )
}

function PageIntro({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string
  title: string
  description: string
}) {
  return (
    <div className="admin-page-intro">
      <span>{eyebrow}</span>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  )
}

function RequestReceipt({
  request,
  onStatus,
  onPreview,
}: {
  request: RequestItem
  onStatus: (status: RequestStatus) => void
  onPreview: (request: RequestItem) => void
}) {
  const [attachmentLinks, setAttachmentLinks] = useState<AttachmentLink[]>([])
  const [attachmentError, setAttachmentError] = useState("")
  const [loadingAttachments, setLoadingAttachments] = useState(false)

  async function showAttachments() {
    setLoadingAttachments(true)
    setAttachmentError("")
    try {
      setAttachmentLinks(
        await createSignedAttachmentLinks(request.attachmentPaths ?? []),
      )
    } catch (error) {
      setAttachmentError(
        error instanceof Error ? error.message : "Could not load attachments.",
      )
    } finally {
      setLoadingAttachments(false)
    }
  }

  return (
    <article className="request-receipt">
      <div className="receipt-edge" />
      <header>
        <span>DOCUMENT REQUEST</span>
        <strong>{request.id}</strong>
      </header>
      <div className="receipt-body">
        <div>
          <small>RESIDENT</small>
          <b>{request.resident}</b>
        </div>
        <div>
          <small>REQUESTED</small>
          <b>{request.document}</b>
        </div>
        <div className="receipt-meta">
          <span>{request.submitted}</span>
          <span>
            {request.copies} {request.copies === 1 ? "copy" : "copies"}
          </span>
        </div>
        {!!request.attachmentPaths?.length && (
          <div className="request-attachments">
            <button
              type="button"
              onClick={() => void showAttachments()}
              disabled={loadingAttachments}
              aria-busy={loadingAttachments}
              aria-label={
                loadingAttachments ? "Loading attachments" : undefined
              }
            >
              {loadingAttachments ? (
                <LoadingCoin size="inline" />
              ) : (
                `View attachments (${request.attachmentPaths.length})`
              )}
            </button>
            {attachmentError && <p role="alert">{attachmentError}</p>}
            {attachmentLinks.map((attachment) => (
              <a
                key={attachment.url}
                href={attachment.url}
                target="_blank"
                rel="noreferrer"
              >
                {attachment.name}
              </a>
            ))}
          </div>
        )}
      </div>
      <footer>
        <button
          type="button"
          className="request-preview-button"
          onClick={() => onPreview(request)}
        >
          Preview requested document
        </button>
        <label>
          Update status
          <select
            value={request.status}
            onChange={(event) => onStatus(event.target.value as RequestStatus)}
          >
            {statuses.map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
        </label>
      </footer>
    </article>
  )
}

function RequestCategories({
  requests,
  onStatus,
  onPreview,
  previewLimit,
  selectedGroup,
  singleColumn = false,
}: {
  requests: RequestItem[]
  onStatus: (request: RequestItem, status: RequestStatus) => void
  onPreview: (request: RequestItem) => void
  previewLimit?: number
  selectedGroup?: RequestGroupKey
  singleColumn?: boolean
}) {
  const groups = selectedGroup
    ? requestGroups.filter((group) => group.key === selectedGroup)
    : requestGroups

  return (
    <div
      className={`request-category-grid${
        singleColumn ? " request-category-grid--single" : ""
      }`}
    >
      {groups.map((group) => {
        const groupedRequests = requests.filter(
          (request) => getRequestGroup(request.status) === group.key,
        )
        const visibleRequests = previewLimit
          ? groupedRequests.slice(0, previewLimit)
          : groupedRequests

        return (
          <section
            className={`request-category request-category--${group.key}`}
            key={group.key}
          >
            <header className="request-category-heading">
              <h3>{group.title}</h3>
              <div className="export-actions">
                <b>{groupedRequests.length}</b>
                <DateRangeExportButton
                  items={groupedRequests}
                  getDate={(request) => request.submitted}
                  onExport={(selected) =>
                    exportRequests(selected, `${group.key}-requests`)
                  }
                  label="Export"
                />
              </div>
            </header>
            {visibleRequests.length > 0 ? (
              <div className="request-category-list">
                {visibleRequests.map((request) => (
                  <RequestReceipt
                    key={request.id}
                    request={request}
                    onStatus={(status) => onStatus(request, status)}
                    onPreview={onPreview}
                  />
                ))}
              </div>
            ) : (
              <p className="request-category-empty">No requests</p>
            )}
            {previewLimit && groupedRequests.length > previewLimit && (
              <p className="request-category-more">
                +{groupedRequests.length - previewLimit} more requests
              </p>
            )}
          </section>
        )
      })}
    </div>
  )
}

function ResponseTable({
  items,
  onPreview,
  columns,
  includeForm = false,
}: {
  items: ResponseItem[]
  onPreview: (item: ResponseItem) => void
  columns?: string[]
  includeForm?: boolean
}) {
  const answerColumns = getResponseColumns(items, columns)

  return (
    <div className="admin-table-wrap dynamic-table-scroll">
      <table className="admin-table admin-table--dynamic">
        <thead>
          <tr>
            <th>Reference</th>
            {includeForm && <th>Form / Registry</th>}
            <th>Resident</th>
            <th>Submitted</th>
            {answerColumns.map((column) => (
              <th key={column}>{column}</th>
            ))}
            <th>Document</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const answers = new Map(item.answers)
            return (
              <tr key={item.id}>
                <td>{item.id}</td>
                {includeForm && <td>{item.form}</td>}
                <td>{item.resident}</td>
                <td>{item.submitted}</td>
                {answerColumns.map((column) => (
                  <td key={column}>{answers.get(column) || "—"}</td>
                ))}
                <td>
                  <button onClick={() => onPreview(item)}>Preview</button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {items.length === 0 && (
        <p className="admin-empty">No matching responses found.</p>
      )}
    </div>
  )
}

function formatSessionTime(value?: string) {
  if (!value) return "Active"
  return new Date(value).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })
}

function getSessionDuration(session: SessionRecord) {
  if (!session.exitedAt) return "In progress"
  const milliseconds =
    new Date(session.exitedAt).getTime() -
    new Date(session.accessedAt).getTime()
  const minutes = Math.max(0, Math.round(milliseconds / 60000))
  return `${minutes} min`
}

function SessionSummary({
  sessions,
  onViewAll,
}: {
  sessions: SessionRecord[]
  onViewAll: () => void
}) {
  const latest = [...sessions]
    .sort(
      (a, b) =>
        new Date(b.accessedAt).getTime() - new Date(a.accessedAt).getTime(),
    )
    .slice(0, 10)

  return (
    <section className="admin-section session-summary">
      <div className="admin-section-heading">
        <div>
          <span>RECORDING PURPOSES</span>
          <h2>Resident sessions</h2>
        </div>
        <div className="export-actions">
          <DateRangeExportButton
            items={latest}
            getDate={(session) => session.accessedAt}
            onExport={(selected) =>
              exportSessions(selected, "recent-resident-sessions")
            }
            label="Export recent"
          />
          <button onClick={onViewAll}>View all sessions</button>
        </div>
      </div>
      <p className="table-directory-help">
        The ten most recent resident access records, including login and exit
        times.
      </p>
      <div className="session-list">
        {latest.map((session) => (
          <article key={session.id}>
            <div>
              <b>{session.name}</b>
              <span>{session.contact}</span>
            </div>
            <p>{session.residency}</p>
            <strong>
              {formatSessionTime(session.accessedAt)} –{" "}
              {formatSessionTime(session.exitedAt)}
            </strong>
          </article>
        ))}
        {latest.length === 0 && (
          <p className="admin-empty">No resident sessions recorded yet.</p>
        )}
      </div>
    </section>
  )
}

function SessionViewer({
  sessions,
  onBack,
}: {
  sessions: SessionRecord[]
  onBack: () => void
}) {
  const [query, setQuery] = useState("")
  const [date, setDate] = useState("")
  const [fromTime, setFromTime] = useState("")
  const [toTime, setToTime] = useState("")
  const filtered = useMemo(() => {
    return [...sessions]
      .filter((session) => {
        const accessed = new Date(session.accessedAt)
        const searchable =
          `${session.name} ${session.contact} ${session.residency}`.toLowerCase()
        if (!searchable.includes(query.toLowerCase().trim())) return false
        if (date && accessed.toLocaleDateString("en-CA") !== date) return false
        const time = accessed.toTimeString().slice(0, 5)
        if (fromTime && time < fromTime) return false
        if (toTime && time > toTime) return false
        return true
      })
      .sort(
        (a, b) =>
          new Date(b.accessedAt).getTime() - new Date(a.accessedAt).getTime(),
      )
  }, [sessions, query, date, fromTime, toTime])

  return (
    <section
      className="admin-section session-viewer"
      id="all-resident-sessions"
      aria-labelledby="resident-access-records-title"
    >
      <div className="admin-section-heading">
        <div>
          <span>SESSION TRACKING</span>
          <h2 id="resident-access-records-title">Resident access records</h2>
        </div>
        <button onClick={onBack}>Back to Home</button>
      </div>
      <p className="table-directory-help">
        Filter resident visit records and review when residents entered and
        exited the system.
      </p>
      <div className="session-filters">
        <label>
          Name or login information
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, contact, or residency"
          />
        </label>
        <label>
          Access date
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <label>
          From time
          <input
            type="time"
            value={fromTime}
            onChange={(event) => setFromTime(event.target.value)}
          />
        </label>
        <label>
          To time
          <input
            type="time"
            value={toTime}
            onChange={(event) => setToTime(event.target.value)}
          />
        </label>
        <button
          onClick={() => {
            setQuery("")
            setDate("")
            setFromTime("")
            setToTime("")
          }}
        >
          Clear filters
        </button>
      </div>
      <div className="table-print-row">
        <p>{filtered.length} matching sessions</p>
        <DateRangeExportButton
          items={filtered}
          getDate={(session) => session.accessedAt}
          onExport={(selected) =>
            exportSessions(selected, "resident-access-records")
          }
        />
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table session-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Contact</th>
              <th>Residency</th>
              <th>Date</th>
              <th>Access</th>
              <th>Exit</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((session) => (
              <tr key={session.id}>
                <td>{session.name}</td>
                <td>{session.contact}</td>
                <td>{session.residency}</td>
                <td>{new Date(session.accessedAt).toLocaleDateString()}</td>
                <td>{formatSessionTime(session.accessedAt)}</td>
                <td>{formatSessionTime(session.exitedAt)}</td>
                <td>{getSessionDuration(session)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <p className="admin-empty">No sessions match these filters.</p>
        )}
      </div>
    </section>
  )
}

function StaffActivityLog({
  events,
  isAdministrator,
  error,
  view,
  onViewAll,
  onBack,
}: {
  events: StaffAuditEvent[]
  isAdministrator: boolean
  error: string
  view: "preview" | "all"
  onViewAll?: () => void
  onBack?: () => void
}) {
  const [query, setQuery] = useState("")
  const orderedEvents = [...events].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )
  const filteredEvents = orderedEvents.filter((event) => {
    const searchable = [
      event.actorDisplayName,
      event.actorUsername,
      event.action,
      event.entityType,
      event.entityId ?? "",
    ]
      .join(" ")
      .toLowerCase()
    return searchable.includes(query.toLowerCase().trim())
  })

  function summarizeDetails(details: Record<string, unknown>) {
    return Object.entries(details)
      .map(([key, value]) => {
        const content = Array.isArray(value)
          ? value.join(", ")
          : typeof value === "object" && value !== null
            ? JSON.stringify(value)
            : String(value)
        return `${key.replace(/_/g, " ")}: ${content}`
      })
      .join(" · ")
  }

  return (
    <section className="admin-section staff-activity-section">
      <div className="admin-section-heading">
        <div>
          <span>STAFF AUDIT</span>
          <h2>Activity log</h2>
          <p>
            {isAdministrator
              ? view === "all"
                ? "Review recorded staff actions across the portal."
                : "Recent staff actions."
              : view === "all"
                ? "Review activity recorded for your staff account."
                : "Your recent activity."}
          </p>
        </div>
        {view === "all" ? (
          <div className="export-actions">
            <DateRangeExportButton
              items={filteredEvents}
              getDate={(event) => event.createdAt}
              onExport={(selected) => {
                downloadCsv(
                  "staff-activity-log",
                  [
                    "Date & time",
                    ...(isAdministrator ? ["Staff member"] : []),
                    "Action",
                    "Record",
                    "Details",
                  ],
                  selected.map((event) => [
                    new Date(event.createdAt).toLocaleString(),
                    ...(isAdministrator
                      ? [`${event.actorDisplayName} (@${event.actorUsername})`]
                      : []),
                    event.action.replace(/[._]/g, " "),
                    `${event.entityType.replace(/_/g, " ")}${
                      event.entityId ? ` · ${event.entityId}` : ""
                    }`,
                    summarizeDetails(event.details) || "—",
                  ]),
                )
                recordStaffActivityWithoutBlocking({
                  action: "records.export",
                  entityType: "staff",
                  details: { count: selected.length },
                })
              }}
            />
            <button onClick={onBack}>Back to staff accounts</button>
          </div>
        ) : (
          <button onClick={onViewAll}>View all logs</button>
        )}
      </div>
      {error && (
        <p className="admin-action-error" role="alert">
          {error}
        </p>
      )}
      <div>
        {view === "all" ? (
          <>
            <label className="admin-search">
              <span>Search activity</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search action, staff member, or record"
              />
            </label>
            <div className="admin-table-wrap">
              <table className="admin-table staff-audit-table">
                <thead>
                  <tr>
                    <th>Date & time</th>
                    {isAdministrator && <th>Staff member</th>}
                    <th>Action</th>
                    <th>Record</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEvents.map((event) => (
                    <tr key={event.id}>
                      <td>{new Date(event.createdAt).toLocaleString()}</td>
                      {isAdministrator && (
                        <td>
                          {event.actorDisplayName}
                          <small>@{event.actorUsername}</small>
                        </td>
                      )}
                      <td>{event.action.replace(/[._]/g, " ")}</td>
                      <td>
                        {event.entityType.replace(/_/g, " ")}
                        {event.entityId ? ` · ${event.entityId}` : ""}
                      </td>
                      <td>{summarizeDetails(event.details) || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredEvents.length === 0 && (
                <p className="admin-empty">No activity matches this search.</p>
              )}
            </div>
          </>
        ) : (
          <div className="staff-activity-preview">
            {orderedEvents.slice(0, 3).map((event) => (
              <article key={event.id}>
                <div>
                  <strong>{event.action.replace(/[._]/g, " ")}</strong>
                  {isAdministrator && (
                    <span>
                      {event.actorDisplayName} (@{event.actorUsername})
                    </span>
                  )}
                </div>
                <time dateTime={event.createdAt}>
                  {new Date(event.createdAt).toLocaleString()}
                </time>
              </article>
            ))}
            {orderedEvents.length === 0 && (
              <p className="admin-empty">No activity has been recorded yet.</p>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function AdminHome({
  requests,
  setRequests,
  onPreview,
  sessions,
  onViewAllSessions,
  responseItems,
  onPreviewRequest,
  canManageRequests,
  canViewRecords,
  canManageSessions,
}: {
  requests: RequestItem[]
  setRequests: (requests: RequestItem[]) => void
  onPreview: (item: ResponseItem) => void
  sessions: SessionRecord[]
  onViewAllSessions: () => void
  responseItems: ResidentResponse[]
  onPreviewRequest: (request: RequestItem) => void
  canManageRequests: boolean
  canViewRecords: boolean
  canManageSessions: boolean
}) {
  const activeRequests = requests.filter(
    (request) => getRequestGroup(request.status) === "active",
  )
  const readyRequests = requests.filter(
    (request) => getRequestGroup(request.status) === "ready",
  )

  return (
    <main className="admin-content">
      <PageIntro
        eyebrow="STAFF OVERVIEW"
        title="Good morning"
        description="Review the resident activity available to your account."
      />
      <section className="admin-metrics">
        {canManageRequests && (
          <>
            <article>
              <span>NEW REQUESTS</span>
              <strong>{activeRequests.length}</strong>
              <p>Open requests across all services</p>
            </article>
            <article>
              <span>READY TO GO</span>
              <strong>{readyRequests.length}</strong>
              <p>Waiting for resident pickup</p>
            </article>
          </>
        )}
        {canViewRecords && (
          <article>
            <span>FORM RESPONSES</span>
            <strong>{responseItems.length}</strong>
            <p>Resident submissions</p>
          </article>
        )}
      </section>
      {canManageRequests && (
        <section className="admin-section">
          <div className="admin-section-heading">
            <div>
              <span>LIVE QUEUE</span>
              <h2>Document requests</h2>
            </div>
            <b>{activeRequests.length} active</b>
          </div>
          <div className="receipt-grid">
            {activeRequests.map((request) => (
              <RequestReceipt
                key={request.id}
                request={request}
                onStatus={(status) =>
                  setRequests(
                    requests.map((item) =>
                      item.id === request.id ? { ...item, status } : item,
                    ),
                  )
                }
                onPreview={onPreviewRequest}
              />
            ))}
            {activeRequests.length === 0 && (
              <p className="admin-empty">No active document requests.</p>
            )}
          </div>
        </section>
      )}
      {canViewRecords && (
        <section className="admin-section">
          <div className="admin-section-heading">
            <div>
              <span>RECENT SUBMISSIONS</span>
              <h2>Forms & registrations</h2>
            </div>
            <DateRangeExportButton
              items={responseItems}
              getDate={(response) => response.submitted}
              onExport={(selected) =>
                exportResponses(selected, "form-responses")
              }
            />
          </div>
          <ResponseTable
            items={responseItems}
            onPreview={onPreview}
            includeForm
          />
        </section>
      )}
      {canManageSessions && (
        <SessionSummary sessions={sessions} onViewAll={onViewAllSessions} />
      )}
    </main>
  )
}

function AdminDocuments({
  onPreviewResponse,
  onPreviewTemplate,
  tables,
  setTables,
  requests,
  setRequests,
  onTableStatusChange,
  onTableRenew,
  onTableDelete,
  onPreviewRequest,
  canManageRequests,
  canManageForms,
  canViewRecords,
  canManageRecords,
}: {
  onPreviewResponse: (item: ResponseItem) => void
  onPreviewTemplate: (template: typeof templates[number]) => void
  tables: FormTableInstance[]
  setTables: (tables: FormTableInstance[]) => void
  requests: RequestItem[]
  setRequests: (requests: RequestItem[]) => void
  onTableStatusChange: (
    id: string,
    status: FormTableInstance["status"],
  ) => Promise<boolean>
  onTableRenew: (
    source: FormTableInstance,
    name: string,
    description: string,
  ) => Promise<FormTableInstance | null>
  onTableDelete: (id: string) => Promise<boolean>
  onPreviewRequest: (request: RequestItem) => void
  canManageRequests: boolean
  canManageForms: boolean
  canViewRecords: boolean
  canManageRecords: boolean
}) {
  const [section, setSection] = useState<"templates" | "responses">(
    canManageRequests || canManageForms ? "templates" : "responses",
  )
  const [showAllRequests, setShowAllRequests] = useState(false)
  const [selectedRequestGroup, setSelectedRequestGroup] =
    useState<RequestGroupKey>("active")
  const [query, setQuery] = useState("")
  const [directoryQuery, setDirectoryQuery] = useState("")
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null)
  const [editingTrash, setEditingTrash] = useState<FormTableInstance | null>(
    null,
  )
  const selectedTable = tables.find((table) => table.id === selectedTableId)
  const currentTables = tables.filter((table) => table.status !== "trash")
  const trashTables = tables.filter((table) => table.status === "trash")
  const visibleTables = currentTables.filter((table) =>
    `${table.name} ${table.description}`
      .toLowerCase()
      .includes(directoryQuery.toLowerCase().trim()),
  )
  const filteredResponses = useMemo(() => {
    const value = query.toLowerCase().trim()
    const items = selectedTable?.responses ?? []
    if (!value) return items
    return items.filter((item) =>
      [item.id, item.form, item.resident, item.submitted].some((field) =>
        field.toLowerCase().includes(value),
      ),
    )
  }, [query, selectedTable])

  useEffect(() => {
    if (
      section === "templates" &&
      !canManageRequests &&
      !canManageForms &&
      canViewRecords
    ) {
      setSection("responses")
    } else if (
      section === "responses" &&
      !canViewRecords &&
      (canManageRequests || canManageForms)
    ) {
      setSection("templates")
    }
  }, [section, canManageRequests, canManageForms, canViewRecords])

  async function updateTable(id: string, patch: Partial<FormTableInstance>) {
    if (patch.status && !(await onTableStatusChange(id, patch.status))) return
    setTables(
      tables.map((table) => (table.id === id ? { ...table, ...patch } : table)),
    )
  }

  async function renewTable(
    source: FormTableInstance,
    name = source.name,
    description = source.description,
  ) {
    const newTable = await onTableRenew(source, name, description)
    if (!newTable) return
    setTables([
      ...tables.map((table) =>
        table.id === source.id ? { ...table, renewed: true } : table,
      ),
      newTable,
    ])
    setEditingTrash(null)
    setSelectedTableId(newTable.id)
  }

  function updateRequestStatus(request: RequestItem, status: RequestStatus) {
    setRequests(
      requests.map((item) =>
        item.id === request.id ? { ...item, status } : item,
      ),
    )
  }

  const selectedGroupRequests = requests.filter(
    (request) => getRequestGroup(request.status) === selectedRequestGroup,
  )

  if (showAllRequests && canManageRequests) {
    return (
      <main className="request-directory-page">
        <header className="request-directory-heading">
          <div>
            <span>DOCUMENT REQUESTS</span>
            <h1>All requests</h1>
            <p>Review and update every resident document request.</p>
          </div>
          <div className="export-actions">
            <DateRangeExportButton
              items={requests}
              getDate={(request) => request.submitted}
              onExport={(selected) => exportRequests(selected)}
            />
            <button onClick={() => setShowAllRequests(false)}>
              Back to documents
            </button>
          </div>
        </header>
        <div className="request-directory-filter">
          <label htmlFor="request-group-filter">
            <span>Show requests</span>
            <select
              id="request-group-filter"
              value={selectedRequestGroup}
              onChange={(event) =>
                setSelectedRequestGroup(event.target.value as RequestGroupKey)
              }
            >
              {requestGroups.map((group) => (
                <option key={group.key} value={group.key}>
                  {group.title} (
                  {
                    requests.filter(
                      (request) =>
                        getRequestGroup(request.status) === group.key,
                    ).length
                  }
                  )
                </option>
              ))}
            </select>
          </label>
          <span className="request-directory-count">
            {selectedGroupRequests.length}{" "}
            {selectedGroupRequests.length === 1 ? "request" : "requests"}
          </span>
        </div>
        <RequestCategories
          requests={requests}
          onStatus={updateRequestStatus}
          onPreview={onPreviewRequest}
          selectedGroup={selectedRequestGroup}
          singleColumn
        />
      </main>
    )
  }

  return (
    <main className="admin-content">
      <PageIntro
        eyebrow="ADMIN LIBRARY"
        title="Documents"
        description="Print official templates or review submitted forms and registry lists."
      />
      {(canManageRequests || canManageForms || canViewRecords) && (
        <div className="admin-segmented">
          {(canManageRequests || canManageForms) && (
            <button
              className={section === "templates" ? "active" : ""}
              onClick={() => setSection("templates")}
            >
              Documents
            </button>
          )}
          {canViewRecords && (
            <button
              className={section === "responses" ? "active" : ""}
              onClick={() => setSection("responses")}
            >
              Tables & lists
            </button>
          )}
        </div>
      )}
      {section === "templates" ? (
        <>
          {canManageRequests && (
            <section className="admin-section request-overview">
              <div className="admin-section-heading">
                <div>
                  <span>DOCUMENT REQUESTS</span>
                  <h2>Requests by status</h2>
                </div>
                <div className="export-actions">
                  <DateRangeExportButton
                    items={requests}
                    getDate={(request) => request.submitted}
                    onExport={(selected) => exportRequests(selected)}
                  />
                  <button onClick={() => setShowAllRequests(true)}>
                    View all requests
                  </button>
                </div>
              </div>
              <RequestCategories
                requests={requests}
                onStatus={updateRequestStatus}
                onPreview={onPreviewRequest}
                previewLimit={1}
              />
            </section>
          )}
          {canManageForms && (
            <section className="admin-section">
              <div className="admin-section-heading">
                <div>
                  <span>OFFICIAL TEMPLATES</span>
                  <h2>Print documents</h2>
                </div>
                <b>{templates.length} templates</b>
              </div>
              <div className="admin-template-grid">
                {templates.map((template) => (
                  <button
                    key={template[0]}
                    onClick={() => onPreviewTemplate(template)}
                  >
                    <img src={`${assets}/${template[1]}`} alt="" />
                    <span>{template[0]}</span>
                    <b>Preview & print</b>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          <section className="admin-section">
            {selectedTable ? (
              <>
                <button
                  className="table-back-button"
                  onClick={() => {
                    setSelectedTableId(null)
                    setQuery("")
                  }}
                >
                  ← All form tables
                </button>
                <div className="table-detail-header">
                  <div>
                    <span>FORM TABLE · VERSION {selectedTable.version}</span>
                    <h2>{selectedTable.name}</h2>
                    <p>{selectedTable.description}</p>
                  </div>
                  {selectedTable.permanent ? (
                    <b className="permanent-table-label">
                      Permanent · Always enabled
                    </b>
                  ) : !canManageRecords ? (
                    <b className="permanent-table-label">Read-only access</b>
                  ) : (
                    <div className="table-detail-actions">
                      <button
                        onClick={() =>
                          updateTable(selectedTable.id, {
                            status:
                              selectedTable.status === "disabled"
                                ? "active"
                                : "disabled",
                          })
                        }
                      >
                        {selectedTable.status === "disabled"
                          ? "Enable form"
                          : "Disable form"}
                      </button>
                      <button
                        className="destructive-action"
                        onClick={() => {
                          updateTable(selectedTable.id, { status: "trash" })
                          setSelectedTableId(null)
                        }}
                      >
                        Move to trash
                      </button>
                    </div>
                  )}
                </div>
                <div className="table-instance-meta">
                  <span
                    className={`table-status table-status--${selectedTable.status}`}
                  >
                    {selectedTable.status}
                  </span>
                  <span>Created {selectedTable.createdAt}</span>
                  <span>{selectedTable.responses.length} responses</span>
                </div>
                <label className="admin-search">
                  <span>Search this table</span>
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search by resident, date, or reference"
                  />
                </label>
                <div className="table-print-row">
                  <p>
                    {selectedTable.permanent
                      ? "This permanent support form is always enabled and accepts new requests."
                      : selectedTable.status === "disabled"
                        ? "This form is disabled and is not accepting new responses."
                        : "This table is active and will receive new form responses."}
                  </p>
                  <div className="export-actions">
                    <DateRangeExportButton
                      items={filteredResponses}
                      getDate={(response) => response.submitted}
                      onExport={(selected) =>
                        exportResponses(
                          selected,
                          `${selectedTable.name}-responses`,
                          selectedTable.columns,
                        )
                      }
                    />
                    <button
                      onClick={() => {
                        recordStaffActivityWithoutBlocking({
                          action: "records.export",
                          entityType: "form_submissions",
                          entityId: selectedTable.id,
                          details: { count: filteredResponses.length },
                        })
                        window.print()
                      }}
                    >
                      Print table
                    </button>
                  </div>
                </div>
                <ResponseTable
                  items={filteredResponses}
                  onPreview={onPreviewResponse}
                  columns={selectedTable.columns}
                />
              </>
            ) : (
              <>
                <div className="admin-section-heading admin-response-heading">
                  <div>
                    <span>FORM TABLE DIRECTORY</span>
                    <h2>Forms & registry tables</h2>
                  </div>
                  <div className="export-actions">
                    <b>{currentTables.length} tables</b>
                    <DateRangeExportButton
                      items={visibleTables}
                      getDate={(table) => table.createdAt}
                      onExport={(selected) => {
                        downloadCsv(
                          "form-table-directory",
                          [
                            "Form / Registry",
                            "Description",
                            "Status",
                            "Version",
                            "Created",
                            "Responses",
                          ],
                          visibleTables.map((table) => [
                            table.name,
                            table.description,
                            table.status,
                            table.version,
                            table.createdAt,
                            table.responses.length,
                          ]),
                        )
                        recordStaffActivityWithoutBlocking({
                          action: "records.export",
                          entityType: "form_submissions",
                          details: { count: selected.length },
                        })
                      }}
                    />
                  </div>
                </div>
                <p className="table-directory-help">
                  Select a form to open its response list, search entries, and
                  manage whether it accepts new submissions.
                </p>
                <label className="admin-search">
                  <span>Search form tables</span>
                  <input
                    value={directoryQuery}
                    onChange={(event) => setDirectoryQuery(event.target.value)}
                    placeholder="Search by form name or details"
                  />
                </label>
                <div className="form-table-catalog">
                  {visibleTables.map((table) => (
                    <article className="form-table-card" key={table.id}>
                      <button
                        className="form-table-open"
                        onClick={() => {
                          setSelectedTableId(table.id)
                          setQuery("")
                        }}
                      >
                        <div>
                          <span
                            className={`table-status table-status--${table.status}`}
                          >
                            {table.permanent ? "always enabled" : table.status}
                          </span>
                          <b>VERSION {table.version}</b>
                        </div>
                        <h3>{table.name}</h3>
                        <p>{table.description}</p>
                        <footer>
                          <span>{table.responses.length} responses</span>
                          <span>Created {table.createdAt}</span>
                        </footer>
                      </button>
                      {table.permanent ? (
                        <div className="permanent-table-card-note">
                          Permanent support table · Lifecycle controls locked
                        </div>
                      ) : canManageRecords ? (
                        <div className="form-table-quick-actions">
                          <button
                            onClick={() =>
                              updateTable(table.id, {
                                status:
                                  table.status === "disabled"
                                    ? "active"
                                    : "disabled",
                              })
                            }
                          >
                            {table.status === "disabled" ? "Enable" : "Disable"}
                          </button>
                          <button
                            className="destructive-action"
                            onClick={() =>
                              updateTable(table.id, { status: "trash" })
                            }
                          >
                            Trash
                          </button>
                        </div>
                      ) : (
                        <div className="permanent-table-card-note">
                          Read-only access
                        </div>
                      )}
                    </article>
                  ))}
                </div>
                {visibleTables.length === 0 && (
                  <p className="admin-empty">No matching form tables found.</p>
                )}
              </>
            )}
          </section>

          <section className="admin-section trash-section">
            <div className="admin-section-heading">
              <div>
                <span>FORM TABLE ARCHIVE</span>
                <h2>Trash</h2>
              </div>
              <b>{trashTables.length} items</b>
            </div>
            <p className="table-directory-help">
              Trashed tables are frozen and no longer receive new responses.
              Restoring or editing creates a new active table instance.
            </p>
            {trashTables.length === 0 ? (
              <div className="trash-empty">
                <span>Trash is empty</span>
                <p>Tables moved here will remain available until deleted.</p>
              </div>
            ) : (
              <div className="trash-list">
                {trashTables.map((table) => (
                  <article key={table.id}>
                    <div>
                      <span>TRASHED · VERSION {table.version}</span>
                      <h3>{table.name}</h3>
                      <p>
                        {table.responses.length} historical responses ·{" "}
                        {table.createdAt}
                      </p>
                    </div>
                    {table.renewed ? (
                      <b className="renewed-label">Renewed as a new table</b>
                    ) : canManageRecords ? (
                      <div>
                        <button onClick={() => renewTable(table)}>
                          Restore
                        </button>
                        <button onClick={() => setEditingTrash(table)}>
                          Edit into new form
                        </button>
                      </div>
                    ) : (
                      <b className="renewed-label">Read-only access</b>
                    )}
                    {canManageRecords && (
                      <button
                        className="delete-forever"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Permanently delete “${table.name}” and its response table?`,
                            )
                          ) {
                            void onTableDelete(table.id).then((deleted) => {
                              if (deleted) {
                                setTables(
                                  tables.filter((item) => item.id !== table.id),
                                )
                              }
                            })
                          }
                        }}
                      >
                        Delete completely
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          {editingTrash && canManageRecords && (
            <div className="table-editor-backdrop">
              <form
                className="table-renew-editor"
                onSubmit={(event) => {
                  event.preventDefault()
                  const data = new FormData(event.currentTarget)
                  renewTable(
                    editingTrash,
                    String(data.get("name")),
                    String(data.get("description")),
                  )
                }}
              >
                <span>CREATE FROM TRASHED FORM</span>
                <h2>Edit into a new form</h2>
                <p>
                  A new active table will be created. The original remains in
                  Trash as a frozen historical table.
                </p>
                <label>
                  Form name
                  <input
                    name="name"
                    defaultValue={editingTrash.name}
                    required
                  />
                </label>
                <label>
                  Form details
                  <textarea
                    name="description"
                    defaultValue={editingTrash.description}
                    required
                  />
                </label>
                <div>
                  <button type="button" onClick={() => setEditingTrash(null)}>
                    Cancel
                  </button>
                  <button>Create new form table</button>
                </div>
              </form>
            </div>
          )}
        </>
      )}
    </main>
  )
}

function AnnouncementCreator({
  announcements,
  onCreate,
  onUpdate,
  onDelete,
  onStatusChange,
  forms,
}: {
  announcements: CreatedAnnouncement[]
  onCreate: (announcement: CreatedAnnouncement) => Promise<void>
  onUpdate: (
    announcement: CreatedAnnouncement,
  ) => Promise<{ announcement: CreatedAnnouncement; warning?: string }>
  onDelete: (id: string) => Promise<string | undefined>
  onStatusChange: (id: string, status: ManagedContentStatus) => Promise<void>
  forms: CustomForm[]
}) {
  const [published, setPublished] = useState("")
  const [category, setCategory] = useState("")
  const [image, setImage] = useState("")
  const [imageFile, setImageFile] = useState<File | undefined>()
  const [removeImage, setRemoveImage] = useState(false)
  const [editingAnnouncement, setEditingAnnouncement] =
    useState<CreatedAnnouncement | null>(null)
  const [listView, setListView] = useState<"current" | "trash">("current")
  const [confirmation, setConfirmation] = useState<{
    id: string
    action: "trash" | "delete"
  } | null>(null)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const editorRef = useRef<HTMLFormElement | null>(null)

  useEffect(() => {
    if (!editingAnnouncement) return

    const frame = window.requestAnimationFrame(() => {
      editorRef.current?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
        block: "start",
      })
      editorRef.current
        ?.querySelector<HTMLInputElement>('input[name="title"]')
        ?.focus({ preventScroll: true })
    })

    return () => window.cancelAnimationFrame(frame)
  }, [editingAnnouncement])

  function startEditing(announcement: CreatedAnnouncement) {
    if (announcement.status === "trash") return
    const categories = ["Community", "Maintenance", "Event", "Health", "Safety"]
    setEditingAnnouncement(announcement)
    setCategory(
      categories.includes(announcement.tag) ? announcement.tag : "Custom",
    )
    setImage(announcement.image ?? "")
    setImageFile(undefined)
    setRemoveImage(false)
    setPublished("")
    setError("")
    setConfirmation(null)
  }

  function stopEditing() {
    setEditingAnnouncement(null)
    setCategory("")
    setImage("")
    setImageFile(undefined)
    setRemoveImage(false)
    setError("")
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const externalUrl = String(data.get("externalUrl") || "").trim()
    const formTarget = String(data.get("formTarget") || "")
    const residentForm = announcementResidentForms.find(
      (item) => `resident:${item.kind}` === formTarget,
    )
    const customFormId = formTarget.startsWith("custom:")
      ? formTarget.slice("custom:".length)
      : undefined
    const customForm = forms.find(
      (item) => String(item.id) === customFormId && item.status === "active",
    )
    setSaving(true)
    setError("")
    try {
      if (formTarget && !residentForm && !customForm) {
        throw new Error("Choose an active form from the list.")
      }
      if (externalUrl) {
        const parsedUrl = new URL(externalUrl)
        if (!["http:", "https:"].includes(parsedUrl.protocol)) {
          throw new Error("The announcement link must use HTTP or HTTPS.")
        }
      }
      const announcement: CreatedAnnouncement = {
        id: editingAnnouncement?.id,
        date:
          editingAnnouncement?.date ??
          new Date().toLocaleDateString("en-US", {
            month: "short",
            day: "2-digit",
            year: "numeric",
          }),
        tag:
          category === "Custom"
            ? String(data.get("customTag"))
            : String(data.get("tag")),
        title: String(data.get("title")),
        body: String(data.get("body")),
        linkedFormId: customForm ? String(customForm.id) : undefined,
        linkedFormKind: residentForm?.kind,
        externalUrl: externalUrl || undefined,
        image: image || undefined,
        imageFile,
        removeImage,
      }

      if (editingAnnouncement) {
        const result = await onUpdate(announcement)
        setPublished(
          result.warning ?? "Announcement updated on the resident home page.",
        )
      } else {
        await onCreate(announcement)
        setPublished("Announcement published to the resident home page.")
      }
      stopEditing()
      setCategory("")
      setImage("")
      setImageFile(undefined)
      setRemoveImage(false)
      form.reset()
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : editingAnnouncement
            ? "Could not update announcement."
            : "Could not publish announcement.",
      )
    } finally {
      setSaving(false)
    }
  }

  async function changeAnnouncementStatus(
    announcement: CreatedAnnouncement,
    status: ManagedContentStatus,
  ) {
    if (!announcement.id) return
    setSaving(true)
    setError("")
    setPublished("")
    try {
      await onStatusChange(announcement.id, status)
      if (status === "trash" && editingAnnouncement?.id === announcement.id) {
        stopEditing()
      }
      setConfirmation(null)
      setPublished(
        status === "trash"
          ? "Announcement moved to Trash."
          : `Announcement ${status === "active" ? "enabled" : "disabled"}.`,
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not update announcement.",
      )
    } finally {
      setSaving(false)
    }
  }

  async function deleteAnnouncementPermanently(
    announcement: CreatedAnnouncement,
  ) {
    if (!announcement.id || announcement.status !== "trash") {
      setError("Move the announcement to Trash before deleting it.")
      return
    }
    setSaving(true)
    setError("")
    setPublished("")
    try {
      const warning = await onDelete(announcement.id)
      setConfirmation(null)
      setPublished(warning ?? "Announcement permanently deleted.")
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not delete announcement.",
      )
    } finally {
      setSaving(false)
    }
  }

  const currentAnnouncements = announcements.filter(
    (announcement) => announcement.status !== "trash",
  )
  const trashedAnnouncements = announcements.filter(
    (announcement) => announcement.status === "trash",
  )

  return (
    <div className="announcement-management">
      <section className="announcement-management-list">
        <div className="creation-form-heading">
          <span>RESIDENT HOME PAGE</span>
          <h2>Manage announcements</h2>
          <p>
            Disabled announcements stay visible to residents, but their links
            and form actions are unavailable. Trash is hidden from residents.
          </p>
        </div>
        <div className="admin-creation-tabs form-management-tabs">
          <button
            type="button"
            className={listView === "current" ? "active" : ""}
            onClick={() => setListView("current")}
          >
            Announcements
          </button>
          <button
            type="button"
            className={listView === "trash" ? "active" : ""}
            onClick={() => setListView("trash")}
          >
            Trash ({trashedAnnouncements.length})
          </button>
        </div>
        {listView === "current" ? (
          currentAnnouncements.length ? (
            <div className="announcement-management-items">
              {currentAnnouncements.map((announcement) => {
                const status = announcement.status ?? "active"
                const confirmTrash =
                  confirmation?.action === "trash" &&
                  confirmation.id === announcement.id
                return (
                  <article
                    className="announcement-management-item"
                    key={announcement.id ?? announcement.title}
                  >
                    <div className="managed-content-summary">
                      <span
                        className={`managed-status managed-status--${status}`}
                      >
                        {status === "active" ? "Enabled" : "Disabled"}
                      </span>
                      <span>{announcement.tag}</span>
                      <h3>{announcement.title}</h3>
                      <p>{announcement.date}</p>
                    </div>
                    <div className="announcement-management-actions">
                      {confirmTrash ? (
                        <>
                          <span>Move this announcement to Trash?</span>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void changeAnnouncementStatus(
                                announcement,
                                "trash",
                              )
                            }
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => setConfirmation(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => startEditing(announcement)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void changeAnnouncementStatus(
                                announcement,
                                status === "active" ? "disabled" : "active",
                              )
                            }
                          >
                            {status === "active" ? "Disable" : "Enable"}
                          </button>
                          <button
                            className="managed-content-danger"
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              setConfirmation({
                                id: announcement.id ?? "",
                                action: "trash",
                              })
                            }
                          >
                            Move to Trash
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <p className="managed-content-empty">
              No announcements have been published.
            </p>
          )
        ) : trashedAnnouncements.length ? (
          <div className="announcement-management-items">
            {trashedAnnouncements.map((announcement) => {
              const confirmDelete =
                confirmation?.action === "delete" &&
                confirmation.id === announcement.id
              return (
                <article
                  className="announcement-management-item"
                  key={announcement.id ?? announcement.title}
                >
                  <div className="managed-content-summary">
                    <span className="managed-status managed-status--trash">
                      In Trash
                    </span>
                    <span>{announcement.tag}</span>
                    <h3>{announcement.title}</h3>
                    <p>{announcement.date}</p>
                  </div>
                  <div className="announcement-management-actions">
                    {confirmDelete ? (
                      <>
                        <span>Permanently delete this announcement?</span>
                        <button
                          className="managed-content-danger"
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void deleteAnnouncementPermanently(announcement)
                          }
                        >
                          Delete permanently
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => setConfirmation(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        className="managed-content-danger"
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          setConfirmation({
                            id: announcement.id ?? "",
                            action: "delete",
                          })
                        }
                      >
                        Delete permanently
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <p className="managed-content-empty">Trash is empty.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {published && <p className="creation-success">{published}</p>}
      </section>
      <form
        className="creation-form"
        key={editingAnnouncement?.id ?? "new"}
        ref={editorRef}
        onSubmit={submit}
      >
        <div className="creation-form-heading">
          <span>RESIDENT HOME PAGE</span>
          <h2>
            {editingAnnouncement ? "Edit announcement" : "Create announcement"}
          </h2>
          <p>
            {editingAnnouncement
              ? "Update the notice residents see in their announcement feed."
              : "Publish a notice that residents will see in their announcement feed."}
          </p>
        </div>
        <label>
          Announcement title
          <input
            name="title"
            defaultValue={editingAnnouncement?.title ?? ""}
            placeholder="Enter a clear title"
            required
          />
        </label>
        <label>
          Category
          <select
            name="tag"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            required
          >
            <option value="" disabled>
              Select a category
            </option>
            <option>Community</option>
            <option>Maintenance</option>
            <option>Event</option>
            <option>Health</option>
            <option>Safety</option>
            <option>Custom</option>
          </select>
        </label>
        {category === "Custom" && (
          <label>
            Custom category
            <input
              name="customTag"
              defaultValue={
                editingAnnouncement &&
                ![
                  "Community",
                  "Maintenance",
                  "Event",
                  "Health",
                  "Safety",
                ].includes(editingAnnouncement.tag)
                  ? editingAnnouncement.tag
                  : ""
              }
              placeholder="Enter a category name"
              required
            />
          </label>
        )}
        <label>
          Announcement image
          <input
            name="image"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (!file) return
              setImageFile(file)
              setRemoveImage(false)
              const reader = new FileReader()
              reader.onload = () => setImage(String(reader.result))
              reader.readAsDataURL(file)
            }}
          />
          <small>Optional · JPG, PNG, or WebP · up to 5 MB</small>
        </label>
        {image && (
          <div className="announcement-upload-preview">
            <img src={image} alt="Announcement preview" />
            <button
              type="button"
              onClick={() => {
                setImage("")
                setImageFile(undefined)
                setRemoveImage(Boolean(editingAnnouncement?.image))
              }}
            >
              Remove image
            </button>
          </div>
        )}
        <label>
          Message
          <textarea
            name="body"
            defaultValue={editingAnnouncement?.body ?? ""}
            placeholder="Write the announcement details"
            required
          />
        </label>
        <label>
          Resident form <span>(optional)</span>
          <select
            name="formTarget"
            defaultValue={
              editingAnnouncement?.linkedFormKind
                ? `resident:${editingAnnouncement.linkedFormKind}`
                : editingAnnouncement?.linkedFormId
                  ? `custom:${editingAnnouncement.linkedFormId}`
                  : ""
            }
          >
            <option value="">No form button</option>
            <optgroup label="Forms & registration">
              {announcementResidentForms.map((form) => (
                <option key={form.kind} value={`resident:${form.kind}`}>
                  {form.title}
                </option>
              ))}
            </optgroup>
            <optgroup label="Custom resident forms">
              {forms
                .filter((form) => form.status === "active")
                .map((form) => (
                  <option key={form.id} value={`custom:${form.id}`}>
                    {form.title}
                  </option>
                ))}
            </optgroup>
          </select>
          {forms.filter((form) => form.status === "active").length === 0 && (
            <small>
              Built-in forms are ready to link. Create a custom form to link one
              of those too.
            </small>
          )}
        </label>
        <label>
          External link <span>(optional)</span>
          <input
            name="externalUrl"
            type="url"
            defaultValue={editingAnnouncement?.externalUrl ?? ""}
            placeholder="https://youtube.com/..."
          />
          <small>Residents will see an “Open link” button.</small>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="announcement-form-actions">
          {editingAnnouncement && (
            <button type="button" onClick={stopEditing} disabled={saving}>
              Cancel editing
            </button>
          )}
          <button
            className="admin-solid-action"
            disabled={saving}
            aria-busy={saving}
            aria-label={
              saving
                ? editingAnnouncement
                  ? "Saving announcement"
                  : "Publishing announcement"
                : undefined
            }
          >
            {saving ? (
              <LoadingCoin size="inline" />
            ) : editingAnnouncement ? (
              "Save changes"
            ) : (
              "Publish announcement"
            )}
          </button>
        </div>
        {published && <p className="creation-success">{published}</p>}
      </form>
    </div>
  )
}

function BarangayPageCreator({
  information,
  onSave,
}: {
  information: BarangayInformation
  onSave: (information: BarangayInformation) => Promise<BarangayInformation>
}) {
  const [section, setSection] = useState<"officials" | "about">("officials")
  const [officials, setOfficials] = useState(information.officials)
  const [aboutText, setAboutText] = useState(information.aboutText)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setOfficials(information.officials)
    setAboutText(information.aboutText)
  }, [information])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
    setSaved("")
    setSaving(true)
    try {
      if (section === "officials") {
        for (const official of officials) {
          if (!official.name.trim() || !official.position.trim()) {
            throw new Error("Each official needs a name and position.")
          }
          for (const [label, url, file] of [
            ["Profile photo", official.photoUrl, official.photoFile],
            ["Signature image", official.signatureUrl, official.signatureFile],
          ] as const) {
            if (url && !file) {
              const imageUrl = new URL(url)
              if (!["http:", "https:"].includes(imageUrl.protocol)) {
                throw new Error(`${label} links must use HTTP or HTTPS.`)
              }
            }
          }
        }
      }

      const updated = await onSave({
        aboutText,
        officials,
      })
      setOfficials(updated.officials)
      setAboutText(updated.aboutText)
      setSaved(
        section === "officials"
          ? "Barangay officials saved."
          : "About Barangay saved.",
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not save barangay page content.",
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="barangay-page-editor">
      <div className="admin-creation-tabs barangay-page-editor-tabs">
        <button
          className={section === "officials" ? "active" : ""}
          type="button"
          onClick={() => setSection("officials")}
        >
          Barangay Officials
        </button>
        <button
          className={section === "about" ? "active" : ""}
          type="button"
          onClick={() => setSection("about")}
        >
          About Barangay
        </button>
      </div>
      <form className="creation-form" onSubmit={save}>
        {section === "officials" ? (
          <>
            <div className="creation-form-heading">
              <span>PUBLIC BARANGAY PAGE</span>
              <h2>Barangay Officials</h2>
              <p>
                Add and edit profiles shown to residents. Profile pictures are
                optional. Add an official signature image and assign document
                signatory roles here.
              </p>
            </div>
            <fieldset className="official-document-roles">
              <legend>Document signatories</legend>
              <p>
                Select an official for each role. Leave either selection blank
                to leave that signature line empty.
              </p>
              <label>
                Lupon member / conciliator
                <select
                  value={
                    officials.find((official) => official.isConciliator)?.id ??
                    ""
                  }
                  onChange={(event) =>
                    {
                      const officialId = event.target.value
                      setOfficials((current) =>
                        current.map((official) => ({
                          ...official,
                          isConciliator: official.id === officialId,
                        })),
                      )
                    }
                  }
                >
                  <option value="">Not assigned</option>
                  {officials
                    .filter((official) => official.name.trim())
                    .map((official) => (
                      <option key={official.id} value={official.id}>
                        {official.name} · {official.position}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Barangay chairman / captain
                <select
                  value={
                    officials.find((official) => official.isChairman)?.id ?? ""
                  }
                  onChange={(event) =>
                    {
                      const officialId = event.target.value
                      setOfficials((current) =>
                        current.map((official) => ({
                          ...official,
                          isChairman: official.id === officialId,
                        })),
                      )
                    }
                  }
                >
                  <option value="">Not assigned</option>
                  {officials
                    .filter((official) => official.name.trim())
                    .map((official) => (
                      <option key={official.id} value={official.id}>
                        {official.name} · {official.position}
                      </option>
                    ))}
                </select>
              </label>
            </fieldset>
            <div className="barangay-official-editor-list">
              {officials.map((official, index) => (
                <article className="barangay-official-editor" key={official.id}>
                  <div className="barangay-official-editor-heading">
                    <h3>Official {index + 1}</h3>
                    <button
                      type="button"
                      onClick={() =>
                        setOfficials((current) =>
                          current.filter((item) => item.id !== official.id),
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                  <label>
                    Name
                    <input
                      value={official.name}
                      onChange={(event) =>
                        setOfficials((current) =>
                          current.map((item) =>
                            item.id === official.id
                              ? { ...item, name: event.target.value }
                              : item,
                          ),
                        )
                      }
                      required
                    />
                  </label>
                  <label>
                    Position
                    <input
                      value={official.position}
                      onChange={(event) =>
                        setOfficials((current) =>
                          current.map((item) =>
                            item.id === official.id
                              ? { ...item, position: event.target.value }
                              : item,
                          ),
                        )
                      }
                      required
                    />
                  </label>
                  {official.photoUrl && (
                    <div className="official-photo-editor-preview">
                      <img
                        src={official.photoUrl}
                        alt={`${official.name || "Official"} profile preview`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setOfficials((current) =>
                            current.map((item) =>
                              item.id === official.id
                                ? {
                                    ...item,
                                    photoUrl: undefined,
                                    photoPath: undefined,
                                    photoFile: undefined,
                                  }
                                : item,
                            ),
                          )
                        }
                      >
                        Remove picture
                      </button>
                    </div>
                  )}
                  <label>
                    Profile picture <span>(optional)</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (!file) return
                        const reader = new FileReader()
                        reader.onload = () =>
                          setOfficials((current) =>
                            current.map((item) =>
                              item.id === official.id
                                ? {
                                    ...item,
                                    photoFile: file,
                                    photoUrl: String(reader.result),
                                  }
                                : item,
                            ),
                          )
                        reader.readAsDataURL(file)
                      }}
                    />
                    <small>JPG, PNG, or WebP · up to 5 MB</small>
                  </label>
                  {official.signatureUrl && (
                    <div className="official-signature-editor-preview">
                      <img
                        src={official.signatureUrl}
                        alt={`${official.name || "Official"} signature preview`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setOfficials((current) =>
                            current.map((item) =>
                              item.id === official.id
                                ? {
                                    ...item,
                                    signatureUrl: undefined,
                                    signaturePath: undefined,
                                    signatureFile: undefined,
                                  }
                                : item,
                            ),
                          )
                        }
                      >
                        Remove signature
                      </button>
                    </div>
                  )}
                  <label>
                    Signature image <span>(optional)</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (!file) return
                        const reader = new FileReader()
                        reader.onload = () =>
                          setOfficials((current) =>
                            current.map((item) =>
                              item.id === official.id
                                ? {
                                    ...item,
                                    signatureFile: file,
                                    signatureUrl: String(reader.result),
                                  }
                                : item,
                            ),
                          )
                        reader.readAsDataURL(file)
                      }}
                    />
                    <small>
                      JPG, PNG, or WebP · up to 5 MB. Used on generated
                      documents.
                    </small>
                  </label>
                  <label>
                    Short bio <span>(optional)</span>
                    <textarea
                      value={official.bio}
                      onChange={(event) =>
                        setOfficials((current) =>
                          current.map((item) =>
                            item.id === official.id
                              ? { ...item, bio: event.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                </article>
              ))}
            </div>
            <button
              className="admin-outline-action"
              type="button"
              onClick={() =>
                setOfficials((current) => [
                  ...current,
                  {
                    id: crypto.randomUUID(),
                    name: "",
                    position: "",
                    bio: "",
                  },
                ])
              }
            >
              Add official
            </button>
          </>
        ) : (
          <>
            <div className="creation-form-heading">
              <span>PUBLIC BARANGAY PAGE</span>
              <h2>About Barangay</h2>
              <p>
                Edit the single block of text residents see in the About
                Barangay section.
              </p>
            </div>
            <label>
              About Barangay
              <textarea
                className="barangay-about-editor"
                value={aboutText}
                onChange={(event) => setAboutText(event.target.value)}
                required
              />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          className="admin-solid-action"
          disabled={saving}
          aria-busy={saving}
        >
          {saving ? <LoadingCoin size="inline" /> : "Save page content"}
        </button>
        {saved && (
          <p className="creation-success" role="status">
            {saved}
          </p>
        )}
      </form>
    </section>
  )
}

function FormBuilder({
  forms,
  onCreate,
  onUpdate,
  onStatusChange,
  onDelete,
}: {
  forms: CustomForm[]
  onCreate: (form: CustomForm) => Promise<void>
  onUpdate: (form: CustomForm) => Promise<{ form: CustomForm; warning?: string }>
  onStatusChange: (id: string, status: ManagedContentStatus) => Promise<void>
  onDelete: (id: string) => Promise<string | undefined>
}) {
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const [editingForm, setEditingForm] = useState<CustomForm | null>(null)
  const [listView, setListView] = useState<"current" | "trash">("current")
  const [confirmation, setConfirmation] = useState<{
    id: string
    action: "trash" | "delete"
  } | null>(null)
  const nextQuestionId = useRef(2)
  const [questions, setQuestions] = useState<CustomQuestion[]>([
    { id: 1, label: "", type: "short", options: [], required: true },
  ])
  const currentForms = forms.filter((form) => form.status !== "trash")
  const trashedForms = forms.filter((form) => form.status === "trash")
  const visibleFormCount =
    currentForms.length + announcementResidentForms.length

  function resetEditor() {
    setEditingForm(null)
    setTitle("")
    setDescription("")
    nextQuestionId.current = 2
    setQuestions([
      { id: 1, label: "", type: "short", options: [], required: true },
    ])
  }

  function startEditing(form: CustomForm) {
    setEditingForm(form)
    setTitle(form.title)
    setDescription(form.description)
    const formQuestions = form.questions.map((question) => ({ ...question }))
    setQuestions(formQuestions)
    nextQuestionId.current =
      Math.max(0, ...formQuestions.map((question) => question.id)) + 1
    setMessage("")
    setError("")
    setConfirmation(null)
    document
      .querySelector(".form-builder")
      ?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  function updateQuestion(id: number, patch: Partial<CustomQuestion>) {
    setQuestions((current) =>
      current.map((question) =>
        question.id === id ? { ...question, ...patch } : question,
      ),
    )
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || questions.some((question) => !question.label.trim())) {
      setError("Enter a title and a label for every question.")
      return
    }

    const invalidChoices = questions.findIndex(
      (question) =>
        question.type === "multiple" &&
        (question.options.length < 2 ||
          question.options.some((option) => !option.trim())),
    )
    if (invalidChoices !== -1) {
      setError(
        `Question ${invalidChoices + 1} needs at least two non-empty options.`,
      )
      return
    }

    setSaving(true)
    setError("")
    try {
      const form: CustomForm = {
        ...editingForm,
        id: editingForm?.id ?? Date.now(),
        title: title.trim(),
        description: description.trim(),
        questions: questions.map((question) => ({
          ...question,
          options: question.options.map((option) => option.trim()),
        })),
      }
      if (editingForm) {
        const result = await onUpdate(form)
        setMessage(result.warning ?? `“${form.title}” has been updated.`)
      } else {
        await onCreate(form)
        setMessage(`“${form.title}” is now available in resident forms.`)
      }
      resetEditor()
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : editingForm
            ? "Could not update form."
            : "Could not publish form.",
      )
    } finally {
      setSaving(false)
    }
  }

  async function changeStatus(form: CustomForm, status: ManagedContentStatus) {
    setSaving(true)
    setError("")
    setMessage("")
    try {
      await onStatusChange(String(form.id), status)
      setMessage(
        status === "trash"
          ? `“${form.title}” was moved to Trash.`
          : `“${form.title}” is now ${
              status === "active" ? "enabled" : "disabled"
            }.`,
      )
      if (status === "trash" && editingForm?.id === form.id) resetEditor()
      setConfirmation(null)
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not update form.",
      )
    } finally {
      setSaving(false)
    }
  }

  async function deleteForm(form: CustomForm) {
    if (form.status !== "trash") {
      setError("Move the form to Trash before deleting it.")
      return
    }
    setSaving(true)
    setError("")
    setMessage("")
    try {
      const warning = await onDelete(String(form.id))
      setMessage(warning ?? `“${form.title}” was permanently deleted.`)
      setConfirmation(null)
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not delete form.",
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <section className="form-management-list">
        <div className="creation-form-heading">
          <span>RESIDENT FORMS</span>
          <h2>Manage forms</h2>
          <p>
            Built-in resident forms are listed for reference. Custom forms can
            be edited, disabled, or moved to Trash. Disabled forms remain
            visible but cannot be submitted; trashed custom forms are hidden.
          </p>
        </div>
        <div className="admin-creation-tabs form-management-tabs">
          <button
            type="button"
            className={listView === "current" ? "active" : ""}
            onClick={() => setListView("current")}
          >
            Forms ({visibleFormCount})
          </button>
          <button
            type="button"
            className={listView === "trash" ? "active" : ""}
            onClick={() => setListView("trash")}
          >
            Trash ({trashedForms.length})
          </button>
        </div>
        {listView === "current" ? (
          <div className="managed-content-groups">
            <section className="managed-content-group">
              <div className="managed-content-group-heading">
                <h3>Custom forms</h3>
                <span>{currentForms.length}</span>
              </div>
              {currentForms.length ? (
                <div className="managed-content-items">
                  {currentForms.map((form) => {
                    const status = form.status ?? "active"
                    const confirmTrash =
                      confirmation?.id === String(form.id) &&
                      confirmation.action === "trash"
                    return (
                      <article className="managed-content-item" key={form.id}>
                        <div className="managed-content-summary">
                          <span
                            className={`managed-status managed-status--${status}`}
                          >
                            {status === "active" ? "Enabled" : "Disabled"}
                          </span>
                          <h3>{form.title}</h3>
                          <p>
                            {form.description ||
                              `${form.questions.length} questions`}
                          </p>
                        </div>
                        <div className="managed-content-actions">
                          {confirmTrash ? (
                            <>
                              <span>Move this form to Trash?</span>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void changeStatus(form, "trash")}
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => setConfirmation(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => startEditing(form)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  void changeStatus(
                                    form,
                                    status === "active" ? "disabled" : "active",
                                  )
                                }
                              >
                                {status === "active" ? "Disable" : "Enable"}
                              </button>
                              <button
                                className="managed-content-danger"
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  setConfirmation({
                                    id: String(form.id),
                                    action: "trash",
                                  })
                                }
                              >
                                Move to Trash
                              </button>
                            </>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              ) : (
                <p className="managed-content-empty">
                  No custom forms have been created.
                </p>
              )}
            </section>
            <section className="managed-content-group">
              <div className="managed-content-group-heading">
                <h3>Built-in resident forms</h3>
                <span>{announcementResidentForms.length}</span>
              </div>
              <p className="managed-content-group-note">
                These standard forms are built into the resident app; their
                contents are maintained in the app.
              </p>
              <div className="managed-content-items">
                {announcementResidentForms.map((form) => (
                  <article
                    className="managed-content-item managed-content-item--readonly"
                    key={form.kind}
                  >
                    <div className="managed-content-summary">
                      <span className="managed-status managed-status--system">
                        Built-in
                      </span>
                      <h3>{form.title}</h3>
                    </div>
                    <span className="managed-content-readonly">Read-only</span>
                  </article>
                ))}
              </div>
            </section>
          </div>
        ) : trashedForms.length ? (
          <div className="managed-content-items">
            {trashedForms.map((form) => {
              const confirmDelete =
                confirmation?.id === String(form.id) &&
                confirmation.action === "delete"
              return (
                <article className="managed-content-item" key={form.id}>
                  <div className="managed-content-summary">
                    <span className="managed-status managed-status--trash">
                      In Trash
                    </span>
                    <h3>{form.title}</h3>
                    <p>
                      {form.description || `${form.questions.length} questions`}
                    </p>
                  </div>
                  <div className="managed-content-actions">
                    {confirmDelete ? (
                      <>
                        <span>Permanently delete this form?</span>
                        <button
                          className="managed-content-danger"
                          type="button"
                          disabled={saving}
                          onClick={() => void deleteForm(form)}
                        >
                          Delete permanently
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => setConfirmation(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        className="managed-content-danger"
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          setConfirmation({
                            id: String(form.id),
                            action: "delete",
                          })
                        }
                      >
                        Delete permanently
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <p className="managed-content-empty">Trash is empty.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {message && <p className="creation-success">{message}</p>}
      </section>
      <form className="form-builder" onSubmit={save}>
        <div className="builder-title-card">
          <span>DYNAMIC RESIDENT FORM</span>
          <h2>{editingForm ? "Edit form" : "Create form"}</h2>
          <input
            className="builder-title-input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Untitled form"
            required
          />
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Form description"
          />
        </div>
        <div className="builder-questions">
          {questions.map((question, index) => (
            <article className="builder-question" key={question.id}>
              <div className="builder-question-top">
                <b>{String(index + 1).padStart(2, "0")}</b>
                <input
                  value={question.label}
                  onChange={(event) =>
                    updateQuestion(question.id, { label: event.target.value })
                  }
                  placeholder="Question"
                  required
                />
                <select
                  value={question.type}
                  onChange={(event) => {
                    const type = event.target.value
                    if (
                      type !== "short" &&
                      type !== "paragraph" &&
                      type !== "multiple"
                    ) {
                      return
                    }
                    updateQuestion(question.id, {
                      type,
                      options:
                        type === "multiple" && question.options.length === 0
                          ? ["", ""]
                          : question.options,
                    })
                  }}
                >
                  <option value="short">Short answer</option>
                  <option value="paragraph">Paragraph</option>
                  <option value="multiple">Multiple choice</option>
                </select>
              </div>
              {question.type === "multiple" && (
                <div className="builder-options">
                  <span>Answer options</span>
                  {question.options.map((option, optionIndex) => (
                    <div className="builder-option" key={optionIndex}>
                      <input
                        value={option}
                        onChange={(event) =>
                          updateQuestion(question.id, {
                            options: question.options.map((item, index) =>
                              index === optionIndex ? event.target.value : item,
                            ),
                          })
                        }
                        placeholder={`Option ${optionIndex + 1}`}
                        aria-label={`Question ${index + 1}, option ${optionIndex + 1}`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateQuestion(question.id, {
                            options: question.options.filter(
                              (_, index) => index !== optionIndex,
                            ),
                          })
                        }
                        aria-label={`Remove option ${optionIndex + 1}`}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <button
                    className="builder-add-option"
                    type="button"
                    onClick={() =>
                      updateQuestion(question.id, {
                        options: [...question.options, ""],
                      })
                    }
                  >
                    Add option
                  </button>
                </div>
              )}
              <div className="builder-question-image">
                <label>
                  Question image
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.currentTarget.value = ""
                      if (!file) return
                      if (
                        file.size > 5 * 1024 * 1024 ||
                        !["image/jpeg", "image/png", "image/webp"].includes(
                          file.type,
                        )
                      ) {
                        setError(
                          "Question images must be JPG, PNG, or WebP up to 5 MB.",
                        )
                        return
                      }

                      updateQuestion(question.id, {
                        imageFile: file,
                        imagePath: undefined,
                      })
                      const reader = new FileReader()
                      reader.onload = () => {
                        if (typeof reader.result !== "string") {
                          setError(
                            "Could not preview the selected question image.",
                          )
                          return
                        }
                        setError("")
                        updateQuestion(question.id, {
                          imageUrl: reader.result,
                        })
                      }
                      reader.onerror = () =>
                        setError("Could not read the selected question image.")
                      reader.readAsDataURL(file)
                    }}
                  />
                </label>
                {question.imageUrl && (
                  <div className="builder-image-preview">
                    <img src={question.imageUrl} alt="Question image preview" />
                    <button
                      type="button"
                      onClick={() =>
                        updateQuestion(question.id, {
                          imageFile: undefined,
                          imagePath: undefined,
                          imageUrl: undefined,
                        })
                      }
                    >
                      Remove image
                    </button>
                  </div>
                )}
              </div>
              <footer>
                <label>
                  <input
                    type="checkbox"
                    checked={question.required}
                    onChange={(event) =>
                      updateQuestion(question.id, {
                        required: event.target.checked,
                      })
                    }
                  />
                  Required
                </label>
                {questions.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setQuestions((current) =>
                        current.filter((item) => item.id !== question.id),
                      )
                    }
                  >
                    Remove question
                  </button>
                )}
              </footer>
            </article>
          ))}
        </div>
        <div className="builder-actions">
          <button
            type="button"
            onClick={() =>
              setQuestions((current) => [
                ...current,
                {
                  id: nextQuestionId.current++,
                  label: "",
                  type: "short",
                  options: [],
                  required: true,
                },
              ])
            }
          >
            Add question
          </button>
          {editingForm && (
            <button type="button" onClick={resetEditor} disabled={saving}>
              Cancel editing
            </button>
          )}
          <button
            className="admin-solid-action"
            disabled={saving}
            aria-busy={saving}
            aria-label={
              saving
                ? editingForm
                  ? "Saving form"
                  : "Publishing form"
                : undefined
            }
          >
            {saving ? (
              <LoadingCoin size="inline" />
            ) : editingForm ? (
              "Save changes"
            ) : (
              "Publish form"
            )}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
    </>
  )
}

function ProfileCreator({
  roles,
  onCreateStaffAccount,
  activeUserId,
  onUpdateStaffAccount,
  onDeleteStaffAccount,
  onChangeAdminEntryPasscode,
  onViewAllLogs,
  auditEvents,
  auditError,
  isAdministrator,
}: {
  roles: StaffAccount[]
  onCreateStaffAccount: (
    displayName: string,
    username: string,
    password: string,
    role: UserRole,
    permissions: StaffPermission[],
  ) => Promise<void>
  activeUserId: string
  onUpdateStaffAccount: (input: {
    targetUserId: string
    displayName: string
    username: string
    role?: UserRole
    permissions?: StaffPermission[]
    password?: string
  }) => Promise<void>
  onDeleteStaffAccount: (targetUserId: string) => Promise<void>
  onChangeAdminEntryPasscode: (passcode: string) => Promise<void>
  onViewAllLogs: () => void
  auditEvents: StaffAuditEvent[]
  auditError: string
  isAdministrator: boolean
}) {
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const [newRole, setNewRole] = useState<UserRole>("service_desk")
  const [newPermissions, setNewPermissions] = useState<StaffPermission[]>(() =>
    defaultStaffPermissions("service_desk"),
  )

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const form = event.currentTarget
    const displayName = String(data.get("name")).trim()
    const username = String(data.get("username")).trim()
    const password = String(data.get("password"))
    const confirmPassword = String(data.get("confirmPassword"))
    if (password !== confirmPassword) {
      setError("The passwords do not match.")
      return
    }
    setSaving(true)
    setError("")
    try {
      await onCreateStaffAccount(
        displayName,
        username,
        password,
        newRole,
        newRole === "administrator"
          ? defaultStaffPermissions("administrator")
          : newPermissions,
      )
      setMessage(`The account for ${username} is ready to use.`)
      form.reset()
      setNewRole("service_desk")
      setNewPermissions(defaultStaffPermissions("service_desk"))
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not create the staff account.",
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className={`profile-creator-layout${
        isAdministrator ? "" : " profile-creator-layout--self"
      }`}
    >
      {isAdministrator && (
        <form className="creation-form" onSubmit={submit}>
          <div className="creation-form-heading">
            <span>ACCESS MANAGEMENT</span>
            <h2>Create staff profile</h2>
            <p>
              Create credentials and choose the work this account is allowed to
              perform.
            </p>
          </div>
          <label>
            Display name
            <input name="name" placeholder="Staff member name" required />
          </label>
          <label>
            Username
            <input
              name="username"
              autoComplete="username"
              minLength={3}
              maxLength={32}
              pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}"
              placeholder="staff.username"
              required
            />
          </label>
          <label>
            Initial password
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
          </label>
          <label>
            Confirm password
            <input
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
          </label>
          <label>
            Role
            <select
              name="role"
              value={newRole}
              onChange={(event) => {
                const nextRole = event.target.value
                if (
                  nextRole === "administrator" ||
                  nextRole === "service_desk" ||
                  nextRole === "records_officer"
                ) {
                  setNewRole(nextRole)
                  setNewPermissions(defaultStaffPermissions(nextRole))
                }
              }}
              required
            >
              <option value="administrator">Administrator</option>
              <option value="service_desk">Service desk</option>
              <option value="records_officer">Records officer</option>
            </select>
          </label>
          {newRole !== "administrator" && (
            <fieldset className="permission-checklist">
              <legend>Account permissions</legend>
              <p>
                Role defaults are preselected. Administrator accounts always
                receive all permissions.
              </p>
              {staffPermissionOptions.map((permission) => (
                <label key={permission.code}>
                  <input
                    type="checkbox"
                    checked={newPermissions.includes(permission.code)}
                    onChange={(event) =>
                      setNewPermissions((current) =>
                        togglePermission(
                          current,
                          permission.code,
                          event.target.checked,
                        ),
                      )
                    }
                  />
                  <span>
                    <strong>{permission.label}</strong>
                    <small>{permission.description}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <button
            className="admin-solid-action"
            disabled={saving}
            aria-busy={saving}
            aria-label={saving ? "Creating staff account" : undefined}
          >
            {saving ? <LoadingCoin size="inline" /> : "Create staff account"}
          </button>
          {error && <p role="alert">{error}</p>}
          {message && <p className="creation-success">{message}</p>}
        </form>
      )}
      <section className="admin-profile-list">
        <span>{isAdministrator ? "AUTHORIZED STAFF" : "MY ACCOUNT"}</span>
        <h2>{isAdministrator ? "Portal access" : "Account settings"}</h2>
        <AccountSettings
          roles={roles}
          activeUserId={activeUserId}
          onUpdateStaffAccount={onUpdateStaffAccount}
          onDeleteStaffAccount={onDeleteStaffAccount}
          isAdministrator={isAdministrator}
        />
        {isAdministrator && activeUserId === IT_ADMIN_USER_ID && (
          <AdminEntryPasscodeSettings
            onChangeAdminEntryPasscode={onChangeAdminEntryPasscode}
          />
        )}
        {isAdministrator &&
          roles.map((admin) => (
            <div key={admin.userId}>
              <img src={`${assets}/f5cb5.png`} alt="" />
              <span>
                {admin.displayName}
                <small>@{admin.username}</small>
              </span>
              <b>{admin.role.replace(/_/g, " ")}</b>
            </div>
          ))}
        {isAdministrator && roles.length === 0 && (
          <p>No staff accounts have been added.</p>
        )}
      </section>
      <StaffActivityLog
        events={auditEvents}
        isAdministrator={isAdministrator}
        error={auditError}
        view="preview"
        onViewAll={onViewAllLogs}
      />
    </div>
  )
}

function AdminEntryPasscodeSettings({
  onChangeAdminEntryPasscode,
}: {
  onChangeAdminEntryPasscode: (passcode: string) => Promise<void>
}) {
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const passcode = String(data.get("adminEntryPasscode"))
    const confirmPasscode = String(data.get("confirmAdminEntryPasscode"))

    if (passcode !== confirmPasscode) {
      setError("The passcodes do not match.")
      setMessage("")
      return
    }

    setSaving(true)
    setError("")
    setMessage("")
    try {
      await onChangeAdminEntryPasscode(passcode)
      setMessage("The admin entry passcode was updated.")
      form.reset()
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not update the admin entry passcode.",
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="account-settings-form" onSubmit={submit}>
      <div>
        <h3>Admin entry passcode</h3>
        <p>
          Change the extra code required before staff can open Admin Login. Only
          the IT administrator can update it.
        </p>
      </div>
      <label>
        New passcode
        <input
          name="adminEntryPasscode"
          type="password"
          inputMode="numeric"
          pattern="[0-9]{4,8}"
          minLength={4}
          maxLength={8}
          autoComplete="new-password"
          required
        />
      </label>
      <label>
        Confirm new passcode
        <input
          name="confirmAdminEntryPasscode"
          type="password"
          inputMode="numeric"
          pattern="[0-9]{4,8}"
          minLength={4}
          maxLength={8}
          autoComplete="new-password"
          required
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {message && (
        <p className="creation-success" role="status">
          {message}
        </p>
      )}
      <button
        className="admin-solid-action"
        disabled={saving}
        aria-busy={saving}
        aria-label={saving ? "Updating passcode" : undefined}
      >
        {saving ? <LoadingCoin size="inline" /> : "Update admin passcode"}
      </button>
    </form>
  )
}

function AccountSettings({
  roles,
  activeUserId,
  onUpdateStaffAccount,
  onDeleteStaffAccount,
  isAdministrator,
}: {
  roles: StaffAccount[]
  activeUserId: string
  onUpdateStaffAccount: (input: {
    targetUserId: string
    displayName: string
    username: string
    role?: UserRole
    permissions?: StaffPermission[]
    password?: string
  }) => Promise<void>
  onDeleteStaffAccount: (targetUserId: string) => Promise<void>
  isAdministrator: boolean
}) {
  const activeAccount = roles.find((account) => account.userId === activeUserId)
  const [targetUserId, setTargetUserId] = useState(activeUserId)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [saving, setSaving] = useState(false)
  const targetAccount = roles.find((account) => account.userId === targetUserId)
  const isSelfAccount = targetUserId === activeUserId
  const hasOtherAdministrator = roles.some(
    (account) =>
      account.userId !== activeUserId && account.role === "administrator",
  )
  const isOtherAdministrator =
    targetAccount?.role === "administrator" && !isSelfAccount
  const isLastAdministratorSelf =
    targetAccount?.role === "administrator" &&
    isSelfAccount &&
    !hasOtherAdministrator
  const [selectedRole, setSelectedRole] = useState<UserRole>(
    () => targetAccount?.role ?? "service_desk",
  )
  const [selectedPermissions, setSelectedPermissions] =
    useState<StaffPermission[]>(() => targetAccount?.permissions ?? [])

  useEffect(() => {
    if (!targetAccount) return
    setSelectedRole(targetAccount.role)
    setSelectedPermissions(
      targetAccount.role === "administrator"
        ? defaultStaffPermissions("administrator")
        : targetAccount.permissions,
    )
  }, [targetAccount?.userId, targetAccount?.role, targetAccount?.permissions])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const displayName = String(data.get("accountDisplayName")).trim()
    const username = String(data.get("accountUsername")).trim()
    const password = String(data.get("newPassword"))
    const confirmPassword = String(data.get("confirmPassword"))

    if (password && password !== confirmPassword) {
      setError("The passwords do not match.")
      setMessage("")
      return
    }

    setSaving(true)
    setError("")
    setMessage("")
    try {
      await onUpdateStaffAccount({
        targetUserId,
        displayName,
        username,
        ...(isAdministrator
          ? {
              role: selectedRole,
              permissions:
                selectedRole === "administrator"
                  ? defaultStaffPermissions("administrator")
                  : selectedPermissions,
            }
          : {}),
        password: password || undefined,
      })
      setMessage(`Account settings saved for @${username}.`)
      form.reset()
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not update account settings.",
      )
    } finally {
      setSaving(false)
    }
  }

  async function deleteAccount() {
    if (!targetAccount || isOtherAdministrator || isLastAdministratorSelf)
      return
    const selfDelete = isSelfAccount
    if (
      !window.confirm(
        selfDelete
          ? `Delete your administrator account (@${targetAccount.username})? You will be signed out.`
          : `Delete ${targetAccount.displayName} (@${targetAccount.username})? This permanently removes their staff login.`,
      )
    ) {
      return
    }

    setSaving(true)
    setError("")
    setMessage("")
    try {
      await onDeleteStaffAccount(targetUserId)
      if (!selfDelete) {
        setTargetUserId(activeUserId)
        setMessage(`The account @${targetAccount.username} was deleted.`)
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not delete the staff account.",
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="account-settings">
      <div className="active-account-card">
        <span>ACTIVE ACCOUNT</span>
        <strong>{activeAccount?.displayName ?? "Signed-in staff"}</strong>
        <small>
          @{activeAccount?.username ?? "Unknown"} ·{" "}
          {activeAccount?.role.replace(/_/g, " ") ?? "staff"}
        </small>
      </div>
      <form className="account-settings-form" onSubmit={submit}>
        <div>
          <h3>Account settings</h3>
          <p>
            {isAdministrator
              ? "Update your profile or select any staff account to manage."
              : "You can update your own display name, username, and password. Only administrators can change roles or permissions."}
          </p>
        </div>
        {isAdministrator && (
          <label>
            Account to update
            <select
              value={targetUserId}
              onChange={(event) => {
                setTargetUserId(event.target.value)
                setError("")
                setMessage("")
              }}
            >
              {roles.map((account) => (
                <option key={account.userId} value={account.userId}>
                  {account.displayName} (@{account.username})
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Display name
          <input
            key={`account-display-name-${targetAccount?.userId ?? activeUserId}-${targetAccount?.displayName ?? ""}`}
            name="accountDisplayName"
            autoComplete="name"
            maxLength={100}
            defaultValue={targetAccount?.displayName ?? ""}
            required
          />
        </label>
        <label>
          Username
          <input
            key={`account-username-${targetAccount?.userId ?? activeUserId}-${targetAccount?.username ?? ""}`}
            name="accountUsername"
            autoComplete="username"
            minLength={3}
            maxLength={32}
            pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}"
            defaultValue={targetAccount?.username ?? ""}
            required
          />
        </label>
        {isAdministrator && (
          <>
            <label>
              Role
              <select
                value={selectedRole}
                onChange={(event) => {
                  const nextRole = event.target.value
                  if (
                    nextRole === "administrator" ||
                    nextRole === "service_desk" ||
                    nextRole === "records_officer"
                  ) {
                    setSelectedRole(nextRole)
                    setSelectedPermissions(defaultStaffPermissions(nextRole))
                  }
                }}
              >
                <option value="administrator">Administrator</option>
                <option value="service_desk">Service desk</option>
                <option value="records_officer">Records officer</option>
              </select>
            </label>
            {selectedRole !== "administrator" && (
              <fieldset className="permission-checklist">
                <legend>Account permissions</legend>
                <p>
                  Permissions can be selected for non-administrator accounts.
                </p>
                {staffPermissionOptions.map((permission) => (
                  <label key={permission.code}>
                    <input
                      type="checkbox"
                      checked={selectedPermissions.includes(permission.code)}
                      onChange={(event) =>
                        setSelectedPermissions((current) =>
                          togglePermission(
                            current,
                            permission.code,
                            event.target.checked,
                          ),
                        )
                      }
                    />
                    <span>
                      <strong>{permission.label}</strong>
                      <small>{permission.description}</small>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
        <label>
          New password <small>Leave blank to keep the current password.</small>
          <input
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
          />
        </label>
        <label>
          Confirm new password
          <input
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {message && (
          <p className="creation-success" role="status">
            {message}
          </p>
        )}
        <button
          className="admin-solid-action"
          disabled={saving || !targetAccount}
          aria-busy={saving}
          aria-label={saving ? "Saving account settings" : undefined}
        >
          {saving ? <LoadingCoin size="inline" /> : "Save account settings"}
        </button>
        {isAdministrator && isOtherAdministrator && (
          <p className="account-delete-note">
            Administrators cannot delete another administrator’s account.
          </p>
        )}
        {isAdministrator && targetAccount && !isOtherAdministrator && (
          <button
            className="destructive-action"
            type="button"
            disabled={saving || isLastAdministratorSelf}
            onClick={() => void deleteAccount()}
            aria-busy={saving}
            aria-label={saving ? "Deleting account" : undefined}
          >
            {saving ? (
              <LoadingCoin size="inline" />
            ) : isSelfAccount ? (
              "Delete my account"
            ) : (
              "Delete staff account"
            )}
          </button>
        )}
        {isAdministrator && isLastAdministratorSelf && (
          <p className="account-delete-note">
            Create another administrator account before deleting this one.
          </p>
        )}
      </form>
    </div>
  )
}

function AdminCreation({
  announcements,
  onAnnouncement,
  onAnnouncementUpdate,
  onAnnouncementDelete,
  onAnnouncementStatusChange,
  barangayInformation,
  onSaveBarangayInformation,
  onForm,
  onFormUpdate,
  onFormStatusChange,
  onFormDelete,
  forms,
  roles,
  onCreateStaffAccount,
  activeUserId,
  onUpdateStaffAccount,
  onDeleteStaffAccount,
  onChangeAdminEntryPasscode,
  onViewAllLogs,
  permissions,
  isAdministrator,
  auditEvents,
  onRefreshStaffAuditEvents,
}: {
  announcements: CreatedAnnouncement[]
  onAnnouncement: (announcement: CreatedAnnouncement) => Promise<void>
  onAnnouncementUpdate: (
    announcement: CreatedAnnouncement,
  ) => Promise<{ announcement: CreatedAnnouncement; warning?: string }>
  onAnnouncementDelete: (id: string) => Promise<string | undefined>
  onAnnouncementStatusChange: (
    id: string,
    status: ManagedContentStatus,
  ) => Promise<void>
  barangayInformation: BarangayInformation
  onSaveBarangayInformation: (
    information: BarangayInformation,
  ) => Promise<BarangayInformation>
  onForm: (form: CustomForm) => Promise<void>
  onFormUpdate: (
    form: CustomForm,
  ) => Promise<{ form: CustomForm; warning?: string }>
  onFormStatusChange: (
    id: string,
    status: ManagedContentStatus,
  ) => Promise<void>
  onFormDelete: (id: string) => Promise<string | undefined>
  forms: CustomForm[]
  roles: StaffAccount[]
  onCreateStaffAccount: (
    displayName: string,
    username: string,
    password: string,
    role: UserRole,
    permissions: StaffPermission[],
  ) => Promise<void>
  activeUserId: string
  onUpdateStaffAccount: (input: {
    targetUserId: string
    displayName: string
    username: string
    role?: UserRole
    permissions?: StaffPermission[]
    password?: string
  }) => Promise<void>
  onDeleteStaffAccount: (targetUserId: string) => Promise<void>
  onChangeAdminEntryPasscode: (passcode: string) => Promise<void>
  onViewAllLogs: () => void
  permissions: StaffPermission[]
  isAdministrator: boolean
  auditEvents: StaffAuditEvent[]
  onRefreshStaffAuditEvents: () => Promise<void>
}) {
  const canManageAnnouncements = permissions.includes("announcements.manage")
  const canManageForms = permissions.includes("forms.manage")
  const firstMode = canManageAnnouncements
    ? "announcement"
    : canManageForms
      ? "form"
      : "profile"
  const [mode, setMode] = useState<"announcement" | "form" | "profile">(
    firstMode,
  )
  const [contentMode, setContentMode] = useState<"announcements" | "pages">(
    "announcements",
  )
  const [auditError, setAuditError] = useState("")

  useEffect(() => {
    if (mode !== "profile") return
    let active = true
    setAuditError("")
    void onRefreshStaffAuditEvents().catch((error: unknown) => {
      if (active) {
        setAuditError(
          error instanceof Error
            ? error.message
            : "Could not refresh staff activity.",
        )
      }
    })
    return () => {
      active = false
    }
  }, [mode, onRefreshStaffAuditEvents])

  return (
    <main className="admin-content admin-creation-page">
      <PageIntro
        eyebrow="ADMIN TOOLS"
        title="Creation"
        description="Publish resident content, build fillable forms, and manage staff access."
      />
      <div className="admin-creation-tabs">
        {canManageAnnouncements && (
          <button
            className={mode === "announcement" ? "active" : ""}
            onClick={() => setMode("announcement")}
          >
            Announcements & pages
          </button>
        )}
        {canManageForms && (
          <button
            className={mode === "form" ? "active" : ""}
            onClick={() => setMode("form")}
          >
            Form builder
          </button>
        )}
        <button
          className={mode === "profile" ? "active" : ""}
          onClick={() => setMode("profile")}
        >
          {isAdministrator ? "Staff accounts" : "Profile"}
        </button>
      </div>
      {mode === "announcement" && (
        <>
          <div className="admin-creation-tabs admin-creation-subtabs">
            <button
              className={contentMode === "announcements" ? "active" : ""}
              onClick={() => setContentMode("announcements")}
            >
              Announcements
            </button>
            <button
              className={contentMode === "pages" ? "active" : ""}
              onClick={() => setContentMode("pages")}
            >
              Barangay page
            </button>
          </div>
          {contentMode === "announcements" ? (
            <AnnouncementCreator
              announcements={announcements}
              onCreate={onAnnouncement}
              onUpdate={onAnnouncementUpdate}
              onDelete={onAnnouncementDelete}
              onStatusChange={onAnnouncementStatusChange}
              forms={forms}
            />
          ) : (
            <BarangayPageCreator
              information={barangayInformation}
              onSave={onSaveBarangayInformation}
            />
          )}
        </>
      )}
      {mode === "form" && (
        <FormBuilder
          forms={forms}
          onCreate={onForm}
          onUpdate={onFormUpdate}
          onStatusChange={onFormStatusChange}
          onDelete={onFormDelete}
        />
      )}
      {mode === "profile" && (
        <ProfileCreator
          roles={roles}
          onCreateStaffAccount={onCreateStaffAccount}
          activeUserId={activeUserId}
          onUpdateStaffAccount={onUpdateStaffAccount}
          onDeleteStaffAccount={onDeleteStaffAccount}
          onChangeAdminEntryPasscode={onChangeAdminEntryPasscode}
          onViewAllLogs={onViewAllLogs}
          auditEvents={auditEvents}
          auditError={auditError}
          isAdministrator={isAdministrator}
        />
      )}
    </main>
  )
}

function PrintPreview({
  response,
  template,
  barangayInformation,
  onClose,
}: {
  response: ResponseItem | null
  template: typeof templates[number] | null
  barangayInformation: BarangayInformation
  onClose: () => void
}) {
  const [attachmentLinks, setAttachmentLinks] = useState<AttachmentLink[]>([])
  const [attachmentError, setAttachmentError] = useState("")
  const [loadingAttachments, setLoadingAttachments] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState("")

  async function exportPdf() {
    setExporting(true)
    setExportError("")
    try {
      await recordStaffActivity({
        action: template ? "documents.export" : "records.export",
        entityType: template ? "documents" : "form_submissions",
        entityId: template?.[1] ?? response?.id,
        details: { count: 1, document: template?.[0] ?? response?.form ?? "" },
      })
      if (template) {
        await downloadTemplatePdf(template[0], barangayInformation)
      } else if (response) {
        await downloadResponsePdf(response)
      }
    } catch (error) {
      setExportError(
        error instanceof Error
          ? error.message
          : "Could not export this document.",
      )
    } finally {
      setExporting(false)
    }
  }

  async function printPreview() {
    setExportError("")
    try {
      await recordStaffActivity({
        action: template ? "documents.export" : "records.export",
        entityType: template ? "documents" : "form_submissions",
        entityId: template?.[1] ?? response?.id,
        details: { count: 1, document: template?.[0] ?? response?.form ?? "" },
      })
      window.print()
    } catch (error) {
      setExportError(
        error instanceof Error
          ? error.message
          : "Could not record this print action.",
      )
    }
  }

  useEffect(() => {
    let cancelled = false
    setAttachmentLinks([])
    setAttachmentError("")
    setLoadingAttachments(false)
    if (!response?.attachmentPaths?.length) return

    setLoadingAttachments(true)
    void createSignedAttachmentLinks(response.attachmentPaths)
      .then((links) => {
        if (!cancelled) setAttachmentLinks(links)
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setAttachmentError(
            error instanceof Error
              ? error.message
              : "Could not load attachments.",
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAttachments(false)
      })

    return () => {
      cancelled = true
    }
  }, [response])

  return (
    <div className="print-preview-backdrop">
      <section className="print-preview-modal">
        <header className="print-preview-controls">
          <button onClick={onClose}>Close</button>
          <button
            onClick={() => void exportPdf()}
            disabled={exporting}
            aria-busy={exporting}
            aria-label={exporting ? "Preparing PDF" : undefined}
          >
            {exporting ? <LoadingCoin size="inline" /> : "Download PDF"}
          </button>
          <button onClick={() => void printPreview()}>Print</button>
        </header>
        {exportError && (
          <p className="export-error" role="alert">
            {exportError}
          </p>
        )}
        <div className="print-sheet">
          {response && (
            <>
              <div className="printed-form-header">
                <AdminBrand />
                <span>{response.id}</span>
              </div>
              <h1>{response.form}</h1>
              <p className="printed-subtitle">
                Submitted by {response.resident} on {response.submitted}
              </p>
              <dl>
                {response.answers.map(([label, answer]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{answer}</dd>
                  </div>
                ))}
              </dl>
              {!!response.attachmentPaths?.length && (
                <section className="preview-attachments">
                  <h2>Attachments</h2>
                  {loadingAttachments && (
                    <p
                      className="preview-attachments-loading"
                      role="status"
                      aria-label="Loading attachments"
                    >
                      <LoadingCoin size="inline" />
                    </p>
                  )}
                  {attachmentError && <p role="alert">{attachmentError}</p>}
                  {attachmentLinks.map((attachment) => (
                    <a
                      key={attachment.url}
                      href={attachment.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {attachment.name}
                    </a>
                  ))}
                </section>
              )}
              <div className="printed-signatures">
                <span>Reviewed by</span>
                <span>Date processed</span>
              </div>
            </>
          )}
          {template && (
            <RequestDocumentArtwork
              templateName={template[0]}
              barangayInformation={barangayInformation}
            />
          )}
        </div>
      </section>
    </div>
  )
}

function RequestPreview({
  request,
  barangayInformation,
  processedBy,
  onClose,
  onProcessed,
}: {
  request: RequestItem
  barangayInformation: BarangayInformation
  processedBy: string
  onClose: () => void
  onProcessed: () => Promise<void>
}) {
  const template = getRequestTemplate(request)
  const processedDate = new Intl.DateTimeFormat("en-PH", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date())
  const [working, setWorking] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")

  async function exportDocument() {
    setWorking(true)
    setError("")
    setMessage("")
    try {
      await recordStaffActivity({
        action: "requests.export",
        entityType: "resident_requests",
        entityId: request.id,
        details: { count: 1, reference_code: request.id },
      })
      await downloadRequestPdf(
        request,
        template ? { name: template[0] } : undefined,
        barangayInformation,
        processedBy,
        processedDate,
      )
      await onProcessed()
      setMessage("Document exported. Request status is now Ready to go.")
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not export the requested document.",
      )
    } finally {
      setWorking(false)
    }
  }

  async function printDocument() {
    setWorking(true)
    setError("")
    setMessage("")
    try {
      await recordStaffActivity({
        action: "requests.export",
        entityType: "resident_requests",
        entityId: request.id,
        details: { count: 1, reference_code: request.id },
      })
      window.print()
      await onProcessed()
      setMessage("Print dialog closed. Request status is now Ready to go.")
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not update the request after printing.",
      )
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className="print-preview-backdrop request-preview-backdrop">
      <section className="print-preview-modal">
        <header className="print-preview-controls">
          <button onClick={onClose}>Close</button>
          <button
            onClick={() => void exportDocument()}
            disabled={working}
            aria-busy={working}
            aria-label={working ? "Preparing export" : undefined}
          >
            {working ? <LoadingCoin size="inline" /> : "Export PDF"}
          </button>
          <button onClick={() => void printDocument()} disabled={working}>
            Print document
          </button>
        </header>
        {error && (
          <p className="export-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="request-preview-success" role="status">
            {message}
          </p>
        )}
        <article
          className={`request-document-sheet${template ? " request-document-sheet--has-template" : ""}`}
        >
          <section className="request-receipt-page">
            <header className="printed-form-header">
              <AdminBrand />
              <span>{request.id}</span>
            </header>
            <span className="request-document-eyebrow">DOCUMENT REQUEST</span>
            <h1>Requested: {request.document}</h1>
            <dl className="request-preview-details">
              <div>
                <dt>Resident</dt>
                <dd>{request.resident}</dd>
              </div>
              <div>
                <dt>Request date</dt>
                <dd>{request.submitted}</dd>
              </div>
              <div>
                <dt>Copies requested</dt>
                <dd>{request.copies}</dd>
              </div>
              {request.details?.map(([label, value]) => (
                <div key={label}>
                  <dt>{formatRequestFieldName(label)}</dt>
                  <dd>{value || "—"}</dd>
                </div>
              ))}
            </dl>
            <footer className="printed-signatures request-processing-signatures">
              <span>Processed by: {processedBy}</span>
              <span>Date processed: {processedDate}</span>
            </footer>
          </section>
          {template ? (
            <section className="request-template-preview">
              <RequestDocumentArtwork
                request={request}
                templateName={template[0]}
                barangayInformation={barangayInformation}
              />
            </section>
          ) : (
            <p className="request-template-unavailable">
              No matching blank template is available in the document library.
              The exported PDF contains the request details.
            </p>
          )}
        </article>
      </section>
    </div>
  )
}

function RequestDocumentArtwork({
  request,
  templateName,
  barangayInformation,
}: {
  request?: RequestItem
  templateName: string
  barangayInformation: BarangayInformation
}) {
  const document = getRequestDocumentModel(
    templateName,
    request,
    barangayInformation,
  )
  const field = (id: string) =>
    document.detailFields.find((item) => item.id === id)
  const renderParagraph = (paragraph: string, index: number) => (
    <p key={`${index}-${paragraph}`}>
      {splitDocumentText(paragraph, document.fields).map((part, partIndex) =>
        "field" in part ? (
          <span className="generated-document-value" key={partIndex}>
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </p>
  )

  return (
    <div
      className={`request-document-artwork request-document-artwork--${document.kind}`}
      aria-label={`${templateName}, filled with request details`}
    >
      <header className="generated-document-header">
        <div className="generated-document-seal generated-document-seal--brand">
        <img src="/assets/8b159.svg" alt="" />
        <span>BARR.IO</span>
        </div>
        <div className="generated-document-authority">
          <p>Republic of the Philippines</p>
          <p>Province of Pangasinan</p>
          <p>City of Urdaneta</p>
          <strong>Barangay Kalsada</strong>
          <span>{document.office}</span>
        </div>
        <div className="generated-document-seal generated-document-seal--barangay">
          <img src="/assets/barangay-logo.jpg" alt="" />
        </div>
      </header>
      <h1 className="generated-document-title">{document.title}</h1>
      <div className="generated-document-rule" />

      {document.kind === "settlement" && (
        <section className="generated-document-settlement-fields">
          {["complainant", "caseNumber", "respondent"].map((id) => {
            const item = field(id)
            return item ? (
              <div key={item.id}>
                <strong>{item.label}:</strong>
                <span>{item.value || <i />}</span>
              </div>
            ) : null
          })}
        </section>
      )}

      {document.kind === "identification" && (
        <>
          <section className="generated-document-id-card">
            <header>
              <strong>REPUBLIC OF THE PHILIPPINES / BARANGAY KALSADA</strong>
              <b>OFFICIAL BARANGAY IDENTIFICATION CARD</b>
            </header>
            <div className="generated-document-id-card-main">
              <div className="generated-document-photo">2 × 2 PHOTO</div>
              <dl>
                {["idNumber", "resident", "address", "birthDate", "civilStatus", "bloodType"].map((id) => {
                  const item = field(id)
                  return item ? (
                    <div key={item.id}>
                      <dt>{item.label}</dt>
                      <dd>{item.value || <i />}</dd>
                    </div>
                  ) : null
                })}
              </dl>
            </div>
            <footer className="generated-document-id-signature">
              {document.signatories[0]?.signatureUrl && (
                <img
                  src={document.signatories[0].signatureUrl}
                  alt=""
                />
              )}
              <span />
              <strong>{document.signatories[0]?.name || " "}</strong>
              Punong Barangay Signature
            </footer>
          </section>
          <section className="generated-document-emergency">
            <h2>IN CASE OF EMERGENCY PLEASE NOTIFY</h2>
            <div>{field("emergency")?.label}: {field("emergency")?.value}</div>
            <div>Residential Address: {field("address")?.value}</div>
            <p>This card is non-transferable and certifies that the holder is an official constituent of this Barangay.</p>
          </section>
        </>
      )}

      {document.kind === "guardianship" && (
        <section className="generated-document-guardianship">
          <p>TO WHOM IT MAY CONCERN:</p>
          {renderParagraph(document.paragraphs[0], 0)}
          <table>
            <thead>
              <tr>
                <th>Name of Minor Child</th>
                <th>Age / Date of Birth</th>
                <th>Relationship</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{field("wardName")?.value}</td>
                <td>{field("wardBirthDate")?.value}</td>
                <td>{field("relationship")?.value}</td>
              </tr>
            </tbody>
          </table>
          {renderParagraph(document.paragraphs[1], 1)}
        </section>
      )}

      {document.kind === "clearance" && (
        <div className="generated-document-clearance">
          <aside>
            <strong>SANGGUNIANG BARANGAY</strong>
            {document.officials.map((official) => (
              <div key={official.id}>
                <b>{official.value || "HON. __________________"}</b>
                <i>{official.label}</i>
              </div>
            ))}
          </aside>
          <section>
            <h2>TO WHOM IT MAY CONCERN:</h2>
            {document.paragraphs.map(renderParagraph)}
          </section>
        </div>
      )}

      {document.kind === "business" && (
        <section className="generated-document-business">
          <h2>BARANGAY CLEARANCE IS HEREBY GRANTED TO:</h2>
          <dl>
            {document.detailFields
              .filter((item) => item.id !== "issueDate")
              .map((item) => (
                <div key={item.id}>
                  <dt>{item.label}:</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
          </dl>
          {document.paragraphs.map(renderParagraph)}
        </section>
      )}

      {!["identification", "guardianship", "clearance", "business", "settlement"].includes(document.kind) && (
        <section className="generated-document-certificate">
          <h2>TO WHOM IT MAY CONCERN:</h2>
          {document.paragraphs.map(renderParagraph)}
        </section>
      )}

      {document.kind === "settlement" && (
        <section className="generated-document-settlement-body">
          {document.paragraphs.map(renderParagraph)}
        </section>
      )}

      {document.kind !== "identification" && (
        <footer className="generated-document-signatories">
          {document.signatories.map((signatory) => (
            <div key={signatory.id}>
              {signatory.signatureUrl && (
                <img src={signatory.signatureUrl} alt="" />
              )}
              <span />
              <strong>{signatory.name || " "}</strong>
              <small>{signatory.position}</small>
            </div>
          ))}
        </footer>
      )}
      <small className="generated-document-reference">
        Document reference: {document.reference}
      </small>
    </div>
  )
}

export default function AdminPortal({
  onExit,
  announcements,
  onAnnouncementCreated,
  onAnnouncementUpdated,
  onAnnouncementDeleted,
  onAnnouncementStatusChanged,
  barangayInformation,
  onSaveBarangayInformation,
  onFormCreated,
  onFormUpdated,
  onFormStatusChanged,
  onFormDeleted,
  onCreateStaffAccount,
  onUpdateStaffAccount,
  onDeleteStaffAccount,
  onChangeAdminEntryPasscode,
  onRefreshStaffAuditEvents,
  activeUserId,
  residentRequests,
  residentResponses,
  sessions,
  tables,
  roles,
  forms,
  userRole,
  permissions,
  auditEvents,
}: {
  onExit: () => void
  announcements: CreatedAnnouncement[]
  onAnnouncementCreated: (announcement: CreatedAnnouncement) => Promise<void>
  onAnnouncementUpdated: (
    announcement: CreatedAnnouncement,
  ) => Promise<{ announcement: CreatedAnnouncement; warning?: string }>
  onAnnouncementDeleted: (id: string) => Promise<string | undefined>
  onAnnouncementStatusChanged: (
    id: string,
    status: ManagedContentStatus,
  ) => Promise<void>
  barangayInformation: BarangayInformation
  onSaveBarangayInformation: (
    information: BarangayInformation,
  ) => Promise<BarangayInformation>
  onFormCreated: (form: CustomForm) => Promise<void>
  onFormUpdated: (
    form: CustomForm,
  ) => Promise<{ form: CustomForm; warning?: string }>
  onFormStatusChanged: (
    id: string,
    status: ManagedContentStatus,
  ) => Promise<void>
  onFormDeleted: (id: string) => Promise<string | undefined>
  onCreateStaffAccount: (
    displayName: string,
    username: string,
    password: string,
    role: UserRole,
    permissions: StaffPermission[],
  ) => Promise<void>
  onUpdateStaffAccount: (input: {
    targetUserId: string
    displayName: string
    username: string
    role?: UserRole
    permissions?: StaffPermission[]
    password?: string
  }) => Promise<void>
  onDeleteStaffAccount: (targetUserId: string) => Promise<void>
  onChangeAdminEntryPasscode: (passcode: string) => Promise<void>
  onRefreshStaffAuditEvents: () => Promise<void>
  activeUserId: string
  residentRequests: ResidentRequest[]
  residentResponses: ResidentResponse[]
  sessions: SessionRecord[]
  tables: FormTableInstance[]
  roles: StaffAccount[]
  forms: CustomForm[]
  userRole: UserRole | null
  permissions: StaffPermission[]
  auditEvents: StaffAuditEvent[]
}) {
  const isAdministrator = userRole === "administrator"
  const activeStaffDisplayName =
    roles.find((account) => account.userId === activeUserId)?.displayName ??
    "Signed-in staff"
  const canManageRequests = permissions.includes("requests.manage")
  const canManageForms = permissions.includes("forms.manage")
  const canViewRecords =
    permissions.includes("records.view") ||
    permissions.includes("records.manage")
  const canManageRecords = permissions.includes("records.manage")
  const canManageSessions = permissions.includes("sessions.manage")
  const availablePages = useMemo<AdminPage[]>(() => {
    const pages: AdminPage[] = []
    if (canManageRequests || canViewRecords || canManageSessions) {
      pages.push("home")
    }
    if (canManageRequests || canViewRecords || canManageForms) {
      pages.push("documents")
    }
    pages.push("creation")
    return pages
  }, [canManageForms, canManageRequests, canManageSessions, canViewRecords])
  const [confirmExit, setConfirmExit] = useState(false)
  const [actionError, setActionError] = useState("")
  const [page, setPageState] = useState<AdminPage>(() => {
    const storedPage =
      sessionStorage.getItem("barrio-admin-page") ??
      (window.history.state as { adminPage?: unknown } | null)?.adminPage
    return availablePages.includes(storedPage as AdminPage)
      ? storedPage as AdminPage
      : (availablePages[0] ?? "creation")
  })
  const [detailPage, setDetailPage] = useState<AdminSubview | null>(() => {
    const storedSubview = (window.history.state as {
      adminSubview?: unknown
    } | null)?.adminSubview
    if (storedSubview === "activity-log") return "activity-log"
    if (storedSubview === "sessions" && canManageSessions) return "sessions"
    return null
  })
  const [dark, setDark] = useState(
    () => localStorage.getItem("barrio-admin-theme") === "dark",
  )
  const [requests, setRequestsState] = useState(residentRequests)
  const [formTables, setFormTables] = useState(tables)
  const [previewResponse, setPreviewResponse] = useState<ResponseItem | null>(
    null,
  )
  const [previewTemplate, setPreviewTemplate] =
    useState<typeof templates[number] | null>(null)
  const [previewRequest, setPreviewRequest] = useState<RequestItem | null>(null)
  const detailPageRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    localStorage.setItem("barrio-admin-theme", dark ? "dark" : "light")
  }, [dark])

  useEffect(() => setRequestsState(residentRequests), [residentRequests])
  useEffect(() => setFormTables(tables), [tables])
  useEffect(() => {
    if (!detailPage) return
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: "instant" })
      detailPageRef.current?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [detailPage])
  useEffect(() => {
    if (!availablePages.includes(page)) {
      setPageState(availablePages[0] ?? "creation")
    }
  }, [availablePages, page])

  useEffect(() => {
    window.history.replaceState(
      {
        screen: "admin-portal",
        adminPage: page,
        adminSubview: detailPage,
      },
      "",
      window.location.href,
    )

    function restorePageFromHistory(event: PopStateEvent) {
      const state = event.state as {
        screen?: unknown
        adminPage?: unknown
        adminSubview?: unknown
      } | null
      if (state?.screen !== "admin-portal") return

      const nextPage = availablePages.includes(state.adminPage as AdminPage)
        ? state.adminPage as AdminPage
        : (availablePages[0] ?? "creation")
      const nextSubview =
        state.adminSubview === "activity-log" ||
        (state.adminSubview === "sessions" && canManageSessions)
          ? state.adminSubview as AdminSubview
          : null
      sessionStorage.setItem("barrio-admin-page", nextPage)
      setPageState(nextPage)
      setDetailPage(nextSubview)
    }

    window.addEventListener("popstate", restorePageFromHistory)
    return () => window.removeEventListener("popstate", restorePageFromHistory)
  }, [availablePages])

  function setPage(nextPage: AdminPage) {
    if (nextPage === page || !availablePages.includes(nextPage)) return
    void recordStaffActivity({
      action: "navigation.open",
      entityType: "admin_page",
      entityId: nextPage,
      details: { page: nextPage },
    }).catch((error: unknown) =>
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not record this navigation action.",
      ),
    )
    sessionStorage.setItem("barrio-admin-page", nextPage)
    window.history.pushState(
      {
        screen: "admin-portal",
        adminPage: nextPage,
        adminSubview: null,
      },
      "",
      window.location.hash || "#admin-portal",
    )
    setDetailPage(null)
    setPageState(nextPage)
  }

  function openSubview(nextSubview: AdminSubview) {
    if (nextSubview === "sessions" && !canManageSessions) return
    if (nextSubview === detailPage) return
    void recordStaffActivity({
      action: "navigation.open",
      entityType: "admin_page",
      entityId: nextSubview,
      details: { page: nextSubview },
    }).catch((error: unknown) =>
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not record this navigation action.",
      ),
    )
    window.history.pushState(
      {
        screen: "admin-portal",
        adminPage: page,
        adminSubview: nextSubview,
      },
      "",
      window.location.hash || "#admin-portal",
    )
    setDetailPage(nextSubview)
  }

  function closeSubview() {
    if (detailPage) window.history.back()
  }

  function showResponsePreview(item: ResponseItem) {
    void recordStaffActivity({
      action: "response.preview",
      entityType: "form_submissions",
      entityId: item.id,
      details: { document: item.form },
    }).catch((error: unknown) =>
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not record this preview.",
      ),
    )
    setPreviewResponse(item)
  }

  function showTemplatePreview(template: typeof templates[number]) {
    void recordStaffActivity({
      action: "template.preview",
      entityType: "documents",
      entityId: template[1],
      details: { document: template[0] },
    }).catch((error: unknown) =>
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not record this preview.",
      ),
    )
    setPreviewTemplate(template)
  }

  function showRequestPreview(request: RequestItem) {
    void recordStaffActivity({
      action: "document.preview",
      entityType: "resident_requests",
      entityId: request.id,
      details: { reference_code: request.id, document: request.document },
    }).catch((error: unknown) =>
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not record this preview.",
      ),
    )
    setPreviewRequest(request)
  }

  async function updateRequests(nextRequests: RequestItem[]) {
    const changed = nextRequests.filter((next) => {
      const previous = requests.find((item) => item.id === next.id)
      return previous && previous.status !== next.status
    })
    try {
      for (const request of changed) {
        await updateRequestStatus(request.id, request.status)
      }
      setRequestsState(nextRequests)
      setActionError("")
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not update the request.",
      )
    }
  }

  async function markRequestReady(request: RequestItem) {
    try {
      await updateRequestStatus(request.id, "Ready to go")
      setRequestsState((current) =>
        current.map((item) =>
          item.id === request.id ? { ...item, status: "Ready to go" } : item,
        ),
      )
      setActionError("")
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not update the request status."
      setActionError(message)
      throw new Error(
        `The document action completed, but the request status could not be updated: ${message}`,
      )
    }
  }

  async function changeTableStatus(
    id: string,
    status: FormTableInstance["status"],
  ) {
    try {
      await updateSubmissionTable(id, { status })
      setFormTables(
        formTables.map((table) =>
          table.id === id ? { ...table, status } : table,
        ),
      )
      setActionError("")
      return true
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not update the form table.",
      )
      return false
    }
  }

  async function renewTable(
    source: FormTableInstance,
    name: string,
    description: string,
  ) {
    try {
      const table = await renewSubmissionTable(source, name, description)
      setFormTables([
        ...formTables.map((item) =>
          item.id === source.id ? { ...item, renewed: true } : item,
        ),
        table,
      ])
      setActionError("")
      return table
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not renew the form table.",
      )
      return null
    }
  }

  async function deleteTable(id: string) {
    try {
      await deleteSubmissionTable(id)
      setFormTables(formTables.filter((table) => table.id !== id))
      setActionError("")
      return true
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not delete the form table.",
      )
      return false
    }
  }

  async function createForm(form: CustomForm) {
    try {
      await onFormCreated(form)
      const data = await loadAdminData()
      setFormTables(data.tables)
      setActionError("")
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Could not publish the form.",
      )
      throw error
    }
  }

  return (
    <div className={dark ? "admin-app admin-app--dark" : "admin-app"}>
      <AdminHeader
        dark={dark}
        onTheme={() => setDark(!dark)}
        onExit={() => setConfirmExit(true)}
      />
      {actionError && (
        <p className="admin-action-error" role="alert">
          {actionError}
        </p>
      )}
      <div style={detailPage ? { display: "none" } : undefined}>
        {page === "home" && (
          <AdminHome
            requests={requests}
            setRequests={updateRequests}
            onPreview={showResponsePreview}
            sessions={sessions}
            onViewAllSessions={() => openSubview("sessions")}
            responseItems={residentResponses}
            onPreviewRequest={showRequestPreview}
            canManageRequests={canManageRequests}
            canViewRecords={canViewRecords}
            canManageSessions={canManageSessions}
          />
        )}
        {page === "documents" && (
          <AdminDocuments
            onPreviewResponse={showResponsePreview}
            onPreviewTemplate={showTemplatePreview}
            tables={formTables}
            setTables={setFormTables}
            requests={requests}
            setRequests={updateRequests}
            onTableStatusChange={changeTableStatus}
            onTableRenew={renewTable}
            onTableDelete={deleteTable}
            onPreviewRequest={showRequestPreview}
            canManageRequests={canManageRequests}
            canManageForms={canManageForms}
            canViewRecords={canViewRecords}
            canManageRecords={canManageRecords}
          />
        )}
        {page === "creation" && (
          <AdminCreation
            announcements={announcements}
            onAnnouncement={onAnnouncementCreated}
            onAnnouncementUpdate={onAnnouncementUpdated}
            onAnnouncementDelete={onAnnouncementDeleted}
            onAnnouncementStatusChange={onAnnouncementStatusChanged}
            barangayInformation={barangayInformation}
            onSaveBarangayInformation={onSaveBarangayInformation}
            onForm={createForm}
            onFormUpdate={onFormUpdated}
            onFormStatusChange={onFormStatusChanged}
            onFormDelete={onFormDeleted}
            forms={forms}
            roles={roles}
            onCreateStaffAccount={onCreateStaffAccount}
            activeUserId={activeUserId}
            onUpdateStaffAccount={onUpdateStaffAccount}
            onDeleteStaffAccount={onDeleteStaffAccount}
            onChangeAdminEntryPasscode={onChangeAdminEntryPasscode}
            onViewAllLogs={() => openSubview("activity-log")}
            permissions={permissions}
            isAdministrator={isAdministrator}
            auditEvents={auditEvents}
            onRefreshStaffAuditEvents={onRefreshStaffAuditEvents}
          />
        )}
        <AdminNav
          page={page}
          setPage={setPage}
          availablePages={availablePages}
        />
      </div>
      {detailPage && (
        <main className="admin-content" ref={detailPageRef} tabIndex={-1}>
          {detailPage === "sessions" ? (
            <SessionViewer sessions={sessions} onBack={closeSubview} />
          ) : (
            <StaffActivityLog
              events={auditEvents}
              isAdministrator={isAdministrator}
              error=""
              view="all"
              onBack={closeSubview}
            />
          )}
        </main>
      )}
      {(previewResponse || previewTemplate) && (
        <PrintPreview
          response={previewResponse}
          template={previewTemplate}
          barangayInformation={barangayInformation}
          onClose={() => {
            setPreviewResponse(null)
            setPreviewTemplate(null)
          }}
        />
      )}
      {previewRequest && (
        <RequestPreview
          request={previewRequest}
          barangayInformation={barangayInformation}
          processedBy={activeStaffDisplayName}
          onClose={() => setPreviewRequest(null)}
          onProcessed={() => markRequestReady(previewRequest)}
        />
      )}
      {confirmExit && (
        <SessionConfirmModal
          title="Exit the admin portal?"
          description="You will return to resident services."
          confirmLabel="Exit admin portal"
          onCancel={() => setConfirmExit(false)}
          onConfirm={onExit}
        />
      )}
    </div>
  )
}
