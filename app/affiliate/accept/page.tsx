'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'

function AcceptInviteForm() {
  const params = useSearchParams()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const token = params.get('token') ?? ''
  async function accept() {
    setBusy(true); setMessage('')
    try {
      const response = await fetch('/api/affiliates/invites/accept', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Invitation could not be accepted.')
      window.location.assign('/affiliate')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Invitation could not be accepted.') }
    finally { setBusy(false) }
  }
  return <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5 py-10 text-slate-950"><section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">JD CreatorHub</p><h1 className="mt-3 text-2xl font-semibold tracking-tight">Accept affiliate invitation</h1><p className="mt-2 text-sm leading-6 text-slate-500">Sign in using the invited email address, then reopen this private invitation link and accept it. Your creator partner must approve your membership before links and earnings become active.</p>{message && <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{message}</p>}<button type="button" onClick={() => void accept()} disabled={busy || token.length !== 64} className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{busy ? 'Accepting…' : 'Accept invitation'}</button><Link href="/login" className="mt-4 block text-center text-sm font-medium text-blue-700">Sign in with the invited account</Link></section></main>
}

export default function AcceptAffiliateInvitePage() {
  return <Suspense fallback={<main className="min-h-screen bg-slate-50 p-8 text-center text-sm text-slate-500">Loading invitation…</main>}><AcceptInviteForm /></Suspense>
}
