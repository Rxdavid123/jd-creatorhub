'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Download, Loader2, PackageOpen } from 'lucide-react'

type Purchase = {
  id: string
  created_at: string
  currency: string
  total_minor: number
  storeName: string
  items: { id: string; product_id: string | null; product_name: string; quantity: number; unit_price_minor: number; license_snapshot: { license_type?: string; license_terms?: string; license_version?: number; copyright_notice?: string } }[]
}

export function AccountPurchaseLibrary() {
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [readyDownloads, setReadyDownloads] = useState<Record<string, { id: string; name: string; url: string }[]>>({})
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const response = await fetch('/api/purchase-library/account', { cache: 'no-store' })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || 'Unable to load purchases.')
    setPurchases(data.purchases || [])
  }, [])

  useEffect(() => {
    load().catch(reason => setError(reason instanceof Error ? reason.message : 'Unable to load purchases.')).finally(() => setLoading(false))
  }, [load])

  async function download(orderId: string, productId: string) {
    setBusy(`${orderId}:${productId}`)
    setError('')
    try {
      const response = await fetch('/api/purchase-library/downloads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ orderId, productId }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to prepare the download.')
      if (!data.downloads?.length) throw new Error('No files are currently available, or the download allowance has been reached.')
      setReadyDownloads(current => ({ ...current, [`${orderId}:${productId}`]: data.downloads }))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to prepare the download.')
    } finally {
      setBusy('')
    }
  }

  if (loading) return <main className="flex min-h-screen items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Loading your purchases…</main>
  return <main className="min-h-screen bg-background px-5 py-8 text-foreground"><div className="mx-auto max-w-3xl"><Link href="/" className="font-semibold tracking-tight">JD <span className="text-primary">CreatorHub</span></Link><header className="mt-12"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Customer account</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Your purchase library</h1><p className="mt-2 text-sm leading-relaxed text-muted-foreground">Verified digital purchases stay together here. Each download link is short-lived.</p></header>{error && <p role="alert" className="mt-6 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">{error}</p>}{error.includes('Sign in with a confirmed email') ? <section className="mt-8 rounded-2xl border p-6"><h2 className="font-semibold">Sign in to view purchases</h2><p className="mt-2 text-sm text-muted-foreground">Use the confirmed email attached to your orders to securely verify access.</p><Link href="/login?next=%2Fpurchase-library" className="mt-4 inline-flex rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">Sign in</Link></section> : !purchases.length ? <section className="mt-8 rounded-2xl border border-dashed p-8 text-center"><PackageOpen className="mx-auto text-muted-foreground" /><h2 className="mt-3 font-semibold">No account purchases yet</h2><p className="mt-2 text-sm text-muted-foreground">Purchases made while signed in with this confirmed email will appear here.</p></section> : <ul className="mt-8 space-y-4">{purchases.map(order => <li key={order.id} className="rounded-2xl border bg-card p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-semibold">{order.storeName}</p><p className="mt-1 text-xs text-muted-foreground">Purchased {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(order.created_at))}</p></div><p className="text-sm font-semibold">{new Intl.NumberFormat(undefined, { style: 'currency', currency: order.currency }).format(order.total_minor / 100)}</p></div><ul className="mt-4 divide-y">{order.items.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium">{item.product_name}</p><p className="mt-1 text-xs text-muted-foreground">Quantity {item.quantity}</p>{item.license_snapshot?.license_type && <details className="mt-2 max-w-xl text-xs"><summary className="cursor-pointer font-medium underline underline-offset-2">Purchase license snapshot</summary><div className="mt-2 rounded-lg bg-muted p-3 leading-relaxed"><p>{item.license_snapshot.license_type.replaceAll('_', ' ')}{item.license_snapshot.license_version ? ` · version ${item.license_snapshot.license_version}` : ''}</p>{item.license_snapshot.license_terms && <p className="mt-1 whitespace-pre-wrap">{item.license_snapshot.license_terms}</p>}{item.license_snapshot.copyright_notice && <p className="mt-1">{item.license_snapshot.copyright_notice}</p>}</div></details>}</div>{item.product_id && <button type="button" disabled={busy !== ''} onClick={() => download(order.id, item.product_id!)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busy === `${order.id}:${item.product_id}` ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Download files</button>}{readyDownloads[`${order.id}:${item.product_id}`]?.map(file => <a key={file.id} href={file.url} className="ml-2 inline-flex items-center rounded-lg border px-3 py-2 text-xs font-semibold underline underline-offset-2">{file.name}</a>)}</li>)}</ul></li>)}</ul>}</div></main>
}
