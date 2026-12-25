'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { Activity, ArrowDownToLine, BarChart3, CircleDollarSign, LifeBuoy, RefreshCw, Search, ShieldCheck, Users, AlertTriangle, CheckCircle2 } from 'lucide-react'

type UserRow = { id: string; email: string; displayName: string; createdAt: string | null; lastSignInAt: string | null; suspended: boolean; isSuperAdmin: boolean }
type Ticket = { id: string; subject: string; category: string; priority: string; status: string; created_by: string; internal_notes: string; resolution: string | null; created_at: string }
type Snapshot = {
  rangeDays: number; generatedAt: string; dataQuality: { userCountScope: string; paymentRowCap: number; telemetry: string }
  summary: { usersReturned: number; activeUsersReturned: number; suspendedUsersReturned: number; creators: number; stores: number; products: number; orders: number; subscriptions: Record<string, number>; openTickets: number; publishedStores: number; publishedProducts: number; activeSubscriptions: number; cancellationsInRange: number }
  revenue: { creatorGrossSales: { currency: string; creatorGrossMinor: number }[]; platformCollected: { currency: string; collectedMinor: number }[]; refundsByCurrency: { currency: string; amountMinor: number }[]; failedCreatorPayments: number; paidSubscriptionRecords: number; refundedSubscriptionRecords: number }
  subscriptions: { id: string; status: string; billing_interval: string }[]; registrations: { date: string; count: number }[]; users: UserRow[]; tickets: Ticket[]
  incidents: { id: string; title: string; summary: string; severity: string; status: string; started_at: string }[]
  audit: { id: string; action: string; target_type: string; target_id: string | null; reason: string; created_at: string }[]
}

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount / 100) }
  catch { return `${currency} ${(amount / 100).toFixed(2)}` }
}
function downloadCsv(filename: string, rows: Record<string, string | number | null>[]) {
  if (!rows.length) return
  const columns = Object.keys(rows[0])
  const csv = [columns.join(','), ...rows.map(row => columns.map(key => `"${String(row[key] ?? '').replaceAll('"', '""')}"`).join(','))].join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url)
}
function dateTime(value: string | null) { return value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Never' }

export function AdminOperationsCenter() {
  const [days, setDays] = useState(30)
  const [extraUsers, setExtraUsers] = useState<UserRow[]>([])
  const [userPage, setUserPage] = useState(1)
  const [hasMoreUsers, setHasMoreUsers] = useState(false)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [ticketForm, setTicketForm] = useState({ subject: '', description: '', category: 'support', priority: 'normal' })
  const { data: snapshot, error: loadError, isLoading: loading, mutate: reload } = useSWR<Snapshot>(
    `/api/platform/admin/operations?days=${days}`,
    async (url: string) => {
      const response = await fetch(url, { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to load operations data.')
      return result
    },
  )
  const users = [...(snapshot?.users ?? []), ...extraUsers]
  const error = actionError || (loadError instanceof Error ? loadError.message : loadError ? 'Unable to load operations data.' : '')
  const visibleUsers = useMemo(() => users.filter(row => !search || `${row.email} ${row.displayName} ${row.id}`.toLowerCase().includes(search.toLowerCase())), [users, search])
  const card = 'rounded-xl border border-border bg-card p-5'

  async function loadMoreUsers() {
    const next = userPage + 1; setBusy('users')
    try {
      const response = await fetch(`/api/platform/admin/users?page=${next}&search=${encodeURIComponent(search)}`)
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to load users.')
      setExtraUsers(current => [...current, ...result.users.filter((row: UserRow) => !current.some(existing => existing.id === row.id))])
      setUserPage(next); setHasMoreUsers(result.hasMore)
    } catch (caught) { setActionError(caught instanceof Error ? caught.message : 'Unable to load users.') }
    finally { setBusy('') }
  }

  async function changeUserStatus(account: UserRow) {
    const action = account.suspended ? 'reactivate' : 'suspend'
    const reason = window.prompt(`Administrative reason to ${action} ${account.email} (required):`)
    if (!reason) return
    if (action === 'suspend' && !window.confirm(`Suspend ${account.email}? This blocks sign-in until an administrator reactivates the account.`)) return
    setBusy(account.id); setActionError(''); setNotice('')
    try {
      const response = await fetch('/api/platform/admin/users', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: account.id, action, reason }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to update account.')
      setExtraUsers(current => current.map(row => row.id === account.id ? result.user : row))
      setNotice(`Account ${action === 'suspend' ? 'suspended' : 'reactivated'}; the action was recorded in the audit log.`)
      void reload()
    } catch (caught) { setActionError(caught instanceof Error ? caught.message : 'Unable to update account.') }
    finally { setBusy('') }
  }

  async function createTicket(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy('ticket'); setActionError(''); setNotice('')
    try {
      const response = await fetch('/api/platform/admin/tickets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ticketForm) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to create ticket.')
      setTicketForm({ subject: '', description: '', category: 'support', priority: 'normal' })
      setNotice('Support ticket created and audited.'); void reload()
    } catch (caught) { setActionError(caught instanceof Error ? caught.message : 'Unable to create ticket.') }
    finally { setBusy('') }
  }

  async function updateTicket(ticket: Ticket, status: string) {
    const reason = window.prompt(`Reason for changing ticket status to ${status}:`)
    if (!reason) return
    setBusy(ticket.id); setActionError('')
    try {
      const response = await fetch('/api/platform/admin/tickets', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: ticket.id, status, reason }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to update ticket.')
      setNotice('Ticket status updated and audited.'); void reload()
    } catch (caught) { setActionError(caught instanceof Error ? caught.message : 'Unable to update ticket.') }
    finally { setBusy('') }
  }

  function exportReport() {
    if (!snapshot) return
    downloadCsv(`creatorhub-admin-report-${days}d.csv`, [
      ...snapshot.revenue.creatorGrossSales.map(row => ({ category: 'creator_gross_sales', currency: row.currency, amount_minor: row.creatorGrossMinor })),
      ...snapshot.revenue.platformCollected.map(row => ({ category: 'platform_subscription_collected', currency: row.currency, amount_minor: row.collectedMinor })),
      ...snapshot.revenue.refundsByCurrency.map(row => ({ category: 'verified_subscription_refunds', currency: row.currency, amount_minor: row.amountMinor })),
      { category: 'failed_creator_payments_count', currency: '', amount_minor: snapshot.revenue.failedCreatorPayments },
    ])
  }

  return <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6 lg:px-8">
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-end">
        <div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary"><ShieldCheck size={15} /> JD CreatorHub · Platform operations</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Admin center</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Secure platform-wide operations, verified payment records, and an auditable account lifecycle.</p></div>
        <div className="flex flex-wrap items-center gap-2"><label className="sr-only" htmlFor="range">Date range</label><select id="range" value={days} onChange={event => setDays(Number(event.target.value))} className="h-10 rounded-lg border border-border bg-background px-3 text-sm"><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select><button onClick={() => void reload()} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-muted" disabled={loading}><RefreshCw size={15} /> Refresh</button><button onClick={exportReport} disabled={!snapshot} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50"><ArrowDownToLine size={15} /> Export CSV</button></div>
      </header>
      <nav aria-label="Admin sections" className="flex flex-wrap gap-2 text-sm">{[['#overview','Overview'],['#accounts','Accounts'],['#finance','Finance'],['#subscriptions','Subscriptions'],['#support','Support'],['#health','Health & audit']].map(([href,label]) => <a key={href} href={href} className="rounded-lg border border-border px-3 py-2 hover:bg-muted">{label}</a>)}</nav>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">{error}</p>}{notice && <p role="status" className="rounded-lg border border-border bg-muted px-4 py-3 text-sm">{notice}</p>}
      {loading && !snapshot ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Loading platform metrics">{Array.from({ length: 8 }, (_, i) => <div key={i} className={`${card} h-28 animate-pulse bg-muted`} />)}</div> : snapshot && <>
        <section id="overview" className="scroll-mt-4"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
          { label: 'Registered users (page 1)', value: snapshot.summary.usersReturned, sub: `${snapshot.summary.activeUsersReturned} active · ${snapshot.summary.suspendedUsersReturned} suspended`, icon: <Users size={17} /> },
          { label: 'Creator storefronts', value: snapshot.summary.stores, sub: 'Published and unpublished stores', icon: <Activity size={17} /> },
          { label: 'Products', value: snapshot.summary.products, sub: 'Across all creator accounts', icon: <BarChart3 size={17} /> },
          { label: 'Orders', value: snapshot.summary.orders, sub: 'All recorded orders', icon: <CircleDollarSign size={17} /> },
        ].map(metric => <article key={metric.label} className={card}><div className="flex items-center justify-between text-sm text-muted-foreground"><span>{metric.label}</span><span aria-hidden="true">{metric.icon}</span></div><p className="mt-4 text-3xl font-semibold">{metric.value.toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">{metric.sub}</p></article>)}</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
            { label: 'Published storefronts', value: snapshot.summary.publishedStores, sub: `${snapshot.summary.stores ? Math.round(snapshot.summary.publishedStores / snapshot.summary.stores * 100) : 0}% of recorded stores`, icon: <Activity size={17} /> },
            { label: 'Published products', value: snapshot.summary.publishedProducts, sub: 'Marketplace supply currently published', icon: <BarChart3 size={17} /> },
            { label: 'Active subscriptions', value: snapshot.summary.activeSubscriptions, sub: 'Current active status records', icon: <CheckCircle2 size={17} /> },
            { label: 'Cancellations', value: snapshot.summary.cancellationsInRange, sub: `Recorded in last ${days} days`, icon: <AlertTriangle size={17} /> },
          ].map(metric => <article key={metric.label} className={card}><div className="flex items-center justify-between text-sm text-muted-foreground"><span>{metric.label}</span><span aria-hidden="true">{metric.icon}</span></div><p className="mt-4 text-3xl font-semibold">{metric.value.toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">{metric.sub}</p></article>)}</div>
          <div className="mt-3 grid gap-3 lg:grid-cols-[1.4fr_1fr]"><article className={card}><h2 className="font-semibold">New storefronts created</h2><p className="mt-1 text-xs text-muted-foreground">Daily store creation counts · selected {days}-day window</p><div className="mt-5 flex h-36 items-end gap-1" aria-label="Daily creator storefront registrations">{snapshot.registrations.length ? snapshot.registrations.map(row => <div key={row.date} title={`${row.date}: ${row.count}`} className="min-w-1 flex-1 rounded-t bg-primary/70" style={{ height: `${Math.max(6, row.count / Math.max(...snapshot.registrations.map(entry => entry.count)) * 100)}%` }} />) : <p className="self-center text-sm text-muted-foreground">No creator storefront registrations in this period.</p>}</div></article><article className={card}><h2 className="font-semibold">Platform subscriptions</h2><div className="mt-4 grid grid-cols-2 gap-3">{Object.entries(snapshot.summary.subscriptions).map(([status,count]) => <div key={status} className="rounded-lg bg-muted p-3"><p className="text-xs capitalize text-muted-foreground">{status.replace('_',' ')}</p><p className="mt-1 text-xl font-semibold">{count}</p></div>)}</div></article></div>
        </section>
        <section id="accounts" className={`${card} scroll-mt-4`}><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 className="flex items-center gap-2 text-lg font-semibold"><Users size={18} /> User and creator management</h2><p className="mt-1 text-sm text-muted-foreground">Search auth identities and manage suspension. Passwords and auth secrets are never returned.</p></div><div className="relative"><Search size={15} className="absolute left-3 top-3 text-muted-foreground"/><label className="sr-only" htmlFor="user-search">Search users</label><input id="user-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search email, name, or ID" className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm sm:w-72" /></div></div><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr>{['Account','Role','Created','Last active','Status','Action'].map(label => <th key={label} className="pb-3 pr-4 font-medium">{label}</th>)}</tr></thead><tbody>{visibleUsers.map(row => <tr key={row.id} className="border-t border-border"><td className="py-3 pr-4"><p className="font-medium">{row.displayName || row.email || 'User'}</p><p className="font-mono text-xs text-muted-foreground">{row.email}</p></td><td className="py-3 pr-4">{row.isSuperAdmin ? 'Super admin' : row.email && snapshot.summary.creators ? 'User / creator' : 'User'}</td><td className="py-3 pr-4">{dateTime(row.createdAt)}</td><td className="py-3 pr-4">{dateTime(row.lastSignInAt)}</td><td className="py-3 pr-4"><span className="rounded-full bg-muted px-2 py-1 text-xs">{row.suspended ? 'Suspended' : 'Active'}</span></td><td className="py-3"><button disabled={Boolean(busy) || row.isSuperAdmin} onClick={() => void changeUserStatus(row)} className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-50">{busy === row.id ? 'Saving…' : row.suspended ? 'Reactivate' : 'Suspend'}</button></td></tr>)}</tbody></table>{visibleUsers.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No users match this search on the loaded pages.</p>}</div>{(hasMoreUsers || (userPage === 1 && snapshot.users.length === 100)) && <button disabled={busy === 'users'} onClick={() => void loadMoreUsers()} className="mt-3 rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">{busy === 'users' ? 'Loading…' : 'Load next 100 users'}</button>}</section>
        <section id="finance" className={`${card} scroll-mt-4`}><div><h2 className="flex items-center gap-2 text-lg font-semibold"><CircleDollarSign size={18} /> Revenue and reconciliation</h2><p className="mt-1 text-sm text-muted-foreground">Verified captured creator payment rows are kept separate from paid platform subscription records.</p></div><div className="mt-4 grid gap-4 md:grid-cols-2"><div className="rounded-lg border border-border p-4"><h3 className="text-sm font-semibold">Creator gross sales · captured payments</h3>{snapshot.revenue.creatorGrossSales.map(row => <p key={row.currency} className="mt-3 text-2xl font-semibold">{money(row.creatorGrossMinor, row.currency)}</p>)}{!snapshot.revenue.creatorGrossSales.length && <p className="mt-3 text-sm text-muted-foreground">No captured payments in selected period.</p>}<p className="mt-2 text-xs text-muted-foreground">Not company revenue · excludes pending/failed payment attempts.</p></div><div className="rounded-lg border border-border p-4"><h3 className="text-sm font-semibold">Platform subscription collections · paid billing records</h3>{snapshot.revenue.platformCollected.map(row => <p key={row.currency} className="mt-3 text-2xl font-semibold">{money(row.collectedMinor, row.currency)}</p>)}{!snapshot.revenue.platformCollected.length && <p className="mt-3 text-sm text-muted-foreground">No paid billing records in selected period.</p>}<p className="mt-2 text-xs text-muted-foreground">Collections reflect recorded paid billing records only; no estimated renewals.</p></div></div><div className="mt-4 flex flex-wrap gap-3 text-sm text-muted-foreground"><span>Failed creator payment attempts: {snapshot.revenue.failedCreatorPayments}</span><span>Refunded subscription records: {snapshot.revenue.refundedSubscriptionRecords}</span>{snapshot.revenue.refundsByCurrency.map(row => <span key={row.currency}>Refunds ({row.currency}): {money(row.amountMinor,row.currency)}</span>)}</div><p className="mt-3 text-xs leading-5 text-muted-foreground">No platform-fee ledger or affiliate liability ledger was identified in the connected schema; those totals are not available here. Creator order cancellation is not treated as a verified refund.</p></section>
        <section id="subscriptions" className={`${card} scroll-mt-4`}><h2 className="text-lg font-semibold">Subscription activity</h2><p className="mt-1 text-sm text-muted-foreground">Lifecycle counts from actual subscription rows; payment processing remains unchanged.</p><div className="mt-4 flex flex-wrap gap-3">{snapshot.subscriptions.map(row => <span key={row.id} className="rounded-lg bg-muted px-3 py-2 text-sm capitalize">{row.status.replace('_',' ')} · {row.billing_interval}</span>)}</div>{!snapshot.subscriptions.length && <p className="mt-3 text-sm text-muted-foreground">No subscription records found.</p>}</section>
        <section id="support" className="scroll-mt-4"><div className="grid gap-4 lg:grid-cols-[0.85fr_1.15fr]"><form onSubmit={createTicket} className={`${card} flex flex-col gap-3`}><h2 className="flex items-center gap-2 text-lg font-semibold"><LifeBuoy size={18} /> Create support ticket</h2><label className="text-sm">Subject<input required minLength={3} maxLength={180} value={ticketForm.subject} onChange={event => setTicketForm(current => ({ ...current, subject: event.target.value }))} className="mt-1.5 h-10 w-full rounded-lg border border-border bg-background px-3" /></label><label className="text-sm">Details<textarea required minLength={3} maxLength={5000} value={ticketForm.description} onChange={event => setTicketForm(current => ({ ...current, description: event.target.value }))} className="mt-1.5 min-h-24 w-full rounded-lg border border-border bg-background p-3" /></label><div className="grid grid-cols-2 gap-3"><label className="text-sm">Category<select value={ticketForm.category} onChange={event => setTicketForm(current => ({ ...current, category: event.target.value }))} className="mt-1.5 h-10 w-full rounded-lg border border-border bg-background px-2">{[['support','Support'],['creator_complaint','Creator complaint'],['user_report','User report'],['service_dispute','Service dispute'],['collaboration_dispute','Collaboration dispute']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="text-sm">Priority<select value={ticketForm.priority} onChange={event => setTicketForm(current => ({ ...current, priority: event.target.value }))} className="mt-1.5 h-10 w-full rounded-lg border border-border bg-background px-2">{['low','normal','high','urgent'].map(value => <option key={value}>{value}</option>)}</select></label></div><button disabled={busy === 'ticket'} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50">{busy === 'ticket' ? 'Creating…' : 'Create ticket'}</button></form><div className={`${card} min-w-0`}><h2 className="text-lg font-semibold">Support queue · {snapshot.summary.openTickets} open</h2><div className="mt-3 flex flex-col gap-2">{snapshot.tickets.map(ticket => <article key={ticket.id} className="flex flex-col justify-between gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center"><div className="min-w-0"><p className="truncate font-medium">{ticket.subject}</p><p className="mt-1 text-xs capitalize text-muted-foreground">{ticket.category.replaceAll('_',' ')} · {ticket.priority} · {ticket.status}</p></div>{!['resolved','closed'].includes(ticket.status) && <button disabled={Boolean(busy)} onClick={() => void updateTicket(ticket,'resolved')} className="shrink-0 rounded-md border border-border px-2.5 py-1.5 text-xs disabled:opacity-50">Resolve</button>}</article>)}{!snapshot.tickets.length && <p className="py-8 text-center text-sm text-muted-foreground">No support records have been created.</p>}</div></div></div></section>
        <section id="health" className="grid gap-4 lg:grid-cols-2"><article className={`${card} scroll-mt-4`}><h2 className="flex items-center gap-2 text-lg font-semibold"><AlertTriangle size={18} /> Health and telemetry</h2><p className="mt-3 text-sm leading-6 text-muted-foreground">{snapshot.dataQuality.telemetry}. Database queries returned successfully at {dateTime(snapshot.generatedAt)}. API error rates, storage utilization, background job failures, and auth security events are not connected to a telemetry source and are intentionally not represented as live metrics.</p><p className="mt-2 text-xs text-muted-foreground">Payment rows included up to {snapshot.dataQuality.paymentRowCap.toLocaleString()} per data set; review pagination/export limitations for larger windows.</p><div className="mt-4 flex items-center gap-2 text-sm"><CheckCircle2 size={16} className="text-primary" /> Admin data endpoints responding</div></article><article className={card}><h2 className="text-lg font-semibold">Incident records</h2><p className="mt-1 text-sm text-muted-foreground">Recorded incidents; no automatic monitoring source configured.</p><div className="mt-3 flex flex-col gap-2">{snapshot.incidents.map(incident => <div key={incident.id} className="rounded-lg border border-border p-3"><p className="font-medium">{incident.title}</p><p className="mt-1 text-xs capitalize text-muted-foreground">{incident.severity} · {incident.status} · {dateTime(incident.started_at)}</p></div>)}{!snapshot.incidents.length && <p className="py-4 text-sm text-muted-foreground">No incidents recorded.</p>}</div></article></section>
        <section className={card}><h2 className="text-lg font-semibold">Administrative audit history</h2><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr>{['Time','Action','Target','Reason'].map(label => <th key={label} className="pb-2 pr-4 font-medium">{label}</th>)}</tr></thead><tbody>{snapshot.audit.map(entry => <tr key={entry.id} className="border-t border-border"><td className="py-2 pr-4">{dateTime(entry.created_at)}</td><td className="py-2 pr-4">{entry.action}</td><td className="py-2 pr-4">{entry.target_type} · {entry.target_id ?? '—'}</td><td className="py-2">{entry.reason}</td></tr>)}</tbody></table>{!snapshot.audit.length && <p className="py-6 text-center text-sm text-muted-foreground">No administrative actions recorded yet.</p>}</div></section>
      </>}
    </div>
  </main>
}
