import { AccountPurchaseLibrary } from '@/components/account-purchase-library'
import { PurchaseLibrary } from '@/components/purchase-library'

export default async function PurchaseLibraryPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams
  return token ? <PurchaseLibrary token={token} /> : <AccountPurchaseLibrary />
}
