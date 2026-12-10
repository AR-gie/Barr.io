import type { BarangayInformation, ResidentRequest } from "./models"
import {
  getRequestDocumentModel,
  splitDocumentText,
} from "./requestDocumentTemplate"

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

function formatProcessingDate() {
  return new Intl.DateTimeFormat("en-PH", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date())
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

export async function downloadTemplatePdf(
  name: string,
  barangayInformation: BarangayInformation = { aboutText: "", officials: [] },
) {
  const { jsPDF } = await import("jspdf")
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })
  await addRequestDocumentPage(pdf, name, undefined, barangayInformation)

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
  request: ResidentRequest,
  template?: { name: string },
  barangayInformation: BarangayInformation = { aboutText: "", officials: [] },
  processedBy = "Signed-in staff",
  processedDate = formatProcessingDate(),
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

  const columnGap = 10
  const columnWidth = (contentWidth - columnGap) / 2
  const valueLineHeight = 4
  pdf.setFont("helvetica", "normal")
  pdf.setFontSize(9)
  const receiptValueLines = (value: string, width: number) => {
    const lines = pdf.splitTextToSize(value || "-", width) as string[]

    if (lines.length <= 2) {
      return lines
    }

    let lastLine = lines[1]
    while (
      lastLine.length > 0 &&
      pdf.getTextWidth(`${lastLine}...`) > width
    ) {
      lastLine = lastLine.slice(0, -1)
    }

    return [lines[0], `${lastLine.trimEnd()}...`]
  }

  for (let index = 0; index < details.length; index += 2) {
    const row = details.slice(index, index + 2)
    const linesByColumn = row.map(([, value]) =>
      receiptValueLines(value, columnWidth),
    )
    const rowLineCount = Math.max(...linesByColumn.map((lines) => lines.length))

    row.forEach(([label], columnIndex) => {
      const x = margin + columnIndex * (columnWidth + columnGap)

      pdf.setFont("helvetica", "bold")
      pdf.setFontSize(8)
      pdf.text(label, x, y)

      pdf.setFont("helvetica", "normal")
      pdf.setFontSize(9)
      pdf.text(linesByColumn[columnIndex], x, y + 4)
    })

    y += 4 + rowLineCount * valueLineHeight + 4
  }

  if (template) {
    pdf.setFont("helvetica", "bold")
    pdf.text(`Included template: ${template.name}`, margin, y)
    y += 7
  }

  y = Math.min(y + 10, pageHeight - margin - 12)

  pdf.setDrawColor(120)
  pdf.setFont("helvetica", "normal")
  pdf.setFontSize(9)
  pdf.text(processedBy, margin + 32.5, y - 2, {
    align: "center",
    maxWidth: 65,
  })
  pdf.text(processedDate, pageWidth - margin - 32.5, y - 2, {
    align: "center",
    maxWidth: 65,
  })
  pdf.line(margin, y, margin + 65, y)
  pdf.text("Processed by", margin + 32.5, y + 5, { align: "center" })
  pdf.line(pageWidth - margin - 65, y, pageWidth - margin, y)
  pdf.text("Date processed", pageWidth - margin - 32.5, y + 5, {
    align: "center",
  })

  if (template) {
    pdf.addPage("a4", "portrait")
    await addRequestDocumentPage(
      pdf,
      template.name,
      request,
      barangayInformation,
    )
  }

  pdf.save(`${safeFilename(request.document)}-${safeFilename(request.id)}.pdf`)
}

async function addRequestDocumentPage(
  pdf: import("jspdf").jsPDF,
  title: string,
  request: ResidentRequest | undefined,
  barangayInformation: BarangayInformation,
) {
  const document = getRequestDocumentModel(title, request, barangayInformation)
  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const margin = 18
  const contentWidth = pageWidth - margin * 2
  const blue: [number, number, number] = [36, 66, 145]
  const brand = await loadImageAsPng("/assets/8b159.svg")
  const barangay = await loadImageAsPng("/assets/barangay-logo.jpg")

  pdf.setFillColor(0, 105, 92)
  pdf.circle(margin + 10, 28, 10, "F")
  pdf.addImage(brand.dataUrl, "PNG", margin + 6.8, 21, 6.4, 10)
  pdf.setFont("helvetica", "bold")
  pdf.setFontSize(3.6)
  pdf.setTextColor(255, 255, 255)
  pdf.text("BARR.IO", margin + 10, 36, { align: "center" })
  pdf.addImage(barangay.dataUrl, "PNG", pageWidth - margin - 20, 18, 20, 20)

  pdf.setTextColor(24, 34, 66)
  pdf.setFont("times", "normal")
  pdf.setFontSize(10)
  pdf.text("REPUBLIC OF THE PHILIPPINES", pageWidth / 2, 18, {
    align: "center",
  })
  pdf.text("PROVINCE OF PANGASINAN", pageWidth / 2, 24, { align: "center" })
  pdf.text("CITY OF URDANETA", pageWidth / 2, 30, { align: "center" })
  pdf.setFont("times", "bold")
  pdf.setFontSize(15)
  pdf.setTextColor(...blue)
  pdf.text("BARANGAY KALSADA", pageWidth / 2, 37, { align: "center" })
  pdf.setFontSize(10)
  pdf.setTextColor(24, 34, 66)
  pdf.text(document.office, pageWidth / 2, 44, { align: "center" })

  let y = 60
  pdf.setFont("times", "bold")
  pdf.setFontSize(document.title.length > 38 ? 16 : 20)
  pdf.setTextColor(...blue)
  const titleLines = pdf.splitTextToSize(document.title.toUpperCase(), contentWidth)
  pdf.text(titleLines, pageWidth / 2, y, { align: "center" })
  y += titleLines.length * 7 + 4
  pdf.setDrawColor(...blue)
  pdf.setLineWidth(0.7)
  pdf.line(margin, y, pageWidth - margin, y)
  y += 14

  const drawParagraph = (text: string, x: number, width: number, fontSize = 12) => {
    pdf.setFont("times", "normal")
    pdf.setFontSize(fontSize)
    pdf.setTextColor(24, 34, 66)
    const resolved = splitDocumentText(text, document.fields)
      .map((part) => part.text)
      .join("")
    const lines = pdf.splitTextToSize(resolved, width) as string[]
    pdf.text(lines, x, y)
    y += lines.length * (fontSize * 0.48) + 8
  }

  const drawFieldLine = (id: string, x: number, width: number, labelWidth: number) => {
    const item = document.detailFields.find((entry) => entry.id === id)
    if (!item) return
    pdf.setFont("helvetica", "bold")
    pdf.setFontSize(9)
    pdf.setTextColor(24, 34, 66)
    pdf.text(`${item.label}:`, x, y)
    pdf.setFont("times", "normal")
    pdf.setFontSize(11)
    const value = item.value || " "
    pdf.text(value, x + labelWidth, y, {
      maxWidth: width - labelWidth,
    })
    pdf.setDrawColor(24, 34, 66)
    pdf.setLineWidth(0.2)
    pdf.line(x + labelWidth, y + 1, x + width, y + 1)
  }

  if (document.kind === "settlement") {
    drawFieldLine("complainant", margin, contentWidth * 0.62, 33)
    drawFieldLine("caseNumber", margin + contentWidth * 0.66, contentWidth * 0.34, 31)
    y += 17
    drawFieldLine("respondent", margin, contentWidth * 0.62, 33)
    y += 22
  }

  if (document.kind === "identification") {
    const cardX = margin + 5
    const cardY = y
    const cardWidth = contentWidth - 10
    pdf.setDrawColor(...blue)
    pdf.setLineWidth(0.7)
    pdf.roundedRect(cardX, cardY, cardWidth, 95, 3, 3, "S")
    pdf.setFont("times", "bold")
    pdf.setFontSize(11)
    pdf.text("REPUBLIC OF THE PHILIPPINES / BARANGAY KALSADA", pageWidth / 2, cardY + 9, {
      align: "center",
    })
    pdf.setTextColor(...blue)
    pdf.text("OFFICIAL BARANGAY IDENTIFICATION CARD", pageWidth / 2, cardY + 15, {
      align: "center",
    })
    pdf.setDrawColor(...blue)
    pdf.line(cardX + 6, cardY + 18, cardX + cardWidth - 6, cardY + 18)
    pdf.setDrawColor(150, 160, 174)
    pdf.rect(cardX + 7, cardY + 24, 35, 38, "S")
    pdf.setFont("times", "normal")
    pdf.setFontSize(9)
    pdf.setTextColor(90, 100, 115)
    pdf.text("2 x 2 PHOTO", cardX + 24.5, cardY + 44, { align: "center" })
    let cardFieldY = cardY + 28
    for (const id of ["idNumber", "resident", "address", "birthDate", "civilStatus", "bloodType"]) {
      const item = document.detailFields.find((entry) => entry.id === id)
      if (!item) continue
      pdf.setFont("times", "bold")
      pdf.setFontSize(9)
      pdf.setTextColor(24, 34, 66)
      pdf.text(`${item.label}:`, cardX + 50, cardFieldY)
      pdf.setFont("times", "normal")
      pdf.text(item.value || "____________________", cardX + 75, cardFieldY, {
        maxWidth: cardWidth - 82,
      })
      cardFieldY += 7
    }
    const chairman = document.signatories[0]
    if (chairman?.signatureUrl) {
      const signature = await loadImageAsPng(chairman.signatureUrl)
      pdf.addImage(
        signature.dataUrl,
        "PNG",
        cardX + cardWidth - 65,
        cardY + 73,
        45,
        9,
      )
    }
    pdf.setDrawColor(24, 34, 66)
    pdf.line(cardX + cardWidth - 68, cardY + 83, cardX + cardWidth - 5, cardY + 83)
    if (chairman?.name) {
      pdf.setFont("times", "bold")
      pdf.setFontSize(8)
      pdf.text(chairman.name, cardX + cardWidth - 36, cardY + 88, {
        align: "center",
        maxWidth: 62,
      })
    }
    y = cardY + 102
    pdf.setDrawColor(24, 34, 66)
    pdf.roundedRect(cardX, y, cardWidth, 43, 3, 3, "S")
    pdf.setFont("times", "bold")
    pdf.setFontSize(11)
    pdf.text("IN CASE OF EMERGENCY PLEASE NOTIFY", pageWidth / 2, y + 9, {
      align: "center",
    })
    drawFieldLine("emergency", cardX + 8, cardWidth - 16, 40)
    y += 6
    drawFieldLine("address", cardX + 8, cardWidth - 16, 40)
    y += 16
    drawParagraph(document.paragraphs[0], margin + 8, contentWidth - 16, 9)
  } else if (document.kind === "guardianship") {
    pdf.setFont("times", "bold")
    pdf.setFontSize(12)
    pdf.text("TO WHOM IT MAY CONCERN:", margin, y)
    y += 10
    drawParagraph(document.paragraphs[0], margin, contentWidth)
    const tableY = y
    const widths = [contentWidth * 0.5, contentWidth * 0.28, contentWidth * 0.22]
    const labels = ["Name of Minor Child", "Age / Date of Birth", "Relationship"]
    const values = ["wardName", "wardBirthDate", "relationship"].map(
      (id) => document.fields[id] || "",
    )
    let x = margin
    for (let index = 0; index < labels.length; index += 1) {
      pdf.setDrawColor(94, 112, 137)
      pdf.setFillColor(239, 243, 248)
      pdf.rect(x, tableY, widths[index], 13, "FD")
      pdf.setFont("times", "bold")
      pdf.setFontSize(9)
      pdf.text(labels[index], x + 3, tableY + 8)
      pdf.rect(x, tableY + 13, widths[index], 15, "S")
      pdf.setFont("times", "normal")
      pdf.text(values[index] || " ", x + 3, tableY + 22)
      x += widths[index]
    }
    y += 38
    drawParagraph(document.paragraphs[1], margin, contentWidth)
  } else if (document.kind === "clearance") {
    const sidebarWidth = 48
    const bodyX = margin + sidebarWidth + 7
    const bodyWidth = contentWidth - sidebarWidth - 7
    pdf.setFillColor(...blue)
    pdf.rect(margin, y, sidebarWidth, 8, "F")
    pdf.setFont("helvetica", "bold")
    pdf.setFontSize(8)
    pdf.setTextColor(255, 255, 255)
    pdf.text("SANGGUNIAN BARANGAY", margin + 2, y + 5.5)
    y += 15
    pdf.setTextColor(24, 34, 66)
    for (const official of document.officials) {
      pdf.setFont("helvetica", "bold")
      pdf.setFontSize(7.5)
      pdf.text(official.value || "HON. __________________", margin, y)
      pdf.setFont("helvetica", "italic")
      pdf.text(official.label, margin, y + 4)
      y += 13
    }
    const bodyY = 75
    y = bodyY
    pdf.setFont("times", "bold")
    pdf.setFontSize(12)
    pdf.text("TO WHOM IT MAY CONCERN:", bodyX, y)
    y += 11
    document.paragraphs.forEach((paragraph) =>
      drawParagraph(paragraph, bodyX, bodyWidth, 10),
    )
  } else if (document.kind === "business") {
    pdf.setFont("times", "bold")
    pdf.setFontSize(13)
    pdf.text("BARANGAY CLEARANCE IS HEREBY GRANTED TO:", margin, y)
    y += 8
    const businessFields = document.detailFields.filter(
      (item) => item.id !== "issueDate",
    )
    const labelWidth = 61
    const rowHeight = 17
    for (const item of businessFields) {
      pdf.setDrawColor(105, 119, 142)
      pdf.setFillColor(239, 243, 248)
      pdf.rect(margin, y, labelWidth, rowHeight, "FD")
      pdf.rect(margin + labelWidth, y, contentWidth - labelWidth, rowHeight, "S")
      pdf.setFont("times", "bold")
      pdf.setFontSize(9)
      pdf.setTextColor(24, 34, 66)
      pdf.text(item.label, margin + 3, y + 10)
      pdf.setFont("times", "normal")
      pdf.setFontSize(10)
      pdf.text(item.value, margin + labelWidth + 4, y + 10, {
        maxWidth: contentWidth - labelWidth - 8,
      })
      y += rowHeight
    }
    y += 6
    document.paragraphs.forEach((paragraph) =>
      drawParagraph(paragraph, margin, contentWidth, 10),
    )
  } else {
    if (document.kind !== "settlement") {
      pdf.setFont("times", "bold")
      pdf.setFontSize(12)
      pdf.text("TO WHOM IT MAY CONCERN:", margin, y)
      y += 12
    }
    document.paragraphs.forEach((paragraph) =>
      drawParagraph(paragraph, margin, contentWidth),
    )
  }

  if (document.kind !== "identification") {
    const signerTop = Math.min(Math.max(y + 14, 244), pageHeight - 35)
    const gap = 16
    const signerWidth =
      document.signatories.length > 1
        ? (contentWidth - gap * (document.signatories.length - 1)) /
          document.signatories.length
        : 76
    const signerStart =
      pageWidth / 2 -
      (signerWidth * document.signatories.length +
        gap * (document.signatories.length - 1)) /
        2
    for (let index = 0; index < document.signatories.length; index += 1) {
      const signatory = document.signatories[index]
      const x = signerStart + index * (signerWidth + gap)
      if (signatory.signatureUrl) {
        const signature = await loadImageAsPng(signatory.signatureUrl)
        const signatureWidth = Math.min(42, signerWidth - 8)
        const signatureHeight = Math.min(
          12,
          signatureWidth * signature.height / signature.width,
        )
        pdf.addImage(
          signature.dataUrl,
          "PNG",
          x + (signerWidth - signatureWidth) / 2,
          signerTop - signatureHeight,
          signatureWidth,
          signatureHeight,
        )
      }
      pdf.setDrawColor(24, 34, 66)
      pdf.line(x, signerTop, x + signerWidth, signerTop)
      pdf.setTextColor(24, 34, 66)
      pdf.setFont("times", "bold")
      pdf.setFontSize(10)
      if (signatory.name) {
        pdf.text(signatory.name, x + signerWidth / 2, signerTop + 5, {
          align: "center",
          maxWidth: signerWidth,
        })
      }
      pdf.setFont("times", "italic")
      pdf.setFontSize(9)
      pdf.text(signatory.position, x + signerWidth / 2, signerTop + 10, {
        align: "center",
        maxWidth: signerWidth,
      })
    }
  }

  pdf.setDrawColor(204, 213, 227)
  pdf.line(margin, pageHeight - 20, pageWidth - margin, pageHeight - 20)
  pdf.setFont("helvetica", "normal")
  pdf.setFontSize(7)
  pdf.setTextColor(90, 105, 128)
  pdf.text(`Barangay Kalsada • Reference: ${document.reference}`, margin, pageHeight - 14)
}

async function loadImageAsPng(source: string) {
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
