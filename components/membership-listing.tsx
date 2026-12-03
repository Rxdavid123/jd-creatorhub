'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { formatMembershipPrice, type CreatorMembershipPlan } from '@/lib/membership-types'

export type PublicPlan = Pick<CreatorMembershipPlan, 'id' | 'name' | 'description' | 'benefits' | 'price_minor' | 'currency' | 'billing_interval'>

type Props = {
  username: string
  plans: PublicPlan[]
  loadError?: boolean
}

export function MembershipListing({ username, plans, loadError = false }: Props) {
  const router = useRouter()
  const [joiningPlan, setJoiningPlan] = useState<string | null>(null)
  const [message, setMessage] = useState<{ planId: string; text: string; pending: boolean } | null>(null)
  const [signInRequired, setSignInRequired] = useState(false)
  const [error, setError] = useState('')

  if (!plans.length && !loadError) return null

  async function join(plan: PublicPlan) {
    setJoiningPlan(plan.id)
    setError('')
    setSignInRequired(false)
    setMessage(null)
    try {
      const response = await fetch('/api/memberships/enrollments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: plan.id }),
      })
      const result = await response.json().catch(() => ({}))
      if (response.status === 401) {
        setSignInRequired(true)
        return
      }
      if (!response.ok) {
        setError(typeof result.error === 'string' ? result.error : 'Unable to join this plan. Please try again.')
        return
      }
      const pending = result.membership?.status === 'pending'
      setMessage({
        planId: plan.id,
        pending,
        text: pending
          ? 'Request saved as pending. Checkout is not enabled, no payment was taken, and member access is not active.'
          : 'You are now an active member. Membership access is ready.',
      })
      router.refresh()
    } catch {
      setError('Unable to reach the server. Check your connection and try again.')
    } finally {
      setJoiningPlan(null)
    }
  }

  return (
    <section aria-labelledby="creator-memberships-title" className="mt-12">
      <div className="mb-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Creator memberships</p>
        <h2 id="creator-memberships-title" className="mt-2 text-2xl font-semibold tracking-tight">Join {username.replaceAll('-', ' ')}&apos;s community</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Choose a monthly or yearly plan to support the creator and access member benefits.</p>
      </div>
      {loadError && <Alert variant="destructive" className="mb-4"><AlertTitle>Membership plans unavailable</AlertTitle><AlertDescription>Plans could not be loaded right now. Please try again later.</AlertDescription></Alert>}
      {error && <Alert variant="destructive" className="mb-4"><AlertTitle>Could not join plan</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      {signInRequired && <Alert className="mb-4"><AlertTitle>Sign in to join</AlertTitle><AlertDescription className="flex flex-wrap items-center gap-3">Your account is used to keep your membership private. <Link href={`/login?next=${encodeURIComponent(`/c/${username}`)}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Sign in <ArrowRight aria-hidden="true" data-icon="inline-end" /></Link></AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        {plans.map((plan) => (
          <Card key={plan.id}>
            <CardHeader>
              <CardTitle>{plan.name}</CardTitle>
              <CardDescription>{plan.description || 'Membership access from this creator.'}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <p className="text-2xl font-semibold tracking-tight">{formatMembershipPrice(plan.price_minor, plan.currency, plan.billing_interval)}</p>
              {plan.benefits.length > 0 && <ul className="flex flex-col gap-2 text-sm text-muted-foreground">{plan.benefits.map((benefit, index) => <li key={`${plan.id}-${index}`} className="flex items-start gap-2"><Check aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />{benefit}</li>)}</ul>}
              <Button type="button" disabled={joiningPlan === plan.id} onClick={() => join(plan)}>
                {joiningPlan === plan.id ? 'Joining…' : plan.price_minor === 0 ? 'Join free' : 'Request membership'}
              </Button>
              {message?.planId === plan.id && <p role="status" aria-live="polite" className="text-sm leading-relaxed text-muted-foreground">{message.text} {message.pending ? null : <Link className="font-medium text-primary underline underline-offset-4" href="/memberships">View membership</Link>}</p>}
              {plan.price_minor > 0 && <p className="text-xs leading-relaxed text-muted-foreground">Paid checkout is not available yet. A request does not charge you or grant access.</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  )
}
