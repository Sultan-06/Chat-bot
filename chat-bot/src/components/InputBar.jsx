import { useRef, useEffect, useState, useCallback } from 'react'
import {
  Send,
  Square,
  Mic,
  MicOff,
  Languages,
  Trash2,
  Download,
  ChevronDown,
  Plus,
  Image,
  Camera,
  FileText,
  Monitor,
  X,
  Loader2,
} from 'lucide-react'
import { LANGUAGES } from '../utils/languages'
import { useVoiceInput } from '../hooks/useVoiceInput'
import {
  MAX_ATTACHMENTS,
  prepareImageAttachment,
  captureScreenshotAttachment,
  readDocumentAttachment,
} from '../utils/attachments'
import CameraModal from './CameraModal'

export default function InputBar({
  onSend,
  onStop,
  isStreaming,
  disabled,
  languageCode,
  onLanguageChange,
  onClear,
  onExport,
  isRtl,
}) {
  const [text, setText] = useState('')
  const [langOpen, setLangOpen] = useState(false)
  const [attachMenuOpen, setAttachMenuOpen] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [attachments, setAttachments] = useState([])
  const [processingLabel, setProcessingLabel] = useState(null)
  const [attachNotice, setAttachNotice] = useState(null)

  const textareaRef = useRef(null)
  const menuContainerRef = useRef(null)
  const langContainerRef = useRef(null)
  const photoInputRef = useRef(null)
  const docInputRef = useRef(null)

  const handleTranscript = useCallback((transcript, isFinal) => {
    setText((prev) => {
      if (isFinal) return prev + transcript + ' '
      return prev
    })
  }, [])

  const { isListening, isSupported, error: voiceError, start: startVoice } = useVoiceInput({
    languageCode,
    onTranscript: handleTranscript,
  })

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`
  }, [text])

  // Close popovers on outside click or Escape
  useEffect(() => {
    if (!attachMenuOpen && !langOpen) return
    const onPointerDown = (e) => {
      if (attachMenuOpen && menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setAttachMenuOpen(false)
      }
      if (langOpen && langContainerRef.current && !langContainerRef.current.contains(e.target)) {
        setLangOpen(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setAttachMenuOpen(false)
        setLangOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [attachMenuOpen, langOpen])

  const appendAttachment = useCallback((item) => {
    setAttachments((prev) => {
      if (prev.length >= MAX_ATTACHMENTS) {
        setAttachNotice({ text: `You can attach up to ${MAX_ATTACHMENTS} items per message.`, showPhotosShortcut: false })
        return prev
      }
      return [...prev, item]
    })
  }, [])

  const handleRemoveAttachment = useCallback((id) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id))
  }, [])

  const handleImageFiles = useCallback(
    async (files) => {
      const list = Array.from(files || [])
      if (list.length === 0) return

      setAttachNotice(null)
      const slotsLeft = MAX_ATTACHMENTS - attachments.length
      if (slotsLeft <= 0) {
        setAttachNotice({ text: `Maximum ${MAX_ATTACHMENTS} attachments allowed per message.`, showPhotosShortcut: false })
        return
      }

      setProcessingLabel('Preparing image…')
      try {
        for (const file of list.slice(0, slotsLeft)) {
          const item = await prepareImageAttachment(file, file.name)
          appendAttachment(item)
        }
        if (list.length > slotsLeft) {
          setAttachNotice({ text: `Only the first ${slotsLeft} image(s) were attached (limit ${MAX_ATTACHMENTS}).`, showPhotosShortcut: false })
        }
      } catch (err) {
        setAttachNotice({ text: err?.message || 'Could not process image.', showPhotosShortcut: false })
      } finally {
        setProcessingLabel(null)
        textareaRef.current?.focus()
      }
    },
    [attachments.length, appendAttachment]
  )

  const handleDocumentFiles = useCallback(
    async (files) => {
      const list = Array.from(files || [])
      if (list.length === 0) return

      setAttachNotice(null)
      const slotsLeft = MAX_ATTACHMENTS - attachments.length
      if (slotsLeft <= 0) {
        setAttachNotice({ text: `Maximum ${MAX_ATTACHMENTS} attachments allowed per message.`, showPhotosShortcut: false })
        return
      }

      for (const file of list.slice(0, slotsLeft)) {
        setProcessingLabel(`Reading ${file.name}…`)
        try {
          const item = await readDocumentAttachment(file)
          appendAttachment(item)
        } catch (err) {
          setAttachNotice({ text: err?.message || `Could not read ${file.name}.`, showPhotosShortcut: false })
        }
      }
      setProcessingLabel(null)
      textareaRef.current?.focus()
    },
    [attachments.length, appendAttachment]
  )

  const handleScreenshot = useCallback(async () => {
    setAttachMenuOpen(false)
    setAttachNotice(null)

    if (attachments.length >= MAX_ATTACHMENTS) {
      setAttachNotice({ text: `Maximum ${MAX_ATTACHMENTS} attachments allowed per message.`, showPhotosShortcut: false })
      return
    }

    setProcessingLabel('Capturing screenshot…')
    try {
      const item = await captureScreenshotAttachment()
      appendAttachment(item)
      textareaRef.current?.focus()
    } catch (err) {
      if (err?.code === 'CANCELLED') {
        // User closed picker
      } else if (err?.code === 'UNSUPPORTED_SCREENSHOT') {
        setAttachNotice({ text: err.message, showPhotosShortcut: true })
      } else {
        setAttachNotice({ text: err?.message || 'Screenshot capture failed.', showPhotosShortcut: false })
      }
    } finally {
      setProcessingLabel(null)
    }
  }, [attachments.length, appendAttachment])

  const handlePaste = useCallback(
    (e) => {
      const files = Array.from(e.clipboardData?.files || [])
      const images = files.filter((f) => f.type.startsWith('image/'))
      if (images.length > 0) {
        e.preventDefault()
        handleImageFiles(images)
      }
    },
    [handleImageFiles]
  )

  const handleSend = useCallback(() => {
    const trimmed = text.trim()
    if ((!trimmed && attachments.length === 0) || isStreaming || processingLabel) return

    const images = attachments
      .filter((a) => a.kind === 'image')
      .map(({ id, name, dataUrl }) => ({ id, name, dataUrl }))
    const documents = attachments
      .filter((a) => a.kind === 'document')
      .map(({ id, name, text: docText, pageCount, truncated }) => ({
        id,
        name,
        text: docText,
        pageCount,
        truncated,
      }))

    onSend({ text: trimmed, images, documents })
    setText('')
    setAttachments([])
    setAttachNotice(null)
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
  }, [text, attachments, isStreaming, processingLabel, onSend])

  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        handleSend()
      }
    },
    [handleSend]
  )

  const currentLang = LANGUAGES.find((l) => l.code === languageCode) || LANGUAGES[0]
  const canSend = (text.trim().length > 0 || attachments.length > 0) && !disabled && !processingLabel

  const iconBtnClass =
    'w-8 h-8 rounded-lg flex items-center justify-center transition-colors text-[#6E6A63] dark:text-[#9b9690] hover:text-[#1E1D1B] dark:hover:text-[#E8E4DA] hover:bg-[#EFECE4] dark:hover:bg-[#2a2825]'

  return (
    <div className="border-t border-[#E8E4DA] dark:border-[#2a2825] bg-[#FCFBF8] dark:bg-[#141312] px-2.5 py-2 sm:px-4 sm:py-3">
      <div className="max-w-3xl mx-auto">
        {/* Voice error notice */}
        {voiceError && (
          <div className="mb-2 text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
            {voiceError}
          </div>
        )}

        {/* Attachment notice / error */}
        {attachNotice && (
          <div className="mb-2 flex items-center justify-between gap-2 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span>{attachNotice.text}</span>
              {attachNotice.showPhotosShortcut && (
                <button
                  type="button"
                  onClick={() => {
                    setAttachNotice(null)
                    photoInputRef.current?.click()
                  }}
                  className="underline font-medium hover:opacity-80"
                >
                  Open Photos
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setAttachNotice(null)}
              className="p-0.5 rounded hover:bg-amber-200/40 dark:hover:bg-amber-800/40 flex-shrink-0"
              aria-label="Dismiss notice"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Selected attachment previews + processing chip */}
        {(attachments.length > 0 || processingLabel) && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {attachments.map((att) =>
              att.kind === 'image' ? (
                <div
                  key={att.id}
                  className="relative group w-14 h-14 rounded-xl overflow-hidden border border-[#E8E4DA] dark:border-[#2a2825] bg-white dark:bg-[#1e1e1c]"
                >
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveAttachment(att.id)}
                    className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black transition-colors"
                    aria-label={`Remove ${att.name}`}
                  >
                    <X size={11} />
                  </button>
                </div>
              ) : (
                <div
                  key={att.id}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#E8E4DA] dark:border-[#2a2825] bg-white dark:bg-[#1e1e1c] text-xs text-[#1E1D1B] dark:text-[#E8E4DA] max-w-[230px]"
                >
                  <FileText size={14} className="text-[#6E6A63] dark:text-[#9b9690] flex-shrink-0" />
                  <div className="min-w-0">
                    <div className="truncate font-medium">{att.name}</div>
                    {(att.pageCount || att.truncated) && (
                      <div className="text-[10px] text-[#6E6A63] dark:text-[#9b9690]">
                        {att.pageCount ? `${att.pageCount}p` : ''}
                        {att.pageCount && att.truncated ? ' · ' : ''}
                        {att.truncated ? 'trimmed to fit' : ''}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveAttachment(att.id)}
                    className="p-0.5 rounded-full text-[#6E6A63] dark:text-[#9b9690] hover:text-[#1E1D1B] dark:hover:text-[#E8E4DA] flex-shrink-0"
                    aria-label={`Remove ${att.name}`}
                  >
                    <X size={12} />
                  </button>
                </div>
              )
            )}

            {processingLabel && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E8E4DA] dark:border-[#2a2825] bg-white dark:bg-[#1e1e1c] text-xs text-[#6E6A63] dark:text-[#9b9690]">
                <Loader2 size={13} className="animate-spin" />
                <span>{processingLabel}</span>
              </div>
            )}
          </div>
        )}

        {/* Hidden file pickers */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            handleImageFiles(e.target.files)
            e.target.value = ''
          }}
          className="hidden"
        />
        <input
          ref={docInputRef}
          type="file"
          accept="application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/rtf,text/plain,.pdf,.doc,.docx,.rtf,.txt,.md,.markdown,.csv,.tsv,.json,.xml,.html,.htm,.yaml,.yml,.log,.js,.jsx,.ts,.tsx,.py,.java,.c,.cpp,.cs,.go,.rs,.sql"
          multiple
          onChange={(e) => {
            handleDocumentFiles(e.target.files)
            e.target.value = ''
          }}
          className="hidden"
        />

        {/* Unified responsive composer card */}
        <div
          className={[
            'w-full rounded-2xl border bg-white dark:bg-[#1e1e1c] shadow-sm transition-colors',
            isListening
              ? 'border-red-400 dark:border-red-600'
              : 'border-[#E8E4DA] dark:border-[#2a2825] focus-within:border-[#c9c3b6] dark:focus-within:border-[#3f3c37]',
          ].join(' ')}
        >
          {/* Full-width text input */}
          <div className="px-3.5 pt-2.5 pb-1">
            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={attachments.length > 0 ? 'Add a message about your file(s)...' : 'Type a message...'}
              rows={1}
              disabled={disabled}
              dir={isRtl ? 'rtl' : 'ltr'}
              className="w-full bg-transparent outline-none text-sm text-[#1E1D1B] dark:text-[#E8E4DA] placeholder:text-[#6E6A63] dark:placeholder:text-[#9b9690] resize-none leading-relaxed"
              style={{ maxHeight: '10rem' }}
            />
          </div>

          {/* Uniform balanced action bar (works cleanly on mobile & desktop) */}
          <div className="flex items-center justify-between px-2 pb-2 pt-0.5">
            {/* Left cluster: + menu, Language, Clear, Download */}
            <div className="flex items-center gap-1">
              {/* + Attachment menu trigger */}
              <div ref={menuContainerRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setLangOpen(false)
                    setAttachMenuOpen((v) => !v)
                  }}
                  disabled={disabled}
                  title="Add photos, camera, documents, or screenshot"
                  aria-label="Add photos, camera, documents, or screenshot"
                  aria-expanded={attachMenuOpen}
                  className={[
                    iconBtnClass,
                    attachMenuOpen ? 'bg-[#EFECE4] dark:bg-[#2a2825] text-[#1E1D1B] dark:text-[#E8E4DA]' : '',
                  ].join(' ')}
                >
                  <Plus size={17} className={`transition-transform duration-150 ${attachMenuOpen ? 'rotate-45' : ''}`} />
                </button>

                {attachMenuOpen && (
                  <div
                    role="menu"
                    className="absolute bottom-full mb-2 left-0 w-56 bg-white dark:bg-[#1e1e1c] border border-[#E8E4DA] dark:border-[#2a2825] rounded-xl shadow-lg z-50 overflow-hidden py-1.5"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false)
                        photoInputRef.current?.click()
                      }}
                      className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left text-xs text-[#1E1D1B] dark:text-[#E8E4DA] hover:bg-[#FAF9F5] dark:hover:bg-[#252320] transition-colors"
                    >
                      <Image size={15} className="text-[#6E6A63] dark:text-[#9b9690] flex-shrink-0" />
                      <div>
                        <div className="font-medium">Photos</div>
                        <div className="text-[11px] text-[#6E6A63] dark:text-[#9b9690]">All image types</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false)
                        setCameraOpen(true)
                      }}
                      className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left text-xs text-[#1E1D1B] dark:text-[#E8E4DA] hover:bg-[#FAF9F5] dark:hover:bg-[#252320] transition-colors"
                    >
                      <Camera size={15} className="text-[#6E6A63] dark:text-[#9b9690] flex-shrink-0" />
                      <div>
                        <div className="font-medium">Camera</div>
                        <div className="text-[11px] text-[#6E6A63] dark:text-[#9b9690]">Take a picture</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false)
                        docInputRef.current?.click()
                      }}
                      className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left text-xs text-[#1E1D1B] dark:text-[#E8E4DA] hover:bg-[#FAF9F5] dark:hover:bg-[#252320] transition-colors"
                    >
                      <FileText size={15} className="text-[#6E6A63] dark:text-[#9b9690] flex-shrink-0" />
                      <div>
                        <div className="font-medium">Documents</div>
                        <div className="text-[11px] text-[#6E6A63] dark:text-[#9b9690]">PDF, Word, TXT, CSV…</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleScreenshot}
                      className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left text-xs text-[#1E1D1B] dark:text-[#E8E4DA] hover:bg-[#FAF9F5] dark:hover:bg-[#252320] transition-colors"
                    >
                      <Monitor size={15} className="text-[#6E6A63] dark:text-[#9b9690] flex-shrink-0" />
                      <div>
                        <div className="font-medium">Take a screenshot</div>
                        <div className="text-[11px] text-[#6E6A63] dark:text-[#9b9690]">Capture screen, window, or tab</div>
                      </div>
                    </button>
                  </div>
                )}
              </div>

              {/* Language selector */}
              <div ref={langContainerRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setAttachMenuOpen(false)
                    setLangOpen((v) => !v)
                  }}
                  className="h-8 px-2 rounded-lg flex items-center gap-1 text-xs text-[#6E6A63] dark:text-[#9b9690] hover:text-[#1E1D1B] dark:hover:text-[#E8E4DA] hover:bg-[#EFECE4] dark:hover:bg-[#2a2825] transition-colors"
                  title="Select language"
                  aria-label="Select language"
                  aria-expanded={langOpen}
                >
                  <Languages size={15} />
                  <span>{currentLang.code.toUpperCase()}</span>
                  <ChevronDown size={11} />
                </button>

                {langOpen && (
                  <div className="absolute bottom-full mb-2 left-0 w-52 bg-white dark:bg-[#1e1e1c] border border-[#E8E4DA] dark:border-[#2a2825] rounded-xl shadow-lg z-50 overflow-hidden">
                    <div className="py-1 max-h-64 overflow-y-auto">
                      {LANGUAGES.map((lang) => (
                        <button
                          type="button"
                          key={lang.code}
                          onClick={() => {
                            onLanguageChange(lang.code)
                            setLangOpen(false)
                          }}
                          className={[
                            'w-full text-left px-3 py-2 text-xs transition-colors',
                            lang.code === languageCode
                              ? 'bg-[#EFECE4] dark:bg-[#2a2825] text-[#1E1D1B] dark:text-[#E8E4DA] font-medium'
                              : 'text-[#6E6A63] dark:text-[#9b9690] hover:bg-[#FAF9F5] dark:hover:bg-[#252320] hover:text-[#1E1D1B] dark:hover:text-[#E8E4DA]',
                          ].join(' ')}
                        >
                          {lang.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Clear */}
              <button
                type="button"
                onClick={onClear}
                title="Clear conversation"
                className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors text-[#6E6A63] dark:text-[#9b9690] hover:text-red-500 dark:hover:text-red-400 hover:bg-[#EFECE4] dark:hover:bg-[#2a2825]"
                aria-label="Clear conversation"
              >
                <Trash2 size={15} />
              </button>

              {/* Download */}
              <button
                type="button"
                onClick={onExport}
                title="Download transcript"
                className={iconBtnClass}
                aria-label="Download transcript"
              >
                <Download size={15} />
              </button>
            </div>

            {/* Right cluster: Voice & Send/Stop */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={startVoice}
                disabled={!isSupported}
                title={isSupported ? (isListening ? 'Stop recording' : 'Voice input') : 'Voice not supported in this browser'}
                className={[
                  'w-8 h-8 rounded-lg flex items-center justify-center transition-colors',
                  isListening
                    ? 'text-red-500 bg-red-50 dark:bg-red-950/40 recording-pulse'
                    : 'text-[#6E6A63] dark:text-[#9b9690] hover:text-[#1E1D1B] dark:hover:text-[#E8E4DA] hover:bg-[#EFECE4] dark:hover:bg-[#2a2825]',
                  !isSupported ? 'opacity-40 cursor-not-allowed' : '',
                ].join(' ')}
                aria-label={isListening ? 'Stop recording' : 'Start voice input'}
              >
                {isListening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>

              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStop}
                  className="w-8 h-8 rounded-lg flex items-center justify-center bg-[#1E1D1B] dark:bg-[#E8E4DA] text-white dark:text-[#1E1D1B] hover:opacity-80 transition-opacity"
                  aria-label="Stop generation"
                >
                  <Square size={14} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!canSend}
                  className="w-8 h-8 rounded-lg flex items-center justify-center bg-[#1E1D1B] dark:bg-[#E8E4DA] text-white dark:text-[#1E1D1B] hover:opacity-80 transition-opacity disabled:opacity-30 disabled:cursor-not-allowed"
                  aria-label="Send message"
                >
                  <Send size={15} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Voice listening indicator */}
        {isListening && (
          <div className="mt-2 flex items-center gap-2 text-xs text-red-500 dark:text-red-400">
            <span className="w-2 h-2 rounded-full bg-red-500 recording-pulse" />
            Listening... Click the mic to stop.
          </div>
        )}
      </div>

      {/* Live camera modal */}
      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(item) => {
          appendAttachment(item)
          textareaRef.current?.focus()
        }}
      />
    </div>
  )
}
