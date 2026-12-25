import type { Metadata } from 'next'
import { DashboardApp } from '@/components/creatorhub-app'

export const metadata: Metadata = {
  title: 'Creator Marketplace | JD CreatorHub',
  description: 'Manage your creator profile, collaborations and service enquiries.',
}

export default function MarketplaceWorkspacePage() {
  return <DashboardApp />
}
