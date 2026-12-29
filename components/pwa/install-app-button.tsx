'use client'

import { useEffect, useRef, useState } from 'react'
import { Download, Smartphone, X } from 'lucide-react'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

function installInstructions() {
  const userAgent = navigator.userAgent.toLowerCase()
  if (/iphone|ipad|ipod/.test(userAgent)) return 'In Safari, tap Share, then choose “Add to Home Screen”.'
  if (/android/.test(userAgent)) return 'Open your browser menu and choose “Install app” or “Add to Home screen”.'
  return 'Use your browser’s Install app action from the address bar or browser menu.'
}

export function InstallAppButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(false)
  const [showInstructions, setShowInstructions] = useState(false)
  const [instructions, setInstructions] = useState('Use your browser’s Install app action from the address bar or browser menu.')
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (showInstructions && dialog && !dialog.open) dialog.showModal()
    else if (!showInstructions && dialog?.open) dialog.close()
  }, [showInstructions])

  useEffect(() => {
    setInstalled(window.matchMedia('(display-mode: standalone)').matches)

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    const onAppInstalled = () => {
      setInstalled(true)
      setInstallPrompt(null)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [])

  const install = async () => {
    if (!installPrompt) {
      setInstructions(installInstructions())
      setShowInstructions(true)
      return
    }

    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    if (choice.outcome === 'accepted') setInstalled(true)
    setInstallPrompt(null)
  }

  return (
    <>
      <button
        type="button"
        onClick={install}
        disabled={installed}
        aria-label={installed ? 'JD CreatorHub is installed' : 'Install JD CreatorHub'}
        title={installed ? 'JD CreatorHub is installed' : 'Install JD CreatorHub'}
        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted disabled:cursor-default disabled:opacity-70"
      >
        {installed ? <Smartphone aria-hidden="true" className="size-4" /> : <Download aria-hidden="true" className="size-4" />}
        <span className="hidden sm:inline">{installed ? 'Installed' : 'Install'}</span>
      </button>

      <dialog ref={dialogRef} aria-labelledby="install-instructions-title" onClose={() => setShowInstructions(false)} className="w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-border bg-background p-5 text-foreground shadow-xl backdrop:bg-foreground/30">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="install-instructions-title" className="text-lg font-semibold text-foreground">Add JD CreatorHub</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{instructions}</p>
          </div>
          <form method="dialog">
            <button type="submit" aria-label="Close install instructions" className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
              <X aria-hidden="true" className="size-5" />
            </button>
          </form>
        </div>
      </dialog>
    </>
  )
}
