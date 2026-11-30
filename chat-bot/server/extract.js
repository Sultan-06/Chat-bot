// server/extract.js — Document text extraction for PDF, Word, RTF, and plain-text files
import path from 'node:path'
import { extractText as extractPdfText, getDocumentProxy } from 'unpdf'
import mammoth from 'mammoth'
import WordExtractor from 'word-extractor'

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_EXTRACTED_CHARS = 24_000

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.xml',
  '.html', '.htm', '.yaml', '.yml', '.log', '.ini', '.conf',
  '.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.c', '.cpp',
  '.h', '.cs', '.go', '.rs', '.rb', '.php', '.sql', '.sh', '.css',
])

const wordExtractor = new WordExtractor()

function stripRtf(rtf) {
  return rtf
    .replace(/\{\\\*[^{}]*\}/g, '')
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '')
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\tab/g, '\t')
    .replace(/\\'[0-9a-fA-F]{2}/g, ' ')
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function finalizeText(rawText, pageCount = null) {
  const cleaned = (rawText || '').replace(/\r\n/g, '\n').replaceAll('\0', '').trim()
  const truncated = cleaned.length > MAX_EXTRACTED_CHARS
  const text = truncated ? cleaned.slice(0, MAX_EXTRACTED_CHARS).trimEnd() : cleaned
  return { text, pageCount, truncated }
}

/**
 * Extract readable text from an uploaded document buffer.
 * @param {{ name: string, mimeType?: string, buffer: Buffer }} input
 */
export async function extractDocumentText({ name, mimeType = '', buffer }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw Object.assign(new Error('Uploaded file is empty.'), { statusCode: 400 })
  }
  if (buffer.length > MAX_DOCUMENT_BYTES) {
    throw Object.assign(new Error('Document exceeds the 10 MB size limit.'), { statusCode: 413 })
  }

  const ext = path.extname(name || '').toLowerCase()
  const mime = (mimeType || '').toLowerCase()

  if (ext === '.pdf' || mime === 'application/pdf') {
    const proxy = await getDocumentProxy(new Uint8Array(buffer))
    const { totalPages, text } = await extractPdfText(proxy, { mergePages: true })
    const result = finalizeText(text, totalPages || null)
    if (!result.text) {
      throw Object.assign(
        new Error('No selectable text found in this PDF. If it is a scanned PDF, take a screenshot or photo of the page instead.'),
        { statusCode: 422 }
      )
    }
    return result
  }

  if (
    ext === '.docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const { value } = await mammoth.extractRawText({ buffer })
    const result = finalizeText(value)
    if (!result.text) {
      throw Object.assign(new Error('No readable text found in this Word document.'), { statusCode: 422 })
    }
    return result
  }

  if (ext === '.doc' || mime === 'application/msword') {
    const doc = await wordExtractor.extract(buffer)
    const body = [doc.getHeaders(), doc.getBody(), doc.getFootnotes()].filter(Boolean).join('\n\n')
    const result = finalizeText(body)
    if (!result.text) {
      throw Object.assign(new Error('No readable text found in this .doc file.'), { statusCode: 422 })
    }
    return result
  }

  if (ext === '.rtf' || mime === 'application/rtf' || mime === 'text/rtf') {
    const result = finalizeText(stripRtf(buffer.toString('utf8')))
    if (!result.text) {
      throw Object.assign(new Error('No readable text found in this RTF document.'), { statusCode: 422 })
    }
    return result
  }

  if (TEXT_EXTENSIONS.has(ext) || mime.startsWith('text/')) {
    const result = finalizeText(buffer.toString('utf8'))
    if (!result.text) {
      throw Object.assign(new Error('Document is empty.'), { statusCode: 422 })
    }
    return result
  }

  throw Object.assign(
    new Error(`Unsupported file type "${ext || mimeType || 'unknown'}". Supported: PDF, Word (.docx/.doc), RTF, TXT, MD, CSV, JSON, and code files.`),
    { statusCode: 400 }
  )
}
