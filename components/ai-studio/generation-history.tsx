import { aiStudioTools } from '@/lib/ai-studio/catalog'
import type { GenerationRecord } from '@/lib/ai-studio/history'

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
})

type GenerationHistoryProps = {
  records: GenerationRecord[]
}

export function GenerationHistory({ records }: GenerationHistoryProps) {
  return (
    <section aria-labelledby="ai-studio-history-heading" className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h2 id="ai-studio-history-heading" className="text-lg font-semibold">Recent generations</h2>

      {records.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Your generated drafts will appear here.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {records.map(record => {
            const title = aiStudioTools.find(tool => tool.id === record.tool_id)?.title ?? 'AI Studio draft'
            const statusLabel = record.status === 'succeeded' ? 'Generated' : 'Not generated'
            return (
              <li key={record.id} className="py-3">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-foreground">{title}</span>
                    <span className="text-xs text-muted-foreground">
                      {dateFormatter.format(new Date(record.created_at))} · {statusLabel}
                    </span>
                  </summary>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                    {record.output_text ?? 'No text was saved for this attempt.'}
                  </p>
                </details>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
