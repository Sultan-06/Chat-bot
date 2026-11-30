import { API_BASE_URL } from '../config/api'

export const MAX_IMAGE_EDGE = 1280
export const MIN_IMAGE_EDGE = 32
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_TEXT_CHARS = 24_000
export const MAX_ATTACHMENTS = 4

const PLAIN_TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.xml',
  '.html', '.htm', '.yaml', '.yml', '.log', '.ini', '.conf',
  '.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.c', '.cpp',
  '.h', '.cs', '.go', '.rs', '.rb', '.php', '.sql', '.sh', '.css',
])

const BINARY_DOC_EXTENSIONS = new Set(['.pdf', '.docx', '.doc', '.rtf'])

function makeAttachmentId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}

function getExtension(name = '') {
  const idx = name.lastIndexOf('.')
  return idx >= 0 ? name.slice(idx).toLowerCase() : ''
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not decode this image format in your browser.'))
    img.src = src
  })
}

function canvasToDataUrl(canvas, type, quality) {
  return canvas.toDataURL(type, quality)
}

/**
 * Normalize & compress any browser-supported image into a PNG or JPEG data URL
 * within [32px .. 1280px] suitable for Vision APIs and chat storage.
 */
export async function prepareImageAttachment(fileOrBlob, fallbackName = 'image.jpg') {
  const name = fileOrBlob?.name || fallbackName
  const objUrl = URL.createObjectURL(fileOrBlob)

  try {
    const img = await loadImageElement(objUrl)
    const srcW = img.naturalWidth || img.width || 100
    const srcH = img.naturalHeight || img.height || 100

    let targetW = srcW
    let targetH = srcH

    const maxSide = Math.max(targetW, targetH)
    if (maxSide > MAX_IMAGE_EDGE) {
      const scale = MAX_IMAGE_EDGE / maxSide
      targetW = Math.max(1, Math.round(targetW * scale))
      targetH = Math.max(1, Math.round(targetH * scale))
    }

    // Ensure at least 32x32 for Groq Vision API requirements
    const minSide = Math.min(targetW, targetH)
    if (minSide < MIN_IMAGE_EDGE) {
      const scale = MIN_IMAGE_EDGE / minSide
      targetW = Math.min(MAX_IMAGE_EDGE, Math.max(MIN_IMAGE_EDGE, Math.round(targetW * scale)))
      targetH = Math.min(MAX_IMAGE_EDGE, Math.max(MIN_IMAGE_EDGE, Math.round(targetH * scale)))
    }

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')

    const isPngInput = fileOrBlob.type === 'image/png' || getExtension(name) === '.png'
    if (isPngInput) {
      ctx.drawImage(img, 0, 0, targetW, targetH)
      const pngUrl = canvasToDataUrl(canvas, 'image/png')
      // Keep crisp PNG for screenshots/diagrams if reasonably small (~450 KB raw base64)
      if (pngUrl.length <= 620_000) {
        return {
          id: makeAttachmentId('img'),
          kind: 'image',
          name,
          mimeType: 'image/png',
          dataUrl: pngUrl,
        }
      }
    }

    // White background so transparent PNG/SVG/WebP converts cleanly to JPEG
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, targetW, targetH)
    ctx.drawImage(img, 0, 0, targetW, targetH)
    const jpegUrl = canvasToDataUrl(canvas, 'image/jpeg', 0.85)

    return {
      id: makeAttachmentId('img'),
      kind: 'image',
      name,
      mimeType: 'image/jpeg',
      dataUrl: jpegUrl,
    }
  } finally {
    URL.revokeObjectURL(objUrl)
  }
}

export function isDisplayCaptureSupported() {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

/**
 * Capture a single screenshot frame via browser screen/window/tab picker.
 */
export async function captureScreenshotAttachment() {
  if (!isDisplayCaptureSupported()) {
    const err = new Error(
      'Direct screen capture is not supported in this mobile browser. Take a screenshot with your device buttons and select it from Photos.'
    )
    err.code = 'UNSUPPORTED_SCREENSHOT'
    throw err
  }

  let stream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    })
  } catch (err) {
    if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') {
      const cancelled = new Error('Screen capture cancelled')
      cancelled.code = 'CANCELLED'
      throw cancelled
    }
    throw err
  }

  try {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out capturing screenshot')), 5000)
      video.onloadedmetadata = () => {
        clearTimeout(timeout)
        resolve()
      }
    })

    await video.play()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    const width = video.videoWidth || 1280
    const height = video.videoHeight || 720
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d').drawImage(video, 0, 0, width, height)

    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to capture screenshot'))), 'image/png')
    )

    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    return await prepareImageAttachment(blob, `Screenshot-${stamp.replace(/[:\s]/g, '-')}.png`)
  } finally {
    stream.getTracks().forEach((t) => t.stop())
  }
}

function readBlobAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`))
    reader.readAsDataURL(file)
  })
}

/**
 * Extract readable text from plain-text files locally, or PDF / Word / RTF via /api/extract.
 */
export async function readDocumentAttachment(file) {
  if (!file) throw new Error('No file selected.')
  if (file.size === 0) throw new Error(`"${file.name}" is empty.`)
  if (file.size > MAX_DOCUMENT_BYTES) {
    throw new Error(`"${file.name}" exceeds the 10 MB limit.`)
  }

  const ext = getExtension(file.name)
  const mime = (file.type || '').toLowerCase()

  if (PLAIN_TEXT_EXTENSIONS.has(ext) || mime.startsWith('text/')) {
    const raw = (await file.text()).replace(/\r\n/g, '\n').trim()
    if (!raw) throw new Error(`"${file.name}" has no readable text.`)
    const truncated = raw.length > MAX_TEXT_CHARS
    return {
      id: makeAttachmentId('doc'),
      kind: 'document',
      name: file.name,
      text: truncated ? raw.slice(0, MAX_TEXT_CHARS).trimEnd() : raw,
      pageCount: null,
      truncated,
    }
  }

  if (!BINARY_DOC_EXTENSIONS.has(ext) && mime !== 'application/pdf' && !mime.includes('word') && !mime.includes('rtf')) {
    throw new Error(`Unsupported document type "${file.name}". Try PDF, Word (.docx/.doc), RTF, TXT, MD, CSV, or JSON.`)
  }

  const dataBase64 = await readBlobAsBase64(file)
  const payload = JSON.stringify({
    name: file.name,
    mimeType: file.type,
    dataBase64,
  })

  const postExtract = () =>
    fetch(`${API_BASE_URL}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    })

  let res
  try {
    res = await postExtract()
  } catch {
    // Wake sleeping Render server if needed, then retry once
    await fetch(`${API_BASE_URL}/health`, { method: 'GET', cache: 'no-store' }).catch(() => {})
    res = await postExtract()
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error || `Failed to read "${file.name}" (status ${res.status}).`)
  }

  return {
    id: makeAttachmentId('doc'),
    kind: 'document',
    name: data.name || file.name,
    text: data.text,
    pageCount: data.pageCount || null,
    truncated: Boolean(data.truncated),
  }
}
