type CsvCell = string | number | boolean | null | undefined

interface TextOptions {
  fontSize: number

  bold?: boolean

  gap?: number
}

function safeFilename(value: string) {
  return (
    value

      .normalize("NFKD")

      .replace(/[\u0300-\u036f]/g, "")

      .replace(/[^a-zA-Z0-9]+/g, "-")

      .replace(/^-+|-+$/g, "")

      .toLowerCase() || "export"
  )
}

export function downloadCsv(
  filename: string,

  headers: string[],

  rows: CsvCell[][],
) {
  const escapeCell = (cell: CsvCell) => {
    let value = cell == null ? "" : String(cell)

    if (/^[\t\r ]*[=+\-@]/.test(value)) value = `'${value}`

    return `"${value.replace(/"/g, '""')}"`
  }

  const contents = [headers, ...rows]

    .map((row) => row.map(escapeCell).join(","))

    .join("\r\n")

  const blob = new Blob(["\uFEFF", contents], {
    type: "text/csv;charset=utf-8",
  })

  downloadBlob(`${safeFilename(filename)}.csv`, blob)
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)

  const link = document.createElement("a")

  link.href = url

  link.download = filename

  document.body.append(link)

  link.click()

  link.remove()

  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function downloadTemplatePdf(name: string, imagePath: string) {
  const { jsPDF } = await import("jspdf")

  const image = new Image()

  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()

    image.onerror = () =>
      reject(new Error("Could not load the document image."))

    image.src = imagePath
  })

  const pdf = new jsPDF({
    orientation:
      image.naturalWidth > image.naturalHeight ? "landscape" : "portrait",

    unit: "mm",

    format: "a4",
  })

  const pageWidth = pdf.internal.pageSize.getWidth()

  const pageHeight = pdf.internal.pageSize.getHeight()

  const margin = 10

  const scale = Math.min(
    (pageWidth - margin * 2) / image.naturalWidth,

    (pageHeight - margin * 2) / image.naturalHeight,
  )

  const width = image.naturalWidth * scale

  const height = image.naturalHeight * scale

  pdf.addImage(
    image,

    "PNG",

    (pageWidth - width) / 2,

    (pageHeight - height) / 2,

    width,

    height,
  )

  pdf.save(`${safeFilename(name)}.pdf`)
}

export async function downloadResponsePdf(response: {
  id: string

  form: string

  resident: string

  submitted: string

  answers: Array<[string, string]>

  attachmentPaths?: string[]
}) {
  const { jsPDF } = await import("jspdf")

  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })

  const pageWidth = pdf.internal.pageSize.getWidth()

  const pageHeight = pdf.internal.pageSize.getHeight()

  const margin = 18

  const contentWidth = pageWidth - margin * 2

  let y = margin

  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - margin) {
      pdf.addPage()

      y = margin
    }
  }

  const addWrappedText = (value: string, options: TextOptions) => {
    pdf.setFont("helvetica", options.bold ? "bold" : "normal")

    pdf.setFontSize(options.fontSize)

    const lines = pdf.splitTextToSize(value || "-", contentWidth) as string[]

    const lineHeight = options.fontSize * 0.45

    for (const line of lines) {
      ensureSpace(lineHeight)

      pdf.text(line, margin, y)

      y += lineHeight
    }

    y += options.gap ?? 0
  }

  pdf.setFont("helvetica", "bold")

  pdf.setFontSize(10)

  pdf.text("BARR.IO · SUBMITTED DOCUMENT", margin, y)

  pdf.text(response.id, pageWidth - margin, y, { align: "right" })

  y += 10

  pdf.setDrawColor(0, 168, 150)

  pdf.line(margin, y, pageWidth - margin, y)

  y += 10

  addWrappedText(response.form, { fontSize: 18, bold: true, gap: 4 })

  addWrappedText(
    `Submitted by ${response.resident} on ${response.submitted}`,

    { fontSize: 10, gap: 8 },
  )

  for (const [label, answer] of response.answers) {
    addWrappedText(label, { fontSize: 10, bold: true, gap: 2 })

    addWrappedText(answer, { fontSize: 11, gap: 7 })
  }

  if (response.attachmentPaths?.length) {
    addWrappedText("Attachments", { fontSize: 12, bold: true, gap: 3 })

    for (const path of response.attachmentPaths) {
      addWrappedText(path.split(/[\\/]/).pop() || "Attachment", {
        fontSize: 10,

        gap: 2,
      })
    }
  }

  ensureSpace(24)

  y += 12

  pdf.setDrawColor(120)

  pdf.line(margin, y, margin + 65, y)

  pdf.line(pageWidth - margin - 65, y, pageWidth - margin, y)

  y += 5

  pdf.setFont("helvetica", "normal")

  pdf.setFontSize(9)

  pdf.text("Reviewed by", margin, y)

  pdf.text("Date processed", pageWidth - margin, y, { align: "right" })

  pdf.save(`${safeFilename(response.form)}-${safeFilename(response.id)}.pdf`)
}

export async function downloadRequestPdf(
  request: {
    id: string

    resident: string

    document: string

    submitted: string

    copies: number

    details?: Array<[string, string]>
  },

  template?: { name: string; imagePath: string },
) {
  const { jsPDF } = await import("jspdf")

  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })

  const pageWidth = pdf.internal.pageSize.getWidth()

  const pageHeight = pdf.internal.pageSize.getHeight()

  const margin = 18

  const contentWidth = pageWidth - margin * 2

  let y = margin

  pdf.setFont("helvetica", "bold")

  pdf.setFontSize(10)

  pdf.text("BARR.IO · DOCUMENT REQUEST", margin, y)

  pdf.text(request.id, pageWidth - margin, y, { align: "right" })

  y += 10

  pdf.setDrawColor(0, 168, 150)

  pdf.line(margin, y, pageWidth - margin, y)

  y += 12

  pdf.setFontSize(18)

  pdf.text("Requested document", margin, y)

  y += 10

  pdf.setFontSize(14)

  const documentLines = pdf.splitTextToSize(request.document, contentWidth)

  pdf.text(documentLines, margin, y)

  y += documentLines.length * 7 + 8

  pdf.setFont("helvetica", "normal")

  pdf.setFontSize(11)

  const details: Array<[string, string]> = [
    ["Resident", request.resident],
    ["Request date", request.submitted],
    ["Copies requested", String(request.copies)],
    ...(request.details ?? []).map(
      ([label, value]): [string, string] => [
        label
          .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
          .replace(/[_-]+/g, " ")
          .replace(/\b\w/g, (character) => character.toUpperCase()),
        value,
      ],
    ),
  ]

  for (const [label, value] of details) {
    pdf.setFont("helvetica", "bold")

    pdf.text(label, margin, y)

    y += 5

    pdf.setFont("helvetica", "normal")

    const lines = pdf.splitTextToSize(value || "-", contentWidth)

    pdf.text(lines, margin, y)

    y += lines.length * 5 + 6

    if (y > pageHeight - margin - 14) {
      pdf.addPage()

      y = margin
    }
  }

  if (template) {
    pdf.setFont("helvetica", "bold")
    pdf.text(`Included template: ${template.name}`, margin, y)
    y += 7
  }

  y += 12

  pdf.setDrawColor(120)

  pdf.line(margin, y, margin + 65, y)

  pdf.text("Processed by", margin, y + 5)

  pdf.line(pageWidth - margin - 65, y, pageWidth - margin, y)

  pdf.text("Date processed", pageWidth - margin - 65, y + 5)

  if (template) {
    const image = new Image()

    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()

      image.onerror = () =>
        reject(new Error("Could not load the requested document template."))

      image.src = template.imagePath
    })

    pdf.addPage(
      "a4",
      image.naturalWidth > image.naturalHeight ? "landscape" : "portrait",
    )

    const imagePageWidth = pdf.internal.pageSize.getWidth()

    const imagePageHeight = pdf.internal.pageSize.getHeight()

    const imageMargin = 10

    const scale = Math.min(
      (imagePageWidth - imageMargin * 2) / image.naturalWidth,

      (imagePageHeight - imageMargin * 2) / image.naturalHeight,
    )

    const width = image.naturalWidth * scale

    const height = image.naturalHeight * scale

    pdf.addImage(
      image,

      "PNG",

      (imagePageWidth - width) / 2,

      (imagePageHeight - height) / 2,

      width,

      height,
    )
  }

  pdf.save(`${safeFilename(request.document)}-${safeFilename(request.id)}.pdf`)
}
