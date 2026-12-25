'use client'

import { useEffect, useRef, useState } from 'react'
import { RefreshCw, WifiOff, X } from 'lucide-react'

export function PwaRuntime() {
  const [online, setOnline] = useState(true)
  const [updateWaiting, setUpdateWaiting] = useState(false)
  const [dismissedOffline, setDismissedOffline] = useState(false)
  const [applyingUpdate, setApplyingUpdate] = useState(false)
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null)

  useEffect(() => {
    const updateOnlineStatus = () => {
      setOnline(navigator.onLine)
      if (navigator.onLine) setDismissedOffline(false)
    }
    const onControllerChange = () => {
      if (applyingUpdate) window.location.reload()
    }

    updateOnlineStatus()
    window.addEventListener('online', updateOnlineStatus)
    window.addEventListener('offline', updateOnlineStatus)
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange)

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((registration) => {
        registrationRef.current = registration
        if (registration.waiting && navigator.serviceWorker.controller) setUpdateWaiting(true)

        registration.addEventListener('updatefound', () => {
          const worker = registration.installing
          if (!worker) return
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) setUpdateWaiting(true)
          })
        })

        void registration.update().catch(() => undefined)
      }).catch(() => undefined)
    }

    return () => {
      window.removeEventListener('online', updateOnlineStatus)
      window.removeEventListener('offline', updateOnlineStatus)
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange)
    }
  }, [applyingUpdate])

  const applyUpdate = () => {
    const waitingWorker = registrationRef.current?.waiting
    if (!waitingWorker) return
    setApplyingUpdate(true)
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  }

  if (online && !updateWaiting) return null

  return (
    <div className="fixed inset-x-3 bottom-24 z-50 mx-auto flex max-w-lg flex-col gap-2 sm:inset-x-4 md:bottom-4">
      {!online && !dismissedOffline && (
        <div role="status" aria-live="polite" className="flex items-start gap-3 rounded-2xl border border-border bg-background p-4 text-foreground shadow-lg">
          <WifiOff aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <p className="flex-1 text-sm leading-relaxed">You’re offline. Private workspace and account data require a connection.</p>
          <button type="button" aria-label="Dismiss offline notice" onClick={() => setDismissedOffline(true)} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
      {updateWaiting && (
        <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-2xl border border-border bg-background p-3 text-foreground shadow-lg">
          <RefreshCw aria-hidden="true" className="size-5 shrink-0 text-primary" />
          <p className="flex-1 text-sm font-medium">A new version is ready.</p>
          <button type="button" onClick={applyUpdate} className="min-h-10 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground">
            {applyingUpdate ? 'Updating…' : 'Update'}
          </button>
        </div>
      )}
    </div>
  )
}
