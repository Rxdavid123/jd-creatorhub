import type { Metadata } from 'next'
import { CreatorMarketplace } from '@/components/marketplace/creator-marketplace'

export const metadata: Metadata = {
  title: 'Creator Marketplace | JD CreatorHub',
  description: 'Discover creators, explore services and find collaboration partners on JD CreatorHub.',
}

export default function MarketplacePage() {
  return <CreatorMarketplace />
}
