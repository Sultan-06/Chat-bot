import { useEffect, useRef } from 'react'
import { Download, FileText, FileType, X } from 'lucide-react'

export default function ExportModal({
  open,
  onClose,
  title,
  messageCount,
  persona,
  onExportPdf,
  onExportTxt,
}) {
  const closeRef = useRef(null)

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Export conversation"
    >
      <div className="w-full max-w-sm bg-white dark:bg-[#1e1e1c] rounded-2xl border border-[#E8E4DA] dark:border-[#2a2825] shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8E4DA] dark:border-[#2a2825]">
          <div className="flex items-center gap-2">
            <Download size={16} className="text-[#1E1D1B] dark:text-[#E8E4DA]" />
            <h3 className="text-sm font-semibold text-[#1E1D1B] dark:text-[#E8E4DA]">
              Download Conversation
            </h3>
          </div>
          <button
            ref={closeRef}
            onClick={onClose}
            className="p-1 rounded-lg text-[#6E6A63] dark:text-[#9b9690] hover:bg-[#EFECE4] dark:hover:bg-[#2a2825] transition-colors"
            aria-label="Close export dialog"
          >
            <X size={14} />
          </button>
        </div>

        {/* Summary */}
        <div className="px-5 pt-4 pb-2">
          <p className="text-xs font-medium text-[#1E1D1B] dark:text-[#E8E4DA] truncate">
            {title || 'Untitled Conversation'}
          </p>
          <p className="text-xs text-[#6E6A63] dark:text-[#9b9690] mt-0.5">
            {messageCount} {messageCount === 1 ? 'message' : 'messages'} · {persona}
          </p>
        </div>

        {/* Format choices */}
        <div className="px-5 py-3 space-y-2.5">
          <button
            type="button"
            onClick={onExportPdf}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-[#E8E4DA] dark:border-[#2a2825] bg-[#FAF9F5] dark:bg-[#252320] hover:border-[#1E1D1B] dark:hover:border-[#E8E4DA] hover:bg-[#EFECE4]/60 dark:hover:bg-[#2a2825] text-left transition-all"
          >
            <div className="w-9 h-9 rounded-lg bg-[#1E1D1B] dark:bg-[#E8E4DA] text-[#FCFBF8] dark:text-[#1E1D1B] flex items-center justify-center flex-shrink-0">
              <FileType size={17} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#1E1D1B] dark:text-[#E8E4DA]">
                  PDF Document
                </span>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E8E4DA] dark:bg-[#3a3732] text-[#1E1D1B] dark:text-[#E8E4DA]">
                  .PDF
                </span>
              </div>
              <p className="text-xs text-[#6E6A63] dark:text-[#9b9690] mt-0.5">
                Formatted transcript with headings &amp; page numbers
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onExportTxt}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-[#E8E4DA] dark:border-[#2a2825] bg-[#FAF9F5] dark:bg-[#252320] hover:border-[#1E1D1B] dark:hover:border-[#E8E4DA] hover:bg-[#EFECE4]/60 dark:hover:bg-[#2a2825] text-left transition-all"
          >
            <div className="w-9 h-9 rounded-lg bg-[#EFECE4] dark:bg-[#1e1e1c] text-[#1E1D1B] dark:text-[#E8E4DA] border border-[#E8E4DA] dark:border-[#3a3732] flex items-center justify-center flex-shrink-0">
              <FileText size={17} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#1E1D1B] dark:text-[#E8E4DA]">
                  Plain Text File
                </span>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E8E4DA] dark:bg-[#3a3732] text-[#1E1D1B] dark:text-[#E8E4DA]">
                  .TXT
                </span>
              </div>
              <p className="text-xs text-[#6E6A63] dark:text-[#9b9690] mt-0.5">
                Lightweight raw transcript compatible everywhere
              </p>
            </div>
          </button>
        </div>

        {/* Cancel */}
        <div className="px-5 pb-4 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 rounded-xl border border-[#E8E4DA] dark:border-[#2a2825] text-xs font-medium text-[#6E6A63] dark:text-[#9b9690] hover:bg-[#FAF9F5] dark:hover:bg-[#252320] transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
