import type { Metadata } from 'next'
import { DashboardApp } from '@/components/creatorhub-app'

export const metadata: Metadata = {
  title: 'Growth & Automation | JD CreatorHub',
  description: 'Plan campaigns, build customer segments, prepare checkout recovery, and configure creator growth workflows.',
}

export default function GrowthPage() {
  return <DashboardApp />
}
