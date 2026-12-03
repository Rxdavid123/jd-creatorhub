import { createClient } from '@/lib/supabase/server'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function hasActiveCreatorMembership(storeId: string): Promise<boolean> {
  if (!UUID_PATTERN.test(storeId)) return false

  const client = await createClient()
  const { data: { user }, error: authError } = await client.auth.getUser()
  if (authError || !user) return false

  const { data, error } = await client.rpc('has_active_creator_membership', { p_store_id: storeId })
  if (error) {
    console.error('[v0] membership access check failed', { userId: user.id, code: error.code })
    throw new Error('Membership access could not be verified.')
  }

  return data === true
}
