import { useEffect, useRef, useState, useCallback } from 'react'
import { X, Camera, SwitchCamera, Loader2, Upload } from 'lucide-react'
import { prepareImageAttachment } from '../utils/attachments'

export default function CameraModal({ open, onClose, onCapture }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const fallbackInputRef = useRef(null)

  const [facingMode, setFacingMode] = useState('environment')
  const [loading, setLoading] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [cameraError, setCameraError] = useState(null)

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  useEffect(() => {
    if (!open) {
      stopStream()
      return
    }

    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) {
        setLoading(true)
        setCameraError(null)
      }
    })

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraError('Live camera preview is not supported in this browser. Use the button below to take or select a photo.')
          setLoading(false)
        }
        return
      }

      stopStream()

      try {
        let stream
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode } },
            audio: false,
          })
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }

        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err?.name === 'NotAllowedError'
              ? 'Camera permission denied. Allow camera access or use the button below to capture via device camera.'
              : 'Could not start camera. Make sure no other app is using it or pick a photo directly.'
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    startCamera()
    return () => {
      cancelled = true
      stopStream()
    }
  }, [open, facingMode, stopStream])

  useEffect(() => {
    if (!open) return
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  const handleCapture = useCallback(async () => {
    const video = videoRef.current
    if (!video || !video.videoWidth || capturing) return

    setCapturing(true)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)

      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Capture failed'))), 'image/jpeg', 0.9)
      )
      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      const attachment = await prepareImageAttachment(blob, `Camera-${stamp.replace(/[:\s]/g, '-')}.jpg`)
      onCapture(attachment)
      onClose()
    } catch (err) {
      setCameraError(err?.message || 'Failed to capture photo.')
    } finally {
      setCapturing(false)
    }
  }, [capturing, onCapture, onClose])

  const handleFallbackFile = useCallback(
    async (e) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (!file) return
      try {
        const attachment = await prepareImageAttachment(file, file.name || 'camera-photo.jpg')
        onCapture(attachment)
        onClose()
      } catch (err) {
        setCameraError(err?.message || 'Failed to load photo.')
      }
    },
    [onCapture, onClose]
  )

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Camera"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#1e1e1c] rounded-2xl border border-[#E8E4DA] dark:border-[#2a2825] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E8E4DA] dark:border-[#2a2825]">
          <h2 className="text-sm font-semibold text-[#1E1D1B] dark:text-[#E8E4DA]">Take a Photo</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6E6A63] dark:text-[#9b9690] hover:bg-[#EFECE4] dark:hover:bg-[#2a2825] transition-colors"
            aria-label="Close camera"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4">
          <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-black flex items-center justify-center">
            {loading && !cameraError && (
              <div className="flex flex-col items-center gap-2 text-white/80 text-xs">
                <Loader2 size={22} className="animate-spin" />
                <span>Starting camera…</span>
              </div>
            )}

            {cameraError ? (
              <div className="p-5 text-center space-y-3">
                <p className="text-xs text-white/85 leading-relaxed">{cameraError}</p>
                <button
                  onClick={() => fallbackInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-[#1E1D1B] text-xs font-medium hover:opacity-90 transition-opacity"
                >
                  <Upload size={14} />
                  Open Device Camera / Files
                </button>
              </div>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            )}
          </div>

          <input
            ref={fallbackInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFallbackFile}
            className="hidden"
          />

          {!cameraError && (
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                className="p-2.5 rounded-xl border border-[#E8E4DA] dark:border-[#2a2825] text-[#6E6A63] dark:text-[#9b9690] hover:text-[#1E1D1B] dark:hover:text-[#E8E4DA] hover:bg-[#FAF9F5] dark:hover:bg-[#252320] transition-colors"
                title="Switch camera"
                aria-label="Switch camera"
              >
                <SwitchCamera size={18} />
              </button>

              <button
                onClick={handleCapture}
                disabled={loading || capturing}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1E1D1B] dark:bg-[#E8E4DA] text-white dark:text-[#1E1D1B] text-sm font-medium hover:opacity-85 transition-opacity disabled:opacity-40"
              >
                {capturing ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
                <span>{capturing ? 'Capturing…' : 'Capture Photo'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
