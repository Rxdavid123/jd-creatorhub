import type { Metadata } from 'next'
import { AffiliatePortal } from '@/components/affiliates/affiliate-workspace'

export const metadata: Metadata = {
  title: 'Affiliate Portal | JD CreatorHub',
  description: 'Review affiliate referral performance, commissions, and payout requests.',
}

export default function AffiliatePage() {
  return <AffiliatePortal />
}
