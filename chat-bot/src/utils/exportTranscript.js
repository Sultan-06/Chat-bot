/**
 * Export the active conversation as a .txt or .pdf file.
 */

const PDF_PAGE_W = 595.28 // A4 width in pt
const PDF_PAGE_H = 841.89 // A4 height in pt
const MARGIN_X = 46
const MARGIN_TOP = 50
const MARGIN_BOTTOM = 50
const CONTENT_W = PDF_PAGE_W - MARGIN_X * 2

const WINANSI_MAP = new Map([
  [0x20ac, 0x80], // €
  [0x201a, 0x82], // ‚
  [0x0192, 0x83], // ƒ
  [0x201e, 0x84], // „
  [0x2026, 0x85], // …
  [0x2020, 0x86], // †
  [0x2021, 0x87], // ‡
  [0x02c6, 0x88], // ˆ
  [0x2030, 0x89], // ‰
  [0x0160, 0x8a], // Š
  [0x2039, 0x8b], // ‹
  [0x0152, 0x8c], // Œ
  [0x017d, 0x8e], // Ž
  [0x2018, 0x91], // ‘
  [0x2019, 0x92], // ’
  [0x201c, 0x93], // “
  [0x201d, 0x94], // ”
  [0x2022, 0x95], // •
  [0x2013, 0x96], // –
  [0x2014, 0x97], // —
  [0x02dc, 0x98], // ˜
  [0x2122, 0x99], // ™
  [0x0161, 0x9a], // š
  [0x203a, 0x9b], // ›
  [0x0153, 0x9c], // œ
  [0x017e, 0x9e], // ž
  [0x0178, 0x9f], // Ÿ
])

function isWinAnsiChar(ch) {
  const code = ch.charCodeAt(0)
  if (code <= 0xff) return true
  if (code === 0x202f || code === 0x2009 || code === 0x2007) return true
  return WINANSI_MAP.has(code)
}

function hasNonWinAnsi(text) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 0x0a || code === 0x0d || code === 0x09) continue
    if (!isWinAnsiChar(text[i])) return true
  }
  return false
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function getMetadataLines({ title, persona, language, timeStr }) {
  return [
    `Title: ${title || 'Untitled Conversation'}`,
    `Exported: ${timeStr}`,
    `Persona: ${persona || 'General Assistant'}`,
    `Language: ${language || 'English'}`,
  ]
}

/**
 * Strip inline markdown formatting markers for clean readable PDF prose.
 */
function cleanInlineMarkdown(line) {
  return line
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '[Image: $1]')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\*\*\*(.+?)\*\*\*/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
}

/**
 * Parse a message body into typed blocks (heading, bullet, code, paragraph).
 */
function parseMessageBlocks(content) {
  const blocks = []
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n')
  let inCode = false
  let codeLines = []

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (trimmed.startsWith('```')) {
      if (!inCode) {
        inCode = true
        codeLines = []
      } else {
        blocks.push({ type: 'code', lines: codeLines })
        inCode = false
        codeLines = []
      }
      continue
    }

    if (inCode) {
      codeLines.push(rawLine.replace(/\t/g, '  '))
      continue
    }

    if (!trimmed) {
      blocks.push({ type: 'spacer' })
      continue
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/)
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: cleanInlineMarkdown(headingMatch[2]),
      })
      continue
    }

    const bulletMatch = rawLine.match(/^\s*[-*+]\s+(.*)$/)
    if (bulletMatch) {
      blocks.push({
        type: 'bullet',
        text: '• ' + cleanInlineMarkdown(bulletMatch[1]),
      })
      continue
    }

    blocks.push({
      type: 'paragraph',
      text: cleanInlineMarkdown(rawLine),
    })
  }

  if (inCode && codeLines.length > 0) {
    blocks.push({ type: 'code', lines: codeLines })
  }

  return blocks
}

/**
 * Encode a string as a WinAnsi PDF literal byte array (`(...)`).
 */
function encodePdfLiteralBytes(str) {
  const out = [0x28] // '('
  for (let i = 0; i < str.length; i++) {
    const rawCode = str.charCodeAt(i)
    let b
    if (rawCode === 0x202f || rawCode === 0x2009 || rawCode === 0x2007 || rawCode === 0x00a0) {
      b = 0x20
    } else {
      b = rawCode <= 0xff ? rawCode : (WINANSI_MAP.get(rawCode) ?? 0x3f)
    }
    if (b < 0x20 && b !== 0x09) b = 0x20
    if (b === 0x28 || b === 0x29 || b === 0x5c) {
      out.push(0x5c, b) // escape (, ), \
    } else if (b > 0x7e) {
      const oct = b.toString(8).padStart(3, '0')
      out.push(0x5c, oct.charCodeAt(0), oct.charCodeAt(1), oct.charCodeAt(2))
    } else {
      out.push(b)
    }
  }
  out.push(0x29) // ')'
  return new Uint8Array(out)
}

function createTextMeasurer() {
  if (typeof document === 'undefined') {
    return (text, fontSize, isMono) => text.length * fontSize * (isMono ? 0.6 : 0.52)
  }
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  return (text, fontSize, isMono, isBold) => {
    const weight = isBold ? '700 ' : ''
    const family = isMono ? '"Courier New", Courier, monospace' : 'Helvetica, Arial, sans-serif'
    ctx.font = `${weight}${fontSize}px ${family}`
    return ctx.measureText(text).width * 1.03
  }
}

function wrapLineToWidth(text, maxWidth, fontSize, measure, { isMono = false, isBold = false } = {}) {
  const safe = String(text || '')
  if (!safe) return ['']
  const words = safe.split(' ')
  const out = []
  let current = ''

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (measure(candidate, fontSize, isMono, isBold) <= maxWidth) {
      current = candidate
      continue
    }

    if (current) {
      out.push(current)
      current = ''
    }

    if (measure(word, fontSize, isMono, isBold) <= maxWidth) {
      current = word
    } else {
      // Break overly long token/URL by character
      let chunk = ''
      for (const ch of word) {
        const nextChunk = chunk + ch
        if (measure(nextChunk, fontSize, isMono, isBold) > maxWidth && chunk) {
          out.push(chunk)
          chunk = ch
        } else {
          chunk = nextChunk
        }
      }
      current = chunk
    }
  }

  if (current) out.push(current)
  return out.length > 0 ? out : ['']
}

function pdfNum(n) {
  return Number(n.toFixed(2))
}

function asciiBytes(str) {
  const arr = new Uint8Array(str.length)
  for (let i = 0; i < str.length; i++) {
    arr[i] = str.charCodeAt(i) & 0xff
  }
  return arr
}

function concatByteArrays(chunks) {
  let total = 0
  for (const c of chunks) total += c.length
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

/**
 * Assemble PDF 1.4 binary bytes from indirect object payloads (`Uint8Array`s).
 * Object IDs are 1-based matching array index + 1.
 */
function buildPdfFileFromObjects(objects) {
  const header = asciiBytes('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
  const parts = [header]
  const offsets = [0]
  let pos = header.length

  for (let i = 0; i < objects.length; i++) {
    offsets.push(pos)
    const objHead = asciiBytes(`${i + 1} 0 obj\n`)
    const objBody = objects[i]
    const objTail = asciiBytes('\nendobj\n')
    parts.push(objHead, objBody, objTail)
    pos += objHead.length + objBody.length + objTail.length
  }

  const xrefOffset = pos
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`]
  for (let i = 1; i < offsets.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  }
  xrefLines.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)
  parts.push(asciiBytes(xrefLines.join('')))

  return new Blob(parts, { type: 'application/pdf' })
}

/**
 * Generate a crisp selectable vector PDF for standard Latin / code transcripts.
 */
function buildVectorPdf({ title, messages, persona, language, timeStr }) {
  const measure = createTextMeasurer()
  const pages = [[]] // each page stores byte chunks of PDF content stream
  let y = PDF_PAGE_H - MARGIN_TOP

  const curStream = () => pages[pages.length - 1]
  const pushOp = (str) => curStream().push(asciiBytes(str + '\n'))
  const drawText = (fontRef, size, x, baselineY, rgb, text) => {
    curStream().push(
      asciiBytes(`BT /${fontRef} ${pdfNum(size)} Tf ${rgb} rg 1 0 0 1 ${pdfNum(x)} ${pdfNum(baselineY)} Tm `),
      encodePdfLiteralBytes(text),
      asciiBytes(' Tj ET\n')
    )
  }

  const ensureSpace = (neededPt) => {
    if (y - neededPt < MARGIN_BOTTOM) {
      pages.push([])
      y = PDF_PAGE_H - MARGIN_TOP
    }
  }

  // Header band on Page 1
  const headerH = 38
  pushOp(`0.118 0.114 0.106 rg ${MARGIN_X} ${pdfNum(y - headerH)} ${pdfNum(CONTENT_W)} ${headerH} re f`)
  drawText('F2', 14.5, MARGIN_X + 14, y - 24, '0.988 0.984 0.973', 'Aura AI  —  Conversation Transcript')
  y -= headerH + 8

  // Metadata card
  const metaLines = getMetadataLines({ title, persona, language, timeStr })
  const wrappedMeta = metaLines.flatMap((line) =>
    wrapLineToWidth(line, CONTENT_W - 24, 9.5, measure)
  )
  const metaBoxH = wrappedMeta.length * 13.5 + 14
  pushOp(
    `0.969 0.961 0.941 rg 0.902 0.886 0.847 RG 0.8 w ${MARGIN_X} ${pdfNum(y - metaBoxH)} ${pdfNum(CONTENT_W)} ${pdfNum(metaBoxH)} re B`
  )
  let my = y - 16
  for (const line of wrappedMeta) {
    drawText('F1', 9.5, MARGIN_X + 12, my, '0.25 0.23 0.21', line)
    my -= 13.5
  }
  y -= metaBoxH + 18

  if (!messages || messages.length === 0) {
    drawText('F1', 10.5, MARGIN_X, y, '0.43 0.415 0.388', '(No messages in this conversation yet.)')
  } else {
    for (const msg of messages) {
      const isUser = msg.role === 'user'
      const roleLabel = isUser ? 'You' : 'Aura AI'
      const ts = msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString() : ''

      ensureSpace(34)

      // Subtle divider bar before each turn
      pushOp(`0.91 0.89 0.85 RG 0.6 w ${MARGIN_X} ${pdfNum(y)} m ${pdfNum(PDF_PAGE_W - MARGIN_X)} ${pdfNum(y)} l S`)
      y -= 15

      // Role heading + right-aligned timestamp
      drawText(
        'F2',
        10.5,
        MARGIN_X,
        y,
        isUser ? '0.431 0.416 0.388' : '0.118 0.114 0.106',
        roleLabel
      )
      if (ts) {
        const tsW = measure(ts, 8.5, false, false)
        drawText('F1', 8.5, PDF_PAGE_W - MARGIN_X - tsW, y, '0.52 0.50 0.47', ts)
      }
      y -= 16

      // Attachments metadata
      if (msg.images?.length) {
        const imgLine = `[Attached Images: ${msg.images.map((i) => i.name || 'image').join(', ')}]`
        for (const wLine of wrapLineToWidth(imgLine, CONTENT_W, 9, measure)) {
          ensureSpace(14)
          drawText('F1', 9, MARGIN_X, y, '0.43 0.415 0.388', wLine)
          y -= 13
        }
      }
      if (msg.documents?.length) {
        const docLine = `[Attached Documents: ${msg.documents.map((d) => d.name || 'document').join(', ')}]`
        for (const wLine of wrapLineToWidth(docLine, CONTENT_W, 9, measure)) {
          ensureSpace(14)
          drawText('F1', 9, MARGIN_X, y, '0.43 0.415 0.388', wLine)
          y -= 13
        }
      }

      // Message content blocks
      const blocks = parseMessageBlocks(msg.content)
      for (const block of blocks) {
        if (block.type === 'spacer') {
          y -= 6
          continue
        }

        if (block.type === 'heading') {
          const size = block.level <= 2 ? 11.5 : 10.5
          const wrapped = wrapLineToWidth(block.text, CONTENT_W, size, measure, { isBold: true })
          y -= 3
          for (const wLine of wrapped) {
            ensureSpace(16)
            drawText('F2', size, MARGIN_X, y, '0.118 0.114 0.106', wLine)
            y -= size + 4
          }
          continue
        }

        if (block.type === 'code') {
          const wrappedCode = block.lines.flatMap((l) =>
            wrapLineToWidth(l, CONTENT_W - 18, 8.8, measure, { isMono: true })
          )
          if (wrappedCode.length === 0) continue

          // Render code lines chunked across page boundaries if needed
          let idx = 0
          while (idx < wrappedCode.length) {
            if (y - MARGIN_BOTTOM < 30) {
              ensureSpace(34)
              continue
            }
            const availLines = Math.max(1, Math.floor((y - MARGIN_BOTTOM - 18) / 12.2))
            const chunk = wrappedCode.slice(idx, idx + availLines)
            const boxH = chunk.length * 12.2 + 12
            pushOp(
              `0.955 0.949 0.937 rg 0.89 0.875 0.84 RG 0.5 w ${MARGIN_X} ${pdfNum(y - boxH)} ${pdfNum(CONTENT_W)} ${pdfNum(boxH)} re B`
            )
            let cy = y - 14
            for (const cLine of chunk) {
              drawText('F3', 8.8, MARGIN_X + 9, cy, '0.14 0.13 0.12', cLine)
              cy -= 12.2
            }
            y -= boxH + 7
            idx += chunk.length
          }
          continue
        }

        const isBullet = block.type === 'bullet'
        const indentX = isBullet ? MARGIN_X + 10 : MARGIN_X
        const maxW = isBullet ? CONTENT_W - 10 : CONTENT_W
        const wrapped = wrapLineToWidth(block.text, maxW, 10, measure)
        for (const wLine of wrapped) {
          ensureSpace(15)
          drawText('F1', 10, indentX, y, '0.118 0.114 0.106', wLine)
          y -= 14
        }
      }

      y -= 10
    }
  }

  // Draw footers on all pages
  const totalPages = pages.length
  for (let p = 0; p < totalPages; p++) {
    const stream = pages[p]
    stream.push(
      asciiBytes(`0.88 0.86 0.82 RG 0.6 w ${MARGIN_X} 34 m ${pdfNum(PDF_PAGE_W - MARGIN_X)} 34 l S\n`),
      asciiBytes('BT /F1 8.5 Tf 0.48 0.46 0.43 rg 1 0 0 1 46 21 Tm '),
      encodePdfLiteralBytes('Aura AI — Conversation Transcript'),
      asciiBytes(' Tj ET\n')
    )
    const pgLabel = `Page ${p + 1} of ${totalPages}`
    const pgW = measure(pgLabel, 8.5, false, false)
    stream.push(
      asciiBytes(`BT /F1 8.5 Tf 0.48 0.46 0.43 rg 1 0 0 1 ${pdfNum(PDF_PAGE_W - MARGIN_X - pgW)} 21 Tm `),
      encodePdfLiteralBytes(pgLabel),
      asciiBytes(' Tj ET\n')
    )
  }

  // Assemble PDF indirect objects:
  // 1: Catalog, 2: Pages, 3: Helvetica (F1), 4: Helvetica-Bold (F2), 5: Courier (F3), then per page: Page + Content stream
  const objects = []
  const pageObjIds = []
  const firstPageId = 6

  for (let p = 0; p < totalPages; p++) {
    pageObjIds.push(`${firstPageId + p * 2} 0 R`)
  }

  objects.push(asciiBytes('<< /Type /Catalog /Pages 2 0 R >>'))
  objects.push(asciiBytes(`<< /Type /Pages /Kids [${pageObjIds.join(' ')}] /Count ${totalPages} >>`))
  objects.push(asciiBytes('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'))
  objects.push(asciiBytes('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'))
  objects.push(asciiBytes('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'))

  for (let p = 0; p < totalPages; p++) {
    const streamBytes = concatByteArrays(pages[p])
    const contentId = firstPageId + p * 2 + 1
    objects.push(
      asciiBytes(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_W} ${PDF_PAGE_H}] ` +
          `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>`
      )
    )
    objects.push(
      concatByteArrays([
        asciiBytes(`<< /Length ${streamBytes.length} >>\nstream\n`),
        streamBytes,
        asciiBytes('\nendstream'),
      ])
    )
  }

  return buildPdfFileFromObjects(objects)
}

/**
 * Fallback crisp high-DPI canvas-to-PDF renderer for multilingual Unicode scripts
 * (Kannada, Hindi, Tamil, Telugu, Marathi, Japanese, Arabic RTL, and emojis).
 */
function buildCanvasUnicodePdf({ title, messages, persona, language, timeStr }) {
  const SCALE = 2
  const PX_W = Math.round(PDF_PAGE_W)
  const PX_H = Math.round(PDF_PAGE_H)
  const canvases = []

  const makePageCanvas = () => {
    const c = document.createElement('canvas')
    c.width = PX_W * SCALE
    c.height = PX_H * SCALE
    const ctx = c.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, PX_W, PX_H)
    canvases.push(c)
    return ctx
  }

  let ctx = makePageCanvas()

  const wrapCanvasText = (text, maxW, font) => {
    ctx.font = font
    const words = String(text || '').split(' ')
    const out = []
    let line = ''
    for (const w of words) {
      const cand = line ? `${line} ${w}` : w
      if (ctx.measureText(cand).width <= maxW) {
        line = cand
      } else {
        if (line) out.push(line)
        if (ctx.measureText(w).width <= maxW) {
          line = w
        } else {
          let part = ''
          for (const ch of w) {
            if (ctx.measureText(part + ch).width > maxW && part) {
              out.push(part)
              part = ch
            } else {
              part += ch
            }
          }
          line = part
        }
      }
    }
    if (line) out.push(line)
    return out.length ? out : ['']
  }

  let topY = MARGIN_TOP
  const ensureTopSpace = (needed) => {
    if (topY + needed > PX_H - MARGIN_BOTTOM) {
      ctx = makePageCanvas()
      topY = MARGIN_TOP
    }
  }

  const SANS = 'Inter, "Segoe UI Emoji", "Nirmala UI", Arial, sans-serif'
  const MONO = '"Courier New", Consolas, monospace'

  // Header box
  ctx.fillStyle = '#1E1D1B'
  ctx.fillRect(MARGIN_X, topY, CONTENT_W, 38)
  ctx.fillStyle = '#FCFBF8'
  ctx.font = `700 14.5px ${SANS}`
  ctx.fillText('Aura AI  —  Conversation Transcript', MARGIN_X + 14, topY + 24)
  topY += 46

  // Metadata card
  const metaLines = getMetadataLines({ title, persona, language, timeStr }).flatMap((l) =>
    wrapCanvasText(l, CONTENT_W - 24, `9.5px ${SANS}`)
  )
  const metaH = metaLines.length * 14 + 14
  ctx.fillStyle = '#FAF9F5'
  ctx.strokeStyle = '#E6E2D8'
  ctx.lineWidth = 1
  ctx.fillRect(MARGIN_X, topY, CONTENT_W, metaH)
  ctx.strokeRect(MARGIN_X, topY, CONTENT_W, metaH)
  ctx.fillStyle = '#3F3D39'
  ctx.font = `9.5px ${SANS}`
  let my = topY + 17
  for (const mLine of metaLines) {
    ctx.fillText(mLine, MARGIN_X + 12, my)
    my += 14
  }
  topY += metaH + 18

  if (!messages || messages.length === 0) {
    ctx.fillStyle = '#6E6A63'
    ctx.font = `10.5px ${SANS}`
    ctx.fillText('(No messages in this conversation yet.)', MARGIN_X, topY + 10)
  } else {
    for (const msg of messages) {
      const isUser = msg.role === 'user'
      const ts = msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString() : ''
      ensureTopSpace(36)

      ctx.strokeStyle = '#E8E4DA'
      ctx.beginPath()
      ctx.moveTo(MARGIN_X, topY)
      ctx.lineTo(PX_W - MARGIN_X, topY)
      ctx.stroke()
      topY += 16

      ctx.fillStyle = isUser ? '#6E6A63' : '#1E1D1B'
      ctx.font = `700 10.5px ${SANS}`
      ctx.fillText(isUser ? 'You' : 'Aura AI', MARGIN_X, topY)

      if (ts) {
        ctx.fillStyle = '#858077'
        ctx.font = `8.5px ${SANS}`
        const tsW = ctx.measureText(ts).width
        ctx.fillText(ts, PX_W - MARGIN_X - tsW, topY)
      }
      topY += 16

      if (msg.images?.length) {
        const line = `[Attached Images: ${msg.images.map((i) => i.name || 'image').join(', ')}]`
        for (const wLine of wrapCanvasText(line, CONTENT_W, `9px ${SANS}`)) {
          ensureTopSpace(14)
          ctx.fillStyle = '#6E6A63'
          ctx.font = `9px ${SANS}`
          ctx.fillText(wLine, MARGIN_X, topY)
          topY += 13
        }
      }
      if (msg.documents?.length) {
        const line = `[Attached Documents: ${msg.documents.map((d) => d.name || 'document').join(', ')}]`
        for (const wLine of wrapCanvasText(line, CONTENT_W, `9px ${SANS}`)) {
          ensureTopSpace(14)
          ctx.fillStyle = '#6E6A63'
          ctx.font = `9px ${SANS}`
          ctx.fillText(wLine, MARGIN_X, topY)
          topY += 13
        }
      }

      const blocks = parseMessageBlocks(msg.content)
      for (const block of blocks) {
        if (block.type === 'spacer') {
          topY += 6
          continue
        }
        if (block.type === 'heading') {
          const size = block.level <= 2 ? 11.5 : 10.5
          const font = `700 ${size}px ${SANS}`
          topY += 3
          for (const wLine of wrapCanvasText(block.text, CONTENT_W, font)) {
            ensureTopSpace(16)
            ctx.fillStyle = '#1E1D1B'
            ctx.font = font
            ctx.fillText(wLine, MARGIN_X, topY)
            topY += size + 4
          }
          continue
        }
        if (block.type === 'code') {
          const font = `8.8px ${MONO}`
          const wrapped = block.lines.flatMap((l) => wrapCanvasText(l, CONTENT_W - 18, font))
          for (const cLine of wrapped) {
            ensureTopSpace(14)
            ctx.fillStyle = '#F7F5F0'
            ctx.fillRect(MARGIN_X, topY - 10, CONTENT_W, 13)
            ctx.fillStyle = '#1E1D1B'
            ctx.font = font
            ctx.fillText(cLine, MARGIN_X + 8, topY)
            topY += 12.5
          }
          topY += 4
          continue
        }

        const isBullet = block.type === 'bullet'
        const font = `10px ${SANS}`
        for (const wLine of wrapCanvasText(block.text, isBullet ? CONTENT_W - 10 : CONTENT_W, font)) {
          ensureTopSpace(15)
          ctx.fillStyle = '#1E1D1B'
          ctx.font = font
          ctx.fillText(wLine, isBullet ? MARGIN_X + 10 : MARGIN_X, topY)
          topY += 14
        }
      }

      topY += 10
    }
  }

  // Stamp footers on every page canvas and encode JPEGs
  const totalPages = canvases.length
  const pageImages = canvases.map((c, idx) => {
    const cCtx = c.getContext('2d')
    cCtx.strokeStyle = '#E0DCD1'
    cCtx.lineWidth = 0.8
    cCtx.beginPath()
    cCtx.moveTo(MARGIN_X, PX_H - 34)
    cCtx.lineTo(PX_W - MARGIN_X, PX_H - 34)
    cCtx.stroke()
    cCtx.fillStyle = '#7A756D'
    cCtx.font = `8.5px ${SANS}`
    cCtx.fillText('Aura AI — Conversation Transcript', MARGIN_X, PX_H - 21)
    const pgLabel = `Page ${idx + 1} of ${totalPages}`
    const pgW = cCtx.measureText(pgLabel).width
    cCtx.fillText(pgLabel, PX_W - MARGIN_X - pgW, PX_H - 21)

    const b64 = c.toDataURL('image/jpeg', 0.92).split(',')[1]
    const raw = atob(b64)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    return { bytes, w: c.width, h: c.height }
  })

  // Assemble image-backed PDF objects:
  // 1: Catalog, 2: Pages, then 3 objects per page (Page, XObject Image, Content stream)
  const objects = []
  const pageKids = []
  const firstId = 3
  for (let p = 0; p < totalPages; p++) {
    pageKids.push(`${firstId + p * 3} 0 R`)
  }
  objects.push(asciiBytes('<< /Type /Catalog /Pages 2 0 R >>'))
  objects.push(asciiBytes(`<< /Type /Pages /Kids [${pageKids.join(' ')}] /Count ${totalPages} >>`))

  for (let p = 0; p < totalPages; p++) {
    const img = pageImages[p]
    const imgId = firstId + p * 3 + 1
    const contentId = firstId + p * 3 + 2
    const drawCmd = asciiBytes(`q ${PDF_PAGE_W} 0 0 ${PDF_PAGE_H} 0 0 cm /Im0 Do Q`)

    objects.push(
      asciiBytes(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_W} ${PDF_PAGE_H}] ` +
          `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`
      )
    )
    objects.push(
      concatByteArrays([
        asciiBytes(
          `<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} ` +
            `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`
        ),
        img.bytes,
        asciiBytes('\nendstream'),
      ])
    )
    objects.push(
      concatByteArrays([
        asciiBytes(`<< /Length ${drawCmd.length} >>\nstream\n`),
        drawCmd,
        asciiBytes('\nendstream'),
      ])
    )
  }

  return buildPdfFileFromObjects(objects)
}

export function exportTranscriptAsTxt({ title, messages, persona, language }) {
  const now = new Date()
  const dateStr = now.toISOString().slice(0, 10)
  const timeStr = now.toLocaleString()

  const lines = [
    `Aura AI – Conversation Transcript`,
    `=====================================`,
    `Title:    ${title || 'Untitled Conversation'}`,
    `Exported: ${timeStr}`,
    `Persona:  ${persona || 'General Assistant'}`,
    `Language: ${language || 'English'}`,
    `=====================================`,
    ``,
  ]

  for (const msg of messages || []) {
    const role = msg.role === 'user' ? 'You' : 'Aura AI'
    const ts = msg.timestamp
      ? new Date(msg.timestamp).toLocaleTimeString()
      : ''
    lines.push(`[${ts}] ${role}:`)
    if (msg.images?.length) {
      lines.push(`[Images: ${msg.images.map((i) => i.name).join(', ')}]`)
    }
    if (msg.documents?.length) {
      lines.push(`[Documents: ${msg.documents.map((d) => d.name).join(', ')}]`)
    }
    if (msg.content) lines.push(msg.content)
    lines.push(``)
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' })
  triggerBlobDownload(blob, `aura-ai-transcript-${dateStr}.txt`)
}

export function exportTranscriptAsPdf({ title, messages, persona, language }) {
  const now = new Date()
  const dateStr = now.toISOString().slice(0, 10)
  const timeStr = now.toLocaleString()

  const combinedText = [
    title || '',
    persona || '',
    language || '',
    ...(messages || []).map((m) => m.content || ''),
  ].join('\n')

  const blob = hasNonWinAnsi(combinedText) && typeof document !== 'undefined'
    ? buildCanvasUnicodePdf({ title, messages, persona, language, timeStr })
    : buildVectorPdf({ title, messages, persona, language, timeStr })

  triggerBlobDownload(blob, `aura-ai-transcript-${dateStr}.pdf`)
}

export function exportTranscript({ title, messages, persona, language, format = 'txt' }) {
  if (format === 'pdf') {
    return exportTranscriptAsPdf({ title, messages, persona, language })
  }
  return exportTranscriptAsTxt({ title, messages, persona, language })
}
