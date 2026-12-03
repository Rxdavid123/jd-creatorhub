import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { MembershipDashboard } from '@/components/membership-dashboard'
import { createClient } from '@/lib/supabase/server'
import type { CreatorMembershipMember, CreatorMembershipPlan, MembershipStore } from '@/lib/membership-types'

export const metadata: Metadata = {
  title: 'Creator memberships | JD CreatorHub',
  description: 'Create membership plans and manage your creator community on JD CreatorHub.',
}

export default async function CreatorMembershipsPage() {
  const client = await createClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) redirect('/login?next=%2Fdashboard%2Fmemberships')

  const { data: store, error: storeError } = await client.from('stores')
    .select('id,store_name,username,is_published')
    .eq('user_id', user.id)
    .maybeSingle()

  if (storeError) {
    return <MembershipDashboard store={null} plans={[]} members={[]} loadError />
  }
  if (!store) return <MembershipDashboard store={null} plans={[]} members={[]} />

  const [plansResult, membershipsResult] = await Promise.all([
    client.from('creator_membership_plans')
      .select('id,store_id,name,description,benefits,price_minor,currency,billing_interval,status,created_at,updated_at')
      .eq('store_id', store.id)
      .order('created_at', { ascending: false }),
    client.from('creator_memberships')
      .select('id,plan_id,store_id,member_user_id,status,starts_at,expires_at,created_at,updated_at')
      .eq('store_id', store.id)
      .order('created_at', { ascending: false }),
  ])

  const plans: CreatorMembershipPlan[] = (plansResult.data || []).map((plan) => ({
    ...plan,
    price_minor: Number(plan.price_minor),
    status: plan.status as CreatorMembershipPlan['status'],
    billing_interval: plan.billing_interval as CreatorMembershipPlan['billing_interval'],
  }))
  const planNames = new Map(plans.map((plan) => [plan.id, plan.name]))
  const members: CreatorMembershipMember[] = (membershipsResult.data || []).map((member) => ({
    ...member,
    status: member.status as CreatorMembershipMember['status'],
    plan_name: planNames.get(member.plan_id) || 'Membership plan',
  }))
  const membershipStore: MembershipStore = {
    id: store.id,
    store_name: store.store_name,
    username: store.username,
    is_published: store.is_published,
  }

  return <MembershipDashboard store={membershipStore} plans={plans} members={members} loadError={Boolean(plansResult.error || membershipsResult.error)} />
}
