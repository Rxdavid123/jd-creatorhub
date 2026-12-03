import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { CustomerMemberships } from '@/components/customer-memberships'
import { createClient } from '@/lib/supabase/server'
import type { CustomerMembership } from '@/lib/membership-types'

export const metadata: Metadata = {
  title: 'Your memberships | JD CreatorHub',
  description: 'View and manage your creator memberships on JD CreatorHub.',
}

export default async function MembershipsPage() {
  const client = await createClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) redirect('/login?next=%2Fmemberships')

  const { data: membershipRows, error: membershipError } = await client.from('creator_memberships')
    .select('id,plan_id,store_id,member_user_id,status,starts_at,expires_at,created_at,updated_at')
    .eq('member_user_id', user.id)
    .order('created_at', { ascending: false })

  const rows = membershipRows || []
  const planIds = [...new Set(rows.map((membership) => membership.plan_id))]
  const storeIds = [...new Set(rows.map((membership) => membership.store_id))]
  const [plansResult, storesResult] = await Promise.all([
    planIds.length
      ? client.from('creator_membership_plans').select('id,name,description,benefits,price_minor,currency,billing_interval').in('id', planIds)
      : Promise.resolve({ data: [], error: null }),
    storeIds.length
      ? client.from('stores').select('id,store_name,username').in('id', storeIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  const plansById = new Map((plansResult.data || []).map((plan) => [plan.id, plan]))
  const storesById = new Map((storesResult.data || []).map((store) => [store.id, store]))
  const memberships: CustomerMembership[] = rows.map((row) => {
    const plan = plansById.get(row.plan_id)
    const store = storesById.get(row.store_id)
    return {
      ...row,
      status: row.status as CustomerMembership['status'],
      plan: {
        name: plan?.name || 'Creator membership',
        description: plan?.description || '',
        benefits: plan?.benefits || [],
        price_minor: Number(plan?.price_minor || 0),
        currency: plan?.currency || 'INR',
        billing_interval: plan?.billing_interval || 'monthly',
      },
      creator_name: store?.store_name || 'Creator',
      creator_username: store?.username || '',
    }
  })

  return <CustomerMemberships memberships={memberships} loadError={Boolean(membershipError)} />
}
