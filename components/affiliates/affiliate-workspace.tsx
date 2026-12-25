'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { Check, Copy, Link2, Plus, RefreshCw, Users } from 'lucide-react'

type Program = { enabled: boolean; program_name: string; default_rate_type: 'percent'|'fixed'; default_rate_value: number; attribution_days: number; minimum_payout_minor: number; terms: string; currency: string } | null
type Affiliate = { id: string; invite_email: string; status: string; rate_type: 'percent'|'fixed'|null; rate_value: number|null; created_at: string; affiliate_user_id: string|null }
type LinkRecord = { id: string; affiliate_id: string; product_id: string|null; code: string; campaign_name: string|null; created_at: string; click_count?: number; url?: string|null }
type Commission = { id: string; affiliate_id: string; order_id: string; product_id: string; amount_minor: number; currency: string; status: string; created_at: string }
type ProductRate = { product_id: string; rate_type: 'percent'|'fixed'; rate_value: number }
type ReconcilableOrder = { id: string; status: string; currency: string; total_minor: number; created_at: string; referral_click_id: string|null }
type Payout = { id: string; affiliate_id: string; amount_minor: number; currency: string; status: string; payout_reference: string|null; decision_reason: string|null; requested_at: string }
type Data = { program: Program; affiliates: Affiliate[]; links: LinkRecord[]; commissions: Commission[]; payouts: Payout[]; products: { id: string; name: string; slug: string }[]; productRates: ProductRate[]; reconcilableOrders: ReconcilableOrder[] }

const fetcher = async (url: string) => { const response = await fetch(url, { cache: 'no-store' }); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || 'Could not load the affiliate workspace.'); return data }
const money = (minor: number, currency = 'INR') => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(minor / 100) } catch { return `${currency} ${(minor / 100).toFixed(2)}` } }
const panel = 'rounded-2xl border border-slate-200 bg-white'
const field = 'mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100'
const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50'
const secondary = 'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50'

export function AffiliateWorkspace() {
  const { data, error, isLoading, mutate } = useSWR<Data>('/api/affiliates/manage', fetcher, { revalidateOnFocus: false })
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [invitationUrl, setInvitationUrl] = useState('')
  const [referralUrl, setReferralUrl] = useState('')
  const [affiliateForLink, setAffiliateForLink] = useState('')
  const [productForLink, setProductForLink] = useState('')
  const [campaignName, setCampaignName] = useState('')
  const program = data?.program
  const affiliates = data?.affiliates ?? []
  const commissions = data?.commissions ?? []
  const summary = useMemo(() => ({
    referrals: commissions.length,
    pending: commissions.filter(row => row.status === 'pending').reduce((sum, row) => sum + row.amount_minor, 0),
    approved: commissions.filter(row => row.status === 'approved').reduce((sum, row) => sum + row.amount_minor, 0),
    converted: new Set(commissions.map(row => row.order_id)).size,
    clicks: (data?.links ?? []).reduce((sum, link) => sum + Number(link.click_count ?? 0), 0),
  }), [commissions, data?.links])

  async function submit(body: Record<string, unknown>) {
    setBusy(true); setFailure(''); setNotice('')
    try {
      const response = await fetch('/api/affiliates/manage', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Request failed.')
      if (result.invitationUrl) setInvitationUrl(result.invitationUrl)
      if (result.url) setReferralUrl(result.url)
      setNotice(body.action === 'invite' ? 'Invitation link created. Share it with the invited email address.' : body.action === 'createLink' ? 'Referral URL created. It includes the referral code; order attribution still requires checkout integration.' : 'Affiliate settings updated.')
      if (body.action === 'invite') setInviteEmail('')
      await mutate()
      return result
    } catch (caught) { setFailure(caught instanceof Error ? caught.message : 'Request failed.'); return null }
    finally { setBusy(false) }
  }

  async function editAffiliateRate(affiliate: Affiliate) {
    const current = affiliate.rate_type ? String(affiliate.rate_value) : ''
    const raw = window.prompt('Override rate. Enter basis points for percentage (10% = 1000) or minor currency units per product for fixed. Leave blank to use the program default.', current)
    if (raw === null) return
    if (raw.trim() === '') { await submit({ action: 'setRate', id: affiliate.id, rateType: null, rateValue: null }); return }
    const rateType = window.prompt('Enter "percent" or "fixed".', affiliate.rate_type ?? 'percent')
    if (rateType !== 'percent' && rateType !== 'fixed') return
    const rateValue = Number(raw)
    await submit({ action: 'setRate', id: affiliate.id, rateType, rateValue })
  }

  async function editProductRate(productId: string, current?: ProductRate) {
    const raw = window.prompt('Enter the commission rate. Percentage uses basis points (10% = 1000); fixed rate uses minor currency units per item. Leave blank to use the program default.', current ? String(current.rate_value) : '')
    if (raw === null) return
    if (raw.trim() === '') { await submit({ action: 'setProductRate', productId, rateType: null, rateValue: null }); return }
    const rateType = window.prompt('Enter "percent" or "fixed".', current?.rate_type ?? 'percent')
    if (rateType !== 'percent' && rateType !== 'fixed') return
    await submit({ action: 'setProductRate', productId, rateType, rateValue: Number(raw) })
  }

  async function reconcileOrder(orderId: string) {
    const result = await submit({ action: 'reconcileOrder', orderId })
    if (result) setNotice(`Reconciliation complete. ${result.createdCommissions} new commission item(s) recorded.`)
  }

  async function reviewCommission(id: string, decision: 'approved'|'rejected') {
    const reason = window.prompt(decision === 'approved' ? 'Reason for approval:' : 'Reason for rejection:')
    if (!reason?.trim()) return
    await submit({ action: 'reviewCommission', id, decision, reason })
  }

  async function reviewPayout(payout: Payout, decision: 'approved'|'rejected'|'paid') {
    const reason = decision === 'rejected' ? window.prompt('Reason for rejection:') : decision === 'paid' ? null : ''
    if (decision === 'rejected' && !reason?.trim()) return
    const reference = decision === 'paid' ? window.prompt('Enter the external transfer reference (no payment will be initiated):') : null
    if (decision === 'paid' && !reference?.trim()) return
    await submit({ action: 'reviewPayout', id: payout.id, decision, reason, reference })
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setNotice('Copied to clipboard.') } catch { setFailure('Clipboard access is unavailable. Select and copy the link manually.') }
  }

  if (isLoading) return <div className={`${panel} m-5 flex min-h-48 items-center justify-center text-sm text-slate-500`}>Loading affiliate program…</div>
  if (error) return <div role="alert" className="m-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error.message}</div>

  const value = program ?? { enabled: false, program_name: 'Creator affiliate program', default_rate_type: 'percent' as const, default_rate_value: 1000, attribution_days: 30, minimum_payout_minor: 10000, terms: '', currency: 'INR' }
  return <div className="min-h-screen bg-[#f7f9fc] p-4 text-slate-950 sm:p-6 lg:p-8"><div className="mx-auto max-w-7xl">
    <header className="mb-6 flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end"><div><div className="mb-2 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-blue-700"><Users size={14}/> Creator growth</div><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Affiliate marketplace</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Manage trusted partners, set clear commission terms, and review earnings from confirmed fulfilled orders.</p></div><a href="/affiliate" className={secondary}>Affiliate portal <Link2 size={15}/></a></header>
    {(failure || error) && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{failure || error?.message}</div>}{notice && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
    <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[['Active affiliates', affiliates.filter(a => a.status === 'approved').length],['Referral clicks',summary.clicks],['Confirmed orders',summary.converted],['Pending commission',money(summary.pending,value.currency)],['Approved commission',money(summary.approved,value.currency)]].map(([label,amount])=><section className={`${panel} p-5`} key={label}><p className="text-sm text-slate-500">{label}</p><p className="mt-3 text-2xl font-semibold tracking-tight">{amount}</p></section>)}</div>
    <section className={`${panel} p-5 sm:p-6`}><div className="mb-5"><h2 className="text-lg font-semibold">Program settings</h2><p className="mt-1 text-sm text-slate-500">Rates are configured in integer minor currency units or basis points. A 10% rate is 1000 basis points.</p></div>
      <form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); void submit({ action: 'configure', programName: form.get('programName'), enabled: form.get('enabled') === 'on', rateType: form.get('rateType'), rateValue: Number(form.get('rateValue')), attributionDays: Number(form.get('attributionDays')), minimumPayoutMinor: Number(form.get('minimumPayoutMinor')), terms: form.get('terms'), currency: form.get('currency') }) }}>
        <label className="text-sm font-medium">Program name<input className={field} name="programName" defaultValue={value.program_name} maxLength={120} required/></label>
        <label className="text-sm font-medium">Default commission<select className={field} name="rateType" defaultValue={value.default_rate_type}><option value="percent">Percentage (basis points)</option><option value="fixed">Fixed per product unit (minor units)</option></select></label>
        <label className="text-sm font-medium">Default rate value<input className={field} name="rateValue" type="number" min="0" max="100000000" step="1" defaultValue={value.default_rate_value} required/></label>
        <label className="text-sm font-medium">Attribution window (days)<input className={field} name="attributionDays" type="number" min="1" max="365" step="1" defaultValue={value.attribution_days} required/></label>
        <label className="text-sm font-medium">Minimum payout (minor units)<input className={field} name="minimumPayoutMinor" type="number" min="0" step="1" defaultValue={value.minimum_payout_minor} required/></label>
        <label className="text-sm font-medium">Currency<input className={field} name="currency" pattern="[A-Z]{3}" maxLength={3} defaultValue={value.currency} required/></label>
        <label className="flex items-center gap-3 text-sm font-semibold sm:col-span-2 lg:col-span-3"><input name="enabled" type="checkbox" defaultChecked={value.enabled} className="size-4 accent-blue-600"/> Enable affiliate program</label>
        <label className="text-sm font-medium sm:col-span-2 lg:col-span-3">Terms<textarea className={`${field} min-h-24`} name="terms" maxLength={12000} defaultValue={value.terms}/></label>
        <div className="sm:col-span-2 lg:col-span-3"><button className={primary} disabled={busy}>Save program settings</button></div>
      </form>
    </section>
    <section className={`${panel} mt-5 overflow-hidden`}><div className="border-b border-slate-100 p-5"><h2 className="text-lg font-semibold">Product commission overrides</h2><p className="mt-1 text-sm text-slate-500">These rates override the program default for the selected product.</p></div>{(data?.products ?? []).length === 0 ? <p className="p-6 text-sm text-slate-500">No published products are available yet.</p> : <div className="divide-y divide-slate-100">{(data?.products ?? []).map(product => { const rate = data?.productRates.find(item => item.product_id === product.id); return <div key={product.id} className="flex items-center justify-between gap-4 p-4"><div><p className="font-medium">{product.name}</p><p className="mt-1 text-xs text-slate-500">{rate ? `${rate.rate_type === 'percent' ? `${rate.rate_value / 100}%` : money(rate.rate_value,value.currency)} per item` : 'Using program default'}</p></div><button className={secondary} onClick={() => void editProductRate(product.id,rate)}>{rate ? 'Edit override' : 'Set override'}</button></div> })}</div>}</section>
    <div className="mt-5 grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
      <section className={`${panel} p-5 sm:p-6`}><h2 className="text-lg font-semibold">Invite an affiliate</h2><p className="mt-1 text-sm leading-6 text-slate-500">A one-time invitation link is bound to the email address you enter. Share it privately; no invitation email is sent.</p><form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={event => { event.preventDefault(); void submit({ action: 'invite', email: inviteEmail }) }}><label className="sr-only" htmlFor="affiliate-email">Affiliate email</label><input id="affiliate-email" type="email" required value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} placeholder="partner@example.com" className={field}/><button className={primary} disabled={busy}><Plus size={16}/> Create link</button></form>{invitationUrl && <div className="mt-4 rounded-xl bg-slate-50 p-3"><p className="mb-2 text-xs font-semibold text-slate-600">Invitation link (shown once)</p><div className="flex gap-2"><input readOnly value={invitationUrl} className={field}/><button className={secondary} onClick={() => void copy(invitationUrl)} aria-label="Copy invitation link"><Copy size={15}/></button></div></div>}
        <div className="mt-6 border-t border-slate-100 pt-5"><h3 className="font-semibold">Referral link setup</h3><p className="mt-1 text-sm text-slate-500">Create tracked codes for approved affiliate partners.</p><form className="mt-3 grid gap-3" onSubmit={event => { event.preventDefault(); void submit({ action: 'createLink', affiliateId: affiliateForLink, productId: productForLink || null, campaignName: campaignName || null }) }}><label className="text-sm font-medium">Affiliate<select className={field} value={affiliateForLink} onChange={event => setAffiliateForLink(event.target.value)} required><option value="">Choose affiliate</option>{affiliates.filter(a => a.status === 'approved').map(a => <option key={a.id} value={a.id}>{a.invite_email}</option>)}</select></label><label className="text-sm font-medium">Product<select className={field} value={productForLink} onChange={event => setProductForLink(event.target.value)}><option value="">Choose a published product</option>{(data?.products ?? []).map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label><label className="text-sm font-medium">Campaign name<input className={field} value={campaignName} onChange={event => setCampaignName(event.target.value)} maxLength={120}/></label><button className={secondary} disabled={busy || !affiliateForLink || !productForLink}><Link2 size={15}/> Create referral code</button></form>{referralUrl && <div className="mt-4 rounded-xl bg-blue-50 p-3"><p className="mb-2 text-xs font-semibold text-blue-900">Referral URL</p><div className="flex gap-2"><input readOnly value={referralUrl} className={field}/><button className={secondary} onClick={() => void copy(referralUrl)} aria-label="Copy referral URL"><Copy size={15}/></button></div></div>}
        </div>
      </section>
      <section className={`${panel} overflow-hidden`}><div className="flex items-center justify-between border-b border-slate-100 p-5"><div><h2 className="text-lg font-semibold">Affiliate partners</h2><p className="mt-1 text-sm text-slate-500">Review access and manage individual commissions.</p></div><button className={secondary} onClick={() => void mutate()} aria-label="Refresh affiliate data"><RefreshCw size={15}/></button></div>{affiliates.length === 0 ? <div className="p-10 text-center text-sm text-slate-500">No affiliates yet. Create an invitation to get started.</div> : <div className="divide-y divide-slate-100">{affiliates.map(affiliate => <article key={affiliate.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="truncate font-medium">{affiliate.invite_email}</p><p className="mt-1 text-xs text-slate-500">{affiliate.status} · {affiliate.rate_type ? `${affiliate.rate_type === 'percent' ? `${(affiliate.rate_value ?? 0) / 100}%` : money(affiliate.rate_value ?? 0, value.currency)} individual override` : 'using program default'}</p></div><div className="flex flex-wrap gap-2">{affiliate.status === 'pending' && <><button className={secondary} onClick={() => void submit({ action: 'reviewAffiliate', id: affiliate.id, status: 'approved' })}>Approve</button><button className={secondary} onClick={() => void submit({ action: 'reviewAffiliate', id: affiliate.id, status: 'rejected' })}>Reject</button></>}{affiliate.status === 'approved' && <button className={secondary} onClick={() => void submit({ action: 'reviewAffiliate', id: affiliate.id, status: 'suspended' })}>Suspend</button>}{affiliate.status === 'suspended' && <button className={secondary} onClick={() => void submit({ action: 'reviewAffiliate', id: affiliate.id, status: 'approved' })}>Reinstate</button>}<button className={secondary} onClick={() => void editAffiliateRate(affiliate)}>Rate override</button></div></article>)}</div>}</section>
    </div>
    <section className={`${panel} mt-5 overflow-hidden`}><div className="border-b border-slate-100 p-5"><h2 className="text-lg font-semibold">Commission ledger</h2><p className="mt-1 text-sm text-slate-500">Entries are created from fulfilled order items; order IDs are shown instead of customer details.</p></div>{commissions.length === 0 ? <div className="p-10 text-center text-sm text-slate-500">No confirmed referral commissions yet.</div> : <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="p-3">Order reference</th><th className="p-3">Affiliate</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Review</th></tr></thead><tbody className="divide-y divide-slate-100">{commissions.map(row => <tr key={row.id}><td className="p-3 font-mono text-xs">{row.order_id.slice(0,8)}…</td><td className="p-3">{affiliates.find(a => a.id === row.affiliate_id)?.invite_email ?? 'Affiliate'}</td><td className="p-3 font-semibold">{money(row.amount_minor,row.currency)}</td><td className="p-3 capitalize">{row.status}</td><td className="p-3">{row.status === 'pending' && <div className="flex gap-2"><button className={secondary} onClick={() => void reviewCommission(row.id,'approved')}>Approve</button><button className={secondary} onClick={() => void reviewCommission(row.id,'rejected')}>Reject</button></div>}</td></tr>)}</tbody></table></div>}</section>
    <section className={`${panel} mt-5 overflow-hidden`}><div className="border-b border-slate-100 p-5"><h2 className="text-lg font-semibold">Attributed order reconciliation</h2><p className="mt-1 text-sm text-slate-500">Creates an immutable commission snapshot only for fulfilled orders with a valid referral click and a matching captured Razorpay payment record. Checkout and order creation were intentionally left untouched, so they must attach the signed referral cookie ID to orders before new sales can be attributed. This action never updates an order or payment.</p></div>{(data?.reconcilableOrders ?? []).length === 0 ? <p className="p-8 text-center text-sm text-slate-500">No fulfilled attributed orders are available to reconcile.</p> : <div className="divide-y divide-slate-100">{data?.reconcilableOrders.map(order => <article key={order.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-mono text-sm">{order.id.slice(0,8)}… · {order.status}</p><p className="mt-1 text-xs text-slate-500">{money(order.total_minor,order.currency)} · {new Date(order.created_at).toLocaleDateString()}</p></div><button className={secondary} disabled={busy} onClick={() => void reconcileOrder(order.id)}>{order.status === 'cancelled' ? 'Record reversal' : 'Reconcile commissions'}</button></article>)}</div>}</section>
    <section className={`${panel} mt-5 overflow-hidden`}><div className="border-b border-slate-100 p-5"><h2 className="text-lg font-semibold">Payout requests</h2><p className="mt-1 text-sm text-slate-500">Requests are matched against approved commission balance. Record a payment reference only after an external transfer.</p></div>{(data?.payouts ?? []).length === 0 ? <p className="p-8 text-center text-sm text-slate-500">No payout requests.</p> : <div className="divide-y divide-slate-100">{data?.payouts.map(payout => <article key={payout.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold">{money(payout.amount_minor,payout.currency)} · {payout.status}</p><p className="mt-1 text-xs text-slate-500">{affiliates.find(affiliate => affiliate.id === payout.affiliate_id)?.invite_email ?? 'Affiliate'} · {new Date(payout.requested_at).toLocaleDateString()}</p>{payout.payout_reference && <p className="mt-1 text-xs text-slate-500">Reference: {payout.payout_reference}</p>}</div><div className="flex gap-2">{payout.status === 'requested' && <><button className={secondary} onClick={() => void reviewPayout(payout,'approved')}>Approve</button><button className={secondary} onClick={() => void reviewPayout(payout,'rejected')}>Reject</button></>}{payout.status === 'approved' && <button className={secondary} onClick={() => void reviewPayout(payout,'paid')}>Record external payment</button>}</div></article>)}</div>}</section>
    <p className="mt-4 text-xs leading-5 text-slate-500">Actual bank or UPI transfers are not connected. Marking payout records as paid is an accounting action only and never initiates a transfer.</p>
  </div></div>
}

export function AffiliatePortal() {
  const { data, error, isLoading, mutate } = useSWR('/api/affiliates/portal', fetcher, { revalidateOnFocus: false })
  const [message, setMessage] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('')
  const [busy, setBusy] = useState(false)
  async function requestPayout(affiliateId: string) {
    setBusy(true); setMessage('')
    try {
      const response = await fetch('/api/affiliates/portal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ affiliateId, amountMinor: Number(amount), methodLabel: method }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Payout request failed.')
      setMessage('Payout request submitted to the creator for review. No transfer was initiated.')
      setAmount(''); await mutate()
    } catch (caught) { setMessage(caught instanceof Error ? caught.message : 'Payout request failed.') }
    finally { setBusy(false) }
  }
  if (isLoading) return <main className="min-h-screen bg-[#f7f9fc] p-6 text-slate-500">Loading your affiliate portal…</main>
  if (error) return <main className="flex min-h-screen items-center justify-center bg-[#f7f9fc] p-6"><section className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center"><h1 className="text-xl font-semibold">Sign in to view your affiliate portal</h1><p role="alert" className="mt-2 text-sm leading-6 text-slate-500">{error.message}</p><Link href="/login" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white">Sign in</Link></section></main>
  const memberships = (data as { memberships?: Affiliate[] }|undefined)?.memberships ?? []
  return <main className="min-h-screen bg-[#f7f9fc] p-4 text-slate-950 sm:p-8"><div className="mx-auto max-w-5xl"><header className="mb-8 border-b border-slate-200 pb-6"><p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">JD CreatorHub · Partner area</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Affiliate portal</h1><p className="mt-2 text-sm leading-6 text-slate-500">Your referral performance, earnings and payout requests. Creator financial data and customer details are never shown here.</p></header>{message && <p role="status" className="mb-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-800">{message}</p>}{memberships.length === 0 ? <section className={`${panel} p-8 text-center`}><h2 className="font-semibold">No affiliate programs connected</h2><p className="mt-2 text-sm text-slate-500">Accept a creator&apos;s invitation using the private link they shared with you.</p></section> : memberships.map((membership: Affiliate & { links?: LinkRecord[]; commissions?: Commission[]; payouts?: { id: string; amount_minor: number; currency: string; status: string; requested_at: string }[]; minimum_payout_minor?: number; currency?: string }) => {
    const rows = membership.commissions ?? []
    const pending = rows.filter(row => row.status === 'pending').reduce((sum, row) => sum + row.amount_minor, 0)
    const approved = rows.filter(row => row.status === 'approved').reduce((sum, row) => sum + row.amount_minor, 0)
    return <section key={membership.id} className={`${panel} mb-5 overflow-hidden`}><div className="border-b border-slate-100 p-5"><h2 className="text-lg font-semibold">Partner earnings</h2><p className="mt-1 text-sm text-slate-500">{membership.status === 'approved' ? 'Approved partner' : `Membership status: ${membership.status}`}</p></div><div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4"><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Referral clicks</p><p className="mt-2 text-xl font-semibold">{(membership.links ?? []).reduce((sum, link) => sum + Number(link.click_count ?? 0), 0)}</p></div><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Pending</p><p className="mt-2 text-xl font-semibold">{money(pending,membership.currency)}</p></div><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Approved</p><p className="mt-2 text-xl font-semibold">{money(approved,membership.currency)}</p></div><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Confirmed referrals</p><p className="mt-2 text-xl font-semibold">{new Set(rows.map(row => row.order_id)).size}</p></div></div><div className="border-t border-slate-100 p-5"><h3 className="font-semibold">Your referral codes</h3>{(membership.links ?? []).length ? <ul className="mt-3 flex flex-col gap-2">{membership.links?.map(link => <li key={link.id} className="flex flex-col justify-between gap-2 rounded-xl bg-slate-50 p-3 sm:flex-row sm:items-center"><div><p className="font-mono text-sm font-semibold">{link.code}</p><p className="text-xs text-slate-500">{link.campaign_name || 'Referral campaign'}</p></div>{link.url ? <a href={link.url} className="text-sm font-medium text-blue-700" target="_blank" rel="noreferrer">Open referral URL</a> : <span className="text-xs text-slate-500">Product unavailable</span>}</li>)}</ul> : <p className="mt-2 text-sm text-slate-500">No referral links have been assigned yet.</p>}</div><div className="border-t border-slate-100 p-5"><h3 className="font-semibold">Request a payout</h3><p className="mt-1 text-xs leading-5 text-slate-500">Pending earnings are not available for payout. Only approved balance can be requested; this does not initiate an actual bank/UPI transfer.</p><div className="mt-3 grid gap-3 sm:grid-cols-3"><label className="text-sm">Amount (minor units)<input className={field} type="number" min={membership.minimum_payout_minor ?? 0} step="1" value={amount} onChange={event => setAmount(event.target.value)}/></label><label className="text-sm">Method label<input className={field} maxLength={80} value={method} onChange={event => setMethod(event.target.value)} placeholder="e.g. Bank transfer requested"/></label><div className="flex items-end"><button className={primary} disabled={busy || membership.status !== 'approved' || !amount || !method} onClick={() => void requestPayout(membership.id)}>Request payout</button></div></div></div><div className="border-t border-slate-100 p-5"><h3 className="font-semibold">Payout history</h3>{(membership.payouts ?? []).length === 0 ? <p className="mt-2 text-sm text-slate-500">No payout requests.</p> : <ul className="mt-3 divide-y divide-slate-100">{membership.payouts?.map(payout => <li key={payout.id} className="flex justify-between py-3 text-sm"><span>{money(payout.amount_minor,payout.currency)}</span><span className="capitalize text-slate-500">{payout.status}</span></li>)}</ul>}</div></section>
  })}</div></main>
}
