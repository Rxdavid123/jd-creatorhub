'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowUpRight, Plus, UsersRound } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  effectiveMembershipStatus,
  formatMembershipDate,
  formatMembershipPrice,
  toMinorUnits,
  type CreatorMembershipMember,
  type CreatorMembershipPlan,
  type MembershipPlanStatus,
  type MembershipStore,
  type MembershipStatus,
} from '@/lib/membership-types'

type PlanForm = {
  name: string
  description: string
  benefits: string
  price: string
  billingInterval: 'monthly' | 'yearly'
  status: MembershipPlanStatus
}

type Props = {
  store: MembershipStore | null
  plans: CreatorMembershipPlan[]
  members: CreatorMembershipMember[]
  loadError?: boolean
}

const emptyForm: PlanForm = {
  name: '',
  description: '',
  benefits: '',
  price: '0',
  billingInterval: 'monthly',
  status: 'draft',
}

const statusVariant: Record<MembershipStatus, 'default' | 'secondary' | 'outline'> = {
  active: 'default',
  pending: 'secondary',
  expired: 'outline',
  cancelled: 'outline',
}

function StatCard({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </CardContent>
    </Card>
  )
}

export function MembershipDashboard({ store, plans, members, loadError = false }: Props) {
  const router = useRouter()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<PlanForm>(emptyForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const effectiveMembers = useMemo(
    () => members.map((member) => ({ ...member, effectiveStatus: effectiveMembershipStatus(member.status, member.expires_at) })),
    [members],
  )
  const activeCount = effectiveMembers.filter((member) => member.effectiveStatus === 'active').length
  const pendingCount = effectiveMembers.filter((member) => member.effectiveStatus === 'pending').length
  const publishedCount = plans.filter((plan) => plan.status === 'published').length

  function beginEdit(plan: CreatorMembershipPlan) {
    setEditingId(plan.id)
    setForm({
      name: plan.name,
      description: plan.description,
      benefits: plan.benefits.join('\n'),
      price: (plan.price_minor / 100).toFixed(2),
      billingInterval: plan.billing_interval,
      status: plan.status,
    })
    setError('')
    setNotice('')
  }

  function resetForm() {
    setEditingId(null)
    setForm(emptyForm)
    setError('')
  }

  async function savePlan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')

    const priceMinor = toMinorUnits(form.price)
    const benefits = form.benefits.split('\n').map((benefit) => benefit.trim()).filter(Boolean)
    if (!form.name.trim() || form.name.trim().length > 80) {
      setError('Plan names must be between 1 and 80 characters.')
      return
    }
    if (priceMinor === null) {
      setError('Enter a price with up to two decimal places, or 0 for a free plan.')
      return
    }
    if (form.description.length > 2000 || benefits.length > 10 || benefits.some((benefit) => benefit.length > 120)) {
      setError('Descriptions can be up to 2,000 characters. Add at most 10 benefits, each up to 120 characters.')
      return
    }

    setSaving(true)
    try {
      const response = await fetch('/api/memberships/plans', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          name: form.name.trim(),
          description: form.description.trim(),
          benefits,
          priceMinor,
          billingInterval: form.billingInterval,
          status: form.status,
        }),
      })
      const result = await response.json().catch(() => ({}))
      if (response.status === 401) {
        router.push('/login?next=%2Fdashboard%2Fmemberships')
        return
      }
      if (!response.ok) {
        setError(typeof result.error === 'string' ? result.error : 'Unable to save this plan. Please try again.')
        return
      }
      resetForm()
      setNotice(editingId ? 'Plan updated.' : 'Plan created.')
      router.refresh()
    } catch {
      setError('Unable to reach the server. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  if (!store) {
    return (
      <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-4xl flex-col gap-6 font-sans">
          <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden="true" />Back to dashboard</Link>
          <Card>
            <CardHeader>
              <CardTitle>Create a store to start memberships</CardTitle>
              <CardDescription>Membership plans are attached to your creator storefront.</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/dashboard/store" className={buttonVariants()}>Set up your store <ArrowUpRight aria-hidden="true" data-icon="inline-end" /></Link>
            </CardContent>
          </Card>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 font-sans">
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden="true" />Back to dashboard</Link>
            <p className="mt-6 text-sm font-medium text-primary">Creator memberships</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-balance">Plans and members</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Create monthly or yearly plans for {store.store_name}.</p>
          </div>
          <Link href={`/c/${store.username}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'outline' })}>View storefront <ArrowUpRight aria-hidden="true" data-icon="inline-end" /></Link>
        </header>

        {loadError && <Alert variant="destructive"><AlertTitle>Membership data could not be loaded</AlertTitle><AlertDescription>Refresh the page to try again. Existing plans and memberships have not been changed.</AlertDescription></Alert>}
        {!store.is_published && <Alert><AlertTitle>Your storefront is unpublished</AlertTitle><AlertDescription>Plans can be published now, but customers will only see them after you publish your store.</AlertDescription></Alert>}
        <Alert>
          <AlertTitle>Checkout is not enabled for memberships</AlertTitle>
          <AlertDescription>Paid plan requests stay pending. No payment is taken and access is not granted until a verified payment flow is added.</AlertDescription>
        </Alert>

        {notice && <p role="status" aria-live="polite" className="text-sm font-medium text-primary">{notice}</p>}
        {error && <Alert variant="destructive"><AlertTitle>Could not save plan</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}

        <section aria-label="Membership summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="All memberships" value={members.length} detail="Requests and enrollments" />
          <StatCard label="Active" value={activeCount} detail="Currently eligible for access" />
          <StatCard label="Pending" value={pendingCount} detail="Paid requests without checkout" />
          <StatCard label="Published plans" value={publishedCount} detail={`${plans.length} total plans`} />
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <Card>
            <CardHeader>
              <CardTitle>{editingId ? 'Edit membership plan' : 'Create a membership plan'}</CardTitle>
              <CardDescription>Prices are entered in Indian rupees. Benefits are shown on your storefront.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={savePlan} className="flex flex-col gap-5">
                <FieldSet>
                  <FieldLegend className="sr-only">Membership plan details</FieldLegend>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="membership-name">Plan name</FieldLabel>
                      <Input id="membership-name" autoComplete="off" maxLength={80} required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Studio membership" />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="membership-description">Description</FieldLabel>
                      <Textarea id="membership-description" maxLength={2000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="What members can expect" />
                      <FieldDescription>Up to 2,000 characters.</FieldDescription>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="membership-benefits">Benefits</FieldLabel>
                      <Textarea id="membership-benefits" rows={4} value={form.benefits} onChange={(event) => setForm({ ...form, benefits: event.target.value })} placeholder={'Monthly live Q&A\nMembers-only resources'} />
                      <FieldDescription>One benefit per line, up to 10 benefits.</FieldDescription>
                    </Field>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="membership-price">Price (INR)</FieldLabel>
                        <Input id="membership-price" inputMode="decimal" type="number" min="0" max="99999999.99" step="0.01" required value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="membership-interval">Billing interval</FieldLabel>
                        <select id="membership-interval" className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" value={form.billingInterval} onChange={(event) => setForm({ ...form, billingInterval: event.target.value as PlanForm['billingInterval'] })}>
                          <option value="monthly">Monthly</option>
                          <option value="yearly">Yearly</option>
                        </select>
                      </Field>
                    </div>
                    <Field>
                      <FieldLabel htmlFor="membership-status">Publication status</FieldLabel>
                      <select id="membership-status" className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as MembershipPlanStatus })}>
                        <option value="draft">Draft</option>
                        <option value="published">Published</option>
                        <option value="unpublished">Unpublished</option>
                      </select>
                    </Field>
                  </FieldGroup>
                </FieldSet>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Create plan'} <Plus aria-hidden="true" data-icon="inline-start" /></Button>
                  {editingId && <Button type="button" variant="outline" onClick={resetForm}>Cancel edit</Button>}
                </div>
              </form>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Your plans</CardTitle>
                <CardDescription>Draft and unpublished plans are only visible to you.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {plans.length ? plans.map((plan) => (
                  <article key={plan.id} className="flex flex-col gap-4 rounded-xl border border-border p-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{plan.name}</h3><Badge variant={plan.status === 'published' ? 'default' : 'outline'}>{plan.status}</Badge></div>
                      <p className="mt-1 text-sm font-medium">{formatMembershipPrice(plan.price_minor, plan.currency, plan.billing_interval)}</p>
                      {plan.description && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{plan.description}</p>}
                      {!!plan.benefits.length && <ul className="mt-3 flex flex-col gap-1 text-sm text-muted-foreground">{plan.benefits.map((benefit, index) => <li key={`${plan.id}-${index}`}>• {benefit}</li>)}</ul>}
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => beginEdit(plan)}>Edit</Button>
                  </article>
                )) : (
                  <Empty className="min-h-40 border">
                    <EmptyHeader>
                      <EmptyTitle>No plans yet</EmptyTitle>
                      <EmptyDescription>Create your first monthly or yearly membership plan.</EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Members and requests</CardTitle>
                <CardDescription>Only your account can see membership records for this storefront.</CardDescription>
              </CardHeader>
              <CardContent>
                {members.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[34rem] text-left text-sm">
                      <caption className="sr-only">Membership requests and enrollments</caption>
                      <thead><tr className="border-b border-border text-xs text-muted-foreground"><th scope="col" className="pb-3 pr-4 font-medium">Member</th><th scope="col" className="pb-3 pr-4 font-medium">Plan</th><th scope="col" className="pb-3 pr-4 font-medium">Status</th><th scope="col" className="pb-3 font-medium">Expires</th></tr></thead>
                      <tbody>{effectiveMembers.map((member) => (
                        <tr key={member.id} className="border-b border-border last:border-0">
                          <td className="py-3 pr-4 font-mono text-xs">Member {member.member_user_id.slice(0, 8)}</td>
                          <td className="py-3 pr-4">{member.plan_name}</td>
                          <td className="py-3 pr-4"><Badge variant={statusVariant[member.effectiveStatus]}>{member.effectiveStatus}</Badge></td>
                          <td className="py-3 text-muted-foreground">{formatMembershipDate(member.expires_at)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : (
                  <Empty className="min-h-36 border">
                    <EmptyHeader>
                        <EmptyMedia variant="icon"><UsersRound aria-hidden="true" /></EmptyMedia>
                      <EmptyTitle>No members yet</EmptyTitle>
                      <EmptyDescription>Membership requests will appear here when someone joins a published plan.</EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </main>
  )
}
