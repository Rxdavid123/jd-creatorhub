'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { BarChart3, Bell, BookOpen, CalendarDays, ChevronRight, CircleHelp, CreditCard, Crown, LayoutDashboard, Menu, MessageSquareText, Package, ShoppingBag, Sparkles, Store, Users, X } from 'lucide-react'

const primaryItems = [
  { label: 'Home', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Orders', href: '/dashboard/orders', icon: ShoppingBag },
  { label: 'Products', href: '/dashboard/products', icon: Package },
  { label: 'AI Studio', href: '/dashboard/ai-studio', icon: Sparkles },
]

const secondaryItems = [
  { label: 'My store', href: '/dashboard/store', icon: Store },
  { label: 'Courses', href: '/dashboard/courses', icon: BookOpen },
  { label: 'Bookings', href: '/dashboard/bookings', icon: CalendarDays },
  { label: 'Memberships', href: '/dashboard/memberships', icon: Crown },
  { label: 'Customers', href: '/dashboard/customers', icon: Users },
  { label: 'Plan & billing', href: '/dashboard/billing', icon: CreditCard },
  { label: 'Notifications', href: '/dashboard/communications', icon: Bell },
  { label: 'Analytics', href: '/dashboard/analytics', icon: BarChart3 },
  { label: 'Growth', href: '/dashboard/growth', icon: Sparkles },
  { label: 'Affiliates', href: '/dashboard/affiliates', icon: Users },
  { label: 'Marketplace', href: '/dashboard/marketplace', icon: MessageSquareText },
  { label: 'AI Assistant', href: '/dashboard/ai-assistant', icon: MessageSquareText },
  { label: 'Help center', href: '/dashboard', icon: CircleHelp },
]

export function MobileNavigation() {
  const path = usePathname()
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (open && dialog && !dialog.open) dialog.showModal()
    else if (!open && dialog?.open) dialog.close()
  }, [open])

  const isActive = (href: string) => href === '/dashboard'
    ? path === href
    : path === href || path.startsWith(`${href}/`)

  return <>
    <nav aria-label="Primary mobile navigation" className="mobile-nav-safe-area fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t border-border bg-background/95 px-1 pt-2 backdrop-blur md:hidden">
      {primaryItems.map(({ label, href, icon: Icon }) => {
        const active = isActive(href)
        return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-medium ${active ? 'text-primary' : 'text-muted-foreground'}`}>
          <Icon aria-hidden="true" className="size-5" />
          <span className="truncate">{label}</span>
        </Link>
      })}
      <button type="button" aria-label="Open more workspace navigation" aria-expanded={open} aria-controls="mobile-more-navigation" onClick={() => setOpen(true)} className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-medium text-muted-foreground">
        <Menu aria-hidden="true" className="size-5" />
        <span>More</span>
      </button>
    </nav>

    <dialog ref={dialogRef} id="mobile-more-navigation" aria-labelledby="mobile-more-title" onClose={() => setOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) setOpen(false) }} className="max-h-[85dvh] w-[calc(100%-1rem)] max-w-lg overflow-y-auto rounded-3xl border border-border bg-background p-5 pb-8 text-foreground shadow-xl backdrop:bg-foreground/35">
        <header className="mb-4 flex items-center justify-between gap-4">
          <div>
            <h2 id="mobile-more-title" className="text-lg font-semibold text-foreground">Workspace</h2>
            <p className="mt-1 text-sm text-muted-foreground">More tools and account areas</p>
          </div>
          <button type="button" aria-label="Close more navigation" onClick={() => setOpen(false)} className="grid size-10 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground">
            <X aria-hidden="true" className="size-5" />
          </button>
        </header>
        <nav aria-label="Secondary mobile navigation" className="grid grid-cols-2 gap-2">
          {secondaryItems.map(({ label, href, icon: Icon }) => (
            <Link key={label} href={href} aria-current={isActive(href) ? 'page' : undefined} onClick={() => setOpen(false)} className={`flex min-h-12 items-center gap-2 rounded-xl border border-border px-3 text-sm font-medium ${isActive(href) ? 'bg-primary/10 text-primary' : 'bg-card text-card-foreground hover:bg-muted'}`}>
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{label}</span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </nav>
    </dialog>
  </>
}
