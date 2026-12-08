import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AiStudioWorkspace } from '@/components/ai-studio/ai-studio-workspace'
import { generationSelectFields, type GenerationRecord } from '@/lib/ai-studio/history'
import { formatOrderStatsForPrompt, summarizeOrderStats, ORDER_STATS_WINDOW_DAYS, type OrderRow } from '@/lib/ai-studio/insights'
import { getPlatformUserContext } from '@/lib/platform-subscription-server'

export const metadata: Metadata = {
  title: 'AI Studio | JD CreatorHub',
  robots: { index: false, follow: false },
}

const DAY_MS = 24 * 60 * 60 * 1000

function AiStudioUnavailable() {
  return (
    <main className="min-h-screen bg-background px-5 py-10 text-foreground">
      <div className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-6 sm:p-8">
        <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">← Dashboard</Link>
        <h1 className="mt-8 text-2xl font-semibold">AI Studio is not ready yet</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">We could not load your AI Studio history. Please try again later.</p>
      </div>
    </main>
  )
}

export default async function AiStudioPage() {
  const { supabase, user } = await getPlatformUserContext()
  if (!user) redirect('/login')

  const windowStart = new Date(Date.now() - ORDER_STATS_WINDOW_DAYS * DAY_MS).toISOString()
  const [historyResult, ordersResult] = await Promise.all([
    supabase
      .from('ai_studio_generations')
      .select(generationSelectFields)
      .eq('creator_id', user.id)
      .order('created_at', { ascending: false })
      .limit(12),
    supabase
      .from('orders')
      .select('status,currency,total_minor,created_at')
      .gte('created_at', windowStart)
      .order('created_at', { ascending: false })
      .limit(1000),
  ])

  if (historyResult.error) {
    console.error('AI Studio history failed to load', historyResult.error.code)
    return <AiStudioUnavailable />
  }

  const insightsSummary = ordersResult.error
    ? 'Order statistics are unavailable right now.'
    : formatOrderStatsForPrompt(summarizeOrderStats((ordersResult.data ?? []) as OrderRow[], new Date()))

  return (
    <main className="min-h-screen bg-background px-5 py-8 text-foreground lg:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-col gap-3">
          <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">← Dashboard</Link>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">AI Studio</p>
          <h1 className="text-2xl font-semibold tracking-tight">Draft content for your business</h1>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Generated text is a draft. Review and edit it before you use it. Nothing is published automatically.
          </p>
        </header>
        <AiStudioWorkspace
          initialHistory={(historyResult.data ?? []) as GenerationRecord[]}
          insightsSummary={insightsSummary}
        />
      </div>
    </main>
  )
}
