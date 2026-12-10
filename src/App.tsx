import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import AdminPortal, {
  type CreatedAnnouncement,
  type CustomForm,
  type ResidentResponse,
  type SessionRecord,
} from "./AdminPortal"
import LoadingCoin, { type LoadingCoinPhase } from "./LoadingCoin"
import SessionConfirmModal from "./SessionConfirmModal"
import {
  createAnnouncement,
  createCustomForm,
  createFormSubmission,
  createResidentRequest,
  deleteAnnouncement,
  deleteCustomForm,
  deleteStaffAccount,
  endResidentSession,
  getCurrentSession,
  getUserRole,
  loadBarangayInformation,
  loadPublicBarangayAnnouncements,
  loadAdminData,
  loadResidentContent,
  lookupResidentRequest,
  recordStaffActivity,
  saveBarangayInformation,
  signInAdmin,
  startResidentSession,
  updateAdminEntryPasscode,
  updateAnnouncement,
  updateAnnouncementStatus,
  updateCustomForm,
  updateCustomFormStatus,
  updateStaffAccount,
  verifyAdminEntryPasscode,
} from "./lib/barriodb"
import type {
  BarangayInformation,
  ManagedContentStatus,
  ResidentFormKind,
  ResidentRequest,
  StaffPermission,
  UserRole,
} from "./lib/models"
import { getMissingRequiredRequestDetailKeys } from "./lib/requestDocumentTemplate"
import { isSupabaseConfigured, requireSupabase } from "./lib/supabase"

const assets = "/assets"

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      action: string
      callback: (token: string) => void
      "expired-callback": () => void
      "error-callback": () => void
    },
  ) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let turnstileScriptPromise: Promise<void> | null = null

function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve()
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script")
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
      script.async = true
      script.defer = true
      script.onload = () => {
        if (window.turnstile) resolve()
        else reject(new Error("Turnstile did not initialize."))
      }
      script.onerror = () => {
        script.remove()
        reject(new Error("Turnstile could not be loaded."))
      }
      document.head.append(script)
    }).catch((error: unknown) => {
      turnstileScriptPromise = null
      throw error
    })
  }
  return turnstileScriptPromise
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

function getResidentVisitToken() {
  const token = sessionStorage.getItem(visitTokenStorageKey)
  if (!token) {
    throw new Error("Your resident visit has expired. Please sign in again.")
  }
  return token
}

type Screen = "login" | "help" | "phonebook" | "home" | "documents" | "document-request" | "forms" | "complaint" | "application" | "admin-login" | "admin-portal" | "custom-form"
const screens: Screen[] = [
  "login",
  "help",
  "phonebook",
  "home",
  "documents",
  "document-request",
  "forms",
  "complaint",
  "application",
  "admin-login",
  "admin-portal",
  "custom-form",
]
type ReceiptExitPromptAction = {
  kind: "navigate"
  screen: Screen
} | {
  kind: "another-request"
  continueRequest: () => void
}
const visitTokenStorageKey = "barrio-session-token"
type FormKind = ResidentFormKind
type FormField = {
  name: string
  label: string
  type?: string
  placeholder?: string
  options?: string[]
  wide?: boolean
}
type DocumentItem = {
  name: string
  image?: string
  category: "Certificate" | "Identification" | "Clearance"
}
type RequestLookupResult = Pick<ResidentRequest, "id" | "status"> & Partial<Omit<ResidentRequest, "id" | "status">>
type LoginProfile = {
  name: string
  contact: string
  residency: string
}
const documents: DocumentItem[] = [
  {
    name: "CERTIFICATION OF AMICABLE SETTLEMENT",
    image: "607d3.png",
    category: "Certificate",
  },
  {
    name: "BARANGAY IDENTIFICATION CARD TEMPLATE",
    image: "c1663.png",
    category: "Identification",
  },
  {
    name: "CERTIFICATE OF GUARDIANSHIP",
    image: "2efec.png",
    category: "Certificate",
  },
  { name: "BARANGAY CLEARANCE", image: "f44f8.png", category: "Clearance" },
  {
    name: "CERTIFICATE OF RESIDENCY",
    image: "2be4f.png",
    category: "Certificate",
  },
  {
    name: "CERTIFICATE OF INDIGENCY",
    image: "693b8.png",
    category: "Certificate",
  },
  {
    name: "CERTIFICATE OF GOOD MORAL CHARACTER",
    image: "5364c.png",
    category: "Certificate",
  },
  {
    name: "FIRST-TIME JOBSEEKER CERTIFICATION (RA 11261)",
    image: "61fa4.png",
    category: "Certificate",
  },
  {
    name: "BARANGAY BUSINESS CLEARANCE",
    image: "5af76.png",
    category: "Clearance",
  },
  {
    name: "CERTIFICATE OF NO OBJECTION",
    image: "717e7.png",
    category: "Certificate",
  },
  { name: "OTHER DOCUMENT (PLEASE SPECIFY)", category: "Certificate" },
]

function findDocument(name: string) {
  return (
    documents.find(
      (document) =>
        document.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase(),
    ) ?? null
  )
}

function formatRequestDetailLabel(value: string) {
  return value
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (letter) => letter.toLocaleUpperCase())
}

const phonebookContacts = [
  [
    "National Emergency Hotline",
    "Emergency",
    "911",
    "911",
    "https://www.gov.ph/",
  ],
  [
    "Municipal Police Station",
    "Police",
    "(02) 8123 4601",
    "+63281234601",
    "https://pnp.gov.ph/",
  ],
  [
    "Bureau of Fire Protection",
    "Fire & Rescue",
    "(02) 8123 4602",
    "+63281234602",
    "https://bfp.gov.ph/",
  ],
  [
    "Municipal Disaster Risk Office",
    "Disaster Response",
    "(02) 8123 4603",
    "+63281234603",
    "https://ndrrmc.gov.ph/",
  ],
  [
    "Municipal Health Office",
    "Health",
    "(02) 8123 4604",
    "+63281234604",
    "https://doh.gov.ph/",
  ],
  ["Barangay Health Center", "Health", "(02) 8123 4605", "+63281234605", ""],
  [
    "Municipal Ambulance Service",
    "Medical Emergency",
    "0917 555 0120",
    "+639175550120",
    "",
  ],
  [
    "Philippine Red Cross",
    "Humanitarian Assistance",
    "143",
    "143",
    "https://redcross.org.ph/",
  ],
  [
    "Municipal Hall Information Desk",
    "Municipal Information",
    "(02) 8123 4606",
    "+63281234606",
    "https://www.gov.ph/",
  ],
  [
    "Municipal Social Welfare Office",
    "Social Services",
    "(02) 8123 4607",
    "+63281234607",
    "https://www.dswd.gov.ph/",
  ],
  [
    "Women and Children Protection Desk",
    "Protection Services",
    "0917 555 0121",
    "+639175550121",
    "https://pnp.gov.ph/",
  ],
  [
    "Municipal Civil Registry",
    "Civil Records",
    "(02) 8123 4608",
    "+63281234608",
    "https://psa.gov.ph/",
  ],
  [
    "Public Employment Service Office",
    "Employment",
    "(02) 8123 4609",
    "+63281234609",
    "https://www.dole.gov.ph/",
  ],
  [
    "Office of Senior Citizens Affairs",
    "Senior Services",
    "(02) 8123 4610",
    "+63281234610",
    "",
  ],
  [
    "Municipal Engineering Office",
    "Roads & Infrastructure",
    "(02) 8123 4611",
    "+63281234611",
    "",
  ],
  [
    "Local Water District",
    "Water Service",
    "(02) 8123 4612",
    "+63281234612",
    "",
  ],
  [
    "Electric Cooperative Hotline",
    "Power Service",
    "(02) 8123 4613",
    "+63281234613",
    "",
  ],
  [
    "PAGASA Weather Information",
    "Weather",
    "(02) 8284 0800",
    "+63282840800",
    "https://www.pagasa.dost.gov.ph/",
  ],
] as const

const serviceForms: Record<FormKind, {
  title: string
  eyebrow: string
  description: string
  reference: string
  fields: FormField[]
}> = {
  "barangay-registry": {
    title: "Barangay Registry Form",
    eyebrow: "RESIDENT PROFILE",
    description:
      "Register or update your household information in the barangay resident database.",
    reference: "REG",
    fields: [
      { name: "fullName", label: "Full name", placeholder: "Juan Dela Cruz" },
      { name: "birthDate", label: "Date of birth", type: "date" },
      {
        name: "civilStatus",
        label: "Civil status",
        options: ["Single", "Married", "Widowed", "Separated"],
      },
      {
        name: "contact",
        label: "Phone number",
        type: "tel",
        placeholder: "09XX XXX XXXX",
      },
      {
        name: "address",
        label: "Complete barangay address",
        placeholder: "House number, street, zone",
        wide: true,
      },
      {
        name: "household",
        label: "Number of household members",
        type: "number",
        placeholder: "0",
      },
    ],
  },
  "voter-registry": {
    title: "Voter’s Registry Form",
    eyebrow: "VOTER ASSISTANCE",
    description:
      "Submit your information for voter registration assistance and local precinct coordination.",
    reference: "VOT",
    fields: [
      { name: "fullName", label: "Full name", placeholder: "Juan Dela Cruz" },
      { name: "birthDate", label: "Date of birth", type: "date" },
      {
        name: "status",
        label: "Registration request",
        options: [
          "New registration",
          "Transfer",
          "Record correction",
          "Reactivation",
        ],
      },
      {
        name: "precinct",
        label: "Current precinct number",
        placeholder: "Optional",
      },
      {
        name: "address",
        label: "Current barangay address",
        placeholder: "House number, street, zone",
        wide: true,
      },
      {
        name: "contact",
        label: "Phone or email",
        placeholder: "Your preferred contact",
      },
    ],
  },
  "senior-beneficiary": {
    title: "Senior Citizen Registration",
    eyebrow: "BENEFICIARY PROGRAM",
    description:
      "Enroll a senior resident for barangay assistance, activities, and benefit notifications.",
    reference: "SEN",
    fields: [
      {
        name: "fullName",
        label: "Senior’s full name",
        placeholder: "Juan Dela Cruz",
      },
      { name: "birthDate", label: "Date of birth", type: "date" },
      { name: "osca", label: "OSCA ID number", placeholder: "If available" },
      {
        name: "contact",
        label: "Phone number",
        type: "tel",
        placeholder: "09XX XXX XXXX",
      },
      {
        name: "address",
        label: "Complete address",
        placeholder: "House number, street, zone",
        wide: true,
      },
      {
        name: "emergency",
        label: "Emergency contact",
        placeholder: "Name and phone number",
        wide: true,
      },
    ],
  },
  "inclusion-beneficiary": {
    title: "Inclusion Program Registration",
    eyebrow: "BENEFICIARY PROGRAM",
    description:
      "Request assessment for inclusion in barangay social assistance and support programs.",
    reference: "INC",
    fields: [
      {
        name: "fullName",
        label: "Applicant’s full name",
        placeholder: "Juan Dela Cruz",
      },
      { name: "birthDate", label: "Date of birth", type: "date" },
      {
        name: "program",
        label: "Program needed",
        options: [
          "Financial assistance",
          "Food support",
          "Medical assistance",
          "Livelihood",
        ],
      },
      {
        name: "income",
        label: "Monthly household income",
        type: "number",
        placeholder: "₱ 0.00",
      },
      {
        name: "address",
        label: "Complete address",
        placeholder: "House number, street, zone",
        wide: true,
      },
      {
        name: "reason",
        label: "Reason for application",
        type: "textarea",
        placeholder: "Briefly describe your current situation",
        wide: true,
      },
    ],
  },
  residency: {
    title: "Residency List Registration",
    eyebrow: "PROOF OF RESIDENCY",
    description:
      "Register for verification before completing the original documents at the barangay hall.",
    reference: "RES",
    fields: [
      { name: "fullName", label: "Full name", placeholder: "Juan Dela Cruz" },
      { name: "birthDate", label: "Date of birth", type: "date" },
      {
        name: "moveInDate",
        label: "Date residency started",
        type: "date",
      },
      {
        name: "contact",
        label: "Phone number",
        type: "tel",
        placeholder: "09XX XXX XXXX",
      },
      {
        name: "address",
        label: "Complete barangay address",
        placeholder: "House number, street, zone",
        wide: true,
      },
      {
        name: "proof",
        label: "Available proof of residency",
        options: [
          "Utility bill",
          "Lease agreement",
          "Government ID",
          "Barangay endorsement",
        ],
        wide: true,
      },
    ],
  },
  "feedback-personal": {
    title: "Submit personal feedback",
    eyebrow: "RESIDENT FEEDBACK",
    description:
      "Share a suggestion or experience and allow the barangay team to follow up with you.",
    reference: "FBP",
    fields: [
      { name: "fullName", label: "Full name", placeholder: "Juan Dela Cruz" },
      {
        name: "contact",
        label: "Email or phone number",
        placeholder: "Your preferred contact",
      },
      {
        name: "topic",
        label: "Feedback topic",
        options: [
          "Barangay service",
          "Staff assistance",
          "Facilities",
          "Digital services",
          "Other",
        ],
      },
      {
        name: "rating",
        label: "Overall experience",
        options: ["Excellent", "Good", "Fair", "Needs improvement"],
      },
      {
        name: "feedback",
        label: "Your feedback",
        type: "textarea",
        placeholder: "Tell us what worked well or what could be improved",
        wide: true,
      },
    ],
  },
  "feedback-private": {
    title: "Submit private feedback",
    eyebrow: "PRIVATE FEEDBACK",
    description:
      "Send feedback without including your name or contact details. Your response will be reviewed privately.",
    reference: "FBV",
    fields: [
      {
        name: "topic",
        label: "Feedback topic",
        options: [
          "Barangay service",
          "Staff assistance",
          "Facilities",
          "Digital services",
          "Other",
        ],
      },
      {
        name: "rating",
        label: "Overall experience",
        options: ["Excellent", "Good", "Fair", "Needs improvement"],
      },
      {
        name: "feedback",
        label: "Your feedback",
        type: "textarea",
        placeholder:
          "Share your feedback. Do not include identifying information.",
        wide: true,
      },
    ],
  },
}

function getDocumentRequirements(document: DocumentItem) {
  const requirements = [
    "Valid government-issued ID",
    "Proof of barangay residency",
  ]

  if (document.name.includes("AMICABLE SETTLEMENT")) {
    return [
      "Barangay case or settlement number",
      "Valid ID of the requesting party",
      "Written authorization if requested by a representative",
    ]
  }
  if (document.category === "Identification") {
    return [
      "Recent 1×1 identification photo",
      "Birth certificate or valid government ID",
      "Proof of barangay residency",
    ]
  }
  if (document.name.includes("GUARDIANSHIP")) {
    return [
      "Birth certificate of the minor",
      "Valid ID of the guardian",
      "Proof of relationship or custody",
    ]
  }
  if (document.name.includes("INDIGENCY")) {
    return [...requirements, "Statement of purpose or requesting agency"]
  }
  if (document.name.includes("BUSINESS CLEARANCE")) {
    return [
      "DTI or SEC registration",
      "Lease contract or proof of business address",
      "Previous barangay clearance, if renewing",
    ]
  }
  if (document.name.includes("FIRST-TIME JOBSEEKER")) {
    return [
      "Valid ID or birth certificate",
      "Proof of residency for at least six months",
      "Oath of undertaking",
    ]
  }
  if (document.name.includes("NO OBJECTION")) {
    return [...requirements, "Letter explaining the activity or project"]
  }
  return requirements
}

function Brand({ large = false }: { large?: boolean }) {
  return (
    <div className={large ? "brand brand--large" : "brand"}>
      <img src={`${assets}/8b159.svg`} alt="" />
      <span>
        ARR
        <br />
        .IO
      </span>
    </div>
  )
}

function Header({
  dark,
  onToggleTheme,
  onAdmin,
}: {
  dark: boolean
  onToggleTheme: () => void
  onAdmin: () => void
}) {
  return (
    <header className="topbar">
      <button
        className="round-control"
        onClick={onToggleTheme}
        aria-label="Toggle color theme"
      >
        <img src={`${assets}/${dark ? "e78e5.svg" : "ce74c.svg"}`} alt="" />
      </button>
      <Brand />
      <button
        className="round-control"
        onClick={onAdmin}
        aria-label="Open admin login"
      >
        <img className="profile-icon" src={`${assets}/f5cb5.png`} alt="" />
      </button>
    </header>
  )
}

function BottomNav({
  current,
  navigate,
}: {
  current: Screen
  navigate: (screen: Screen) => void
}) {
  return (
    <nav className="bottom-nav" aria-label="Primary navigation">
      <button
        className={current === "home" ? "active" : ""}
        onClick={() => navigate("home")}
      >
        HOME
      </button>
      <button
        className={
          current === "documents" || current === "document-request"
            ? "active"
            : ""
        }
        onClick={() => navigate("documents")}
      >
        REQUEST
      </button>
      <button
        className={
          current === "forms" ||
          current === "complaint" ||
          current === "application" ||
          current === "custom-form"
            ? "active"
            : ""
        }
        onClick={() => navigate("forms")}
      >
        FORMS
      </button>
    </nav>
  )
}

function Login({
  onLogin,
  onHelp,
  onPhonebook,
  onAdmin,
  information,
  announcements,
  onLoadInformation,
}: {
  onLogin: (profile: LoginProfile) => Promise<void>
  onHelp: () => void
  onPhonebook: () => void
  onAdmin: () => void
  information: BarangayInformation | null
  announcements: CreatedAnnouncement[]
  onLoadInformation: () => Promise<BarangayInformation>
}) {
  const [name, setName] = useState("")
  const [contact, setContact] = useState("")
  const [residency, setResidency] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [informationOpen, setInformationOpen] = useState(false)
  const [cascadeComplete, setCascadeComplete] = useState(false)
  const [informationClosing, setInformationClosing] = useState(false)
  const [loginReturning, setLoginReturning] = useState(false)
  const [informationLoading, setInformationLoading] = useState(false)
  const [informationError, setInformationError] = useState("")
  const cascadeTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (cascadeTimer.current !== null) {
        window.clearTimeout(cascadeTimer.current)
      }
    },
    [],
  )

  async function toggleInformation() {
    if (informationOpen) {
      if (informationClosing || loginReturning) return
      setInformationClosing(true)
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches
      cascadeTimer.current = window.setTimeout(() => {
        setInformationOpen(false)
        setCascadeComplete(false)
        setInformationClosing(false)
        setLoginReturning(true)
        cascadeTimer.current = window.setTimeout(() => {
          setLoginReturning(false)
          cascadeTimer.current = null
        }, reducedMotion ? 0 : 800)
      }, reducedMotion ? 0 : 650)
      return
    }

    setInformationOpen(true)
    setCascadeComplete(false)
    setInformationClosing(false)
    const cascadeDuration = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches
      ? 0
      : 800
    cascadeTimer.current = window.setTimeout(() => {
      setCascadeComplete(true)
      cascadeTimer.current = null
    }, cascadeDuration)
    if (information || informationLoading) return

    setInformationLoading(true)
    setInformationError("")
    try {
      await onLoadInformation()
    } catch (reason) {
      setInformationError(
        reason instanceof Error
          ? reason.message
          : "Could not load barangay information.",
      )
    } finally {
      setInformationLoading(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError("")
    setBusy(true)
    try {
      await onLogin({ name, contact, residency })
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not start a resident session.",
      )
    } finally {
      setBusy(false)
    }
  }

  const visibleBarangayAnnouncements = announcements.filter(
    (announcement) => announcement.status !== "trash",
  )

  return (
    <main
      className={`login-page${informationOpen ? " login-page--information-open" : ""}${informationOpen && !cascadeComplete ? " login-page--information-cascading" : ""}${informationClosing ? " login-page--information-closing" : ""}${loginReturning ? " login-page--login-returning" : ""}`}
    >
      <button
        className="barangay-information-entry"
        type="button"
        disabled={
          informationClosing ||
          loginReturning ||
          (informationOpen && !cascadeComplete)
        }
        aria-expanded={informationOpen}
        aria-controls="barangay-information-page"
        onClick={() => void toggleInformation()}
      >
        {informationOpen && cascadeComplete
          ? "Back to Log-in"
          : "Barangay Information"}
      </button>
      {informationOpen && cascadeComplete && (
        <section
          className="barangay-information-page"
          id="barangay-information-page"
          aria-labelledby="barangay-information-title"
        >
          <div className="barangay-information-heading">
            <span>YOUR COMMUNITY</span>
            <h1 id="barangay-information-title">Barangay Information</h1>
            <p>Meet your barangay officials and learn about our community.</p>
          </div>
          {informationLoading ? (
            <p className="barangay-information-state" role="status">
              Loading barangay information…
            </p>
          ) : informationError ? (
            <p className="barangay-information-state" role="alert">
              {informationError}
            </p>
          ) : information ? (
            <div className="barangay-information-sections">
              <section
                className="barangay-information-section"
                aria-labelledby="barangay-officials-title"
              >
                <h2 id="barangay-officials-title">Barangay Officials</h2>
                {information.officials.length ? (
                  <div className="barangay-officials-grid">
                    {information.officials.map((official) => (
                      <article
                        className="barangay-official-card"
                        key={official.id}
                      >
                        {official.photoUrl ? (
                          <img
                            src={official.photoUrl}
                            alt={`${official.name} profile`}
                          />
                        ) : (
                          <span className="barangay-official-avatar" aria-hidden>
                            {official.name.trim().charAt(0).toUpperCase()}
                          </span>
                        )}
                        <div>
                          <h3>{official.name}</h3>
                          <p className="barangay-official-position">
                            {official.position}
                          </p>
                          {official.bio && <p>{official.bio}</p>}
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="barangay-information-empty">
                    Barangay officials will be listed here.
                  </p>
                )}
              </section>
              <section
                className="barangay-information-section"
                aria-labelledby="about-barangay-title"
              >
                <h2 id="about-barangay-title">About Barangay</h2>
                <div className="barangay-about-copy">
                  {information.aboutText}
                </div>
              </section>
              <section
                className="barangay-information-section"
                aria-labelledby="barangay-announcements-title"
              >
                <h2 id="barangay-announcements-title">Announcements</h2>
                {visibleBarangayAnnouncements.length ? (
                  <div className="announcements barangay-page-announcements">
                    {visibleBarangayAnnouncements.map((announcement) => (
                      <article
                        className={`announcement-card${announcement.status === "disabled" ? " announcement-card--disabled" : ""}`}
                        key={announcement.id ?? announcement.title}
                      >
                        {announcement.image && (
                          <img
                            className="announcement-image"
                            src={announcement.image}
                            alt=""
                          />
                        )}
                        <div>
                          <time>{announcement.date}</time>
                          <span>{announcement.tag}</span>
                          {announcement.status === "disabled" && (
                            <span className="announcement-status-badge">
                              Disabled
                            </span>
                          )}
                        </div>
                        <h3>{announcement.title}</h3>
                        <p>{announcement.body}</p>
                        {announcement.externalUrl &&
                          (announcement.status === "disabled" ? (
                            <span className="announcement-form-link announcement-form-link--disabled">
                              Link unavailable
                            </span>
                          ) : (
                            <a
                              className="announcement-form-link"
                              href={announcement.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Open link
                            </a>
                          ))}
                        {(announcement.linkedFormKind ||
                          announcement.linkedFormId) && (
                          <p className="barangay-announcement-form-note">
                            {announcement.status === "disabled"
                              ? "This announcement is currently disabled."
                              : "Sign in to open the linked resident form."}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="barangay-information-empty">
                    No announcements have been published yet.
                  </p>
                )}
              </section>
            </div>
          ) : null}
        </section>
      )}
      <div
        className={`login-scene${cascadeComplete ? " login-scene--hidden" : ""}`}
        inert={informationOpen || loginReturning}
        aria-hidden={informationOpen || loginReturning}
      >
        <div className="hall-photo" />
        <section className="login-panel">
          <div className="login-quick-actions">
            <button
              className="phonebook-entry-button"
              type="button"
              onClick={onPhonebook}
              aria-label="Open emergency phone directory"
            >
              <span>
                <img src={`${assets}/phone-handset.svg`} alt="" />
              </span>
              <b>Contacts</b>
            </button>
            <button
              className="phonebook-entry-button"
              type="button"
              onClick={onAdmin}
              aria-label="Admin login"
            >
              <span>
                <img src={`${assets}/f5cb5.png`} alt="" />
              </span>
              <b>Admin</b>
            </button>
          </div>
          <Brand large />
          <form className="login-form" onSubmit={submit}>
            <label>
              Name:
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </label>
            <label>
              Phone / Email:
              <input
                value={contact}
                onChange={(event) => setContact(event.target.value)}
                required
              />
            </label>
            <label>
              Residency:
              <textarea
                value={residency}
                onChange={(event) => setResidency(event.target.value)}
                required
              />
            </label>
            {error && (
              <p className="login-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="black-pill"
              type="submit"
              disabled={busy}
              aria-busy={busy}
              aria-label={busy ? "Starting resident session" : undefined}
            >
              {busy ? <LoadingCoin size="inline" /> : "Log-in"}
            </button>
            <small>
              This is for recording purposes only
              <br />
              Please make sure information is correct
            </small>
            <div className="login-support-links">
              <button className="help-link" type="button" onClick={onHelp}>
                Ask for help
              </button>
            </div>
          </form>
        </section>
      </div>
    </main>
  )
}

function TurnstileChallenge({
  onToken,
  resetSignal,
}: {
  onToken: (token: string) => void
  resetSignal: number
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetIdRef = useRef<string | null>(null)
  const onTokenRef = useRef(onToken)
  const [message, setMessage] = useState("")
  const [isLoading, setIsLoading] = useState(true)
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY

  onTokenRef.current = onToken

  useEffect(() => {
    if (!siteKey) {
      setIsLoading(false)
      setMessage(
        "Security verification is not configured. Contact the project administrator.",
      )
      return
    }

    let cancelled = false
    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action: "public_help",
          callback: (token) => {
            onTokenRef.current(token)
            setIsLoading(false)
            setMessage("")
          },
          "expired-callback": () => {
            onTokenRef.current("")
            setIsLoading(false)
            setMessage("The security check expired. Complete it again.")
          },
          "error-callback": () => {
            onTokenRef.current("")
            setIsLoading(false)
            setMessage("The security check failed to load. Try again.")
          },
        })
        setIsLoading(false)
        setMessage("")
      })
      .catch(() => {
        if (!cancelled) {
          setIsLoading(false)
          setMessage(
            "The security check could not load. Refresh and try again.",
          )
        }
      })

    return () => {
      cancelled = true
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current)
        widgetIdRef.current = null
      }
    }
  }, [siteKey])

  useEffect(() => {
    if (resetSignal === 0) return
    onTokenRef.current("")
    if (widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current)
    }
  }, [resetSignal])

  return (
    <div className="turnstile-challenge">
      {siteKey && <div ref={containerRef} />}
      {isLoading ? (
        <p
          className="turnstile-loading"
          role="status"
          aria-label="Loading security verification"
        >
          <LoadingCoin size="inline" />
        </p>
      ) : (
        message && <p role="status">{message}</p>
      )}
    </div>
  )
}

function HelpPage({
  onBack,
  onSubmit,
}: {
  onBack: () => void
  onSubmit: (
    response: ResidentResponse,
    turnstileToken: string,
  ) => Promise<void>
}) {
  const [submitted, setSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const [saving, setSaving] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState("")
  const [resetSignal, setResetSignal] = useState(0)
  const [referenceCode, setReferenceCode] = useState(
    () => `BRR-HLP-${String(Date.now()).slice(-5)}`,
  )

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!turnstileToken) {
      setSubmitError("Complete the security check before sending your request.")
      return
    }
    const data = new FormData(event.currentTarget as HTMLFormElement)
    setSaving(true)
    setSubmitError("")
    try {
      await onSubmit(
        {
          id: referenceCode,
          form: "Ask for Help",
          resident: String(data.get("fullName")),
          submitted: new Date().toLocaleDateString(),
          answers: [
            ["Full name", String(data.get("fullName"))],
            ["Phone or email", String(data.get("contact"))],
            ["Concern type", String(data.get("topic"))],
            ["How can we help?", String(data.get("message"))],
          ],
        },
        turnstileToken,
      )
      setSubmitted(true)
    } catch (error) {
      setSubmitError(
        errorMessage(error, "Could not send your support request."),
      )
    } finally {
      setSaving(false)
      setTurnstileToken("")
      setResetSignal((signal) => signal + 1)
    }
  }

  return (
    <main className="login-page help-page">
      <div className="hall-photo" />
      <section className="help-panel">
        <div className="help-page-header">
          <button onClick={onBack}>← Back to login</button>
          <Brand large />
          <span>RESIDENT SUPPORT</span>
          <h1>How can we help?</h1>
          <p>
            Find a quick answer, contact the barangay, or send a support
            request.
          </p>
        </div>

        <section className="help-section">
          <div className="help-section-title">
            <span>QUICK ANSWERS</span>
            <h2>Frequently asked questions</h2>
          </div>
          <div className="faq-list">
            <details>
              <summary>How do I track a document request?</summary>
              <p>
                Enter the reference number from your confirmation page in the
                request lookup on Resident Home.
              </p>
            </details>
            <details>
              <summary>What should I bring when claiming a document?</summary>
              <p>
                Bring a valid ID, your request reference, and the original
                requirements listed during your application.
              </p>
            </details>
            <details>
              <summary>Can another person claim my document?</summary>
              <p>
                Yes, when permitted. Your representative should bring an
                authorization letter and valid IDs for both parties.
              </p>
            </details>
            <details>
              <summary>How long does processing usually take?</summary>
              <p>
                Processing depends on the document and completeness of
                requirements. Track the reference for current status.
              </p>
            </details>
          </div>
        </section>

        <section className="help-section">
          <div className="help-section-title">
            <span>CONTACTS</span>
            <h2>Talk to the barangay</h2>
          </div>
          <div className="help-contacts">
            <article>
              <b>Resident Service Desk</b>
              <span>(02) 8123 4501</span>
              <p>services@barrio.local</p>
            </article>
            <article>
              <b>Barangay Records Office</b>
              <span>(02) 8123 4502</span>
              <p>records@barrio.local</p>
            </article>
            <article>
              <b>Emergency Assistance</b>
              <span>0917 555 0110</span>
              <p>Available 24 hours</p>
            </article>
          </div>
        </section>

        <section className="help-section permanent-help-form">
          <div className="help-section-title">
            <span>PERMANENT SUPPORT FORM</span>
            <h2>Ask for help</h2>
            <p>
              You can send a request without starting a resident visit. Your
              message goes directly to the permanent admin support table.
            </p>
          </div>
          {submitted ? (
            <div className="help-success">
              <b>Support request received</b>
              <strong>{referenceCode}</strong>
              <p>The barangay team can now review your request.</p>
              <button
                onClick={() => {
                  setReferenceCode(`BRR-HLP-${String(Date.now()).slice(-5)}`)
                  setSubmitted(false)
                  setResetSignal((signal) => signal + 1)
                }}
              >
                Send another request
              </button>
            </div>
          ) : (
            <form className="help-request-form" onSubmit={submit}>
              {submitError && <p role="alert">{submitError}</p>}
              <label>
                Full name
                <input
                  name="fullName"
                  placeholder="Enter your name"
                  maxLength={120}
                  required
                />
              </label>
              <label>
                Phone or email
                <input
                  name="contact"
                  placeholder="How should we contact you?"
                  maxLength={200}
                  required
                />
              </label>
              <label>
                Concern type
                <select name="topic" defaultValue="" required>
                  <option value="" disabled>
                    Select a concern
                  </option>
                  <option>Login assistance</option>
                  <option>Document request</option>
                  <option>Form or registration</option>
                  <option>Technical issue</option>
                  <option>Other</option>
                </select>
              </label>
              <label>
                How can we help?
                <textarea
                  name="message"
                  placeholder="Describe what you need help with"
                  maxLength={3000}
                  required
                />
              </label>
              <TurnstileChallenge
                onToken={setTurnstileToken}
                resetSignal={resetSignal}
              />
              <button
                disabled={saving || !turnstileToken}
                aria-busy={saving}
                aria-label={saving ? "Sending support request" : undefined}
              >
                {saving ? (
                  <LoadingCoin size="inline" />
                ) : (
                  "Send support request"
                )}
              </button>
            </form>
          )}
        </section>
      </section>
    </main>
  )
}

function PhonebookPage({ onBack }: { onBack: () => void }) {
  const [query, setQuery] = useState("")
  const filteredContacts = phonebookContacts.filter((contact) =>
    `${contact[0]} ${contact[1]}`
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  )

  return (
    <main className="login-page phonebook-page">
      <div className="hall-photo" />
      <section className="phonebook-panel">
        <div className="phonebook-header">
          <button onClick={onBack}>← Back to login</button>
          <Brand large />
          <span>PUBLIC DIRECTORY</span>
          <h1>Emergency & information phonebook</h1>
          <p>
            Quickly call local response units or open official information
            websites.
          </p>
        </div>
        <label className="phonebook-search">
          Search the directory
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search police, health, municipal services..."
          />
        </label>
        <p className="phonebook-note">
          Local municipal numbers shown here are sample directory information
          and should be verified before deployment.
        </p>
        <section className="phonebook-grid">
          {filteredContacts.map((contact, index) => (
            <article key={contact[0]}>
              <div className="phonebook-number">
                {String(index + 1).padStart(2, "0")}
              </div>
              <div>
                <span>{contact[1]}</span>
                <h2>{contact[0]}</h2>
                <a href={`tel:${contact[3]}`}>{contact[2]}</a>
              </div>
              <div className="phonebook-actions">
                <a href={`tel:${contact[3]}`}>Call</a>
                {contact[4] && (
                  <a href={contact[4]} target="_blank" rel="noreferrer">
                    Website
                  </a>
                )}
              </div>
            </article>
          ))}
        </section>
        {filteredContacts.length === 0 && (
          <p className="phonebook-empty">No matching contacts found.</p>
        )}
      </section>
    </main>
  )
}

function Home({
  navigate,
  onTerminateSession,
  announcementItems,
  customForms,
  onOpenAnnouncementForm,
  onLookupRequest,
  onResubmitRequest,
}: {
  navigate: (screen: Screen) => void
  onTerminateSession: () => void
  announcementItems: CreatedAnnouncement[]
  customForms: CustomForm[]
  onOpenAnnouncementForm: (formKind?: ResidentFormKind, formId?: string) => void
  onLookupRequest: (
    referenceCode: string,
  ) => Promise<RequestLookupResult | null>
  onResubmitRequest: (request: ResidentRequest) => void
}) {
  const [reference, setReference] = useState("")
  const [message, setMessage] = useState("")
  const [foundRequest, setFoundRequest] = useState<RequestLookupResult | null>(
    null,
  )
  const [searching, setSearching] = useState(false)
  const [confirmTerminate, setConfirmTerminate] = useState(false)

  async function findRequest(event: FormEvent) {
    event.preventDefault()
    const code = reference.trim().toUpperCase()
    if (!code) {
      setFoundRequest(null)
      setMessage("Enter your reference code.")
      return
    }
    setSearching(true)
    setFoundRequest(null)
    setMessage("")
    try {
      const request = await onLookupRequest(code)
      if (request) setFoundRequest(request)
      else setMessage("No request was found for that reference code.")
    } catch (error) {
      setMessage(errorMessage(error, "Could not look up that request."))
    } finally {
      setSearching(false)
    }
  }

  function startResubmission(request: RequestLookupResult) {
    const document = request.document ? findDocument(request.document) : null
    if (
      !document ||
      typeof request.resident !== "string" ||
      typeof request.copies !== "number"
    ) {
      return
    }
    onResubmitRequest({
      id: request.id,
      resident: request.resident,
      document: document.name,
      submitted: request.submitted ?? "",
      copies: request.copies,
      status: request.status,
      details: request.details ?? [],
    })
  }

  const visibleAnnouncementItems = announcementItems.filter(
    (item) => item.status !== "trash",
  )

  return (
    <main className="screen-content home-page">
      <section className="quick-actions">
        <button onClick={() => navigate("documents")}>
          <span className="quick-action-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path
                d="M7 3.75h7.5L19 8.25v12A1.75 1.75 0 0 1 17.25 22h-10A1.75 1.75 0 0 1 5.5 20.25v-14A2.5 2.5 0 0 1 8 3.75Z"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
              />
              <path
                d="M14 4v4.5h4.5M9 13h6M9 16.5h6"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="quick-action-copy">
            <strong>Request a document</strong>
            <small>Browse available services</small>
          </span>
          <span className="quick-action-arrow" aria-hidden="true">
            →
          </span>
        </button>
        <button onClick={() => navigate("forms")}>
          <span className="quick-action-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <rect
                x="5.5"
                y="3.5"
                width="13"
                height="17"
                rx="2"
                stroke="currentColor"
                strokeWidth="1.7"
              />
              <path
                d="M9 8h6M9 12h6M9 16h3"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span className="quick-action-copy">
            <strong>Forms &amp; services</strong>
            <small>Apply or register online</small>
          </span>
          <span className="quick-action-arrow" aria-hidden="true">
            →
          </span>
        </button>
      </section>
      <button
        className="terminate-session"
        onClick={() => setConfirmTerminate(true)}
      >
        Terminate session
      </button>
      <form className="reference-search" onSubmit={findRequest}>
        <label htmlFor="reference">
          Find request form here
          <small>Use reference code given</small>
        </label>
        <div>
          <input
            id="reference"
            value={reference}
            onChange={(event) => {
              setReference(event.target.value)
              setFoundRequest(null)
              setMessage("")
            }}
          />
          <button aria-label="Search reference code" disabled={searching}>
            <img src={`${assets}/a0b4d.svg`} alt="" />
          </button>
        </div>
        {message && (
          <p className="search-message" role="status">
            {message}
          </p>
        )}
        {foundRequest && (
          <article className="request-lookup-card" aria-live="polite">
            <header>
              <span>DOCUMENT REQUEST</span>
              <strong>{foundRequest.id}</strong>
            </header>
            <div className="request-lookup-summary">
              <div>
                <small>REQUESTED DOCUMENT</small>
                <b>{foundRequest.document ?? "Details pending update"}</b>
              </div>
              <span
                className={`request-lookup-status request-lookup-status--${foundRequest.status
                  .toLowerCase()
                  .replace(/ /g, "-")}`}
              >
                {foundRequest.status}
              </span>
            </div>
            {foundRequest.resident ||
            foundRequest.submitted ||
            foundRequest.copies !== undefined ||
            foundRequest.details ? (
              <dl>
                {foundRequest.resident && (
                  <div>
                    <dt>Resident</dt>
                    <dd>{foundRequest.resident}</dd>
                  </div>
                )}
                {foundRequest.submitted && (
                  <div>
                    <dt>Submitted</dt>
                    <dd>{foundRequest.submitted}</dd>
                  </div>
                )}
                {foundRequest.copies !== undefined && (
                  <div>
                    <dt>Copies</dt>
                    <dd>{foundRequest.copies}</dd>
                  </div>
                )}
                {foundRequest.details?.map(([label, value]) => (
                  <div key={label}>
                    <dt>
                      {label === "neededBy"
                        ? "Reference Code"
                        : formatRequestDetailLabel(label)}
                    </dt>
                    <dd>
                      {label === "neededBy" ? foundRequest.id : value || "—"}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="request-lookup-details-pending">
                The request status is available. Full request details will
                appear after the service update is deployed.
              </p>
            )}
            {(foundRequest.status === "Cancelled" ||
              foundRequest.status === "Unavailable") && (
              <footer>
                <p>
                  This request was {foundRequest.status.toLocaleLowerCase()}.
                  You can start a new request with the saved details.
                </p>
                {foundRequest.document &&
                findDocument(foundRequest.document) &&
                typeof foundRequest.resident === "string" &&
                typeof foundRequest.copies === "number" ? (
                  <button
                    type="button"
                    onClick={() => startResubmission(foundRequest)}
                  >
                    Resubmit request
                  </button>
                ) : (
                  <p>
                    {foundRequest.document &&
                    !findDocument(foundRequest.document)
                      ? "This document is no longer in the request list. Browse available documents to start a new request."
                      : "Full request information is needed before this request can be prefilled for resubmission."}
                  </p>
                )}
              </footer>
            )}
          </article>
        )}
      </form>
      <h1 className="section-heading">Announcements</h1>
      <section className="announcements">
        {visibleAnnouncementItems.map((item) => {
          const linkedCustomForm = item.linkedFormId
            ? customForms.find(
                (form) => String(form.id) === item.linkedFormId,
              )
            : undefined
          const hasLinkedForm =
            item.linkedFormKind !== undefined || Boolean(linkedCustomForm)
          const actionDisabled =
            item.status === "disabled" ||
            linkedCustomForm?.status === "disabled"

          return (
            <article
              className={`announcement-card${item.status === "disabled" ? " announcement-card--disabled" : ""}`}
              key={item.id ?? item.title}
            >
              {item.image && (
                <img className="announcement-image" src={item.image} alt="" />
              )}
              <div>
                <time>{item.date}</time>
                <span>{item.tag}</span>
                {item.status === "disabled" && (
                  <span className="announcement-status-badge">Disabled</span>
                )}
              </div>
              <h2>{item.title}</h2>
              <p>{item.body}</p>
              {hasLinkedForm && (
                <button
                  className="announcement-form-link"
                  disabled={actionDisabled}
                  onClick={() =>
                    onOpenAnnouncementForm(
                      item.linkedFormKind,
                      item.linkedFormId,
                    )
                  }
                >
                  {actionDisabled
                    ? "Unavailable"
                    : item.linkedFormKind?.startsWith("feedback")
                      ? "Open form"
                      : "Register"}
                </button>
              )}
              {item.externalUrl &&
                (item.status === "disabled" ? (
                  <span className="announcement-form-link announcement-form-link--disabled">
                    Link unavailable
                  </span>
                ) : (
                  <a
                    className="announcement-form-link"
                    href={item.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open link
                  </a>
                ))}
            </article>
          )
        })}
      </section>
      {confirmTerminate && (
        <SessionConfirmModal
          title="Terminate this session?"
          description="You will be signed out and returned to the resident login page."
          confirmLabel="Terminate session"
          onCancel={() => setConfirmTerminate(false)}
          onConfirm={onTerminateSession}
        />
      )}
    </main>
  )
}

function Documents({
  onRequest,
}: {
  onRequest: (document: DocumentItem) => void
}) {
  const [selected, setSelected] = useState<DocumentItem | null>(documents[0])
  const [category, setCategory] = useState("All")
  const [menuOpen, setMenuOpen] = useState(false)
  const touchStartX = useRef<number | null>(null)
  const filtered = useMemo(
    () =>
      documents.filter(
        (document) => category === "All" || document.category === category,
      ),
    [category],
  )
  const selectedIndex = selected
    ? filtered.findIndex((document) => document.name === selected.name)
    : -1

  function navigateDocument(direction: -1 | 1) {
    if (selectedIndex < 0) return
    const nextIndex = Math.min(
      Math.max(selectedIndex + direction, 0),
      filtered.length - 1,
    )
    setSelected(filtered[nextIndex])
  }

  function finishSwipe(endX: number) {
    if (touchStartX.current === null) return

    const distance = endX - touchStartX.current
    touchStartX.current = null

    if (Math.abs(distance) < 45) return
    navigateDocument(distance < 0 ? 1 : -1)
  }

  return (
    <main
      className={
        selected
          ? "screen-content document-page document-page--preview"
          : "screen-content document-page"
      }
    >
      <div className="document-toolbar">
        {selected && (
          <button
            className="go-back"
            type="button"
            aria-label="Back to documents"
            onClick={() => setSelected(null)}
          >
            ← Back
          </button>
        )}
        <div className="type-filter">
          <button onClick={() => setMenuOpen(!menuOpen)}>Type ▼</button>
          {menuOpen && (
            <div>
              {["All", "Certificate", "Identification", "Clearance"].map(
                (option) => (
                  <button
                    key={option}
                    onClick={() => {
                      setCategory(option)
                      setMenuOpen(false)
                      setSelected(null)
                    }}
                  >
                    {option}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      </div>

      {selected ? (
        <section
          className="document-detail"
          onTouchStart={(event) => {
            touchStartX.current = event.touches[0].clientX
          }}
          onTouchEnd={(event) => finishSwipe(event.changedTouches[0].clientX)}
          onTouchCancel={() => {
            touchStartX.current = null
          }}
        >
          {selected.image ? (
            <img src={`${assets}/${selected.image}`} alt={selected.name} />
          ) : (
            <div className="blank-document" />
          )}
          <h1>{selected.name}</h1>
          <div className="document-navigation">
            <button
              type="button"
              aria-label="Previous document"
              disabled={selectedIndex <= 0}
              onClick={() => navigateDocument(-1)}
            >
              ‹
            </button>
            <button
              className="request-document-action"
              onClick={() => onRequest(selected)}
            >
              Request this document
            </button>
            <button
              type="button"
              aria-label="Next document"
              disabled={
                selectedIndex < 0 || selectedIndex >= filtered.length - 1
              }
              onClick={() => navigateDocument(1)}
            >
              ›
            </button>
          </div>
        </section>
      ) : (
        <section className="document-grid">
          {filtered.map((document) => (
            <button
              key={document.name}
              onClick={() => {
                setSelected(document)
              }}
            >
              {document.image ? (
                <img src={`${assets}/${document.image}`} alt="" />
              ) : (
                <div className="blank-document" />
              )}
              <span>{document.name}</span>
            </button>
          ))}
        </section>
      )}
    </main>
  )
}

function Forms({
  onComplaint,
  onOpenForm,
  customForms,
  onOpenCustomForm,
}: {
  onComplaint: () => void
  onOpenForm: (kind: FormKind) => void
  customForms: CustomForm[]
  onOpenCustomForm: (form: CustomForm) => void
}) {
  const visibleCustomForms = customForms.filter(
    (form) => form.status !== "trash",
  )

  return (
    <main className="screen-content forms-page">
      <section className="forms-intro">
        <span>BARANGAY E-SERVICES</span>
        <h1>Forms & registration</h1>
        <p>
          Start an application online. You’ll receive a reference number after
          submitting.
        </p>
      </section>
      <section className="form-option complaint-option">
        <div className="form-option-heading">
          <div>
            <span>REPORT & SUPPORT</span>
            <h2>Raise a complaint</h2>
          </div>
          <b>01</b>
        </div>
        <p>Choose the type of concern you would like the barangay to review.</p>
        <div>
          <button onClick={onComplaint}>
            <img src={`${assets}/4d322.png`} alt="" />
            <span>
              Personal <b>Private concern</b>
            </span>
          </button>
          <button onClick={onComplaint}>
            <img src={`${assets}/3ffc1.png`} alt="" />
            <span>
              Public <b>Community concern</b>
            </span>
          </button>
        </div>
      </section>
      <FormOption
        number="02"
        eyebrow="RESIDENT PROFILE"
        title="Barangay Registry Form"
        description="Add or update a resident and household record."
        action="Fill up residency registration"
        onClick={() => onOpenForm("barangay-registry")}
      />
      <FormOption
        number="03"
        eyebrow="VOTER ASSISTANCE"
        title="Voter’s Registry Form"
        description="Get assistance with local voter registration."
        action="Register for voting"
        onClick={() => onOpenForm("voter-registry")}
      />
      <FormOption
        number="04"
        eyebrow="SOCIAL SERVICES"
        title="Beneficiary Program"
        description="Apply for senior or social inclusion services."
        action="Register for Senior"
        onClick={() => onOpenForm("senior-beneficiary")}
        secondAction="Register for inclusion"
        onSecondClick={() => onOpenForm("inclusion-beneficiary")}
      />
      <FormOption
        number="05"
        eyebrow="RESIDENCY VERIFICATION"
        title="Residency List"
        description="Pre-register before presenting documents at the hall."
        action="Register residency"
        onClick={() => onOpenForm("residency")}
      />
      <FormOption
        number="06"
        eyebrow="HELP US IMPROVE"
        title="Submit feedback"
        description="Tell us about your experience with barangay services."
        action="Personal feedback"
        onClick={() => onOpenForm("feedback-personal")}
        secondAction="Private feedback"
        onSecondClick={() => onOpenForm("feedback-private")}
      />
      {visibleCustomForms.map((form, index) => (
        <FormOption
          key={form.id}
          number={String(index + 7).padStart(2, "0")}
          eyebrow="BARANGAY CUSTOM FORM"
          title={form.title}
          description={
            form.description || "Complete this barangay form online."
          }
          action={form.status === "disabled" ? "Unavailable" : "Fill up form"}
          disabled={form.status === "disabled"}
          onClick={() => {
            if (form.status === "active") onOpenCustomForm(form)
          }}
        />
      ))}
    </main>
  )
}

function FormOption({
  number,
  eyebrow,
  title,
  description,
  action,
  onClick,
  secondAction,
  onSecondClick,
  disabled = false,
}: {
  number: string
  eyebrow: string
  title: string
  description: string
  action: string
  onClick: () => void
  secondAction?: string
  onSecondClick?: () => void
  disabled?: boolean
}) {
  return (
    <section className={`form-option${disabled ? " form-option--disabled" : ""}`}>
      <div className="form-option-heading">
        <div>
          <span>{eyebrow}</span>
          <h2>{title}</h2>
        </div>
        <b>{number}</b>
      </div>
      <p>{description}</p>
      <button onClick={onClick} disabled={disabled}>
        {action}
        <span aria-hidden>→</span>
      </button>
      {secondAction && (
        <button onClick={onSecondClick}>
          {secondAction}
          <span aria-hidden>→</span>
        </button>
      )}
    </section>
  )
}

function ApplicationForm({
  kind,
  onBack,
  returnLabel,
  onSubmitResponse,
}: {
  kind: FormKind
  onBack: () => void
  returnLabel: "home" | "forms"
  onSubmitResponse: (response: ResidentResponse) => Promise<void>
}) {
  const config = serviceForms[kind]
  const [submitted, setSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const [saving, setSaving] = useState(false)
  const isFeedback = kind.startsWith("feedback-")
  const [referenceCode, setReferenceCode] = useState(
    () => `BRR-${config.reference}-${String(Date.now()).slice(-5)}`,
  )

  async function submit(event: FormEvent) {
    event.preventDefault()
    const data = new FormData(event.currentTarget as HTMLFormElement)
    setSaving(true)
    setSubmitError("")
    try {
      const attachment = data.get("document")
      await onSubmitResponse({
        id: referenceCode,
        form: config.title,
        resident: String(data.get("fullName") || "Private resident"),
        submitted: new Date().toLocaleDateString(),
        answers: config.fields.map((field) => [
          field.label,
          String(data.get(field.name)),
        ]),
        attachments:
          attachment instanceof File && attachment.size > 0 ? [attachment] : [],
      })
      setSubmitted(true)
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch (error) {
      setSubmitError(errorMessage(error, "Could not save your application."))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="screen-content application-page">
      <button className="form-back" onClick={onBack}>
        ← Back to {returnLabel}
      </button>
      <section className="application-shell">
        <header className="application-header">
          <span>{config.eyebrow}</span>
          <h1>
            {submitted
              ? isFeedback
                ? "Feedback received"
                : "Application received"
              : config.title}
          </h1>
          <p>
            {submitted
              ? isFeedback
                ? "Thank you. Your feedback has been saved for barangay review."
                : "Your information has been saved and is ready for barangay review."
              : config.description}
          </p>
        </header>
        {submitted ? (
          <div className="application-success">
            <div className="application-success-check" aria-hidden>
              ✓
            </div>
            <span>YOUR REFERENCE NUMBER</span>
            <strong>{referenceCode}</strong>
            <p>
              {isFeedback
                ? "Save this number if you want to refer to your feedback in a future conversation with the barangay office."
                : "Save this number to track your request. Bring your original documents when requested by the barangay office."}
            </p>
            <button
              onClick={() => {
                setReferenceCode(
                  `BRR-${config.reference}-${String(Date.now()).slice(-5)}`,
                )
                setSubmitted(false)
              }}
            >
              Submit another application
            </button>
            <button className="secondary-action" onClick={onBack}>
              Return to {returnLabel}
            </button>
          </div>
        ) : (
          <form className="service-form" onSubmit={submit}>
            {submitError && <p role="alert">{submitError}</p>}
            <div className="service-form-grid">
              {config.fields.map((field) => (
                <label
                  className={field.wide ? "wide-field" : ""}
                  key={field.name}
                >
                  {field.label}
                  {field.options ? (
                    <select name={field.name} defaultValue="" required>
                      <option value="" disabled>
                        Select an option
                      </option>
                      {field.options.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  ) : field.type === "textarea" ? (
                    <textarea
                      name={field.name}
                      placeholder={field.placeholder}
                      required
                    />
                  ) : (
                    <input
                      name={field.name}
                      type={field.type ?? "text"}
                      placeholder={field.placeholder}
                      min={field.type === "number" ? "0" : undefined}
                      required
                    />
                  )}
                </label>
              ))}
              <label className="wide-field">
                {isFeedback ? "Optional attachment" : "Supporting document"}
                <input
                  name="document"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                />
                <small>Optional · PDF, JPG, or PNG up to 10 MB</small>
              </label>
            </div>
            <label className="consent-field">
              <input type="checkbox" required />
              <span>
                {isFeedback
                  ? "I confirm this feedback reflects my experience and may be reviewed by the barangay office."
                  : "I confirm that the information provided is accurate and may be verified by the barangay office."}
              </span>
            </label>
            <button
              className="service-submit"
              disabled={saving}
              aria-busy={saving}
              aria-label={saving ? "Saving submission" : undefined}
            >
              {saving ? (
                <LoadingCoin size="inline" />
              ) : isFeedback ? (
                "Submit feedback"
              ) : (
                "Submit application"
              )}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}

function ReceiptExitConfirmation({
  title,
  continueLabel,
  onCancel,
  onContinue,
}: {
  title: string
  continueLabel: string
  onCancel: () => void
  onContinue: () => void
}) {
  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel()
    }
    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [onCancel])

  return (
    <div
      className="receipt-exit-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <section
        className="receipt-exit-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="receipt-exit-title"
        aria-describedby="receipt-exit-description"
      >
        <div className="receipt-exit-icon" aria-hidden>
          !
        </div>
        <span>KEEP YOUR RECEIPT</span>
        <h2 id="receipt-exit-title">{title}</h2>
        <p id="receipt-exit-description">
          Have you saved a picture of your receipt? You’ll need it to claim your
          document and track your transaction. Save the image first, or confirm
          that you already have a copy.
        </p>
        <div className="receipt-exit-actions">
          <button onClick={onContinue}>{continueLabel}</button>
          <button className="secondary-action" autoFocus onClick={onCancel}>
            Stay and save receipt
          </button>
        </div>
      </section>
    </div>
  )
}

async function downloadRequestReceiptImage(
  referenceCode: string,
  documentName: string,
  submittedAt: string,
): Promise<void> {
  const canvas = window.document.createElement("canvas")
  canvas.width = 1000
  canvas.height = 1260
  const drawingContext = canvas.getContext("2d")
  if (!drawingContext) throw new Error("Could not create the receipt image.")
  const context = drawingContext

  function roundedRect(
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
  ) {
    context.beginPath()
    context.moveTo(x + radius, y)
    context.lineTo(x + width - radius, y)
    context.quadraticCurveTo(x + width, y, x + width, y + radius)
    context.lineTo(x + width, y + height - radius)
    context.quadraticCurveTo(
      x + width,
      y + height,
      x + width - radius,
      y + height,
    )
    context.lineTo(x + radius, y + height)
    context.quadraticCurveTo(x, y + height, x, y + height - radius)
    context.lineTo(x, y + radius)
    context.quadraticCurveTo(x, y, x + radius, y)
    context.closePath()
    context.fill()
  }

  function drawWrappedText(text: string, y: number, lineHeight: number) {
    const words = text.split(/\s+/)
    let line = ""
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (line && context.measureText(candidate).width > 760) {
        context.fillText(line, 500, y)
        line = word
        y += lineHeight
      } else {
        line = candidate
      }
    }
    if (line) context.fillText(line, 500, y)
    return y + lineHeight
  }

  context.fillStyle = "#eaf3f1"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = "#ffffff"
  roundedRect(60, 60, 880, 1140, 34)
  context.fillStyle = "#007f72"
  roundedRect(60, 60, 880, 280, 34)
  context.fillRect(60, 250, 880, 90)

  context.textAlign = "center"
  context.fillStyle = "#ffffff"
  context.font = "700 26px Arial, sans-serif"
  context.fillText("BARR.IO  |  BARANGAY E-SERVICES", 500, 125)
  context.font = "700 48px Arial, sans-serif"
  context.fillText("Document request received", 500, 205)
  context.font = "22px Arial, sans-serif"
  context.fillText(
    "Keep this receipt to track and claim your transaction.",
    500,
    255,
  )

  context.fillStyle = "#00a896"
  context.beginPath()
  context.arc(500, 420, 42, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = "#ffffff"
  context.font = "700 48px Arial, sans-serif"
  context.fillText("✓", 500, 437)

  context.fillStyle = "#52625e"
  context.font = "700 19px Arial, sans-serif"
  context.fillText("YOUR REQUEST REFERENCE", 500, 520)
  context.fillStyle = "#00a896"
  context.font = "700 48px Arial, sans-serif"
  context.fillText(referenceCode, 500, 585)
  context.strokeStyle = "#dfe8e5"
  context.lineWidth = 2
  context.beginPath()
  context.moveTo(140, 635)
  context.lineTo(860, 635)
  context.stroke()

  context.fillStyle = "#52625e"
  context.font = "700 18px Arial, sans-serif"
  context.fillText("REQUESTED DOCUMENT", 500, 700)
  context.fillStyle = "#172521"
  context.font = "700 30px Arial, sans-serif"
  const detailsEnd = drawWrappedText(documentName, 755, 40)

  context.fillStyle = "#52625e"
  context.font = "700 18px Arial, sans-serif"
  context.fillText("DATE SUBMITTED", 500, detailsEnd + 35)
  context.fillStyle = "#172521"
  context.font = "24px Arial, sans-serif"
  context.fillText(submittedAt, 500, detailsEnd + 75)

  context.fillStyle = "#e8f6f3"
  roundedRect(130, 940, 740, 145, 18)
  context.fillStyle = "#00695c"
  context.font = "700 22px Arial, sans-serif"
  context.fillText("Important", 500, 985)
  context.font = "20px Arial, sans-serif"
  context.fillText(
    "Use this reference to check your request and claim your document.",
    500,
    1025,
  )

  context.fillStyle = "#71807c"
  context.font = "18px Arial, sans-serif"
  context.fillText(
    "Please keep this image until your request is complete.",
    500,
    1145,
  )

  const image = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error("Could not create the receipt image."))
    }, "image/png")
  })
  const imageUrl = URL.createObjectURL(image)
  const download = window.document.createElement("a")
  download.href = imageUrl
  download.download = `barrio-receipt-${referenceCode}.png`
  window.document.body.append(download)
  download.click()
  download.remove()
  window.setTimeout(() => URL.revokeObjectURL(imageUrl), 10000)
}

function DocumentRequestForm({
  document,
  resubmission,
  onBack,
  onSubmitRequest,
  onSubmittedChange,
  onRequestAnother,
}: {
  document: DocumentItem
  resubmission?: ResidentRequest | null
  onBack: () => void
  onSubmitRequest: (request: ResidentRequest) => Promise<void>
  onSubmittedChange: (submitted: boolean) => void
  onRequestAnother: (continueRequest: () => void) => void
}) {
  const [submitted, setSubmitted] = useState(false)
  const [submittedAt, setSubmittedAt] = useState("")
  const [submitError, setSubmitError] = useState("")
  const [receiptError, setReceiptError] = useState("")
  const [saving, setSaving] = useState(false)
  const requirements = getDocumentRequirements(document)
  const [referenceCode, setReferenceCode] = useState(
    () => `BRR-DOC-${String(Date.now()).slice(-6)}`,
  )
  const savedValue = (name: string) =>
    resubmission?.details?.find(([key]) => key === name)?.[1] ?? ""
  const isDocument = (name: string) => document.name.includes(name)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const data = new FormData(event.currentTarget as HTMLFormElement)
    const details = Array.from(data.entries())
      .filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      )
      .filter(([name]) => name !== "copies")
    const missingFields = getMissingRequiredRequestDetailKeys(
      document.name,
      details,
    )
    if (missingFields.length > 0) {
      setSubmitError(
        `Complete the required fields: ${missingFields.map(formatRequestDetailLabel).join(", ")}.`,
      )
      return
    }

    setSaving(true)
    setSubmitError("")
    try {
      const attachments = data
        .getAll("requirements")
        .filter(
          (value): value is File => value instanceof File && value.size > 0,
        )
      const requestSubmittedAt = new Date().toLocaleString()
      await onSubmitRequest({
        id: referenceCode,
        resident: String(data.get("fullName")),
        document: document.name,
        submitted: requestSubmittedAt,
        copies: Number(data.get("copies")),
        status: "Requested",
        details,
        attachments,
      })
      setSubmittedAt(requestSubmittedAt)
      setSubmitted(true)
      onSubmittedChange(true)
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch (error) {
      setSubmitError(errorMessage(error, "Could not submit your request."))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="screen-content application-page">
      <button className="form-back" onClick={onBack}>
        ← Back to document
      </button>
      <section className="application-shell request-application">
        <header className="application-header">
          <span>DOCUMENT REQUEST</span>
          <h1>{submitted ? "Request submitted" : document.name}</h1>
          <p>
            {submitted
              ? "Your request is now queued for barangay review."
              : "Complete the information below and prepare the listed requirements."}
          </p>
        </header>
        {submitted ? (
          <div className="application-success">
            <div aria-hidden>✓</div>
            <span>YOUR REQUEST REFERENCE</span>
            <strong>{referenceCode}</strong>
            <p>
              Use this reference number to check your request from the home
              page. The barangay office will contact you if another requirement
              is needed. Save this receipt image before leaving; you will need
              the reference to claim and track your transaction.
            </p>
            <div className="application-success-actions">
              <button
                disabled={saving}
                onClick={async () => {
                  setReceiptError("")
                  try {
                    await downloadRequestReceiptImage(
                      referenceCode,
                      document.name,
                      submittedAt,
                    )
                  } catch (error) {
                    setReceiptError(
                      errorMessage(error, "Could not save the receipt image."),
                    )
                  }
                }}
              >
                Save receipt as image
              </button>
              {receiptError && (
                <p className="receipt-save-error" role="alert">
                  {receiptError}
                </p>
              )}
              <button
                onClick={() => {
                  onRequestAnother(() => {
                    setSubmittedAt("")
                    setReceiptError("")
                    setReferenceCode(`BRR-DOC-${String(Date.now()).slice(-6)}`)
                    setSubmitted(false)
                  })
                }}
              >
                Submit another request
              </button>
              <button className="secondary-action" onClick={onBack}>
                Return to document
              </button>
            </div>
          </div>
        ) : (
          <>
            <aside className="requirements-panel">
              <span>REQUIREMENTS</span>
              <h2>Prepare before submitting</h2>
              <ul>
                {requirements.map((requirement) => (
                  <li key={requirement}>
                    <span aria-hidden>✓</span>
                    {requirement}
                  </li>
                ))}
              </ul>
            </aside>
            <form className="service-form" onSubmit={submit}>
              {resubmission && (
                <p className="resubmission-note">
                  Starting a new request for {resubmission.id}. Saved
                  information is prefilled where available; upload the required
                  documents again. Your previous request will remain in your
                  history.
                </p>
              )}
              {submitError && <p role="alert">{submitError}</p>}
              <div className="service-form-grid">
                <label>
                  Requesting resident
                  <input
                    name="fullName"
                    placeholder="Full legal name"
                    defaultValue={resubmission?.resident ?? ""}
                    required
                  />
                </label>
                <label>
                  Date of birth
                  <input
                    name="birthDate"
                    type="date"
                    defaultValue={savedValue("birthDate")}
                    required
                  />
                </label>
                <label>
                  Phone or email
                  <input
                    name="contact"
                    placeholder="Your preferred contact"
                    defaultValue={savedValue("contact")}
                    required
                  />
                </label>
                <label>
                  Number of copies
                  <input
                    name="copies"
                    type="number"
                    min="1"
                    max="10"
                    defaultValue={resubmission?.copies ?? 1}
                    required
                  />
                </label>
                <label className="wide-field">
                  {document.name.includes("BUSINESS")
                    ? "Business address / location"
                    : "Complete barangay address"}
                  <input
                    name="address"
                    placeholder="House number, street, zone"
                    defaultValue={savedValue("address")}
                    required
                  />
                </label>
                {isDocument("AMICABLE SETTLEMENT") && (
                  <>
                    <label>
                      Respondent’s full name
                      <input
                        name="respondentName"
                        defaultValue={savedValue("respondentName")}
                        required
                      />
                    </label>
                    <label>
                      Barangay case number
                      <input
                        name="caseNumber"
                        defaultValue={savedValue("caseNumber")}
                        required
                      />
                    </label>
                    <label>
                      Settlement date
                      <input
                        name="settlementDate"
                        type="date"
                        defaultValue={savedValue("settlementDate")}
                        required
                      />
                    </label>
                  </>
                )}
                {document.category === "Identification" && (
                  <>
                    <label>
                      Civil status
                      <select
                        name="civilStatus"
                        defaultValue={savedValue("civilStatus")}
                        required
                      >
                        <option value="" disabled>
                          Select civil status
                        </option>
                        {["Single", "Married", "Widowed", "Separated"].map(
                          (status) => (
                            <option key={status}>{status}</option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      Blood type
                      <select
                        name="bloodType"
                        defaultValue={savedValue("bloodType")}
                        required
                      >
                        <option value="" disabled>
                          Select blood type
                        </option>
                        {["A+", "A−", "B+", "B−", "AB+", "AB−", "O+", "O−"].map(
                          (type) => (
                            <option key={type}>{type}</option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      Emergency contact
                      <input
                        name="emergency"
                        placeholder="Name and phone number"
                        defaultValue={savedValue("emergency")}
                        required
                      />
                    </label>
                  </>
                )}
                {document.name.includes("BUSINESS") && (
                  <>
                    <label>
                      Registered business name
                      <input
                        name="businessName"
                        defaultValue={savedValue("businessName")}
                        required
                      />
                    </label>
                    <label>
                      Nature of business
                      <input
                        name="businessType"
                        defaultValue={savedValue("businessType")}
                        required
                      />
                    </label>
                  </>
                )}
                {document.name.includes("GUARDIANSHIP") && (
                  <>
                    <label>
                      Minor or ward’s full name
                      <input
                        name="wardName"
                        defaultValue={savedValue("wardName")}
                        required
                      />
                    </label>
                    <label>
                      Minor or ward’s date of birth
                      <input
                        name="wardBirthDate"
                        type="date"
                        defaultValue={savedValue("wardBirthDate")}
                        required
                      />
                    </label>
                    <label className="wide-field">
                      Relationship to the minor
                      <input
                        name="relationship"
                        defaultValue={savedValue("relationship")}
                        required
                      />
                    </label>
                  </>
                )}
                {isDocument("CERTIFICATE OF RESIDENCY") && (
                  <>
                    <label>
                      Gender
                      <select
                        name="gender"
                        defaultValue={savedValue("gender")}
                        required
                      >
                        <option value="" disabled>
                          Select gender
                        </option>
                        {["Female", "Male", "Prefer not to say"].map(
                          (gender) => (
                            <option key={gender}>{gender}</option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      Civil status
                      <select
                        name="civilStatus"
                        defaultValue={savedValue("civilStatus")}
                        required
                      >
                        <option value="" disabled>
                          Select civil status
                        </option>
                        {["Single", "Married", "Widowed", "Separated"].map(
                          (status) => (
                            <option key={status}>{status}</option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      Years of residency
                      <input
                        name="residenceYears"
                        type="number"
                        min="0"
                        defaultValue={savedValue("residenceYears")}
                        required
                      />
                    </label>
                  </>
                )}
                {isDocument("INDIGENCY") && (
                  <label>
                    Monthly household income
                    <input
                      name="householdIncome"
                      type="number"
                      min="0"
                      defaultValue={savedValue("householdIncome")}
                      required
                    />
                  </label>
                )}
                {isDocument("FIRST-TIME JOBSEEKER") && (
                  <label>
                    Years of residency
                    <input
                      name="residenceYears"
                      type="number"
                      min="0"
                      defaultValue={savedValue("residenceYears")}
                      required
                    />
                  </label>
                )}
                {isDocument("NO OBJECTION") && (
                  <>
                    <label>
                      Event or project
                      <input
                        name="eventName"
                        defaultValue={savedValue("eventName")}
                        required
                      />
                    </label>
                    <label>
                      Organizer
                      <input
                        name="organizer"
                        defaultValue={savedValue("organizer")}
                        required
                      />
                    </label>
                    <label className="wide-field">
                      Event or project location
                      <input
                        name="eventLocation"
                        defaultValue={savedValue("eventLocation")}
                        required
                      />
                    </label>
                  </>
                )}
                {document.name.includes("OTHER DOCUMENT") && (
                  <label className="wide-field">
                    Document requested
                    <input
                      name="otherDocument"
                      placeholder="Specify the document you need"
                      defaultValue={savedValue("otherDocument")}
                      required
                    />
                  </label>
                )}
                <label className="wide-field">
                  Purpose of request
                  <textarea
                    name="purpose"
                    placeholder="Where and how will this document be used?"
                    defaultValue={savedValue("purpose")}
                    required
                  />
                </label>
                <label>
                  Claiming method
                  <select
                    name="claimMethod"
                    defaultValue={savedValue("claimMethod")}
                    required
                  >
                    <option value="" disabled>
                      Select a method
                    </option>
                    <option>Pick up at barangay hall</option>
                    <option>Authorized representative</option>
                    <option>Digital copy, if available</option>
                  </select>
                </label>
                <label>
                  Needed by
                  <input
                    name="neededBy"
                    type="date"
                    defaultValue={savedValue("neededBy")}
                    required
                  />
                </label>
                <label className="wide-field">
                  Upload requirements
                  <input
                    name="requirements"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    multiple
                    required
                  />
                  <small>
                    Upload clear scans or photos of the requirements listed
                    above. Files from a previous request are not reused.
                  </small>
                </label>
              </div>
              <label className="consent-field">
                <input type="checkbox" required />
                <span>
                  I confirm that this request and all uploaded documents are
                  complete and accurate.
                </span>
              </label>
              <button
                className="service-submit"
                disabled={saving}
                aria-busy={saving}
                aria-label={saving ? "Saving request" : undefined}
              >
                {saving ? <LoadingCoin size="inline" /> : "Submit request"}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  )
}

function ComplaintForm({
  onBack,
  onSubmitResponse,
}: {
  onBack: () => void
  onSubmitResponse: (response: ResidentResponse) => Promise<void>
}) {
  const [submitted, setSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const [saving, setSaving] = useState(false)
  const [referenceCode, setReferenceCode] = useState(
    () => `BRR-CMP-${String(Date.now()).slice(-5)}`,
  )

  async function submit(event: FormEvent) {
    event.preventDefault()
    const data = new FormData(event.currentTarget as HTMLFormElement)
    setSaving(true)
    setSubmitError("")
    try {
      await onSubmitResponse({
        id: referenceCode,
        form: "Resident Complaint",
        resident: String(data.get("fullName")),
        submitted: new Date().toLocaleDateString(),
        answers: [
          ["Full name", String(data.get("fullName"))],
          ["Email address", String(data.get("email"))],
          ["Complaint category", String(data.get("category"))],
          ["Description", String(data.get("description"))],
        ],
      })
      setSubmitted(true)
    } catch (error) {
      setSubmitError(errorMessage(error, "Could not submit your complaint."))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="screen-content complaint-page">
      <button className="form-back" onClick={onBack}>
        ← Back to forms
      </button>
      <form className="complaint-form" onSubmit={submit}>
        <h1>{submitted ? "Complaint submitted" : "Raise a complaint"}</h1>
        {submitted ? (
          <div className="success-state">
            <p>Your complaint has been recorded.</p>
            <strong>Reference: {referenceCode}</strong>
            <button
              type="button"
              onClick={() => {
                setReferenceCode(`BRR-CMP-${String(Date.now()).slice(-5)}`)
                setSubmitted(false)
              }}
            >
              Submit another complaint
            </button>
          </div>
        ) : (
          <>
            {submitError && <p role="alert">{submitError}</p>}
            <label>
              Full name
              <input name="fullName" placeholder="Enter your name" required />
            </label>
            <label>
              Email address
              <input
                name="email"
                type="email"
                placeholder="name@example.com"
                required
              />
            </label>
            <label>
              Complaint category
              <select name="category" defaultValue="" required>
                <option value="" disabled>
                  Select a category
                </option>
                <option>Community</option>
                <option>Safety</option>
                <option>Public services</option>
                <option>Other</option>
              </select>
            </label>
            <label>
              Description
              <textarea
                name="description"
                placeholder="Describe your issue in detail"
                required
              />
            </label>
            <button
              className="submit-complaint"
              disabled={saving}
              aria-busy={saving}
              aria-label={saving ? "Saving complaint" : undefined}
            >
              {saving ? <LoadingCoin size="inline" /> : "Submit complaint"}
            </button>
            <small>We will review your complaint within 24 hours.</small>
          </>
        )}
      </form>
    </main>
  )
}

function CustomResidentForm({
  form,
  onBack,
  returnLabel,
  onSubmitResponse,
}: {
  form: CustomForm
  onBack: () => void
  returnLabel: "home" | "forms"
  onSubmitResponse: (response: ResidentResponse) => Promise<void>
}) {
  const [submitted, setSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const [saving, setSaving] = useState(false)
  const [referenceCode, setReferenceCode] = useState(
    () => `BRR-FRM-${String(Date.now()).slice(-5)}`,
  )

  async function submit(event: FormEvent) {
    event.preventDefault()
    const data = new FormData(event.currentTarget as HTMLFormElement)
    setSaving(true)
    setSubmitError("")
    try {
      await onSubmitResponse({
        id: referenceCode,
        form: form.title,
        resident: String(data.get("residentName") || "Resident"),
        submitted: new Date().toLocaleDateString(),
        answers: form.questions.map((question) => [
          question.label,
          String(data.get(`question-${question.id}`) ?? ""),
        ]),
      })
      setSubmitted(true)
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch (error) {
      setSubmitError(errorMessage(error, "Could not submit this form."))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="screen-content application-page">
      <button className="form-back" onClick={onBack}>
        ← Back to {returnLabel}
      </button>
      <section className="application-shell">
        <header className="application-header">
          <span>BARANGAY CUSTOM FORM</span>
          <h1>{submitted ? "Form submitted" : form.title}</h1>
          <p>
            {submitted
              ? "Your response has been saved for barangay review."
              : form.description}
          </p>
        </header>
        {submitted ? (
          <div className="application-success">
            <div aria-hidden>✓</div>
            <span>YOUR RESPONSE REFERENCE</span>
            <strong>{referenceCode}</strong>
            <p>
              Save this number to refer to your response when contacting the
              barangay office.
            </p>
            <button
              onClick={() => {
                setReferenceCode(`BRR-FRM-${String(Date.now()).slice(-5)}`)
                setSubmitted(false)
              }}
            >
              Submit another response
            </button>
            <button className="secondary-action" onClick={onBack}>
              Return to {returnLabel}
            </button>
          </div>
        ) : (
          <form className="service-form" onSubmit={submit}>
            {submitError && <p role="alert">{submitError}</p>}
            <div className="service-form-grid">
              <label className="wide-field">
                Resident name
                <input name="residentName" required />
              </label>
              {form.questions.map((question) => (
                <fieldset
                  className="wide-field custom-form-question"
                  key={question.id}
                >
                  <legend>
                    {question.label}
                    {question.required && <span aria-hidden="true"> *</span>}
                  </legend>
                  {question.imageUrl && (
                    <img
                      className="custom-form-question-image"
                      src={question.imageUrl}
                      alt={`Image for ${question.label}`}
                    />
                  )}
                  {question.type === "paragraph" ? (
                    <textarea
                      name={`question-${question.id}`}
                      required={question.required}
                      aria-label={question.label}
                    />
                  ) : question.type === "multiple" ? (
                    <div
                      className="custom-form-options"
                      role="radiogroup"
                      aria-label={question.label}
                    >
                      {question.options.map((option, index) => (
                        <label
                          className="custom-form-option"
                          key={`${question.id}-${index}`}
                        >
                          <input
                            type="radio"
                            name={`question-${question.id}`}
                            value={option}
                            required={question.required}
                          />
                          <span>{option}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <input
                      name={`question-${question.id}`}
                      required={question.required}
                      aria-label={question.label}
                    />
                  )}
                </fieldset>
              ))}
            </div>
            <label className="consent-field">
              <input type="checkbox" required />
              <span>
                I confirm that the information in this response is accurate.
              </span>
            </label>
            <button
              className="service-submit"
              disabled={saving}
              aria-busy={saving}
              aria-label={saving ? "Saving form" : undefined}
            >
              {saving ? <LoadingCoin size="inline" /> : "Submit form"}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}

function AdminPinModal({
  onClose,
  onContinue,
}: {
  onClose: () => void
  onContinue: (passcode: string) => Promise<void>
}) {
  const [pin, setPin] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!/^\d{4,8}$/.test(pin)) {
      setError("Enter a passcode containing 4 to 8 numbers.")
      return
    }
    setBusy(true)
    setError("")
    try {
      await onContinue(pin)
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The admin entry passcode could not be verified.",
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="admin-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (!busy && event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="admin-pin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-pin-title"
      >
        <button
          className="admin-modal-close"
          onClick={onClose}
          disabled={busy}
          aria-label="Close admin PIN window"
        >
          ×
        </button>
        <div className="admin-modal-icon">
          <img src={`${assets}/f5cb5.png`} alt="" />
        </div>
        <span>RESTRICTED ACCESS</span>
        <h2 id="admin-pin-title">Enter admin passcode</h2>
        <p>Verify your access code before continuing to the admin login.</p>
        <form onSubmit={submit}>
          <label>
            Admin passcode
            <input
              autoFocus
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              minLength={4}
              maxLength={8}
              value={pin}
              onChange={(event) => {
                setPin(event.target.value.replace(/\D/g, ""))
                setError("")
              }}
              placeholder="Enter numeric PIN"
              required
            />
          </label>
          {error && (
            <p className="admin-pin-error" role="alert">
              {error}
            </p>
          )}
          <button
            className="admin-primary-action"
            disabled={busy}
            aria-busy={busy}
            aria-label={busy ? "Verifying passcode" : undefined}
          >
            {busy ? <LoadingCoin size="inline" /> : "Continue"}
          </button>
        </form>
      </section>
    </div>
  )
}

function AdminLogin({
  onBack,
  onLogin,
}: {
  onBack: () => void
  onLogin: (username: string, password: string) => Promise<void>
}) {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setError("")
    setBusy(true)
    try {
      await onLogin(
        String(data.get("username")).trim(),
        String(data.get("password")),
      )
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="admin-login-page">
      <section className="admin-login-brand">
        <Brand large />
        <span>BARANGAY ADMINISTRATION</span>
        <h1>Secure access for authorized staff.</h1>
        <p>
          Manage resident services, document requests, and submissions from one
          protected workspace.
        </p>
      </section>
      <section className="admin-login-panel">
        <button className="form-back" onClick={onBack}>
          ← Back to resident services
        </button>
        <div className="admin-login-card">
          <div className="admin-login-heading">
            <div className="admin-modal-icon">
              <img src={`${assets}/f5cb5.png`} alt="" />
            </div>
            <div>
              <span>ADMIN PORTAL</span>
              <h2>Welcome back</h2>
            </div>
          </div>
          <p>Enter your assigned administrator credentials to continue.</p>
          <form onSubmit={submit}>
            <label>
              Username
              <input
                name="username"
                type="text"
                autoComplete="username"
                minLength={3}
                maxLength={32}
                pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}"
                placeholder="Enter admin username"
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter password"
                required
              />
            </label>
            <div className="admin-login-options">
              <label>
                <input type="checkbox" /> Remember this device
              </label>
              <span>
                Password resets are managed by the project administrator.
              </span>
            </div>
            {error && (
              <p className="admin-pin-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="admin-primary-action"
              disabled={busy}
              aria-busy={busy}
              aria-label={busy ? "Signing in" : undefined}
            >
              {busy ? <LoadingCoin size="inline" /> : "Log in securely"}
            </button>
          </form>
        </div>
        <p className="admin-security-note">
          This portal is restricted to authorized barangay personnel.
        </p>
      </section>
    </main>
  )
}

export default function App() {
  const [screen, setScreenState] = useState<Screen>(() => {
    const locationScreen = window.location.hash.slice(1)
    if (locationScreen === "admin-login") return "login"
    return screens.includes(locationScreen as Screen)
      ? locationScreen as Screen
      : "login"
  })
  const [documentRequestSubmitted, setDocumentRequestSubmitted] =
    useState(false)
  const [receiptExitPrompt, setReceiptExitPrompt] =
    useState<ReceiptExitPromptAction | null>(null)
  const [showAdminPin, setShowAdminPin] = useState(
    () => window.location.hash.slice(1) === "admin-login",
  )
  const [backendStatus, setBackendStatus] =
    useState<"loading" | "ready" | "error" | "unconfigured">(
      isSupabaseConfigured ? "loading" : "unconfigured",
    )
  const [backendLoaderPhase, setBackendLoaderPhase] =
    useState<LoadingCoinPhase | "hidden">(
      isSupabaseConfigured ? "intro" : "hidden",
    )
  const [backendError, setBackendError] = useState("")
  const [dark, setDark] = useState(
    () => localStorage.getItem("barrio-theme") === "dark",
  )
  const [selectedForm, setSelectedForm] =
    useState<FormKind>("barangay-registry")
  const [requestedDocument, setRequestedDocument] = useState<DocumentItem>(
    documents[0],
  )
  const [requestToResubmit, setRequestToResubmit] =
    useState<ResidentRequest | null>(null)
  const [residentAnnouncements, setResidentAnnouncements] =
    useState<CreatedAnnouncement[]>([])
  const [barangayPageAnnouncements, setBarangayPageAnnouncements] =
    useState<CreatedAnnouncement[]>([])
  const [barangayInformation, setBarangayInformation] =
    useState<BarangayInformation | null>(null)
  const [customForms, setCustomForms] = useState<CustomForm[]>([])
  const [selectedCustomForm, setSelectedCustomForm] =
    useState<CustomForm | null>(null)
  const [applicationReturnScreen, setApplicationReturnScreen] =
    useState<"home" | "forms">("forms")
  const [customFormReturnScreen, setCustomFormReturnScreen] =
    useState<"home" | "forms">("forms")
  const [residentRequests, setResidentRequests] = useState<ResidentRequest[]>(
    [],
  )
  const [residentResponses, setResidentResponses] =
    useState<ResidentResponse[]>([])
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [submissionTables, setSubmissionTables] =
    useState<Awaited<ReturnType<typeof loadAdminData>>["tables"]>([])
  const [adminRoles, setAdminRoles] =
    useState<Awaited<ReturnType<typeof loadAdminData>>["roles"]>([])
  const [staffAuditEvents, setStaffAuditEvents] =
    useState<Awaited<ReturnType<typeof loadAdminData>>["auditEvents"]>([])
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [userRole, setUserRole] = useState<UserRole | null>(null)
  const [userPermissions, setUserPermissions] = useState<StaffPermission[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    sessionStorage.getItem("barrio-session-active"),
  )

  useEffect(() => {
    localStorage.setItem("barrio-theme", dark ? "dark" : "light")
  }, [dark])

  useEffect(() => {
    if (backendStatus === "loading") {
      if (backendLoaderPhase === "hidden" || backendLoaderPhase === "outro") {
        setBackendLoaderPhase("intro")
      }
      return
    }

    if (backendLoaderPhase === "active") {
      setBackendLoaderPhase("outro")
    }
  }, [backendLoaderPhase, backendStatus])

  useEffect(() => {
    if (window.location.hash.slice(1) === "admin-login") {
      window.history.replaceState({ screen: "login" }, "", "#login")
    }
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) return

    let cancelled = false
    async function restoreAuthentication() {
      try {
        const authSession = await getCurrentSession()
        const savedSessionId = sessionStorage.getItem("barrio-session-active")
        const savedVisitToken = sessionStorage.getItem(visitTokenStorageKey)

        if (authSession?.user && !authSession.user.is_anonymous) {
          const role = await getUserRole(authSession.user.id)
          if (role) {
            const data = await loadAdminData()
            if (cancelled) return
            setCurrentUserId(authSession.user.id)
            setUserRole(role.role)
            setUserPermissions(role.permissions)
            setShowAdminPin(false)
            setResidentAnnouncements(data.announcements)
            setBarangayPageAnnouncements(data.announcements)
            setBarangayInformation(data.barangayInformation)
            setCustomForms(data.forms)
            setResidentRequests(data.requests)
            setResidentResponses(data.responses)
            setSessions(data.sessions)
            setSubmissionTables(data.tables)
            setAdminRoles(data.roles)
            setStaffAuditEvents(data.auditEvents)
            setScreenState("admin-portal")
            localStorage.removeItem("barrio-session-records")
            setBackendStatus("ready")
            return
          }
          const { error } = await requireSupabase().auth.signOut()
          if (error) throw new Error(error.message)
        }

        if (savedSessionId && savedVisitToken) {
          if (authSession?.user.is_anonymous) {
            const { error } = await requireSupabase().auth.signOut()
            if (error) throw new Error(error.message)
          }
          const data = await loadResidentContent()
          if (cancelled) return
          setCurrentUserId(null)
          setActiveSessionId(savedSessionId)
          setResidentAnnouncements(data.announcements)
          setBarangayPageAnnouncements(data.announcements)
          setCustomForms(data.forms)
          setResidentRequests([])
          setScreenState("home")
        } else {
          if (authSession?.user.is_anonymous) {
            const { error } = await requireSupabase().auth.signOut()
            if (error) throw new Error(error.message)
          }
          sessionStorage.removeItem("barrio-session-active")
          sessionStorage.removeItem(visitTokenStorageKey)
          setActiveSessionId(null)
          setScreenState("login")
        }

        localStorage.removeItem("barrio-session-records")
        if (!cancelled) setBackendStatus("ready")
      } catch (error) {
        if (!cancelled) {
          setBackendError(
            error instanceof Error
              ? error.message
              : "Could not initialize the Supabase connection.",
          )
          setBackendStatus("error")
        }
      }
    }

    void restoreAuthentication()
    return () => {
      cancelled = true
    }
  }, [])

  function navigateScreen(nextScreen: Screen) {
    if (nextScreen === screen) return
    window.history.pushState({ screen: nextScreen }, "", `#${nextScreen}`)
    setScreenState(nextScreen)
  }

  function setScreen(nextScreen: Screen) {
    if (nextScreen === screen) return
    if (screen === "document-request" && documentRequestSubmitted) {
      setReceiptExitPrompt({ kind: "navigate", screen: nextScreen })
      return
    }
    navigateScreen(nextScreen)
  }

  function continueFromReceiptPrompt() {
    const action = receiptExitPrompt
    if (!action) return
    setReceiptExitPrompt(null)
    setDocumentRequestSubmitted(false)
    if (action.kind === "navigate") {
      navigateScreen(action.screen)
      return
    }
    action.continueRequest()
  }

  useEffect(() => {
    function restoreScreenFromHistory() {
      const locationScreen = window.location.hash.slice(1)
      const nextScreen = screens.includes(locationScreen as Screen)
        ? locationScreen as Screen
        : "login"
      const currentIsAdmin =
        screen === "admin-login" || screen === "admin-portal"
      const nextIsAdmin =
        nextScreen === "admin-login" || nextScreen === "admin-portal"
      const shouldBlockBack =
        (activeSessionId !== null && nextScreen === "login") ||
        (!activeSessionId && screen === "login") ||
        (screen === "admin-portal" && nextScreen !== "admin-portal") ||
        (nextIsAdmin && !currentIsAdmin)

      if (shouldBlockBack) {
        if (nextScreen === "admin-login" && !currentIsAdmin) {
          setShowAdminPin(true)
        }
        const currentState =
          window.history.state !== null &&
          typeof window.history.state === "object"
            ? { ...window.history.state }
            : {}
        window.history.pushState({ ...currentState, screen }, "", `#${screen}`)
        return
      }

      if (
        screen === "document-request" &&
        documentRequestSubmitted &&
        nextScreen !== screen
      ) {
        window.history.pushState({ screen }, "", `#${screen}`)
        setReceiptExitPrompt({ kind: "navigate", screen: nextScreen })
        return
      }
      setScreenState(nextScreen)
    }

    window.addEventListener("popstate", restoreScreenFromHistory)
    return () =>
      window.removeEventListener("popstate", restoreScreenFromHistory)
  }, [activeSessionId, documentRequestSubmitted, screen])

  useEffect(() => {
    if (backendStatus !== "ready") return
    if (userRole && screen !== "admin-portal") {
      window.history.replaceState(
        { screen: "admin-portal" },
        "",
        "#admin-portal",
      )
      setScreenState("admin-portal")
      return
    }

    const publicScreens: Screen[] = [
      "login",
      "help",
      "phonebook",
      "admin-login",
    ]
    if (!currentUserId && !activeSessionId && !publicScreens.includes(screen)) {
      window.history.replaceState({ screen: "login" }, "", "#login")
      setScreenState("login")
    }
  }, [activeSessionId, backendStatus, currentUserId, screen, userRole])

  function applyAdminData(data: Awaited<ReturnType<typeof loadAdminData>>) {
    setResidentAnnouncements(data.announcements)
    setBarangayPageAnnouncements(data.announcements)
    setBarangayInformation(data.barangayInformation)
    setCustomForms(data.forms)
    setResidentRequests(data.requests)
    setResidentResponses(data.responses)
    setSessions(data.sessions)
    setSubmissionTables(data.tables)
    setAdminRoles(data.roles)
    setStaffAuditEvents(data.auditEvents)
  }

  const refreshStaffAuditEvents = useCallback(async () => {
    const data = await loadAdminData()
    setStaffAuditEvents(data.auditEvents)
  }, [])

  async function fetchBarangayInformation() {
    if (barangayInformation) return barangayInformation
    const [information, announcements] = await Promise.all([
      loadBarangayInformation(),
      loadPublicBarangayAnnouncements(),
    ])
    setBarangayInformation(information)
    setBarangayPageAnnouncements(announcements)
    return information
  }

  async function beginResidentSession(profile: LoginProfile) {
    const { record, token } = await startResidentSession(profile)
    try {
      const authSession = await getCurrentSession()
      if (authSession?.user.is_anonymous) {
        const { error } = await requireSupabase().auth.signOut()
        if (error) throw new Error(error.message)
      }
      const data = await loadResidentContent()
      sessionStorage.setItem("barrio-session-active", record.id)
      sessionStorage.setItem(visitTokenStorageKey, token)
      setCurrentUserId(null)
      setActiveSessionId(record.id)
      setResidentAnnouncements(data.announcements)
      setBarangayPageAnnouncements(data.announcements)
      setCustomForms(data.forms)
      setResidentRequests([])
      setBackendError("")
      setScreen("home")
    } catch (error) {
      try {
        await endResidentSession(token)
      } catch (cleanupError) {
        throw new Error(
          `${
            error instanceof Error
              ? error.message
              : "Could not load resident services."
          } The visit was recorded but could not be closed: ${
            cleanupError instanceof Error
              ? cleanupError.message
              : "unknown error"
          }`,
        )
      }
      throw error
    }
  }

  async function finishActiveSession() {
    if (!activeSessionId) return
    const token = sessionStorage.getItem(visitTokenStorageKey)
    if (!token) {
      throw new Error(
        "This visit cannot be closed because its secure session token is missing. Contact an administrator to close the visit record.",
      )
    }
    await endResidentSession(token)
    sessionStorage.removeItem("barrio-session-active")
    sessionStorage.removeItem(visitTokenStorageKey)
    setActiveSessionId(null)
    setResidentAnnouncements([])
    setCustomForms([])
    setResidentRequests([])
    const authSession = await getCurrentSession()
    if (authSession?.user.is_anonymous) {
      const { error } = await requireSupabase().auth.signOut()
      if (error) {
        setCurrentUserId(null)
        throw new Error(
          `The visit was recorded as ended, but resident sign-out failed: ${error.message}`,
        )
      }
    }
    setCurrentUserId(null)
  }

  async function terminateSession() {
    try {
      await finishActiveSession()
      setDark(false)
      setBackendError("")
      setScreen("login")
    } catch (error) {
      setBackendError(
        error instanceof Error ? error.message : "Could not end the session.",
      )
    }
  }

  async function beginAdminLogin() {
    try {
      if (activeSessionId) {
        await finishActiveSession()
      } else if (currentUserId && !userRole) {
        const { error } = await requireSupabase().auth.signOut()
        if (error) throw new Error(error.message)
        setCurrentUserId(null)
      }
      setBackendError("")
      setScreen("admin-login")
    } catch (error) {
      setBackendError(
        error instanceof Error
          ? error.message
          : "Could not open admin sign-in.",
      )
    }
  }

  async function continueAdminLogin(passcode: string) {
    await verifyAdminEntryPasscode(passcode)
    setShowAdminPin(false)
    await beginAdminLogin()
  }

  async function handleAdminLogin(username: string, password: string) {
    const result = await signInAdmin(username, password)
    try {
      await recordStaffActivity({
        action: "staff.sign_in",
        entityType: "staff",
        details: { role: result.role },
      })
    } catch (error) {
      const { error: signOutError } = await requireSupabase().auth.signOut()
      if (signOutError) {
        throw new Error(
          `Staff activity could not be recorded (${errorMessage(error, "unknown error")}), and sign-out failed (${signOutError.message}).`,
        )
      }
      throw new Error(
        `Staff activity could not be recorded: ${errorMessage(error, "unknown error")}`,
      )
    }
    let data: Awaited<ReturnType<typeof loadAdminData>>
    try {
      data = await loadAdminData()
    } catch (error) {
      const { error: signOutError } = await requireSupabase().auth.signOut()
      if (signOutError) {
        throw new Error(
          `Administrator data could not be loaded (${errorMessage(error, "unknown error")}), and sign-out failed (${signOutError.message}).`,
        )
      }
      throw new Error(
        `Administrator data could not be loaded: ${errorMessage(error, "unknown error")}`,
      )
    }
    setCurrentUserId(result.userId)
    setUserRole(result.role)
    setUserPermissions(result.permissions)
    applyAdminData(data)
    setBackendError("")
    setScreen("admin-portal")
  }

  async function exitAdminPortal(accountDeleted = false) {
    let auditError: unknown = null
    if (!accountDeleted) {
      try {
        await recordStaffActivity({
          action: "staff.sign_out",
          entityType: "staff",
        })
      } catch (error) {
        auditError = error
      }
    }
    let localSignOutError: unknown = null
    if (accountDeleted) {
      try {
        const { error } = await requireSupabase().auth.signOut({
          scope: "local",
        })
        localSignOutError = error
      } catch (error) {
        localSignOutError = error
      }
    } else {
      const { error } = await requireSupabase().auth.signOut()
      if (error) throw new Error(error.message)
    }
    sessionStorage.removeItem("barrio-admin-page")
    setCurrentUserId(null)
    setUserRole(null)
    setResidentAnnouncements([])
    setCustomForms([])
    setResidentRequests([])
    setResidentResponses([])
    setSessions([])
    setSubmissionTables([])
    setAdminRoles([])
    setStaffAuditEvents([])
    setScreen("login")
    setUserPermissions([])
    if (localSignOutError) {
      setBackendError(
        `Your account was deleted and this device was signed out, but the session could not be revoked remotely: ${errorMessage(localSignOutError, "unknown error")}`,
      )
      return
    }
    setBackendError("")
    if (auditError) {
      throw new Error(
        `Signed out, but the activity could not be recorded: ${errorMessage(auditError, "unknown error")}`,
      )
    }
  }

  async function saveFormSubmission(
    response: ResidentResponse,
    customFormId?: string,
  ) {
    await createFormSubmission(response, getResidentVisitToken(), customFormId)
  }

  if (backendStatus === "unconfigured") {
    return (
      <main className="backend-setup-notice">
        <h1>Connect Supabase to continue</h1>
        <p>
          Copy <code>.env.example</code> to <code>.env.local</code> and set your
          Supabase Project URL and publishable key. Apply the SQL migration in
          <code>supabase/migrations</code> before using the app.
        </p>
        <p>
          Do not put a database password or service-role key in frontend
          environment variables.
        </p>
      </main>
    )
  }

  if (backendStatus === "loading" || backendLoaderPhase !== "hidden") {
    return (
      <LoadingCoin
        size="screen"
        phase={backendLoaderPhase === "hidden" ? "intro" : backendLoaderPhase}
        onPhaseEnd={(phase) => {
          if (phase === "intro") {
            setBackendLoaderPhase((current) =>
              current === "intro" ? "active" : current,
            )
          } else if (phase === "outro") {
            setBackendLoaderPhase((current) =>
              current === "outro" ? "hidden" : current,
            )
          }
        }}
      />
    )
  }

  if (backendStatus === "error") {
    return (
      <main className="backend-setup-notice">
        <h1>Supabase connection failed</h1>
        <p role="alert">{backendError}</p>
        <button onClick={() => window.location.reload()}>Retry</button>
      </main>
    )
  }

  if (screen === "login") {
    return (
      <>
        {backendError && (
          <p className="backend-error-banner" role="alert">
            {backendError}
          </p>
        )}
        <Login
          onLogin={beginResidentSession}
          onHelp={() => setScreen("help")}
          onPhonebook={() => setScreen("phonebook")}
          onAdmin={() => setShowAdminPin(true)}
          information={barangayInformation}
          announcements={barangayPageAnnouncements}
          onLoadInformation={fetchBarangayInformation}
        />
        {showAdminPin && (
          <AdminPinModal
            onClose={() => setShowAdminPin(false)}
            onContinue={continueAdminLogin}
          />
        )}
      </>
    )
  }

  if (screen === "help") {
    return (
      <HelpPage
        onBack={() => setScreen("login")}
        onSubmit={async (response, token) => {
          await createFormSubmission(response, null, undefined, token)
        }}
      />
    )
  }

  if (screen === "phonebook") {
    return <PhonebookPage onBack={() => setScreen("login")} />
  }

  if (screen === "admin-login") {
    return (
      <AdminLogin
        onBack={() => setScreen("login")}
        onLogin={handleAdminLogin}
      />
    )
  }

  if (screen === "admin-portal") {
    return (
      <AdminPortal
        onExit={() => {
          void exitAdminPortal().catch((error: unknown) =>
            setBackendError(
              error instanceof Error ? error.message : "Could not sign out.",
            ),
          )
        }}
        announcements={residentAnnouncements}
        onAnnouncementCreated={async (announcement) => {
          if (!currentUserId)
            throw new Error("Your administrator session has expired.")
          const saved = await createAnnouncement(announcement, currentUserId)
          setResidentAnnouncements((current) => [saved, ...current])
          setBarangayPageAnnouncements((current) => [saved, ...current])
        }}
        onAnnouncementUpdated={async (announcement) => {
          if (!currentUserId)
            throw new Error("Your administrator session has expired.")
          const result = await updateAnnouncement(announcement, currentUserId)
          setResidentAnnouncements((current) =>
            current.map((item) =>
              item.id === result.announcement.id ? result.announcement : item,
            ),
          )
          setBarangayPageAnnouncements((current) =>
            current.map((item) =>
              item.id === result.announcement.id ? result.announcement : item,
            ),
          )
          return result
        }}
        onAnnouncementDeleted={async (id) => {
          if (!currentUserId)
            throw new Error("Your administrator session has expired.")
          const warning = await deleteAnnouncement(id)
          setResidentAnnouncements((current) =>
            current.filter((item) => item.id !== id),
          )
          setBarangayPageAnnouncements((current) =>
            current.filter((item) => item.id !== id),
          )
          return warning
        }}
        onAnnouncementStatusChanged={async (id, status) => {
          if (!currentUserId)
            throw new Error("Your administrator session has expired.")
          await updateAnnouncementStatus(id, status)
          setResidentAnnouncements((current) =>
            current.map((item) =>
              item.id === id ? { ...item, status } : item,
            ),
          )
          setBarangayPageAnnouncements((current) =>
            current.map((item) =>
              item.id === id ? { ...item, status } : item,
            ),
          )
        }}
        barangayInformation={
          barangayInformation ?? {
            aboutText: "",
            officials: [],
          }
        }
        onSaveBarangayInformation={async (information) => {
          if (!currentUserId)
            throw new Error("Your administrator session has expired.")
          const saved = await saveBarangayInformation(information, currentUserId)
          setBarangayInformation(saved)
          return saved
        }}
        onFormCreated={async (form) => {
          if (!currentUserId)
            throw new Error("Your administrator session has expired.")
          const saved = await createCustomForm(form, currentUserId)
          setCustomForms((current) => [saved, ...current])
        }}
        onFormUpdated={async (form) => {
          if (!currentUserId)
            throw new Error("Your administrator session has expired.")
          const result = await updateCustomForm(form, currentUserId)
          setCustomForms((current) =>
            current.map((item) =>
              String(item.id) === String(result.form.id)
                ? result.form
                : item,
            ),
          )
          return result
        }}
        onFormStatusChanged={async (id, status) => {
          if (!currentUserId)
            throw new Error("Your administrator session has expired.")
          await updateCustomFormStatus(id, status)
          setCustomForms((current) =>
            current.map((item) =>
              String(item.id) === id ? { ...item, status } : item,
            ),
          )
        }}
        onFormDeleted={async (id) => {
          if (!currentUserId)
            throw new Error("Your administrator session has expired.")
          const warning = await deleteCustomForm(id)
          setCustomForms((current) =>
            current.filter((item) => String(item.id) !== id),
          )
          return warning
        }}
        onCreateStaffAccount={async (
          displayName,
          username,
          password,
          role,
          permissions,
        ) => {
          const { data, error } = await requireSupabase().functions.invoke(
            "invite-admin",
            { body: { displayName, username, password, role, permissions } },
          )
          if (error) throw new Error(error.message)
          if (!data?.success) {
            throw new Error(
              data?.error ?? "The staff account could not be created.",
            )
          }
          try {
            applyAdminData(await loadAdminData())
          } catch (error) {
            throw new Error(
              `The staff account was created, but the staff list could not be refreshed: ${errorMessage(error, "unknown error")}`,
            )
          }
        }}
        activeUserId={currentUserId ?? ""}
        onUpdateStaffAccount={async (input) => {
          await updateStaffAccount(input)
          try {
            applyAdminData(await loadAdminData())
            if (currentUserId) {
              const profile = await getUserRole(currentUserId)
              if (profile) {
                setUserRole(profile.role)
                setUserPermissions(profile.permissions)
              }
            }
          } catch (error) {
            throw new Error(
              `Account settings were saved, but the staff list could not be refreshed: ${errorMessage(error, "unknown error")}`,
            )
          }
        }}
        onDeleteStaffAccount={async (targetUserId) => {
          await deleteStaffAccount(targetUserId)
          if (targetUserId === currentUserId) {
            await exitAdminPortal(true)
            return
          }
          try {
            applyAdminData(await loadAdminData())
          } catch (error) {
            throw new Error(
              `The account was deleted, but the staff list could not be refreshed: ${errorMessage(error, "unknown error")}`,
            )
          }
        }}
        onChangeAdminEntryPasscode={updateAdminEntryPasscode}
        onRefreshStaffAuditEvents={refreshStaffAuditEvents}
        userRole={userRole}
        permissions={userPermissions}
        auditEvents={staffAuditEvents}
        forms={customForms}
        residentRequests={residentRequests}
        residentResponses={residentResponses}
        sessions={sessions}
        tables={submissionTables}
        roles={adminRoles}
      />
    )
  }

  return (
    <div className={dark ? "app app--dark" : "app"}>
      {backendError && (
        <p className="backend-error-banner" role="alert">
          {backendError}
        </p>
      )}
      <Header
        dark={dark}
        onToggleTheme={() => setDark(!dark)}
        onAdmin={() => setShowAdminPin(true)}
      />
      {screen === "home" && (
        <Home
          navigate={setScreen}
          onTerminateSession={() => void terminateSession()}
          announcementItems={residentAnnouncements}
          customForms={customForms}
          onOpenAnnouncementForm={(formKind, formId) => {
            if (formKind) {
              setSelectedForm(formKind)
              setApplicationReturnScreen("home")
              setScreen("application")
              return
            }
            if (!formId) return
            const form = customForms.find(
              (candidate) => String(candidate.id) === formId,
            )
            if (!form || form.status !== "active") return
            setSelectedCustomForm(form)
            setCustomFormReturnScreen("home")
            setScreen("custom-form")
          }}
          onLookupRequest={(referenceCode) =>
            lookupResidentRequest(referenceCode, getResidentVisitToken())
          }
          onResubmitRequest={(request) => {
            const document = findDocument(request.document)
            if (!document) return
            setRequestedDocument(document)
            setRequestToResubmit(request)
            setScreen("document-request")
          }}
        />
      )}
      {screen === "documents" && (
        <Documents
          onRequest={(document) => {
            setRequestedDocument(document)
            setRequestToResubmit(null)
            setScreen("document-request")
          }}
        />
      )}
      {screen === "document-request" && (
        <DocumentRequestForm
          document={requestedDocument}
          resubmission={requestToResubmit}
          onBack={() => {
            setRequestToResubmit(null)
            setScreen("documents")
          }}
          onSubmitRequest={async (request) => {
            const saved = await createResidentRequest(
              request,
              getResidentVisitToken(),
            )
            setResidentRequests([saved, ...residentRequests])
            setRequestToResubmit(null)
          }}
          onSubmittedChange={setDocumentRequestSubmitted}
          onRequestAnother={(continueRequest) =>
            setReceiptExitPrompt({
              kind: "another-request",
              continueRequest,
            })
          }
        />
      )}
      {screen === "forms" && (
        <Forms
          onComplaint={() => setScreen("complaint")}
          onOpenForm={(kind) => {
            setSelectedForm(kind)
            setApplicationReturnScreen("forms")
            setScreen("application")
          }}
          customForms={customForms}
          onOpenCustomForm={(form) => {
            if (form.status !== "active") return
            setSelectedCustomForm(form)
            setCustomFormReturnScreen("forms")
            setScreen("custom-form")
          }}
        />
      )}
      {screen === "complaint" && (
        <ComplaintForm
          onBack={() => setScreen("forms")}
          onSubmitResponse={(response) => saveFormSubmission(response)}
        />
      )}
      {screen === "application" && (
        <ApplicationForm
          kind={selectedForm}
          onBack={() => setScreen(applicationReturnScreen)}
          returnLabel={applicationReturnScreen}
          onSubmitResponse={(response) => saveFormSubmission(response)}
        />
      )}
      {screen === "custom-form" && selectedCustomForm && (
        <CustomResidentForm
          form={selectedCustomForm}
          onBack={() => setScreen(customFormReturnScreen)}
          returnLabel={customFormReturnScreen === "home" ? "home" : "forms"}
          onSubmitResponse={(response) =>
            saveFormSubmission(response, String(selectedCustomForm.id))
          }
        />
      )}
      {showAdminPin && (
        <AdminPinModal
          onClose={() => setShowAdminPin(false)}
          onContinue={continueAdminLogin}
        />
      )}
      {receiptExitPrompt && (
        <ReceiptExitConfirmation
          title={
            receiptExitPrompt.kind === "navigate"
              ? "Before you leave"
              : "Before starting another request"
          }
          continueLabel={
            receiptExitPrompt.kind === "navigate"
              ? "I saved it — continue"
              : "I saved it — start another request"
          }
          onCancel={() => setReceiptExitPrompt(null)}
          onContinue={continueFromReceiptPrompt}
        />
      )}
      <BottomNav current={screen} navigate={setScreen} />
    </div>
  )
}
