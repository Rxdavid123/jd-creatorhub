'use client'

import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Crown,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageSquareText,
  Package,
  Plus,
  Send,
  ShoppingBag,
  Sparkles,
  Store,
  Users,
  X,
} from 'lucide-react'
import {
  AI_ASSISTANT_MODULES,
  type AssistantModuleId,
} from '@/lib/ai-assistant/catalog'
import type { CreatorBusinessSnapshot, CurrencyMetric } from '@/lib/ai-assistant/business-data'

type Conversation = { id: string; title: string; module: AssistantModuleId; updated_at: string }
type Message = { id: string; role: 'user' | 'assistant'; content: string; created_at: string }
type HistoryStatus = 'ready' | 'migration_required' | 'unavailable'

type Props = {
  conversations: Conversation[]
  initialMessages: Message[]
  initialModule: AssistantModuleId
  snapshot: CreatorBusinessSnapshot | null
  historyStatus: HistoryStatus
}

const dashboardLinks = [
  { label: 'Overview', href: '/dashboard', icon: LayoutDashboard },
  { label: 'My Store', href: '/dashboard/store', icon: Store },
  { label: 'Products', href: '/dashboard/products', icon: Package },
  { label: 'Courses', href: '/dashboard/courses', icon: BookOpen },
  { label: 'Bookings', href: '/dashboard/bookings', icon: CalendarDays },
  { label: 'Memberships', href: '/dashboard/memberships', icon: Crown },
  { label: 'Customers', href: '/dashboard/customers', icon: Users },
  { label: 'Orders', href: '/dashboard/orders', icon: ShoppingBag },
  { label: 'Analytics', href: '/dashboard/analytics', icon: BarChart3 },
  { label: 'AI Studio', href: '/dashboard/ai-studio', icon: Sparkles },
  { label: 'AI Assistant', href: '/dashboard/ai-assistant', icon: MessageSquareText },
]

const plannerDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function money(metrics: CurrencyMetric[]) {
  if (!metrics.length) return 'No fulfilled revenue recorded'
  return metrics.map(metric => new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: metric.currency, maximumFractionDigits: 0,
  }).format(metric.totalMinor / 100)).join(' · ')
}

function CalendarPreview({ answer }: { answer: string }) {
  const entries = new Map<string, { channel: string; action: string }>()
  for (const line of answer.split('\n')) {
    const match = line.trim().replace(/^[-*\d.)\s]+/, '').match(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s*\|\s*([^|]+)\|\s*(.+)$/i)
    if (match) entries.set(match[1].toLowerCase(), { channel: match[2].trim(), action: match[3].trim() })
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="week-calendar-title">
      <div className="flex items-center gap-2">
        <CalendarDays size={16} className="text-primary" aria-hidden="true" />
        <h2 id="week-calendar-title" className="text-sm font-semibold">Weekly calendar</h2>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
        {plannerDays.map(day => {
          const item = entries.get(day.toLowerCase())
          return (
            <article key={day} className="min-h-20 rounded-xl bg-muted p-3">
              <p className="text-xs font-semibold text-foreground">{day}</p>
              {item ? <><p className="mt-1 text-[11px] font-medium text-primary">{item.channel}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{item.action}</p></> : <p className="mt-1 text-xs leading-5 text-muted-foreground">{answer ? 'No plan item yet' : 'Waiting for a plan'}</p>}
            </article>
          )
        })}
      </div>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">Draft only. Review the ideas before scheduling or publishing.</p>
    </section>
  )
}

function BusinessSnapshot({ snapshot }: { snapshot: CreatorBusinessSnapshot | null }) {
  if (!snapshot) {
    return <div role="status" className="rounded-2xl border border-border bg-card p-4 text-sm leading-6 text-muted-foreground">Business figures could not be loaded. The assistant will not generate data-based claims until your data is available.</div>
  }

  if (!snapshot.hasStore) {
    return <div className="rounded-2xl border border-border bg-card p-4"><h2 className="text-sm font-semibold">Business snapshot</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">No creator store is connected yet. Create your store to see actual sales and customer insights.</p><Link href="/dashboard/store" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary">Set up your store <ArrowUpRight size={14} /></Link></div>
  }

  const stats = [
    { label: 'Orders · 90 days', value: snapshot.ordersLast90Days.toLocaleString(), detail: `${snapshot.fulfilledOrdersLast90Days} fulfilled` },
    { label: 'Fulfilled revenue · 90 days', value: money(snapshot.fulfilledRevenueLast90Days), detail: 'Actual completed orders' },
    { label: 'Known customers · 12 months', value: snapshot.customersLast365Days.toLocaleString(), detail: `${snapshot.repeatCustomersLast365Days} repeat · email available` },
    { label: 'Next 30 days', value: money(snapshot.projectedRevenueNext30Days), detail: 'Estimate · 90-day pace ÷ 3' },
  ]

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="snapshot-title">
      <div className="flex items-center justify-between gap-3">
        <div><h2 id="snapshot-title" className="text-sm font-semibold">Business snapshot</h2><p className="mt-1 text-xs text-muted-foreground">Actual database figures · refreshed {new Date(snapshot.generatedAt).toLocaleDateString()}</p></div>
        <CheckCircle2 size={17} className="shrink-0 text-primary" aria-label="Data loaded" />
      </div>
      {snapshot.dataLimited && <p role="status" className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">Some source rows reached the display cap; figures may be incomplete.</p>}
      <div className="mt-4 grid gap-2">
        {stats.map(stat => <div key={stat.label} className="rounded-xl bg-muted p-3"><p className="text-xs text-muted-foreground">{stat.label}</p><p className="mt-1 break-words text-lg font-semibold tracking-tight text-foreground">{stat.value}</p><p className="mt-1 text-xs text-muted-foreground">{stat.detail}</p></div>)}
      </div>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">Forecast assumption: the last 90 days of fulfilled revenue continue at the same daily pace. No seasonality or growth adjustment.</p>
      <div className="mt-4 border-t border-border pt-4"><div className="flex items-center gap-2"><Package size={15} className="text-primary" /><h3 className="text-sm font-semibold">Your products</h3><span className="ml-auto text-xs text-muted-foreground">{snapshot.products.length}</span></div>
        {snapshot.products.length ? <ul className="mt-2 space-y-2">{snapshot.products.slice(0, 5).map(product => <li key={product.id} className="flex items-start justify-between gap-3 text-xs"><span className="min-w-0"><span className="block truncate font-medium text-foreground">{product.name}</span><span className="text-muted-foreground">{product.status} · {product.fulfilledUnitsLast90Days} fulfilled units</span></span><span className="shrink-0 text-muted-foreground">{product.price == null ? 'Free' : `${product.currency} ${product.price}`}</span></li>)}</ul> : <p className="mt-2 text-xs leading-5 text-muted-foreground">No products found in your catalog.</p>}
      </div>
      <p className="mt-3 text-[11px] leading-5 text-muted-foreground">Customer insights use aggregate counts only. Customer names and emails are not sent to AI.</p>
    </section>
  )
}

export function CreatorAssistantWorkspace({ conversations: initialConversations, initialMessages, initialModule, snapshot, historyStatus }: Props) {
  const [conversations, setConversations] = useState(initialConversations)
  const [messages, setMessages] = useState(initialMessages)
  const [moduleId, setModuleId] = useState<AssistantModuleId>(initialModule)
  const [conversationId, setConversationId] = useState<string | null>(initialConversations[0]?.id ?? null)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [error, setError] = useState('')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  const activeModule = AI_ASSISTANT_MODULES.find(module => module.id === moduleId) ?? AI_ASSISTANT_MODULES[0]
  const latestAssistantAnswer = [...messages].reverse().find(message => message.role === 'assistant')?.content ?? ''
  const schemaReady = historyStatus === 'ready'

  function startConversation() {
    setConversationId(null)
    setMessages([])
    setModuleId('business_advisor')
    setInput('')
    setError('')
  }

  async function selectConversation(conversation: Conversation) {
    setLoadingHistory(true)
    setError('')
    try {
      const response = await fetch(`/api/ai-assistant/history?conversationId=${encodeURIComponent(conversation.id)}`, { cache: 'no-store' })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Could not load this conversation.')
      setConversationId(conversation.id)
      setModuleId(conversation.module)
      setMessages(payload.messages ?? [])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load this conversation.')
    } finally {
      setLoadingHistory(false)
    }
  }

  async function sendMessage(event?: FormEvent<HTMLFormElement>, suggestedMessage?: string) {
    event?.preventDefault()
    const message = (suggestedMessage ?? input).trim()
    if (!message || sending || !schemaReady) return
    setError('')
    setInput('')
    setSending(true)
    const optimistic: Message = { id: `pending-${Date.now()}`, role: 'user', content: message, created_at: new Date().toISOString() }
    setMessages(current => [...current, optimistic])

    try {
      const response = await fetch('/api/ai-assistant/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ module: moduleId, message, conversationId }),
      })
      const payload = await response.json().catch(() => ({}))
      if (payload.conversation) {
        setConversationId(payload.conversation.id)
        setConversations(current => [payload.conversation, ...current.filter(item => item.id !== payload.conversation.id)].slice(0, 20))
      }
      if (!response.ok) throw new Error(payload.error || 'The assistant could not answer. Try again.')
      const assistant: Message = payload.assistantMessage
      setMessages(current => [...current.filter(item => item.id !== optimistic.id), {
        ...optimistic,
        id: payload.userMessage?.id ?? optimistic.id,
      }, assistant])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Network error. Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground lg:flex">
      {mobileNavOpen && <button aria-label="Close navigation" className="fixed inset-0 z-40 bg-foreground/30 lg:hidden" onClick={() => setMobileNavOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-border bg-card p-4 transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${mobileNavOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <Link href="/dashboard" className="flex items-center gap-3 px-2 py-2"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground">JD</span><span className="text-sm font-semibold tracking-tight">Creator<span className="text-primary">Hub</span></span></Link>
        <p className="mb-2 mt-8 px-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Workspace</p>
        <nav aria-label="Dashboard" className="flex-1 space-y-1 overflow-y-auto">
          {dashboardLinks.map(({ label, href, icon: Icon }) => <Link key={href} href={href} onClick={() => setMobileNavOpen(false)} aria-current={href === '/dashboard/ai-assistant' ? 'page' : undefined} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${href === '/dashboard/ai-assistant' ? 'bg-muted text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><Icon size={17} aria-hidden="true" />{label}</Link>)}
        </nav>
        <div className="border-t border-border pt-3"><Link href="/dashboard" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted"><CircleHelp size={17} />Help center</Link><Link href="/dashboard" className="mt-2 flex items-center gap-3 rounded-xl bg-muted p-3 text-xs font-medium"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-background">JD</span><span>Creator workspace</span></Link></div>
      </aside>

      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3"><button type="button" aria-label="Open navigation" className="rounded-lg border border-border bg-card p-2 lg:hidden" onClick={() => setMobileNavOpen(true)}><Menu size={18} /></button><div className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">Workspace</span><ChevronRight size={14} className="text-muted-foreground" /><span className="font-semibold">AI Creator Assistant</span></div></div>
          <Link href="/dashboard/ai-studio" className="hidden items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium sm:inline-flex">Open AI Studio <ArrowUpRight size={14} /></Link>
        </header>

        <div className="mx-auto max-w-[1500px] p-4 sm:p-6 lg:p-8">
          <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Creator intelligence</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Your AI business partner</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Ask questions, review your actual store activity, and turn ideas into a practical plan. Nothing is sent or published automatically.</p></div><button type="button" onClick={startConversation} disabled={!schemaReady} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"><Plus size={16} />New conversation</button></div>

          {historyStatus === 'migration_required' && <div role="alert" className="mb-5 rounded-xl border border-border bg-muted p-4 text-sm leading-6"><p className="font-semibold">Chat history migration required</p><p className="mt-1 text-muted-foreground">Apply <code className="font-mono text-foreground">20261225120000_creator_ai_assistant.sql</code> to enable persistent conversations. No schema changes were run against your database.</p></div>}
          {historyStatus === 'unavailable' && <div role="alert" className="mb-5 rounded-xl border border-border bg-muted p-4 text-sm leading-6 text-muted-foreground">Chat history is temporarily unavailable. Your data is not being replaced with sample figures.</div>}

          <div className="mb-5 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Assistant modules">
            {AI_ASSISTANT_MODULES.map(module => <button key={module.id} type="button" role="tab" aria-selected={moduleId === module.id} onClick={() => setModuleId(module.id)} className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors sm:px-4 sm:text-sm ${moduleId === module.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground'}`}>{module.label}</button>)}
          </div>

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
            <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card" aria-labelledby="chat-title">
              <div className="border-b border-border p-4 sm:p-5"><div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-primary"><Sparkles size={19} /></span><div className="min-w-0 flex-1"><h2 id="chat-title" className="font-semibold">{activeModule.label}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{activeModule.description}</p></div><span className="hidden rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground sm:inline-flex">Nemotron · free</span></div></div>

              <div className="flex min-h-[360px] max-h-[56vh] flex-col gap-4 overflow-y-auto p-4 sm:min-h-[420px] sm:p-5" aria-live="polite" aria-relevant="additions text">
                {loadingHistory && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={16} className="animate-spin" />Loading conversation…</div>}
                {!messages.length && !loadingHistory && <div className="my-auto"><div className="mx-auto flex max-w-xl flex-col items-center py-6 text-center"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-primary"><MessageSquareText size={22} /></div><h3 className="mt-4 text-lg font-semibold">What would you like to work on?</h3><p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">I’ll use your real store data where available, and I’ll call out what is an estimate.</p></div><div className="mx-auto grid max-w-2xl gap-2 sm:grid-cols-2">{activeModule.suggestions.map(suggestion => <button key={suggestion} type="button" disabled={!schemaReady || sending} onClick={() => void sendMessage(undefined, suggestion)} className="rounded-xl border border-border bg-background px-4 py-3 text-left text-sm leading-5 text-foreground transition-colors hover:bg-muted disabled:opacity-50">{suggestion}</button>)}</div></div>}
                {messages.map(message => <article key={message.id} className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-6 sm:max-w-[82%] ${message.role === 'user' ? 'ml-auto bg-primary text-primary-foreground' : 'mr-auto bg-muted text-foreground'}`}><p className="mb-1 text-[11px] font-semibold opacity-75">{message.role === 'user' ? 'You' : 'Creator Assistant'}</p><p className="whitespace-pre-wrap break-words">{message.content}</p></article>)}
                {sending && <div className="mr-auto flex items-center gap-2 rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground"><Loader2 size={15} className="animate-spin" />Thinking through your business…</div>}
              </div>

              {error && <p role="alert" className="mx-4 mb-3 rounded-xl border border-border bg-muted px-3 py-2.5 text-sm leading-5 text-foreground sm:mx-5">{error}</p>}
              <form onSubmit={event => void sendMessage(event)} className="border-t border-border p-3 sm:p-4"><label htmlFor="assistant-message" className="sr-only">Message the AI Creator Assistant</label><div className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2"><textarea id="assistant-message" value={input} onChange={event => setInput(event.target.value)} maxLength={2500} rows={2} placeholder="Ask about your store, products, customers, or next steps…" disabled={!schemaReady || sending} className="max-h-36 min-h-12 flex-1 resize-y bg-transparent px-2 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:opacity-60" /><button type="submit" aria-label="Send message" disabled={!schemaReady || sending || !input.trim()} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">{sending ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}</button></div><div className="mt-2 flex justify-between px-1 text-[11px] text-muted-foreground"><span>AI suggestions can be wrong. Verify important decisions.</span><span>{input.length}/2500</span></div></form>
            </section>

            <aside className="flex flex-col gap-4">
              <BusinessSnapshot snapshot={snapshot} />
              {moduleId === 'marketing_planner' && <CalendarPreview answer={latestAssistantAnswer} />}
              <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="history-title"><div className="flex items-center justify-between"><h2 id="history-title" className="text-sm font-semibold">Recent conversations</h2><MessageSquareText size={15} className="text-muted-foreground" /></div>{conversations.length ? <ul className="mt-3 space-y-1">{conversations.map(conversation => <li key={conversation.id}><button type="button" onClick={() => void selectConversation(conversation)} className={`w-full rounded-xl px-3 py-2.5 text-left text-xs transition-colors ${conversation.id === conversationId ? 'bg-muted text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><span className="block truncate font-medium">{conversation.title}</span><span className="mt-1 block">{AI_ASSISTANT_MODULES.find(item => item.id === conversation.module)?.label ?? 'Assistant'}</span></button></li>)}</ul> : <p className="mt-3 text-xs leading-5 text-muted-foreground">Your saved conversations will appear here.</p>}</section>
              <p className="px-1 text-xs leading-5 text-muted-foreground">Sales and customer figures are queried for your authenticated creator account. Customer names and emails are never sent to the model.</p>
            </aside>
          </div>
        </div>
      </main>
    </div>
  )
}
