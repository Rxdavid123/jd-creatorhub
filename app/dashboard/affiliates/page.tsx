import type { Metadata } from 'next'
import { DashboardApp } from '@/components/creatorhub-app'

export const metadata: Metadata = {
  title: 'Affiliate Marketplace | JD CreatorHub',
  description: 'Manage affiliate partners, referral links, commissions, and payout requests.',
}

export default function AffiliatesPage() {
  return <DashboardApp />
}
