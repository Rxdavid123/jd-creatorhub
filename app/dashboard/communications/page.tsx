import type { Metadata } from 'next'
import { CommunicationCenter } from '@/components/communications/communication-center'
import { createClient } from '@/lib/supabase/server'
import { userCanManagePlatform } from '@/lib/platform-subscription-server'

export const metadata: Metadata = { title: 'Notifications & Communication | JD CreatorHub', description: 'Manage account notifications, communication preferences, announcements, and email delivery operations.' }

export default async function CommunicationsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return <main className="flex min-h-screen items-center justify-center p-6"><div className="max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center"><h1 className="text-lg font-semibold">Sign in to view communications</h1><p className="mt-2 text-sm text-slate-600">Your notification inbox is private to your account.</p><a className="mt-4 inline-block rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white" href="/login">Sign in</a></div></main>
  return <CommunicationCenter userId={user.id} isAdmin={userCanManagePlatform(user)} />
}
