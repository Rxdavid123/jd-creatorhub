import type { ReactNode } from 'react'
import { MobileNavigation } from '@/components/dashboard/mobile-navigation'

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <>
    <div className="min-h-dvh pb-24 md:pb-0">{children}</div>
    <MobileNavigation />
  </>
}
