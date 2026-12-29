export type CommunicationCategory = 'orders'|'products'|'affiliates'|'collaborations'|'messages'|'subscriptions'|'support'|'security'|'announcements'

export function canManageCommunications(appMetadata: unknown): boolean {
  if (!appMetadata || typeof appMetadata !== 'object' || Array.isArray(appMetadata)) return false
  return (appMetadata as Record<string, unknown>).platform_role === 'super_admin'
}

export function shouldQueueEmail(category: CommunicationCategory, preferences: Record<string, unknown> | null | undefined): boolean {
  if (category === 'security') return true
  const categories = preferences?.categories
  if (!categories || typeof categories !== 'object' || Array.isArray(categories)) return false
  const choice = (categories as Record<string, unknown>)[category]
  return Boolean(choice && typeof choice === 'object' && !Array.isArray(choice) && (choice as Record<string, unknown>).email === true)
}
