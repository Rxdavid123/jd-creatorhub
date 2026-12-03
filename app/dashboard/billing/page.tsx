import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { BillingDashboard } from '@/components/platform-subscriptions/billing-dashboard'
import { getCreatorPlatformBillingOverview, getPlatformUserContext, isPlatformSchemaMissing, userCanManagePlatform } from '@/lib/platform-subscription-server'

export const metadata: Metadata = {
  title: 'Plan & billing | JD CreatorHub',
  robots: { index: false, follow: false },
}

function BillingUnavailable({ schemaMissing }: { schemaMissing: boolean }) {
  return <main className="min-h-screen bg-background px-5 py-10 text-foreground">
    <div className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-6 sm:p-8">
      <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">← Dashboard</Link>
      <p className="mt-8 text-xs font-semibold uppercase tracking-[0.18em] text-primary">Workspace billing</p>
      <h1 className="mt-2 text-2xl font-semibold">Billing setup is not ready</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">{schemaMissing ? 'The platform subscription migration must be applied before billing data is available.' : 'We could not load billing information. Please try again later.'}</p>
    </div>
  </main>
}

export default async function BillingPage() {
  const { supabase, user } = await getPlatformUserContext()
  if (!user) redirect('/login')
  const result = await getCreatorPlatformBillingOverview(supabase, user.id)
  if (result.error || !result.data) return <BillingUnavailable schemaMissing={isPlatformSchemaMissing(result.error)} />
  return <BillingDashboard initial={result.data} canManagePlatform={userCanManagePlatform(user)} />
}
