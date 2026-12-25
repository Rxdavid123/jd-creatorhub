import { redirect } from 'next/navigation'
import { AdminOperationsCenter } from '@/components/platform-subscriptions/admin-operations-center'
import { getPlatformUserContext, userCanManagePlatform } from '@/lib/platform-subscription-server'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Admin operations | JD CreatorHub', robots: { index: false, follow: false } }

export default async function AdminOperationsPage() {
  const { user } = await getPlatformUserContext()
  if (!user) redirect('/login')
  if (!userCanManagePlatform(user)) return <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground"><section className="max-w-md rounded-xl border border-border bg-card p-8"><h1 className="text-2xl font-semibold">Not found</h1><p className="mt-3 text-sm leading-6 text-muted-foreground">This platform administration area is unavailable.</p></section></main>
  return <AdminOperationsCenter />
}
