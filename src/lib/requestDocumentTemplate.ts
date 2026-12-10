import type { BarangayInformation, ResidentRequest } from "./models.ts"

export type RequestDocumentKind =
  | "settlement"
  | "identification"
  | "guardianship"
  | "clearance"
  | "residency"
  | "indigency"
  | "good-moral"
  | "jobseeker"
  | "business"
  | "no-objection"

export type RequestDocumentField = {
  id: string
  label: string
  value: string
}

export type RequestDocumentSignatory = {
  id: string
  name: string
  position: string
  signatureUrl?: string
}

export type RequestDocumentModel = {
  kind: RequestDocumentKind
  title: string
  office: string
  issueDate: string
  reference: string
  fields: Record<string, string>
  detailFields: RequestDocumentField[]
  paragraphs: string[]
  officials: RequestDocumentField[]
  signatories: RequestDocumentSignatory[]
}

type FieldDefinition = {
  id: string
  label: string
  keys: string[]
  resident?: boolean
  reference?: boolean
  issueDate?: boolean
  missingValue?: string
  staticValue?: string
}

type TemplateDefinition = {
  match: string[]
  kind: RequestDocumentKind
  office: string
  fields: FieldDefinition[]
  paragraphs: string[]
  signatoryRoles?: Array<"chairman" | "conciliator" | "secretary">
}

const templates: TemplateDefinition[] = [
  {
    match: ["amicable settlement"],
    kind: "settlement",
    office: "OFFICE OF THE LUPON TAGAPAMAYAPA",
    fields: [
      { id: "complainant", label: "Complainant/s", keys: [], resident: true },
      {
        id: "caseNumber",
        label: "Barangay Case No.",
        keys: ["caseNumber"],
        missingValue: "Pending assignment",
      },
      {
        id: "respondent",
        label: "Respondent/s",
        keys: ["respondentName"],
      },
      {
        id: "barangay",
        label: "Barangay",
        keys: [],
        staticValue: "Kalsada",
      },
      {
        id: "settlementDate",
        label: "Settlement date",
        keys: ["settlementDate"],
        missingValue: "To be scheduled",
      },
    ],
    paragraphs: [
      "THIS IS TO CERTIFY that the above-captioned dispute filed before the Lupon Tagapamayapa of Barangay {{barangay}} has been fully heard, mediated, and resolved through an AMICABLE SETTLEMENT mutually agreed upon by both parties on {{settlementDate}}.",
      "Neither party has repudiated the settlement agreement within the ten (10) day period provided under the Local Government Code; hence, the settlement has the force and effect of a final judgment of a court.",
    ],
    signatoryRoles: ["conciliator", "chairman"],
  },
  {
    match: ["identification card"],
    kind: "identification",
    office: "OFFICE OF THE PUNONG BARANGAY",
    fields: [
      { id: "idNumber", label: "ID No.", keys: [], reference: true },
      { id: "resident", label: "Name", keys: [], resident: true },
      { id: "address", label: "Address", keys: ["address"] },
      { id: "birthDate", label: "Date of Birth", keys: ["birthDate"] },
      { id: "civilStatus", label: "Civil Status", keys: ["civilStatus"] },
      { id: "bloodType", label: "Blood Type", keys: ["bloodType"] },
      { id: "emergency", label: "Emergency Contact", keys: ["emergency"] },
    ],
    paragraphs: [
      "This card is non-transferable and certifies that the holder is an official constituent of this Barangay.",
    ],
    signatoryRoles: ["chairman"],
  },
  {
    match: ["guardianship"],
    kind: "guardianship",
    office: "OFFICE OF THE PUNONG BARANGAY",
    fields: [
      { id: "guardian", label: "Guardian", keys: [], resident: true },
      { id: "address", label: "Address", keys: ["address"] },
      { id: "wardName", label: "Name of Minor Child", keys: ["wardName"] },
      { id: "wardBirthDate", label: "Age / Date of Birth", keys: ["wardBirthDate"] },
      { id: "relationship", label: "Relationship", keys: ["relationship"] },
    ],
    paragraphs: [
      "This is to certify that {{guardian}}, of legal age, residing at {{address}}, is recognized by this office as the legal guardian / solo parent / primary caregiver of the minor child listed below.",
      "This certification is issued upon request for school enrollment, medical assistance, or social welfare benefits on {{issueDate}} at Barangay Hall.",
    ],
    signatoryRoles: ["chairman"],
  },
  {
    match: ["barangay clearance"],
    kind: "clearance",
    office: "OFFICE OF THE PUNONG BARANGAY",
    fields: [
      { id: "resident", label: "Resident", keys: [], resident: true },
      { id: "address", label: "Address", keys: ["address"] },
      { id: "purpose", label: "Purpose/s", keys: ["purpose"] },
      { id: "issueDate", label: "Issue date", keys: [], issueDate: true },
    ],
    paragraphs: [
      "This is to certify that {{resident}}, of legal age, a Filipino citizen, and a bona fide resident of {{address}}, Barangay Kalsada, is a person of good moral character and has no derogatory record filed in this office.",
      "This clearance is being issued upon the request of the above-named individual for the following purpose/s: {{purpose}}.",
      "Given and issued this {{issueDate}} at Barangay Kalsada.",
    ],
    signatoryRoles: ["chairman"],
  },
  {
    match: ["residency"],
    kind: "residency",
    office: "OFFICE OF THE PUNONG BARANGAY",
    fields: [
      { id: "resident", label: "Resident", keys: [], resident: true },
      { id: "gender", label: "Gender", keys: ["gender"] },
      { id: "civilStatus", label: "Civil status", keys: ["civilStatus"] },
      { id: "address", label: "Zone / Purok and address", keys: ["address"] },
      { id: "residenceYears", label: "Years / months of residency", keys: ["residenceYears"] },
      { id: "purpose", label: "Purpose", keys: ["purpose"] },
      { id: "issueDate", label: "Issue date", keys: [], issueDate: true },
    ],
    paragraphs: [
      "THIS IS TO CERTIFY that {{resident}}, {{gender}}, {{civilStatus}}, a citizen of the Philippines, is a permanent and bona fide resident of {{address}}, Barangay Kalsada, City of Urdaneta.",
      "BASED ON RECORDS OF THIS OFFICE, the above-mentioned individual has been residing in this Barangay for at least {{residenceYears}} years/months and maintains a good standing in the community with no adverse records.",
      "ISSUED upon request of the interested party for {{purpose}} on {{issueDate}} at Barangay Kalsada.",
    ],
    signatoryRoles: ["chairman"],
  },
  {
    match: ["indigency"],
    kind: "indigency",
    office: "OFFICE OF THE PUNONG BARANGAY",
    fields: [
      { id: "resident", label: "Resident", keys: [], resident: true },
      { id: "address", label: "Address", keys: ["address"] },
      { id: "householdIncome", label: "Monthly household income", keys: ["householdIncome", "income"] },
      { id: "purpose", label: "Purpose", keys: ["purpose"] },
      { id: "issueDate", label: "Issue date", keys: [], issueDate: true },
    ],
    paragraphs: [
      "THIS IS TO CERTIFY that {{resident}}, of legal age, Filipino citizen, residing at {{address}}, Barangay Kalsada, is personally known to this office as belonging to a low-income / indigent family in this municipality.",
      "IT IS FURTHER CERTIFIED that the monthly household income of the aforementioned individual is ₱{{householdIncome}}, and this certification is issued for the purpose of {{purpose}}.",
      "GIVEN AND SIGNED this {{issueDate}} at the Barangay Hall of Barangay Kalsada, Philippines.",
    ],
    signatoryRoles: ["chairman"],
  },
  {
    match: ["good moral"],
    kind: "good-moral",
    office: "OFFICE OF THE PUNONG BARANGAY",
    fields: [
      { id: "resident", label: "Resident", keys: [], resident: true },
      { id: "address", label: "Address", keys: ["address"] },
      { id: "issueDate", label: "Issue date", keys: [], issueDate: true },
    ],
    paragraphs: [
      "This is to certify that {{resident}}, residing at {{address}}, Barangay Kalsada, is personally known to the undersigned local officials to be a law-abiding citizen of good moral character and reputable standing in the community.",
      "Certifying further that he/she has no derogatory record filed in this office.",
      "IN WITNESS WHEREOF, I have hereunto set my hand and seal this {{issueDate}} at Barangay Hall.",
    ],
    signatoryRoles: ["chairman"],
  },
  {
    match: ["first-time jobseeker", "jobseeker"],
    kind: "jobseeker",
    office: "OFFICE OF THE PUNONG BARANGAY",
    fields: [
      { id: "resident", label: "Applicant", keys: [], resident: true },
      { id: "address", label: "Address", keys: ["address"] },
      { id: "residenceYears", label: "Years / months of residency", keys: ["residenceYears"] },
      { id: "issueDate", label: "Issue date", keys: [], issueDate: true },
    ],
    paragraphs: [
      "This is to certify that Mr./Ms. {{resident}}, a resident of {{address}} for {{residenceYears}} years/months, is a qualified FIRST-TIME JOBSEEKER pursuant to Republic Act No. 11261, otherwise known as the First-Time Jobseekers Assistance Act of 2019.",
      "The applicant has been duly informed of his/her rights and responsibilities under RA 11261 and has signed an Oath of Undertaking witnessed by the Barangay officials.",
      "Signed and issued this {{issueDate}}. Valid for one (1) year from the date of issuance.",
    ],
    signatoryRoles: ["secretary", "chairman"],
  },
  {
    match: ["business clearance"],
    kind: "business",
    office: "OFFICE OF THE PUNONG BARANGAY",
    fields: [
      { id: "businessName", label: "Business Name / Enterprise", keys: ["businessName"] },
      { id: "resident", label: "Business Owner / Proprietor", keys: [], resident: true },
      { id: "address", label: "Business Address / Location", keys: ["address"] },
      { id: "businessType", label: "Line of Business / Nature", keys: ["businessType"] },
      { id: "issueDate", label: "Issue date", keys: [], issueDate: true },
    ],
    paragraphs: [
      "The business establishment mentioned above has complied with all requirements, health/safety guidelines, and standards set forth by Barangay Ordinance and local ordinances. Subject to annual renewal and revocable upon violation of local laws.",
      "Issued on {{issueDate}} at Barangay Hall.",
    ],
    signatoryRoles: ["chairman"],
  },
  {
    match: ["no objection"],
    kind: "no-objection",
    office: "OFFICE OF THE PUNONG BARANGAY",
    fields: [
      { id: "eventName", label: "Project / Event / Activity", keys: ["eventName"] },
      { id: "eventLocation", label: "Location", keys: ["eventLocation"] },
      { id: "organizer", label: "Organizer", keys: ["organizer"] },
      { id: "issueDate", label: "Issue date", keys: [], issueDate: true },
    ],
    paragraphs: [
      "This Office offers NO OBJECTION to the proposed project / event / activity {{eventName}}, to be conducted at {{eventLocation}} by {{organizer}}.",
      "Provided that the applicant complies with existing local regulations, environmental ordinances, peace and order guidelines, and safety standards mandated by municipal, provincial, and national authorities.",
      "Issued this {{issueDate}} at Barangay Hall.",
    ],
    signatoryRoles: ["chairman"],
  },
]

const barangayLogoPath = "/assets/barangay-logo.jpg"
const brandLogoPath = "/assets/8b159.svg"

function normalized(value: string) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "")
}

function formatIssuedDate() {
  return new Intl.DateTimeFormat("en-PH", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date())
}

export function getRequiredRequestDetailKeys(title: string) {
  const normalizedTitle = normalized(title)
  const template = templates.find((candidate) =>
    candidate.match.some((match) =>
      normalizedTitle.includes(normalized(match)),
    ),
  )
  const documentKeys = template?.fields.flatMap((field) => field.keys.slice(0, 1)) ?? []
  const extraKeys = normalizedTitle.includes("otherdocument")
    ? ["otherDocument"]
    : []

  return Array.from(
    new Set([
      "birthDate",
      "contact",
      "address",
      "purpose",
      "claimMethod",
      "neededBy",
      ...documentKeys,
      ...extraKeys,
    ]),
  )
}

export function getMissingRequiredRequestDetailKeys(
  title: string,
  details: Array<[string, string]>,
) {
  const submittedValues = new Map(
    details.map(([name, value]) => [normalized(name), value.trim()]),
  )

  return getRequiredRequestDetailKeys(title).filter(
    (name) => !submittedValues.get(normalized(name)),
  )
}

export function getRequestDocumentModel(
  title: string,
  request: ResidentRequest | undefined,
  barangayInformation: BarangayInformation,
): RequestDocumentModel {
  const normalizedTitle = normalized(title)
  const template = templates.find((candidate) =>
    candidate.match.some((match) =>
      normalizedTitle.includes(normalized(match)),
    ),
  )
  const details = request?.details ?? []
  const get = (keys: string[]) => {
    const keySet = new Set(keys.map(normalized))
    return details.find(([key]) => keySet.has(normalized(key)))?.[1]?.trim() ?? ""
  }
  const issueDate = formatIssuedDate()
  const fields: Record<string, string> = {
    resident: request
      ? request.resident.trim() || "Not provided"
      : "",
    barangay: "Kalsada",
    issueDate,
    idNumber: request ? request.id.trim() || "Not provided" : "",
  }

  for (const field of template?.fields ?? []) {
    if (field.resident) {
      fields[field.id] = request
        ? request.resident.trim() || "Not provided"
        : ""
    } else if (field.reference) {
      fields[field.id] = request ? request.id.trim() || "Not provided" : ""
    }
    else if (field.issueDate) fields[field.id] = issueDate
    else if (field.staticValue) fields[field.id] = field.staticValue
    else {
      const value = get(field.keys)
      fields[field.id] =
        value || (request ? field.missingValue ?? "Not provided" : "")
    }
  }

  const detailFields = (template?.fields ?? []).map((field) => ({
    id: field.id,
    label: field.label,
    value: fields[field.id] ?? "",
  }))
  const chairman = barangayInformation.officials.find(
    (official) => official.isChairman,
  )
  const conciliator = barangayInformation.officials.find(
    (official) => official.isConciliator,
  )
  const secretary = barangayInformation.officials.find((official) =>
    official.position.toLocaleLowerCase().includes("secretary"),
  )
  const officials = barangayInformation.officials.map((official) => ({
    id: official.id,
    label: official.position,
    value: official.name,
  }))
  const signatories = (template?.signatoryRoles ?? ["chairman"]).map((role) => {
    const official =
      role === "conciliator"
        ? conciliator
        : role === "secretary"
          ? secretary
          : chairman
    return {
      id: role,
      name: official?.name ?? "",
      position:
        role === "conciliator"
          ? "Lupon Member / Conciliator"
          : role === "secretary"
            ? "Barangay Secretary"
            : "Punong Barangay",
      signatureUrl: official?.signatureUrl,
    }
  })

  return {
    kind: template?.kind ?? "clearance",
    title: title.replace(/\s+template$/i, ""),
    office: template?.office ?? "OFFICE OF THE PUNONG BARANGAY",
    issueDate,
    reference: request?.id ?? "",
    fields,
    detailFields,
    paragraphs: template?.paragraphs ?? ["This document records the request details."],
    officials,
    signatories,
  }
}

export function splitDocumentText(
  text: string,
  fields: Record<string, string>,
) {
  return text.split(/(\{\{[a-zA-Z0-9]+\}\})/g).map((part) => {
    const match = /^\{\{([a-zA-Z0-9]+)\}\}$/.exec(part)
    if (!match) return { text: part }
    return { field: match[1], text: fields[match[1]] || "____________________" }
  })
}

export async function loadTemplateImageAsPng(source: string) {
  const image = new Image()
  image.crossOrigin = "anonymous"
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error("Could not load a document image."))
    image.src = source
  })

  const canvas = window.document.createElement("canvas")
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Could not prepare a document image.")
  context.drawImage(image, 0, 0)
  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: canvas.width,
    height: canvas.height,
  }
}

export const requestDocumentAssets = {
  barangayLogoPath,
  brandLogoPath,
}
