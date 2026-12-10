// server/index.js — Aura AI Express backend
import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import OpenAI from 'openai'
import { getSystemPrompt, wrapUserPromptForDomain, VALID_DOMAIN_IDS } from './prompts.js'
import { extractDocumentText, MAX_DOCUMENT_BYTES } from './extract.js'

// ─── Configuration ───────────────────────────────────────────────
const PORT = process.env.PORT || 3000
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173,https://Sultan-06.github.io'
const AI_PROVIDER = process.env.AI_PROVIDER || 'groq'
const AI_API_KEY = process.env.AI_API_KEY || ''
const AI_BASE_URL = process.env.AI_BASE_URL || 'https://api.groq.com/openai/v1'
const AI_MODEL = process.env.AI_MODEL || 'openai/gpt-oss-120b'
const AI_VISION_MODEL =
  process.env.AI_VISION_MODEL ||
  (AI_PROVIDER === 'groq' ? 'qwen/qwen3.8-27b' : AI_MODEL)

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || ''
const GEMINI_BASE_URL =
  process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai/'
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
const GEMINI_BACKUP_MODEL = process.env.GEMINI_BACKUP_MODEL || 'gemini-3-flash-preview'

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'https://sultan-06.github.io',
]

function normalizeOrigin(value) {
  const trimmed = (value || '').trim()
  if (!trimmed) return ''
  try {
    return new URL(trimmed).origin.toLowerCase()
  } catch {
    return trimmed.replace(/\/+$/, '').toLowerCase()
  }
}

const allowedOrigins = new Set([
  ...DEFAULT_ALLOWED_ORIGINS,
  ...FRONTEND_URL.split(',').map(normalizeOrigin).filter(Boolean),
])

function isAllowedOrigin(origin) {
  if (!origin) return true
  const normalized = normalizeOrigin(origin)
  if (allowedOrigins.has(normalized)) return true
  try {
    const { hostname, protocol } = new URL(normalized)
    return protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1')
  } catch {
    return false
  }
}

// ─── OpenAI clients (primary + optional Gemini fallback) ──────────
const openai = new OpenAI({
  apiKey: AI_API_KEY || 'placeholder', // SDK requires non-empty key string
  baseURL: AI_BASE_URL,
  defaultHeaders:
    AI_PROVIDER === 'openrouter'
      ? { 'HTTP-Referer': FRONTEND_URL, 'X-Title': 'Aura AI' }
      : {},
})

const geminiClient = GEMINI_API_KEY
  ? new OpenAI({
      apiKey: GEMINI_API_KEY,
      baseURL: GEMINI_BASE_URL,
    })
  : null

// ─── App setup ───────────────────────────────────────────────────
const app = express()

// Trust Render / reverse-proxy headers (needed for express-rate-limit)
app.set('trust proxy', 1)

// Security headers (allow cross-origin API consumption)
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
)

// CORS — allow local dev, GitHub Pages origin, and comma-separated FRONTEND_URL origins
const corsOptions = {
  origin: (origin, cb) => {
    // Allow requests with no origin (direct browser visits, curl, health checks) and allowed origins
    if (isAllowedOrigin(origin)) {
      return cb(null, true)
    }
    return cb(null, false)
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204,
}

app.use(cors(corsOptions))
app.options('*', cors(corsOptions))

// Body parsing with size limit (allows compressed images & document uploads)
app.use(express.json({ limit: '15mb' }))

// ─── Rate limiting ────────────────────────────────────────────────
const chatLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
})

// ─── Health endpoints ─────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' })
})

app.get('/api/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    provider: AI_PROVIDER,
    model: AI_MODEL,
    visionModel: AI_VISION_MODEL,
    apiKeyConfigured: !!(AI_API_KEY && AI_API_KEY.length > 0),
    fallbackProvider: geminiClient ? 'gemini' : null,
    fallbackModel: geminiClient ? GEMINI_MODEL : null,
    fallbackConfigured: Boolean(geminiClient),
  })
})

// ─── Document extraction endpoint ─────────────────────────────────
app.post('/api/extract', chatLimiter, async (req, res) => {
  try {
    const { name, mimeType, dataBase64 } = req.body || {}
    if (typeof name !== 'string' || typeof dataBase64 !== 'string' || !dataBase64) {
      return res.status(400).json({ error: 'Missing document name or data.' })
    }

    const cleanB64 = dataBase64.includes(',') ? dataBase64.split(',').pop() : dataBase64
    const buffer = Buffer.from(cleanB64, 'base64')
    if (buffer.length > MAX_DOCUMENT_BYTES) {
      return res.status(413).json({ error: 'Document exceeds the 10 MB size limit.' })
    }

    const result = await extractDocumentText({ name, mimeType, buffer })
    return res.status(200).json({
      name: name.slice(0, 200),
      text: result.text,
      pageCount: result.pageCount,
      truncated: result.truncated,
    })
  } catch (err) {
    const status = err?.statusCode || 500
    console.error('[Aura AI] Document extract error:', err?.message)
    return res.status(status).json({
      error: status < 500 ? err.message : 'Could not read this document. Please check the file and try again.',
    })
  }
})

const DATA_IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i
const MAX_IMAGES_PER_MSG = 4
const MAX_DOCS_PER_MSG = 4
const MAX_ACTIVE_VISION_IMAGES = 4
const MAX_DOC_TEXT_CHARS = 24_000

function sanitizeImages(images) {
  if (!Array.isArray(images)) return []
  return images
    .slice(0, MAX_IMAGES_PER_MSG)
    .filter((img) => typeof img?.dataUrl === 'string' && img.dataUrl.length <= 4_500_000 && DATA_IMAGE_RE.test(img.dataUrl))
    .map((img) => ({
      name: typeof img.name === 'string' ? img.name.slice(0, 120) : 'image',
      dataUrl: img.dataUrl,
    }))
}

function sanitizeDocuments(documents) {
  if (!Array.isArray(documents)) return []
  let remaining = MAX_DOC_TEXT_CHARS
  const out = []
  for (const doc of documents.slice(0, MAX_DOCS_PER_MSG)) {
    if (typeof doc?.text !== 'string' || !doc.text.trim() || remaining <= 0) continue
    const slice = doc.text.trim().slice(0, remaining)
    remaining -= slice.length
    out.push({
      name: typeof doc.name === 'string' ? doc.name.slice(0, 150) : 'document',
      text: slice,
    })
  }
  return out
}

// ─── Chat endpoint ────────────────────────────────────────────────
app.post('/api/chat', chatLimiter, async (req, res) => {
  // ── Validate payload ──────────────────────────────────────────
  const { messages, domainId, languageCode, memoryContext } = req.body

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages must be a non-empty array.' })
  }

  const MAX_MESSAGES = 30
  const MAX_MSG_LENGTH = 4000
  const allowedRoles = new Set(['user', 'assistant'])

  // Sanitize: reject any system roles from client, enforce limits
  const sanitized = messages
    .slice(-MAX_MESSAGES)
    .filter((m) => allowedRoles.has(m?.role))
    .map((m) => {
      const content = typeof m.content === 'string' ? m.content.slice(0, MAX_MSG_LENGTH) : ''
      const images = m.role === 'user' ? sanitizeImages(m.images) : []
      const documents = m.role === 'user' ? sanitizeDocuments(m.documents) : []
      return { role: m.role, content, images, documents }
    })
    .filter((m) => m.content.trim().length > 0 || m.images.length > 0 || m.documents.length > 0)

  if (sanitized.length === 0) {
    return res.status(400).json({ error: 'No valid messages after sanitization.' })
  }

  // Check at least one provider key is configured
  if (!AI_API_KEY && !geminiClient) {
    return res.status(503).json({
      error:
        'AI_API_KEY is not configured. Add your API key to server/.env. Get a free Groq key at https://console.groq.com',
    })
  }

  // ── Build messages with system prompt ────────────────────────
  const safeDomainId = VALID_DOMAIN_IDS.includes(domainId) ? domainId : 'general'

  // Validate & sanitize memoryContext: must be a plain string, max 6000 chars
  const safeMemory =
    typeof memoryContext === 'string' && memoryContext.trim().length > 0
      ? memoryContext.trim().slice(0, 6000)
      : null

  const systemPrompt = getSystemPrompt(safeDomainId, languageCode || 'en', safeMemory)

  // Keep only the most recent active images so vision limits aren't exceeded across long chats
  let remainingImages = MAX_ACTIVE_VISION_IMAGES
  const preparedReversed = []
  let hasVisionImages = false

  for (let i = sanitized.length - 1; i >= 0; i--) {
    const m = sanitized[i]
    const isLatestUserTurn = i === sanitized.length - 1 && m.role === 'user'
    let textContent = m.content.trim()

    if (m.documents.length > 0) {
      const docBlock = m.documents
        .map((d) => `[Attached Document: ${d.name}]\n${d.text}\n[End of ${d.name}]`)
        .join('\n\n')
      textContent = textContent ? `${docBlock}\n\n${textContent}` : `${docBlock}\n\nPlease analyze the attached document(s).`
    }

    if (m.images.length > 0) {
      if (remainingImages > 0) {
        const usable = m.images.slice(0, remainingImages)
        remainingImages -= usable.length
        hasVisionImages = true
        const basePromptText = textContent || 'Please analyze the attached image(s).'
        const promptText = isLatestUserTurn
          ? wrapUserPromptForDomain(basePromptText, safeDomainId)
          : basePromptText
        preparedReversed.push({
          role: m.role,
          content: [
            { type: 'text', text: promptText },
            ...usable.map((img) => ({
              type: 'image_url',
              image_url: { url: img.dataUrl },
            })),
          ],
        })
        continue
      }
      const names = m.images.map((img) => img.name).join(', ')
      textContent = textContent ? `[Earlier image(s): ${names}]\n${textContent}` : `[Earlier image(s): ${names}]`
    }

    if (isLatestUserTurn) {
      textContent = wrapUserPromptForDomain(textContent, safeDomainId)
    }

    preparedReversed.push({ role: m.role, content: textContent })
  }

  const selectedModel = hasVisionImages ? AI_VISION_MODEL : AI_MODEL
  const apiMessages = [
    { role: 'system', content: systemPrompt },
    ...preparedReversed.reverse(),
  ]

  // Build ordered provider attempt chain: primary (Groq) -> Gemini fallback(s)
  const attempts = []
  if (AI_API_KEY) {
    attempts.push({ name: AI_PROVIDER, client: openai, model: selectedModel, maxTokens: 2048 })
  }
  if (geminiClient) {
    attempts.push({ name: 'gemini', client: geminiClient, model: GEMINI_MODEL, maxTokens: 4096 })
    if (GEMINI_BACKUP_MODEL && GEMINI_BACKUP_MODEL !== GEMINI_MODEL) {
      attempts.push({ name: 'gemini', client: geminiClient, model: GEMINI_BACKUP_MODEL, maxTokens: 4096 })
    }
  }

  // ── Abort handling ────────────────────────────────────────────
  const abortController = new AbortController()
  req.on('close', () => abortController.abort())

  // ── Stream with automatic failover ────────────────────────────
  let lastErr = null
  let sseStarted = false

  const startSse = () => {
    if (sseStarted) return
    sseStarted = true
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
  }

  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i]
    if (abortController.signal.aborted) {
      res.end()
      return
    }

    let wroteAnyToken = false
    try {
      const stream = await attempt.client.chat.completions.create(
        {
          model: attempt.model,
          messages: apiMessages,
          stream: true,
          temperature: 0.7,
          max_tokens: attempt.maxTokens,
        },
        { signal: abortController.signal }
      )

      for await (const chunk of stream) {
        if (abortController.signal.aborted) break

        const token = chunk.choices?.[0]?.delta?.content
        if (token) {
          startSse()
          wroteAnyToken = true
          res.write(`data: ${JSON.stringify({ token })}\n\n`)
        }

        const finishReason = chunk.choices?.[0]?.finish_reason
        if (finishReason && finishReason !== 'null') {
          break
        }
      }

      if (abortController.signal.aborted) {
        res.end()
        return
      }

      if (!wroteAnyToken) {
        throw new Error(`Provider "${attempt.name}" (${attempt.model}) returned an empty stream.`)
      }

      res.write('data: [DONE]\n\n')
      res.end()
      return
    } catch (err) {
      if (err.name === 'AbortError' || abortController.signal.aborted) {
        res.end()
        return
      }

      lastErr = err
      const hasNext = i < attempts.length - 1
      console.error(`[Aura AI] Provider error (${attempt.name} / ${attempt.model}):`, err?.status || err?.code || err?.message)

      if (!wroteAnyToken && hasNext) {
        const next = attempts[i + 1]
        console.warn(`[Aura AI] Shifting automatically from ${attempt.name} (${attempt.model}) to ${next.name} (${next.model})`)
        continue
      }

      // Error occurred mid-stream or all providers failed
      break
    }
  }

  // Map final error to a friendly message
  let userMsg = 'An unexpected error occurred. Please try again.'
  if (lastErr?.status === 401 || lastErr?.code === 401) {
    userMsg = 'Invalid or missing API key. Check AI_API_KEY / GEMINI_API_KEY in server/.env.'
  } else if (lastErr?.status === 429 || lastErr?.code === 429) {
    userMsg = 'Rate limit reached on the AI provider. Please wait a moment.'
  } else if (lastErr?.status === 503) {
    userMsg = 'AI providers are temporarily unavailable. Try again shortly.'
  } else if (lastErr?.message?.toLowerCase().includes('model')) {
    userMsg = `Model unavailable (${attempts[attempts.length - 1]?.model || selectedModel}). Check model settings.`
  }

  if (!res.headersSent) {
    res.status(500).json({ error: userMsg })
  } else {
    res.write(`data: ${JSON.stringify({ error: userMsg })}\n\n`)
    res.end()
  }
})

// ─── 404 handler ─────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' })
})

// ─── Global error handler ─────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('[Aura AI] Unhandled error:', err?.message)
  res.status(500).json({ error: 'Internal server error' })
})

// ─── Start server ─────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🌟 Aura AI Server running on http://0.0.0.0:${PORT}`)
  console.log(`   Provider : ${AI_PROVIDER}`)
  console.log(`   Model    : ${AI_MODEL}`)
  console.log(`   API Key  : ${AI_API_KEY ? '✓ Configured' : '✗ Missing — add to server/.env'}`)
  console.log(`   Fallback : ${geminiClient ? `✓ Gemini (${GEMINI_MODEL})` : '— Disabled (no GEMINI_API_KEY)'}`)
  console.log(`   CORS     : ${[...allowedOrigins].join(', ')}\n`)
})
