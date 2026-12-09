'use client'

import { useState, type FormEvent } from 'react'
import { AlertCircle, Loader2 } from 'lucide-react'
import { GenerationHistory } from '@/components/ai-studio/generation-history'
import { ResultEditor } from '@/components/ai-studio/result-editor'
import { ToolPicker } from '@/components/ai-studio/tool-picker'
import { aiStudioTools, getAiStudioTool, type AiStudioTool } from '@/lib/ai-studio/catalog'
import type { GenerationRecord } from '@/lib/ai-studio/history'

type AiStudioWorkspaceProps = {
  initialHistory: GenerationRecord[]
  insightsSummary: string
}

type RequestStatus = 'idle' | 'loading' | 'error' | 'done'

type GenerateResponse = {
  output?: string
  generation?: GenerationRecord | null
  error?: string
}

const HISTORY_LIMIT = 12
const defaultTool = aiStudioTools[0]

function createDefaultValues(tool: AiStudioTool, insightsSummary: string): Record<string, string> {
  return Object.fromEntries(
    tool.fields.map(field => [field.key, tool.category === 'insights' && field.key === 'summary' ? insightsSummary : '']),
  )
}

export function AiStudioWorkspace({ initialHistory, insightsSummary }: AiStudioWorkspaceProps) {
  const [selectedToolId, setSelectedToolId] = useState(defaultTool.id)
  const [valuesByTool, setValuesByTool] = useState<Record<string, Record<string, string>>>({})
  const [output, setOutput] = useState('')
  const [requestStatus, setRequestStatus] = useState<RequestStatus>('idle')
  const [errorMessage, setErrorMessage] = useState('')
  const [history, setHistory] = useState(initialHistory)

  const tool = getAiStudioTool(selectedToolId) ?? defaultTool
  const values = valuesByTool[tool.id] ?? createDefaultValues(tool, insightsSummary)
  const canSubmit = tool.fields.every(field => !field.required || values[field.key]?.trim())

  function selectTool(toolId: string) {
    setSelectedToolId(toolId)
    setOutput('')
    setRequestStatus('idle')
    setErrorMessage('')
  }

  function updateValue(key: string, value: string) {
    setValuesByTool(current => ({ ...current, [tool.id]: { ...values, [key]: value } }))
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRequestStatus('loading')
    setErrorMessage('')

    try {
      const response = await fetch('/api/ai-studio/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolId: tool.id, values }),
      })
      const payload = (await response.json().catch(() => null)) as GenerateResponse | null

      if (!response.ok || !payload?.output) {
        setErrorMessage(payload?.error ?? 'Generation failed. Your content was not changed. Try again.')
        setRequestStatus('error')
        return
      }

      setOutput(payload.output)
      setRequestStatus('done')
      const generation = payload.generation
      if (generation) setHistory(current => [generation, ...current].slice(0, HISTORY_LIMIT))
    } catch {
      setErrorMessage('Network error. Check your connection and try again.')
      setRequestStatus('error')
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <ToolPicker tools={aiStudioTools} selectedToolId={tool.id} onSelect={selectTool} />

      <div className="flex min-w-0 flex-col gap-6">
        <section aria-labelledby="ai-studio-tool-heading" className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <h2 id="ai-studio-tool-heading" className="text-lg font-semibold">{tool.title}</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{tool.description}</p>

          {tool.category === 'insights' && (
            <p className="mt-4 rounded-xl bg-muted p-4 text-sm leading-6 text-muted-foreground">
              Business Insights use order statistics only: order counts and revenue from your orders in the last 30 days. Product, booking, course, and membership data are not included. Suggestions generated from these figures are labelled separately.
            </p>
          )}

          <form onSubmit={generate} className="mt-5 flex flex-col gap-4">
            {tool.fields.map(field => {
              const inputId = `ai-field-${tool.id}-${field.key}`
              const sharedClasses = 'w-full rounded-xl border border-input bg-background p-3 text-sm leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              return (
                <div key={field.key} className="flex flex-col gap-2">
                  <label htmlFor={inputId} className="text-sm font-medium">
                    {field.label}{field.required ? ' (required)' : ''}
                  </label>
                  {field.multiline ? (
                    <textarea
                      id={inputId}
                      value={values[field.key] ?? ''}
                      onChange={event => updateValue(field.key, event.target.value)}
                      placeholder={field.placeholder}
                      required={field.required}
                      rows={4}
                      className={sharedClasses}
                    />
                  ) : (
                    <input
                      id={inputId}
                      value={values[field.key] ?? ''}
                      onChange={event => updateValue(field.key, event.target.value)}
                      placeholder={field.placeholder}
                      required={field.required}
                      className={`${sharedClasses} h-11`}
                    />
                  )}
                </div>
              )
            })}

            <div>
              <button
                type="submit"
                disabled={!canSubmit || requestStatus === 'loading'}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {requestStatus === 'loading' && <Loader2 className="animate-spin" size={16} aria-hidden="true" />}
                {requestStatus === 'loading' ? 'Generating…' : 'Generate draft'}
              </button>
            </div>
          </form>
        </section>

        <section aria-labelledby="ai-studio-output-heading" className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <h2 id="ai-studio-output-heading" className="text-lg font-semibold">
            {tool.category === 'insights' ? 'AI suggestions (draft)' : 'Draft result'}
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">Review and edit before you use it.</p>

          {requestStatus === 'error' && (
            <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              {errorMessage}
            </p>
          )}

          {output ? (
            <div className="mt-4">
              <ResultEditor label="Generated text" value={output} onChange={setOutput} />
            </div>
          ) : (
            requestStatus !== 'loading' && (
              <p className="mt-4 text-sm text-muted-foreground">Your draft will appear here.</p>
            )
          )}
        </section>

        <GenerationHistory records={history} />
      </div>
    </div>
  )
}
