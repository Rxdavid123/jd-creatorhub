'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

type ResultEditorProps = {
  label: string
  value: string
  onChange: (value: string) => void
}

type CopyState = 'idle' | 'copied' | 'failed'

export function ResultEditor({ label, value, onChange }: ResultEditorProps) {
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const textareaId = 'ai-studio-result'

  async function copyToClipboard() {
    try {
      await navigator.clipboard.writeText(value)
      setCopyState('copied')
      window.setTimeout(() => setCopyState('idle'), 2000)
    } catch {
      setCopyState('failed')
    }
  }

  const copyMessage =
    copyState === 'copied'
      ? 'Copied to clipboard.'
      : copyState === 'failed'
        ? 'Copy failed. Select the text and copy it manually.'
        : ''

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label htmlFor={textareaId} className="text-sm font-medium">{label}</label>
        <button
          type="button"
          onClick={copyToClipboard}
          disabled={!value}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
        >
          {copyState === 'copied' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          {copyState === 'copied' ? 'Copied' : 'Copy'}
        </button>
      </div>
      <textarea
        id={textareaId}
        value={value}
        onChange={event => onChange(event.target.value)}
        rows={14}
        className="min-h-64 w-full rounded-xl border border-input bg-background p-3 text-sm leading-6 text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <p role="status" aria-live="polite" className="text-xs text-muted-foreground">{copyMessage}</p>
    </div>
  )
}
