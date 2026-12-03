'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowUpRight, CalendarClock, Crown } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { effectiveMembershipStatus, formatMembershipDate, formatMembershipPrice, type CustomerMembership, type MembershipStatus } from '@/lib/membership-types'

type Props = {
  memberships: CustomerMembership[]
  loadError?: boolean
}

const statusVariant: Record<MembershipStatus, 'default' | 'secondary' | 'outline'> = {
  active: 'default',
  pending: 'secondary',
  expired: 'outline',
  cancelled: 'outline',
}

export function CustomerMemberships({ memberships, loadError = false }: Props) {
  const router = useRouter()
  const [cancelingId, setCancelingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function cancelMembership(id: string) {
    setCancelingId(id)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/memberships/enrollments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'cancelled' }),
      })
      const result = await response.json().catch(() => ({}))
      if (response.status === 401) {
        router.push('/login?next=%2Fmemberships')
        return
      }
      if (!response.ok) {
        setError(typeof result.error === 'string' ? result.error : 'Unable to cancel this membership.')
        return
      }
      setNotice('Membership cancelled. Your access has ended.')
      router.refresh()
    } catch {
      setError('Unable to reach the server. Check your connection and try again.')
    } finally {
      setCancelingId(null)
    }
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-4xl flex-col gap-6 font-sans">
        <header>
          <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden="true" />Back to dashboard</Link>
          <p className="mt-6 text-sm font-medium text-primary">Member workspace</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-balance">Your memberships</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Manage creator memberships and check your current access.</p>
        </header>

        {loadError && <Alert variant="destructive"><AlertTitle>Memberships could not be loaded</AlertTitle><AlertDescription>Refresh this page to try again.</AlertDescription></Alert>}
        {error && <Alert variant="destructive"><AlertTitle>Could not update membership</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
        {notice && <p role="status" aria-live="polite" className="text-sm font-medium text-primary">{notice}</p>}
        <Alert>
          <AlertTitle>Membership checkout is not enabled</AlertTitle>
          <AlertDescription>Free memberships activate immediately. Paid membership requests remain pending; no payment is taken and paid access is not granted.</AlertDescription>
        </Alert>

        {memberships.length ? (
          <section aria-label="Your creator memberships" className="flex flex-col gap-4">
            {memberships.map((membership) => {
              const status = effectiveMembershipStatus(membership.status, membership.expires_at)
              const plan = membership.plan
              return (
                <Card key={membership.id}>
                  <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div className="flex items-start gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Crown aria-hidden="true" /></div>
                      <div>
                        <CardTitle>{plan.name}</CardTitle>
                        <CardDescription className="mt-1">{membership.creator_name} · {formatMembershipPrice(Number(plan.price_minor), plan.currency, plan.billing_interval)}</CardDescription>
                      </div>
                    </div>
                    <Badge variant={statusVariant[status]} className="w-fit">{status}</Badge>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    {plan.description && <p className="text-sm leading-relaxed text-muted-foreground">{plan.description}</p>}
                    {plan.benefits.length > 0 && <ul className="flex flex-col gap-2 text-sm text-muted-foreground">{plan.benefits.map((benefit, index) => <li key={`${membership.id}-${index}`} className="flex items-start gap-2"><span aria-hidden="true" className="text-primary">•</span>{benefit}</li>)}</ul>}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                      <p className="inline-flex items-center gap-2 text-sm text-muted-foreground"><CalendarClock aria-hidden="true" />{status === 'pending' ? 'Waiting for verified checkout' : `Expires ${formatMembershipDate(membership.expires_at)}`}</p>
                      <div className="flex flex-wrap gap-2">
                        {membership.creator_username && <Link href={`/c/${membership.creator_username}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>View creator <ArrowUpRight aria-hidden="true" data-icon="inline-end" /></Link>}
                        {(status === 'active' || status === 'pending') && <Button type="button" variant="outline" size="sm" disabled={cancelingId === membership.id} onClick={() => cancelMembership(membership.id)}>{cancelingId === membership.id ? 'Cancelling…' : 'Cancel membership'}</Button>}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </section>
        ) : !loadError ? (
          <Empty className="min-h-64 border">
            <EmptyHeader>
              <EmptyTitle>No memberships yet</EmptyTitle>
              <EmptyDescription>Join a creator&apos;s free plan to see your membership and access status here.</EmptyDescription>
            </EmptyHeader>
            <Link href="/" className={buttonVariants({ variant: 'outline' })}>Explore CreatorHub</Link>
          </Empty>
        ) : null}
      </div>
    </main>
  )
}
