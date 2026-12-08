'use client'

import { useState } from 'react'
import Script from 'next/script'
import { Loader2 } from 'lucide-react'

type BillingInterval = 'monthly' | 'yearly'
type CheckoutResponse = {
  keyId?: string
  subscriptionId?: string
  planName?: string
  interval?: BillingInterval
  error?: string
  code?: string
}
type SubscriptionCheckoutResult = {
  razorpay_subscription_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

const planRejectedMessage = 'Razorpay Test Mode rejected subscription plan creation for this account. An account administrator may need to enable Subscriptions in the Razorpay Dashboard, then try again.'

function checkoutFailureMessage(checkout: CheckoutResponse) {
  if (checkout.code === 'checkout_provider_plans_unauthorized') return planRejectedMessage
  return checkout.error || 'Unable to start Test Mode checkout.'
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void }
  }
}

export function PlatformSubscriptionCheckoutScript() {
  return <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />
}

export function RazorpaySubscriptionCheckoutButton({
  planId,
  planName,
  interval,
  priceLabel,
  disabled,
}: {
  planId: string
  planName: string
  interval: BillingInterval
  priceLabel: string
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function startCheckout() {
    setBusy(true)
    setError('')
    try {
      if (!window.Razorpay) throw new Error('Secure checkout is still loading. Please try again.')
      const response = await fetch('/api/platform/subscriptions/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ planId, interval }),
      })
      const checkout = await response.json().catch(() => ({})) as CheckoutResponse
      if (!response.ok || !checkout.keyId || !checkout.subscriptionId) {
        throw new Error(checkoutFailureMessage(checkout))
      }

      const razorpay = new window.Razorpay({
        key: checkout.keyId,
        subscription_id: checkout.subscriptionId,
        name: 'JD CreatorHub',
        description: `${planName} · ${interval} platform subscription`,
        theme: { color: '#2563eb' },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (result: SubscriptionCheckoutResult) => {
          try {
            const verification = await fetch('/api/platform/subscriptions/verify', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(result),
            })
            const verified = await verification.json().catch(() => ({})) as { ok?: boolean; error?: string }
            if (!verification.ok || verified.ok !== true) {
              throw new Error(verified.error || 'Payment verification is pending. Please retry shortly.')
            }
            window.location.assign('/dashboard/billing?subscription=verified')
          } catch (verificationError) {
            setError(verificationError instanceof Error ? verificationError.message : 'Payment verification is pending. Please retry shortly.')
            setBusy(false)
          }
        },
      })
      razorpay.open()
    } catch (checkoutError) {
      setError(checkoutError instanceof Error ? checkoutError.message : 'Unable to start Test Mode checkout.')
      setBusy(false)
    }
  }

  return <div className="flex flex-col gap-1.5">
    <button
      type="button"
      onClick={() => void startCheckout()}
      disabled={busy || disabled}
      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
      aria-label={`Subscribe to ${planName} ${interval} for ${priceLabel} using Razorpay Test Mode`}
    >
      {busy ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : null}
      {busy ? 'Opening secure checkout…' : `${interval === 'monthly' ? 'Monthly' : 'Yearly'} · ${priceLabel}`}
    </button>
    {error && <p role="alert" className="text-xs leading-5 text-destructive">{error}</p>}
  </div>
}
