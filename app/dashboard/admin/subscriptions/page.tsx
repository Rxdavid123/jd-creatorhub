import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminSubscriptionsDashboard } from '@/components/platform-subscriptions/admin-dashboard'
import { getPlatformAdminOverview, getPlatformUserContext, isPlatformSchemaMissing, userCanManagePlatform } from '@/lib/platform-subscription-server'

export const metadata: Metadata = {
  title: 'Platform subscriptions | JD CreatorHub',
  robots: { index: false, follow: false },
}

function AdminUnavailable({ schemaMissing }: { schemaMissing: boolean }) {
  return <main className="min-h-screen bg-background px-5 py-10 text-foreground">
    <div className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-6 sm:p-8">
      <Link href="/dashboard/billing" className="text-sm text-muted-foreground hover:text-foreground">← Back to billing</Link>
      <h1 className="mt-8 text-2xl font-semibold">Platform administration unavailable</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">{schemaMissing ? 'The platform subscription migration must be applied before this area is available.' : 'We could not load administration data. Please try again later.'}</p>
    </div>
  </main>
}

function AccessDenied() {
  return <main className="min-h-screen bg-background px-5 py-10 text-foreground">
    <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-6 sm:p-8">
      <Link href="/dashboard/billing" className="text-sm text-muted-foreground hover:text-foreground">← Back to billing</Link>
      <h1 className="mt-8 text-2xl font-semibold">Not found</h1>
      <p className="mt-3 text-sm text-muted-foreground">This platform administration area is unavailable.</p>
    </div>
  </main>
}

export default async function PlatformSubscriptionsAdminPage() {
  const { supabase, user } = await getPlatformUserContext()
  if (!user) redirect('/login')
  if (!userCanManagePlatform(user)) return <AccessDenied />

  const result = await getPlatformAdminOverview(supabase)
  if (result.error || !result.data) return <AdminUnavailable schemaMissing={isPlatformSchemaMissing(result.error)} />
  return <AdminSubscriptionsDashboard initial={result.data} />
}
