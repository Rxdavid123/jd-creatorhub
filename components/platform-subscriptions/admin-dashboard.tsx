'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { ArrowLeft, Check, ExternalLink, Loader2, Plus, Save, ShieldCheck } from 'lucide-react'
import { Field as UiField, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { PlatformAdminOverview, PlatformChangeRequest, PlatformPlan, PlatformSubscription } from '@/lib/platform-subscription-server'
import type { PlatformPlanInput } from '@/lib/platform-subscription-rules'

type Props = { initial: PlatformAdminOverview }
type FeatureKey = 'storefront_custom_domain' | 'storefront_analytics' | 'storefront_remove_branding' | 'memberships_enabled' | 'membership_analytics'

function emptyPlan(displayOrder: number): PlatformPlanInput {
  return {
    slug: '', name: '', description: '', monthly_price_minor: null, quarterly_price_minor: null, yearly_price_minor: null, trial_days: 0, currency: 'INR',
    max_products: null, max_courses: null, max_booking_services: null, max_membership_plans: null, max_storage_bytes: null,
    storefront_custom_domain: null, storefront_analytics: null, storefront_remove_branding: null,
    memberships_enabled: null, membership_analytics: null, is_active: true, is_published: true, display_order: displayOrder,
  }
}

function planInput(plan: PlatformPlan): PlatformPlanInput {
  const { id: _id, created_at: _createdAt, updated_at: _updatedAt, ...input } = plan
  return input
}

function moneyLabel(minor: number, currency: string) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 2 }).format(minor / 100)
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`
  }
}

function dateLabel(value: string | null | undefined) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value))
}

function FeatureSelect({ label, value, onChange }: { label: string; value: boolean | null; onChange: (value: boolean | null) => void }) {
  const id = `feature-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`
  return <UiField>
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    <select id={id} value={value === null ? 'unset' : value ? 'yes' : 'no'} onChange={event => onChange(event.target.value === 'unset' ? null : event.target.value === 'yes')} className="h-10 rounded-lg border border-border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring">
      <option value="unset">Not configured</option><option value="yes">Included</option><option value="no">Not included</option>
    </select>
  </UiField>
}

function PlanField({ label, value, onChange, type = 'text', min, step, disabled, hint, required }: { label: string; value: string | number; onChange: (value: string) => void; type?: 'text' | 'number'; min?: number; step?: number; disabled?: boolean; hint?: string; required?: boolean }) {
  const id = `plan-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`
  return <UiField>
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    <Input id={id} value={value} type={type} min={min} step={step} disabled={disabled} required={required} onChange={event => onChange(event.target.value)} className="h-10 rounded-lg border-border bg-background px-3 text-sm disabled:opacity-60" />
    {hint && <FieldDescription className="text-xs leading-5">{hint}</FieldDescription>}
  </UiField>
}

function countLabel(value: number) {
  return new Intl.NumberFormat('en').format(value)
}

export function AdminSubscriptionsDashboard({ initial }: Props) {
  const [plans, setPlans] = useState(initial.plans)
  const subscriptions = initial.subscriptions
  const billingRecords = initial.billingRecords
  const [requests, setRequests] = useState(initial.changeRequests)
  const [selectedId, setSelectedId] = useState<string | null>(initial.plans[0]?.id ?? null)
  const [draft, setDraft] = useState<PlatformPlanInput>(() => initial.plans[0] ? planInput(initial.plans[0]) : emptyPlan(0))
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reviewingId, setReviewingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const selectedPlan = plans.find(plan => plan.id === selectedId)

  function selectPlan(plan: PlatformPlan) {
    setCreating(false)
    setSelectedId(plan.id)
    setDraft(planInput(plan))
    setError('')
    setNotice('')
  }

  function startNewPlan() {
    setCreating(true)
    setSelectedId(null)
    setDraft(emptyPlan(plans.length))
    setError('')
    setNotice('')
  }

  function updateField<K extends keyof PlatformPlanInput>(key: K, value: PlatformPlanInput[K]) {
    setDraft(current => ({ ...current, [key]: value }))
  }

  function updateNullableInteger(key: keyof Pick<PlatformPlanInput, 'monthly_price_minor' | 'quarterly_price_minor' | 'yearly_price_minor' | 'max_products' | 'max_courses' | 'max_booking_services' | 'max_membership_plans' | 'max_storage_bytes' | 'display_order'>, value: string) {
    if (value === '' && key !== 'display_order') {
      setDraft(current => ({ ...current, [key]: null }))
      return
    }
    if (value === '' && key === 'display_order') {
      setDraft(current => ({ ...current, display_order: 0 }))
      return
    }
    const parsed = Number(value)
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      setError('Prices, limits, and display order must be non-negative whole numbers.')
      return
    }
    setDraft(current => ({ ...current, [key]: parsed }))
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    setSaving(true)
    try {
      const response = await fetch('/api/platform/admin/plans', {
        method: creating ? 'POST' : 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(creating ? draft : { ...draft, id: selectedId }),
      })
      const result = await response.json().catch(() => ({})) as { error?: string; plan?: PlatformPlan }
      if (!response.ok || !result.plan) {
        setError(result.error || 'Unable to save this plan.')
        return
      }
      const savedPlan = result.plan
      setPlans(current => {
        const next = creating ? [...current, savedPlan] : current.map(plan => plan.id === savedPlan.id ? savedPlan : plan)
        return next.sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name))
      })
      setSelectedId(savedPlan.id)
      setDraft(planInput(savedPlan))
      setCreating(false)
      setNotice('Plan settings saved. Existing subscriptions were not changed.')
    } catch {
      setError('Unable to reach the platform administration service.')
    } finally {
      setSaving(false)
    }
  }

  async function reviewRequest(request: PlatformChangeRequest, status: 'reviewed' | 'declined') {
    setError('')
    setNotice('')
    setReviewingId(request.id)
    try {
      const response = await fetch(`/api/platform/admin/requests/${request.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      const result = await response.json().catch(() => ({})) as { error?: string; request?: { id: string; status: PlatformChangeRequest['status']; reviewed_at: string | null } }
      if (!response.ok || !result.request) {
        setError(result.error || 'Unable to update this request.')
        return
      }
      setRequests(current => current.map(item => item.id === request.id ? { ...item, status: result.request!.status, reviewed_at: result.request!.reviewed_at } : item))
      setNotice(status === 'reviewed' ? 'Request marked reviewed. The subscription was not changed.' : 'Request declined. The subscription was not changed.')
    } catch {
      setError('Unable to reach the platform administration service.')
    } finally {
      setReviewingId(null)
    }
  }

  const pendingRequests = requests.filter(request => request.status === 'pending')

  return <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6 lg:px-8">
    <div className="mx-auto flex max-w-7xl flex-col gap-7">
      <header>
        <Link href="/dashboard/billing" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden="true" size={16} /> Back to billing</Link>
        <div className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div><p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary"><ShieldCheck aria-hidden="true" size={15} /> Super admin</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-balance">Platform subscriptions</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Configure plan pricing and limits, inspect creator subscription states, and review plan-change requests. No checkout or paid-plan assignment is available here.</p></div>
          <div className="rounded-lg border border-border bg-card px-4 py-3 text-sm"><span className="font-semibold">{plans.length}</span><span className="ml-2 text-muted-foreground">plans configured</span></div>
        </div>
      </header>

      {error && <p role="alert" className="rounded-lg border border-border bg-muted px-4 py-3 text-sm">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-border bg-muted px-4 py-3 text-sm">{notice}</p>}

      <nav aria-label="Platform subscription sections" className="flex flex-wrap gap-2 border-b border-border pb-4 text-sm">
        <a className="rounded-lg px-3 py-2 hover:bg-muted" href="#plans">Plans</a><a className="rounded-lg px-3 py-2 hover:bg-muted" href="#subscriptions">Creator subscriptions</a><a className="rounded-lg px-3 py-2 hover:bg-muted" href="#requests">Change requests</a><a className="rounded-lg px-3 py-2 hover:bg-muted" href="#billing-records">Billing records</a>
      </nav>

      <section id="plans" className="scroll-mt-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 className="text-xl font-semibold">Plan management</h2><p className="mt-1 text-sm text-muted-foreground">Prices are stored in minor currency units. Empty prices and limits remain unconfigured.</p></div><button type="button" onClick={startNewPlan} className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"><Plus aria-hidden="true" size={16} /> New plan</button></div>
        <div className="mt-4 grid items-start gap-5 xl:grid-cols-[17rem_1fr]">
          <aside className="rounded-2xl border border-border bg-card p-3" aria-label="Plan list">
            <div className="flex flex-col gap-1">{plans.map(plan => <button key={plan.id} type="button" onClick={() => selectPlan(plan)} aria-pressed={selectedId === plan.id && !creating} className={`flex items-center justify-between gap-3 rounded-lg px-3 py-3 text-left text-sm ${selectedId === plan.id && !creating ? 'bg-primary/10 text-primary' : 'hover:bg-muted'}`}><span className="font-medium">{plan.name}</span><span className="text-xs">{plan.is_active ? 'Active' : 'Inactive'}</span></button>)}</div>
          </aside>

          <form onSubmit={savePlan} className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4"><div><h3 className="text-lg font-semibold">{creating ? 'Create plan' : selectedPlan ? `Edit ${selectedPlan.name}` : 'Select a plan'}</h3><p className="mt-1 text-sm text-muted-foreground">Null numeric limits are not enforced; null feature flags are treated as unconfigured.</p></div>{!creating && selectedPlan && <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">{selectedPlan.is_active ? 'Active' : 'Inactive'}</span>}</div>
            {(creating || selectedPlan) && <>
              <FieldGroup className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <PlanField label="Plan name" value={draft.name} onChange={value => updateField('name', value)} required />
                <PlanField label="Slug" value={draft.slug} onChange={value => updateField('slug', value)} required disabled={selectedPlan?.slug === 'free'} hint="Lowercase letters, numbers, and hyphens." />
                <PlanField label="Currency" value={draft.currency} onChange={value => updateField('currency', value.toUpperCase())} required />
                <PlanField label="Monthly price (minor units)" value={draft.monthly_price_minor ?? ''} onChange={value => updateNullableInteger('monthly_price_minor', value)} type="number" min={0} step={1} disabled={selectedPlan?.slug === 'free'} hint="Leave blank until pricing is approved." />
                <PlanField label="Quarterly price (minor units)" value={draft.quarterly_price_minor ?? ''} onChange={value => updateNullableInteger('quarterly_price_minor', value)} type="number" min={0} step={1} disabled={selectedPlan?.slug === 'free'} hint="Leave blank until pricing is approved." />
                <PlanField label="Yearly price (minor units)" value={draft.yearly_price_minor ?? ''} onChange={value => updateNullableInteger('yearly_price_minor', value)} type="number" min={0} step={1} disabled={selectedPlan?.slug === 'free'} hint="Leave blank until pricing is approved." />
                <PlanField label="Free trial (days)" value={draft.trial_days} onChange={value => updateField('trial_days', Number(value))} type="number" min={0} step={1} hint="Set to 0 to disable trials." />
                <PlanField label="Display order" value={draft.display_order} onChange={value => updateNullableInteger('display_order', value)} type="number" min={0} step={1} />
                <PlanField label="Maximum products" value={draft.max_products ?? ''} onChange={value => updateNullableInteger('max_products', value)} type="number" min={0} step={1} />
                <PlanField label="Maximum courses" value={draft.max_courses ?? ''} onChange={value => updateNullableInteger('max_courses', value)} type="number" min={0} step={1} />
                <PlanField label="Maximum booking services" value={draft.max_booking_services ?? ''} onChange={value => updateNullableInteger('max_booking_services', value)} type="number" min={0} step={1} />
                <PlanField label="Maximum membership plans" value={draft.max_membership_plans ?? ''} onChange={value => updateNullableInteger('max_membership_plans', value)} type="number" min={0} step={1} />
                <PlanField label="Storage limit (bytes)" value={draft.max_storage_bytes ?? ''} onChange={value => updateNullableInteger('max_storage_bytes', value)} type="number" min={0} step={1} />
                <FeatureSelect label="Custom storefront domain" value={draft.storefront_custom_domain} onChange={value => updateField('storefront_custom_domain', value)} />
                <FeatureSelect label="Storefront analytics" value={draft.storefront_analytics} onChange={value => updateField('storefront_analytics', value)} />
                <FeatureSelect label="Remove CreatorHub branding" value={draft.storefront_remove_branding} onChange={value => updateField('storefront_remove_branding', value)} />
                <FeatureSelect label="Creator memberships" value={draft.memberships_enabled} onChange={value => updateField('memberships_enabled', value)} />
                <FeatureSelect label="Membership analytics" value={draft.membership_analytics} onChange={value => updateField('membership_analytics', value)} />
                <UiField orientation="horizontal" className="items-center gap-3 rounded-lg border border-border px-3 py-2">
                  <input id="plan-active" type="checkbox" checked={draft.is_active} disabled={selectedPlan?.slug === 'free'} onChange={event => updateField('is_active', event.target.checked)} className="size-4 accent-primary" />
                  <FieldLabel htmlFor="plan-active">Active for existing subscriptions</FieldLabel>
                </UiField>
                <UiField orientation="horizontal" className="items-center gap-3 rounded-lg border border-border px-3 py-2">
                  <input id="plan-published" type="checkbox" checked={draft.is_published} disabled={selectedPlan?.slug === 'free'} onChange={event => updateField('is_published', event.target.checked)} className="size-4 accent-primary" />
                  <FieldLabel htmlFor="plan-published">Published for new signups</FieldLabel>
                </UiField>
              </FieldGroup>
              <UiField className="mt-4">
                <FieldLabel htmlFor="plan-description">Description</FieldLabel>
                <Textarea id="plan-description" value={draft.description} onChange={event => updateField('description', event.target.value)} maxLength={2000} className="min-h-24 bg-background p-3 text-sm" />
              </UiField>
              <div className="mt-5 flex flex-wrap items-center gap-3"><button type="submit" disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">{saving ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : <Save aria-hidden="true" size={16} />}{saving ? 'Saving…' : creating ? 'Create plan' : 'Save plan'}</button>{!creating && selectedPlan?.slug === 'free' && <p className="text-xs text-muted-foreground">The base Free plan cannot be priced or deactivated.</p>}</div>
            </>}
          </form>
        </div>
      </section>

      <section id="subscriptions" className="scroll-mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end"><div><h2 className="text-xl font-semibold">Creator subscriptions</h2><p className="mt-1 text-sm text-muted-foreground">Read-only subscription assignments and lifecycle state.</p></div><span className="text-sm text-muted-foreground">{countLabel(subscriptions.length)} shown</span></div>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="pb-3 pr-4 font-medium">Creator ID</th><th className="pb-3 pr-4 font-medium">Plan</th><th className="pb-3 pr-4 font-medium">Status</th><th className="pb-3 pr-4 font-medium">Cycle</th><th className="pb-3 pr-4 font-medium">Started</th><th className="pb-3 font-medium">Renewal</th></tr></thead><tbody>{subscriptions.map((subscription: PlatformSubscription) => <tr key={subscription.id} className="border-t border-border"><td className="py-3 pr-4 font-mono text-xs">{subscription.creator_id}</td><td className="py-3 pr-4">{subscription.plan?.name || 'Plan unavailable'}</td><td className="py-3 pr-4 capitalize">{subscription.status.replace('_', ' ')}</td><td className="py-3 pr-4 capitalize">{subscription.billing_interval}</td><td className="py-3 pr-4">{dateLabel(subscription.started_at)}</td><td className="py-3">{dateLabel(subscription.current_period_end)}</td></tr>)}</tbody></table>{!subscriptions.length && <p className="py-8 text-center text-sm text-muted-foreground">No platform subscriptions yet.</p>}</div>
      </section>

      <section id="requests" className="scroll-mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex items-end justify-between gap-3"><div><h2 className="text-xl font-semibold">Plan-change and cancellation requests</h2><p className="mt-1 text-sm text-muted-foreground">Reviewing records does not alter subscription status.</p></div><span className="text-sm text-muted-foreground">{countLabel(pendingRequests.length)} pending</span></div>
        <div className="mt-4 flex flex-col gap-3">{requests.map(request => {
          const currentPlan = plans.find(plan => plan.id === request.current_plan_id)
          const targetPlan = plans.find(plan => plan.id === request.target_plan_id)
          return <article key={request.id} className="flex flex-col justify-between gap-4 rounded-xl border border-border p-4 lg:flex-row lg:items-center">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-medium">{request.change_type === 'cancel' ? 'Cancellation request' : `${currentPlan?.name || 'Current plan'} → ${targetPlan?.name || 'Requested plan'}`}</p><span className="rounded-full bg-muted px-2.5 py-1 text-xs capitalize">{request.status}</span></div><p className="mt-1 break-all font-mono text-xs text-muted-foreground">Creator {request.creator_id} · {dateLabel(request.created_at)}</p>{request.creator_note && <p className="mt-2 text-sm text-muted-foreground">{request.creator_note}</p>}</div>
            {request.status === 'pending' && <div className="flex shrink-0 gap-2"><button type="button" disabled={reviewingId === request.id} onClick={() => void reviewRequest(request, 'reviewed')} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-60">{reviewingId === request.id ? <Loader2 aria-hidden="true" size={15} className="animate-spin" /> : <Check aria-hidden="true" size={15} />}Mark reviewed</button><button type="button" disabled={reviewingId === request.id} onClick={() => void reviewRequest(request, 'declined')} className="h-9 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-60">Decline</button></div>}
          </article>
        })}{!requests.length && <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">No plan-change or cancellation requests yet.</p>}</div>
      </section>

      <section id="billing-records" className="scroll-mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex items-end justify-between gap-3"><div><h2 className="text-xl font-semibold">Billing records</h2><p className="mt-1 text-sm text-muted-foreground">Immutable records for platform subscription billing.</p></div><span className="text-sm text-muted-foreground">{countLabel(billingRecords.length)} shown</span></div>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="pb-3 pr-4 font-medium">Creator ID</th><th className="pb-3 pr-4 font-medium">Date</th><th className="pb-3 pr-4 font-medium">Reference</th><th className="pb-3 pr-4 font-medium">Status</th><th className="pb-3 pr-4 text-right font-medium">Amount</th><th className="pb-3 font-medium">Invoice</th></tr></thead><tbody>{billingRecords.map(record => <tr key={record.id} className="border-t border-border"><td className="py-3 pr-4 font-mono text-xs">{record.creator_id}</td><td className="py-3 pr-4">{dateLabel(record.created_at)}</td><td className="py-3 pr-4">{record.invoice_reference || record.payment_reference || '—'}</td><td className="py-3 pr-4 capitalize">{record.status}</td><td className="py-3 pr-4 text-right">{moneyLabel(record.amount_minor, record.currency)}</td><td className="py-3">{record.invoice_url ? <a href={record.invoice_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">Open <ExternalLink aria-hidden="true" size={13} /><span className="sr-only"> invoice (opens in a new tab)</span></a> : '—'}</td></tr>)}</tbody></table>{!billingRecords.length && <p className="py-8 text-center text-sm text-muted-foreground">No platform billing records yet.</p>}</div>
      </section>
    </div>
  </main>
}
