import { StorefrontData } from '@/components/supabase-store-features'
import { createClient } from '@/lib/supabase/server'

export default async function Page({ params }: { params: Promise<{ username: string }> }) {
  const { username: rawUsername } = await params
  const username = decodeURIComponent(rawUsername).toLowerCase()
  const client = await createClient()
  const { data: store } = await client.from('stores').select('id').eq('username', username).eq('is_published', true).maybeSingle()
  const { data: plans, error } = store
    ? await client.from('creator_membership_plans')
      .select('id,name,description,benefits,price_minor,currency,billing_interval')
      .eq('store_id', store.id)
      .eq('status', 'published')
      .order('price_minor', { ascending: true })
    : { data: [], error: null }

  const membershipPlans = (plans || []).map((plan) => ({ ...plan, price_minor: Number(plan.price_minor) }))
  return <StorefrontData username={username} membershipPlans={membershipPlans} membershipLoadError={Boolean(error)} />
}
