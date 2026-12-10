import { useEffect, useRef, useCallback } from 'react'
import MessageBubble from './MessageBubble'
import { getDomainById } from '../utils/domains'

function TypingIndicator({ isWaking }) {
  return (
    <div className="flex justify-start mb-6">
      <div className="flex flex-col gap-1 max-w-[80%]">
        <div className="flex items-center gap-2 mb-1">
          <div className="w-6 h-6 rounded-full bg-[#1E1D1B] dark:bg-[#E8E4DA] flex items-center justify-center flex-shrink-0">
            <span className="text-[#F7F5F0] dark:text-[#1E1D1B] text-[10px] font-bold">A</span>
          </div>
          <span className="text-xs font-medium text-[#6E6A63] dark:text-[#9b9690]">Aura AI</span>
        </div>
        <div className="bg-white dark:bg-[#1e1e1c] border border-[#E6E2D8] dark:border-[#2a2825] rounded-2xl px-4 py-3 flex items-center gap-2">
          <span className="typing-dot w-1.5 h-1.5 rounded-full bg-[#6E6A63] dark:bg-[#9b9690]" />
          <span className="typing-dot w-1.5 h-1.5 rounded-full bg-[#6E6A63] dark:bg-[#9b9690]" />
          <span className="typing-dot w-1.5 h-1.5 rounded-full bg-[#6E6A63] dark:bg-[#9b9690]" />
          {isWaking && (
            <span className="ml-1 text-xs text-[#6E6A63] dark:text-[#9b9690]">
              Waking up AI server — first response may take ~30s…
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

function EmptyState({ domainId, onStarterClick, memoryEnabled, memoryCount }) {
  const domain = getDomainById(domainId)
  return (
    <div className="flex flex-col items-center justify-center flex-1 py-16 px-4 text-center">
      <div className="w-12 h-12 rounded-2xl bg-[#1E1D1B] dark:bg-[#E8E4DA] flex items-center justify-center mb-4">
        <span className="text-[#F7F5F0] dark:text-[#1E1D1B] text-xl font-bold">A</span>
      </div>
      <h2 className="text-xl font-semibold text-[#1E1D1B] dark:text-[#E8E4DA] mb-2">
        Hello! How can I help you today?
      </h2>
      <p className="text-sm text-[#6E6A63] dark:text-[#9b9690] max-w-sm mb-4">
        {domainId === 'general'
          ? "I'm Aura AI — your intelligent assistant. Ask me anything or choose a suggestion below."
          : `I'm Aura AI (${domain.label} mode). I answer ${domain.label.toLowerCase()} questions only — pick a starter or ask below.`}
      </p>
      {memoryEnabled && memoryCount > 0 ? (
        <p className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs bg-[#EFECE4] dark:bg-[#2a2825] text-[#6E6A63] dark:text-[#9b9690] border border-[#E8E4DA] dark:border-[#3a3732] mb-6">
          <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
          Remembering context from {memoryCount} previous {memoryCount === 1 ? 'chat' : 'chats'}
        </p>
      ) : (
        <div className="mb-4" />
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-lg">
        {domain.starters.map((prompt) => (
          <button
            key={prompt}
            onClick={() => onStarterClick(prompt)}
            className="text-left px-4 py-3 rounded-xl border border-[#E8E4DA] dark:border-[#2a2825] bg-white dark:bg-[#1e1e1c] text-sm text-[#6E6A63] dark:text-[#9b9690] hover:text-[#1E1D1B] dark:hover:text-[#E8E4DA] hover:border-[#1E1D1B] dark:hover:border-[#E8E4DA] hover:bg-[#FAF9F5] dark:hover:bg-[#252320] transition-all"
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function MessageList({
  messages,
  isStreaming,
  isWaking,
  domainId,
  isRtl,
  onStarterClick,
  memoryEnabled,
  memoryCount,
}) {
  const containerRef = useRef(null)
  const isAtBottomRef = useRef(true)
  const prevCountRef = useRef(messages.length)

  const handleScroll = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    isAtBottomRef.current = distanceFromBottom < 80
  }, [])

  // Keep viewport anchored cleanly without restarting smooth scroll on every token
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const messageAdded = messages.length > prevCountRef.current
    prevCountRef.current = messages.length

    if (messageAdded) {
      isAtBottomRef.current = true
    }

    if (!isAtBottomRef.current) return

    const raf = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(raf)
  }, [messages, isStreaming])

  if (messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 h-full flex flex-col">
          <EmptyState
            domainId={domainId}
            onStarterClick={onStarterClick}
            memoryEnabled={memoryEnabled}
            memoryCount={memoryCount}
          />
        </div>
      </div>
    )
  }

  const lastMessage = messages[messages.length - 1]
  const hasStreamingContent =
    lastMessage?.role === 'assistant' && lastMessage.content?.length > 0
  const showTypingIndicator = isStreaming && !hasStreamingContent

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      style={{ overflowAnchor: 'none' }}
      className="flex-1 overflow-y-auto"
    >
      <div className="max-w-3xl mx-auto px-4 py-6">
        {messages.map((msg, idx) => (
          <MessageBubble
            key={msg.id}
            message={msg}
            isRtl={isRtl}
            isStreaming={isStreaming && idx === messages.length - 1}
          />
        ))}
        {showTypingIndicator && <TypingIndicator isWaking={isWaking} />}
      </div>
    </div>
  )
}
