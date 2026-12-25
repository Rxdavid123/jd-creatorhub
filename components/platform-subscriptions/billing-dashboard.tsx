'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, CreditCard, ExternalLink, Loader2, ShieldCheck } from 'lucide-react'
import { PlatformSubscriptionCheckoutScript, RazorpaySubscriptionCheckoutButton } from '@/components/platform-subscriptions/razorpay-subscription-checkout'
import type { CreatorPlatformBillingOverview, PlatformChangeRequest, PlatformPlan } from '@/lib/platform-subscription-server'

type Props = {
  initial: CreatorPlatformBillingOverview
  canManagePlatform: boolean
}

const usageRows: { key: keyof CreatorPlatformBillingOverview['usage']; label: string; limit: keyof PlatformPlan; format?: 'bytes' }[] = [
  { key: 'products', label: 'Products', limit: 'max_products' },
  { key: 'courses', label: 'Courses', limit: 'max_courses' },
  { key: 'booking_services', label: 'Booking services', limit: 'max_booking_services' },
  { key: 'membership_plans', label: 'Membership plans', limit: 'max_membership_plans' },
  { key: 'storage_bytes', label: 'Storage', limit: 'max_storage_bytes', format: 'bytes' },
]

function dateLabel(value: string | null | undefined) {
  if (!value) return 'Not scheduled'
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value))
}

function moneyLabel(minor: number | null, currency: string) {
  if (minor === null) return 'Pricing to be configured'
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 2 }).format(minor / 100)
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`
  }
}

function bytesLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value)} ${units[unit]}`
}

function planLimit(plan: PlatformPlan, key: keyof PlatformPlan) {
  const value = plan[key]
  return typeof value === 'number' ? value : null
}

function limitLabel(value: number | null) {
  return value === null ? 'No limit configured' : new Intl.NumberFormat('en').format(value)
}

function FeatureLine({ label, included }: { label: string; included: boolean | null }) {
  const status = included === null ? 'Not configured' : included ? 'Included' : 'Not included'
  return <div className="flex items-center justify-between gap-3 border-t border-border py-3 text-sm first:border-t-0"><span className="text-foreground">{label}</span><span className="text-muted-foreground">{status}</span></div>
}

function UsageLine({ label, used, limit, format }: { label: string; used: number; limit: number | null; format?: 'bytes' }) {
  const usedLabel = format === 'bytes' ? bytesLabel(used) : new Intl.NumberFormat('en').format(used)
  const maxLabel = format === 'bytes' && limit !== null ? bytesLabel(limit) : limitLabel(limit)
  return <div className="flex items-center justify-between gap-4 border-t border-border py-3 first:border-t-0">
    <span className="text-sm text-muted-foreground">{label}</span>
    <span className="text-right text-sm font-medium text-foreground">{usedLabel}<span className="text-muted-foreground"> / {maxLabel}</span></span>
  </div>
}

function PlanLimitLine({ label, limit, format }: { label: string; limit: number | null; format?: 'bytes' }) {
  const value = format === 'bytes' && limit !== null ? bytesLabel(limit) : limitLabel(limit)
  return <div className="flex items-center justify-between gap-3 border-t border-border py-3 first:border-t-0"><span className="text-sm text-muted-foreground">{label}</span><span className="text-right text-sm font-medium">{value}</span></div>
}

function FeatureList({ plan }: { plan: PlatformPlan }) {
  return <div className="mt-5">
    <FeatureLine label="Custom storefront domain" included={plan.storefront_custom_domain} />
    <FeatureLine label="Storefront analytics" included={plan.storefront_analytics} />
    <FeatureLine label="Remove CreatorHub branding" included={plan.storefront_remove_branding} />
    <FeatureLine label="Creator memberships" included={plan.memberships_enabled} />
    <FeatureLine label="Membership analytics" included={plan.membership_analytics} />
  </div>
}

function requestMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unable to submit your request.'
}

export function BillingDashboard({ initial, canManagePlatform }: Props) {
  const [requests, setRequests] = useState(initial.changeRequests)
  const [busy, setBusy] = useState(false)
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [syncing, setSyncing] = useState(false)
  const router = useRouter()
  const currentPlan = initial.currentPlan
  const currentSubscription = initial.currentSubscription
  const pendingRequest = requests.find(request => request.status === 'pending')

  async function refreshSubscriptionStatus() {
    setError('')
    setNotice('')
    setSyncing(true)
    setBusy(true)
    try {
      const response = await fetch('/api/platform/subscriptions/sync', { method: 'POST' })
      const result = await response.json().catch(() => ({})) as { error?: string; message?: string; ok?: boolean }
      if (!response.ok || result.ok !== true) throw new Error(result.error || 'Unable to refresh subscription status.')
      setNotice(result.message || 'Subscription status refreshed.')
      router.refresh()
    } catch (refreshError) {
      setError(requestMessage(refreshError))
    } finally {
      setSyncing(false)
      setBusy(false)
    }
  }

  async function cancelSubscription() {
    setError('')
    setNotice('')
    setBusy(true)
    setBusyPlanId('cancel')
    try {
      const response = await fetch('/api/platform/subscriptions/cancel', { method: 'POST' })
      const result = await response.json().catch(() => ({})) as { error?: string; ok?: boolean }
      if (!response.ok || result.ok !== true) throw new Error(result.error || 'Unable to schedule cancellation.')
      window.location.assign('/dashboard/billing?cancel=scheduled')
    } catch (cancelError) {
      setError(requestMessage(cancelError))
      setBusy(false)
      setBusyPlanId(null)
    }
  }

  async function submitRequest(changeType: 'plan_change' | 'cancel', targetPlan?: PlatformPlan) {
    setError('')
    setNotice('')
    setBusy(true)
    setBusyPlanId(targetPlan?.id || 'cancel')
    try {
      const response = await fetch('/api/platform/billing', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          change_type: changeType,
          target_plan_id: targetPlan?.id ?? null,
        }),
      })
      const result = await response.json().catch(() => ({})) as { error?: string; requestId?: string }
      if (!response.ok || !result.requestId) throw new Error(result.error || 'Unable to submit your request.')

      const nextRequest: PlatformChangeRequest = {
        id: result.requestId,
        current_plan_id: currentPlan.id,
        target_plan_id: targetPlan?.id ?? null,
        change_type: changeType,
        status: 'pending',
        creator_note: null,
        reviewed_at: null,
        created_at: new Date().toISOString(),
      }
      setRequests(previous => [nextRequest, ...previous])
      setNotice('Request received. Your plan and any payment status remain unchanged until it is reviewed.')
    } catch (submitError) {
      setError(requestMessage(submitError))
    } finally {
      setBusy(false)
      setBusyPlanId(null)
    }
  }

  return <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6 lg:px-8">
    <PlatformSubscriptionCheckoutScript />
    <div className="mx-auto flex max-w-6xl flex-col gap-7">
      <header>
        <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden="true" size={16} /> Dashboard</Link>
        <div className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Workspace billing</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-balance">Plan &amp; billing</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Review your CreatorHub platform plan, limits, and billing records. Creator memberships and customer purchases are separate.</p>
          </div>
          {canManagePlatform && <Link href="/dashboard/admin/subscriptions" className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-lg border border-border bg-card px-3 text-sm font-medium hover:bg-muted sm:self-auto"><ShieldCheck aria-hidden="true" size={16} />Platform administration<ExternalLink aria-hidden="true" size={14} /></Link>}
        </div>
      </header>

      {error && <p role="alert" className="rounded-lg border border-border bg-muted px-4 py-3 text-sm text-foreground">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-border bg-muted px-4 py-3 text-sm text-foreground">{notice}</p>}

      <section className="grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
        <article className="rounded-2xl border border-primary/30 bg-card p-5 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground"><CreditCard aria-hidden="true" size={17} /> Current platform plan</div>
            <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{currentSubscription?.status.replace('_', ' ') || 'Free by default'}</span>
          </div>
          <div className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight">{currentPlan.name}</h2>
              <p className="mt-2 max-w-lg text-sm leading-6 text-muted-foreground">{currentPlan.description || 'Your current CreatorHub platform subscription.'}</p>
            </div>
            <p className="text-lg font-semibold">{currentSubscription?.billing_interval === 'yearly' ? moneyLabel(currentPlan.yearly_price_minor, currentPlan.currency) : currentSubscription?.billing_interval === 'quarterly' ? moneyLabel(currentPlan.quarterly_price_minor, currentPlan.currency) : moneyLabel(currentPlan.monthly_price_minor, currentPlan.currency)}<span className="ml-1 text-sm font-normal text-muted-foreground">/ {currentSubscription?.billing_interval === 'yearly' ? 'year' : currentSubscription?.billing_interval === 'quarterly' ? 'quarter' : 'month'}</span></p>
          </div>
          <div className="mt-6 grid gap-4 border-t border-border pt-5 sm:grid-cols-3">
            <div><p className="text-xs text-muted-foreground">Started</p><p className="mt-1 text-sm font-medium">{dateLabel(currentSubscription?.started_at)}</p></div>
            <div><p className="text-xs text-muted-foreground">Renewal</p><p className="mt-1 text-sm font-medium">{currentSubscription?.billing_interval === 'free' || !currentSubscription ? 'No renewal scheduled' : dateLabel(currentSubscription.current_period_end)}</p></div>
            <div><p className="text-xs text-muted-foreground">Billing cycle</p><p className="mt-1 text-sm font-medium capitalize">{currentSubscription?.billing_interval || 'free'}</p></div>
          </div>
          <FeatureList plan={currentPlan} />
          {currentSubscription?.billing_provider === 'razorpay' && <div className="mt-5 flex flex-col gap-2 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-5 text-muted-foreground">Checks the latest Razorpay Test Mode status for this subscription. It runs only when you request it.</p>
            <button type="button" disabled={busy || syncing} onClick={() => void refreshSubscriptionStatus()} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60">
              {syncing ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : null}
              {syncing ? 'Refreshing status…' : 'Refresh subscription status'}
            </button>
          </div>}
          {currentSubscription?.cancel_at_period_end && <p className="mt-5 rounded-lg bg-muted px-4 py-3 text-sm">Cancellation is scheduled for {dateLabel(currentSubscription.current_period_end)}.</p>}
        </article>

        <article className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
          <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Current usage</h2><span className="text-xs text-muted-foreground">Plan limits</span></div>
          <div className="mt-4">
            {usageRows.map(row => <UsageLine key={row.key} label={row.label} used={initial.usage[row.key]} limit={planLimit(currentPlan, row.limit)} format={row.format} />)}
          </div>
          <p className="mt-4 text-xs leading-5 text-muted-foreground">A limit shown as unconfigured has not been set by the platform administrator.</p>
        </article>
      </section>

      {pendingRequest && <section className="rounded-xl border border-border bg-muted px-4 py-4" role="status">
        <p className="text-sm font-semibold">A request is awaiting review</p>
        <p className="mt-1 text-sm text-muted-foreground">{pendingRequest.change_type === 'cancel' ? 'Cancellation request' : `Plan change request${initial.plans.find(plan => plan.id === pendingRequest.target_plan_id) ? ` for ${initial.plans.find(plan => plan.id === pendingRequest.target_plan_id)?.name}` : ''}`} · Submitted {dateLabel(pendingRequest.created_at)}. Your current plan remains active.</p>
      </section>}

      <section>
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div><h2 className="text-xl font-semibold tracking-tight">Compare plans</h2><p className="mt-1 text-sm text-muted-foreground">Choose a monthly or yearly Test Mode subscription. Existing product, course, booking, and creator membership payments are separate.</p></div>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {initial.plans.map(plan => {
            const isCurrent = plan.id === currentPlan.id
            const price = moneyLabel(plan.monthly_price_minor, plan.currency)
            return <article key={plan.id} className={`flex flex-col rounded-2xl border bg-card p-5 ${isCurrent ? 'border-primary/60 shadow-sm' : 'border-border'}`}>
              <div className="flex items-start justify-between gap-2"><div><h3 className="font-semibold">{plan.name}</h3><p className="mt-1 min-h-10 text-sm leading-5 text-muted-foreground">{plan.description || 'Platform plan'}</p></div>{isCurrent && <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">Current</span>}</div>
              <p className="mt-5 text-xl font-semibold">{price}</p>
              <p className="mt-1 text-xs text-muted-foreground">Quarterly: {moneyLabel(plan.quarterly_price_minor, plan.currency)}</p>
              <p className="mt-1 text-xs text-muted-foreground">Yearly: {moneyLabel(plan.yearly_price_minor, plan.currency)}</p>
              <div className="mt-5 border-y border-border py-1">
                <PlanLimitLine label="Products" limit={plan.max_products} />
                <PlanLimitLine label="Courses" limit={plan.max_courses} />
                <PlanLimitLine label="Booking services" limit={plan.max_booking_services} />
                <PlanLimitLine label="Membership plans" limit={plan.max_membership_plans} />
                <PlanLimitLine label="Storage" limit={plan.max_storage_bytes} format="bytes" />
              </div>
              <FeatureList plan={plan} />
              <div className="mt-auto flex flex-col gap-2 pt-5">
                {currentPlan.slug === 'free' && !isCurrent && ((plan.monthly_price_minor ?? 0) > 0 || (plan.quarterly_price_minor ?? 0) > 0 || (plan.yearly_price_minor ?? 0) > 0) ? <>
                  {typeof plan.monthly_price_minor === 'number' && plan.monthly_price_minor > 0 && <RazorpaySubscriptionCheckoutButton planId={plan.id} planName={plan.name} interval="monthly" priceLabel={`${moneyLabel(plan.monthly_price_minor, plan.currency)} / month`} disabled={busy || Boolean(pendingRequest)} />}
                  {typeof plan.quarterly_price_minor === 'number' && plan.quarterly_price_minor > 0 && <RazorpaySubscriptionCheckoutButton planId={plan.id} planName={plan.name} interval="quarterly" priceLabel={`${moneyLabel(plan.quarterly_price_minor, plan.currency)} / quarter`} disabled={busy || Boolean(pendingRequest)} />}
                  {typeof plan.yearly_price_minor === 'number' && plan.yearly_price_minor > 0 && <RazorpaySubscriptionCheckoutButton planId={plan.id} planName={plan.name} interval="yearly" priceLabel={`${moneyLabel(plan.yearly_price_minor, plan.currency)} / year`} disabled={busy || Boolean(pendingRequest)} />}
                  <p className="text-center text-xs leading-5 text-muted-foreground">Razorpay Test Mode · Plan changes after server-verified payment</p>
                </> : <button type="button" disabled={isCurrent || busy || Boolean(pendingRequest)} onClick={() => void submitRequest('plan_change', plan)} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground">
                  {busyPlanId === plan.id ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : isCurrent ? <Check aria-hidden="true" size={16} /> : null}
                  {isCurrent ? 'Current plan' : pendingRequest ? 'Request pending' : busyPlanId === plan.id ? 'Sending request' : plan.monthly_price_minor === null ? 'Request plan details' : 'Request plan change'}
                </button>}
              </div>
            </article>
          })}
        </div>
      </section>

      <section className="grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
        <article className="rounded-2xl border border-border bg-card p-5 sm:p-7">
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Billing history</h2><p className="mt-1 text-sm text-muted-foreground">Private records for your platform subscription.</p></div><CreditCard aria-hidden="true" size={18} className="text-muted-foreground" /></div>
          {initial.billingHistory.length ? <div className="mt-5 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="pb-3 pr-3 font-medium">Date</th><th className="pb-3 pr-3 font-medium">Reference</th><th className="pb-3 pr-3 font-medium">Status</th><th className="pb-3 text-right font-medium">Amount</th></tr></thead><tbody>{initial.billingHistory.map(record => <tr key={record.id} className="border-t border-border"><td className="py-3 pr-3">{dateLabel(record.created_at)}</td><td className="py-3 pr-3">{record.invoice_url ? <a className="underline underline-offset-2" href={record.invoice_url} target="_blank" rel="noreferrer">{record.invoice_reference || 'Invoice'}<span className="sr-only"> (opens in a new tab)</span></a> : record.invoice_reference || '—'}</td><td className="py-3 pr-3 capitalize">{record.status}</td><td className="py-3 text-right">{moneyLabel(record.amount_minor, record.currency)}</td></tr>)}</tbody></table></div> : <p className="mt-5 rounded-lg bg-muted p-4 text-sm leading-6 text-muted-foreground">Verified platform subscription charges will appear here. Customer purchases and creator memberships remain separate.</p>}
        </article>

        <article className="rounded-2xl border border-border bg-card p-5 sm:p-7">
          <h2 className="text-lg font-semibold">Cancellation information</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Razorpay cancellations are scheduled for the end of the current paid period. Your current plan remains available until then; the Free plan is preserved unless a verified payment activates a paid plan.</p>
          {currentPlan.slug !== 'free' && currentSubscription?.billing_provider === 'razorpay' && currentSubscription.cancel_at_period_end && <p role="status" className="mt-5 rounded-lg bg-muted px-4 py-3 text-sm">Cancellation is scheduled for {dateLabel(currentSubscription.current_period_end)}.</p>}
          {currentPlan.slug !== 'free' && currentSubscription?.billing_provider === 'razorpay' && !currentSubscription.cancel_at_period_end && <button type="button" disabled={busy} onClick={() => void cancelSubscription()} className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60">{busyPlanId === 'cancel' ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : null}{busyPlanId === 'cancel' ? 'Scheduling cancellation…' : 'Cancel at period end'}</button>}
          {currentPlan.slug !== 'free' && currentSubscription?.billing_provider !== 'razorpay' && <button type="button" disabled={busy || Boolean(pendingRequest)} onClick={() => void submitRequest('cancel')} className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60">{busyPlanId === 'cancel' ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : null}{pendingRequest ? 'Request pending' : 'Request cancellation'}</button>}
          {currentPlan.slug === 'free' && <p className="mt-5 rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">The Free plan has no paid renewal to cancel.</p>}
          {requests.filter(request => request.status !== 'pending').slice(0, 3).map(request => <p key={request.id} className="mt-3 text-xs text-muted-foreground">Previous {request.change_type === 'cancel' ? 'cancellation' : 'plan'} request: {request.status} · {dateLabel(request.created_at)}</p>)}
        </article>
      </section>
    </div>
  </main>
}
