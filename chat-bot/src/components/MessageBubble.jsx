import { memo, useState, useCallback } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { Copy, Check, FileText, X } from 'lucide-react'

const REMARK_PLUGINS = [remarkGfm]
const REHYPE_PLUGINS = [rehypeHighlight]

function CodeBlock({ children, className }) {
  const [copied, setCopied] = useState(false)
  const code = String(children).replace(/\n$/, '')

  const handleCopy = useCallback(async () => {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [code])

  return (
    <div className="relative group my-3">
      <button
        onClick={handleCopy}
        className="absolute top-2 right-2 z-10 p-1.5 rounded-md bg-[#2a2825]/80 text-white opacity-0 group-hover:opacity-100 transition-opacity text-xs flex items-center gap-1"
        aria-label="Copy code"
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
        {copied ? 'Copied' : 'Copy'}
      </button>
      <code className={className}>{children}</code>
    </div>
  )
}

const markdownComponents = {
  pre({ children }) {
    return (
      <pre className="rounded-lg overflow-x-auto border border-[#E6E2D8] dark:border-[#2a2825] text-sm">
        {children}
      </pre>
    )
  },
  code({ node: _node, inline, className, children, ...props }) {
    if (inline) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      )
    }
    return <CodeBlock className={className}>{children}</CodeBlock>
  },
  table({ children }) {
    return (
      <div className="table-scroll-wrapper">
        <table>{children}</table>
      </div>
    )
  },
  th({ node: _node, children, ...props }) {
    return (
      <th {...props}>
        <div className="max-w-[14rem] sm:max-w-[30rem] leading-snug">{children}</div>
      </th>
    )
  },
  td({ node: _node, children, ...props }) {
    return (
      <td {...props}>
        <div className="max-w-[14rem] sm:max-w-[30rem] leading-relaxed">{children}</div>
      </td>
    )
  },
}

const MessageBubble = memo(function MessageBubble({ message, isRtl, isStreaming = false }) {
  const [previewImg, setPreviewImg] = useState(null)
  const isUser = message.role === 'user'
  const hasImages = Array.isArray(message.images) && message.images.length > 0
  const hasDocs = Array.isArray(message.documents) && message.documents.length > 0

  if (!isUser && !message.content) return null
  const dir = isRtl ? 'rtl' : 'ltr'

  if (isUser) {
    return (
      <>
        <div className="flex justify-end mb-6">
          <div className="flex flex-col items-end gap-1.5 max-w-[85%] sm:max-w-[80%]">
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-xs font-medium text-[#6E6A63] dark:text-[#9b9690]">You</span>
              <div className="w-6 h-6 rounded-full bg-[#6E6A63] dark:bg-[#9b9690] flex items-center justify-center flex-shrink-0">
                <span className="text-white text-[10px] font-bold">Y</span>
              </div>
            </div>

            {hasImages && (
              <div className="flex flex-wrap justify-end gap-2">
                {message.images.map((img, idx) => (
                  <button
                    type="button"
                    key={img.id || idx}
                    onClick={() => setPreviewImg(img)}
                    className="rounded-xl overflow-hidden border border-[#E8E4DA] dark:border-[#2a2825] bg-white dark:bg-[#1e1e1c] hover:opacity-95 transition-opacity"
                    title="Click to zoom image"
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.name || 'Attached image'}
                      className="max-h-52 max-w-[220px] sm:max-w-[260px] object-cover"
                    />
                  </button>
                ))}
              </div>
            )}

            {hasDocs && (
              <div className="flex flex-wrap justify-end gap-1.5">
                {message.documents.map((doc, idx) => (
                  <div
                    key={doc.id || idx}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E8E4DA] dark:border-[#2a2825] bg-white dark:bg-[#1e1e1c] text-xs text-[#1E1D1B] dark:text-[#E8E4DA]"
                  >
                    <FileText size={13} className="text-[#6E6A63] dark:text-[#9b9690] flex-shrink-0" />
                    <span className="truncate max-w-[180px] font-medium">{doc.name}</span>
                    {doc.pageCount ? (
                      <span className="text-[10px] text-[#6E6A63] dark:text-[#9b9690]">({doc.pageCount}p)</span>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            {message.content && (
              <div
                className="bg-[#EFECE4] dark:bg-[#2a2825] rounded-2xl px-4 py-3 text-sm text-[#1E1D1B] dark:text-[#E8E4DA] whitespace-pre-wrap break-words"
                dir={dir}
              >
                {message.content}
              </div>
            )}
          </div>
        </div>

        {previewImg && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80"
            onClick={() => setPreviewImg(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Image preview"
          >
            <button
              type="button"
              onClick={() => setPreviewImg(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
              aria-label="Close preview"
            >
              <X size={20} />
            </button>
            <img
              src={previewImg.dataUrl}
              alt={previewImg.name || 'Preview'}
              className="max-w-full max-h-[85vh] rounded-xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}
      </>
    )
  }

  return (
    <div className="flex justify-start mb-6">
      <div className="flex flex-col gap-1 max-w-[94%] sm:max-w-[85%] min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <div className="w-6 h-6 rounded-full bg-[#1E1D1B] dark:bg-[#E8E4DA] flex items-center justify-center flex-shrink-0">
            <span className="text-[#F7F5F0] dark:text-[#1E1D1B] text-[10px] font-bold">A</span>
          </div>
          <span className="text-xs font-medium text-[#6E6A63] dark:text-[#9b9690]">Aura AI</span>
          {isStreaming && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-[#6E6A63] dark:bg-[#9b9690] animate-pulse"
              aria-hidden="true"
            />
          )}
        </div>
        <div
          className="bg-white dark:bg-[#1e1e1c] border border-[#E6E2D8] dark:border-[#2a2825] rounded-2xl px-4 py-3 text-sm text-[#1E1D1B] dark:text-[#E8E4DA] min-w-0"
          dir={dir}
        >
          <div className="prose-ai min-w-0">
            <ReactMarkdown
              remarkPlugins={REMARK_PLUGINS}
              rehypePlugins={REHYPE_PLUGINS}
              components={markdownComponents}
            >
              {message.content}
            </ReactMarkdown>
          </div>
        </div>
      </div>
    </div>
  )
})

export default MessageBubble
