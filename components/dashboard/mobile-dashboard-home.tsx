import Link from 'next/link'
import { ArrowRight, Bell, BookOpen, ChartNoAxesCombined, CircleDollarSign, MessageSquareText, Package, Plus, ShoppingBag, Sparkles, Users } from 'lucide-react'

const quickActions = [
  { label: 'Add a product', description: 'Create something to sell', href: '/dashboard/products', icon: Plus },
  { label: 'View orders', description: 'Review recent purchases', href: '/dashboard/orders', icon: ShoppingBag },
  { label: 'Create with AI', description: 'Open AI Studio', href: '/dashboard/ai-studio', icon: Sparkles },
]

const workspaces = [
  { title: 'Products', description: 'Catalog and publishing', href: '/dashboard/products', icon: Package },
  { title: 'Orders', description: 'Purchases and fulfillment', href: '/dashboard/orders', icon: ShoppingBag },
  { title: 'Customers', description: 'Customer workspace', href: '/dashboard/customers', icon: Users },
  { title: 'Revenue & usage', description: 'Analytics and plan limits', href: '/dashboard/billing', icon: CircleDollarSign },
]

export function MobileDashboardHome() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 py-6 sm:px-6 lg:gap-9 lg:px-8 lg:py-8">
      <section className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-primary">Creator workspace</p>
          <h1 className="mt-2 text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Your business, at a glance.</h1>
          <p className="mt-2 max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">Jump into your store, orders, audience, and creator tools. Your workspace pages show the latest available account data.</p>
        </div>
        <Link href="/dashboard/store" className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 sm:self-auto">
          Open my store <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </section>

      <section aria-labelledby="quick-actions-title">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="quick-actions-title" className="text-base font-semibold text-foreground">Quick actions</h2>
          <span className="text-xs text-muted-foreground">Pick up where you left off</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {quickActions.map(({ label, description, href, icon: Icon }) => (
            <Link key={label} href={href} className="group flex min-h-24 items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon aria-hidden="true" className="size-5" /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold text-card-foreground">{label}</span><span className="mt-1 block text-sm text-muted-foreground">{description}</span></span>
              <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="workspace-title">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="workspace-title" className="text-base font-semibold text-foreground">Business overview</h2>
          <Link href="/dashboard/analytics" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            Analytics <ChartNoAxesCombined aria-hidden="true" className="size-4" />
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {workspaces.map(({ title, description, href, icon: Icon }) => (
            <Link key={title} href={href} className="flex min-h-28 items-start gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-foreground"><Icon aria-hidden="true" className="size-5" /></span>
              <span><span className="block font-semibold text-card-foreground">{title}</span><span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{description}</span></span>
            </Link>
          ))}
        </div>
      </section>

      <section className="grid gap-3 lg:grid-cols-2" aria-label="Recent activity and plan">
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-foreground"><Bell aria-hidden="true" className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-card-foreground">Messages &amp; notifications</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Check order, collaboration, subscription, and affiliate updates in your inbox.</p>
              <Link href="/dashboard/communications" className="mt-3 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Open inbox <MessageSquareText aria-hidden="true" className="size-4" />
              </Link>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-foreground"><BookOpen aria-hidden="true" className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-card-foreground">Plan &amp; usage</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">See your current subscription, entitlement status, usage limits, and available billing options.</p>
              <Link href="/dashboard/billing" className="mt-3 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                View subscription <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
