import { notFound } from 'next/navigation'
import { MarketplaceModerationDashboard } from '@/components/marketplace/marketplace-moderation-dashboard'
import { getPlatformUserContext,userCanManagePlatform } from '@/lib/platform-subscription-server'

export const dynamic='force-dynamic'
export default async function MarketplaceModerationPage(){const {user}=await getPlatformUserContext();if(!user||!userCanManagePlatform(user))notFound();return <MarketplaceModerationDashboard/>}
