import { NextResponse } from 'next/server'
import { createPlatformSubscriptionAdminClient, getPlatformUserContext, userCanManagePlatform } from '@/lib/platform-subscription-server'
import { ADMIN_USER_ID_PATTERN, parseAdminReason, publicAdminUser } from '@/lib/admin/operations'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!userCanManagePlatform(user)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  const params = new URL(request.url).searchParams
  const page = Math.max(1, Math.min(50, Number(params.get('page')) || 1))
  const search = (params.get('search') ?? '').trim().toLowerCase().slice(0, 120)
  const admin = createPlatformSubscriptionAdminClient()
  const limited = await admin.rpc('consume_platform_admin_rate_limit', { p_bucket_key: `${user.id}:users-read`, p_limit: 60, p_window_seconds: 60 })
  if (limited.error) return NextResponse.json({ error: 'Admin rate limit is unavailable; apply the operations migration.' }, { status: 503 })
  if (!limited.data) return NextResponse.json({ error: 'Too many admin requests. Try again shortly.' }, { status: 429 })

  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 })
  if (error) return NextResponse.json({ error: 'Unable to load users.' }, { status: 503 })
  const users = data.users.map(publicAdminUser).filter(row => !search || `${row.email} ${row.displayName} ${row.id}`.toLowerCase().includes(search))
  return NextResponse.json({ users, page, hasMore: data.users.length === 100 })
}

export async function PATCH(request: Request) {
  const { user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!userCanManagePlatform(user)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const targetId = typeof body?.userId === 'string' ? body.userId : ''
  const action = body?.action
  const reason = parseAdminReason(body?.reason)
  if (!ADMIN_USER_ID_PATTERN.test(targetId)) return NextResponse.json({ error: 'A valid user is required.' }, { status: 400 })
  if (targetId === user.id) return NextResponse.json({ error: 'You cannot suspend your own admin account.' }, { status: 400 })
  if (action !== 'suspend' && action !== 'reactivate') return NextResponse.json({ error: 'Choose suspend or reactivate.' }, { status: 400 })
  if (!reason) return NextResponse.json({ error: 'Provide an administrative reason (3–1,000 characters).' }, { status: 400 })

  const admin = createPlatformSubscriptionAdminClient()
  const limited = await admin.rpc('consume_platform_admin_rate_limit', { p_bucket_key: `${user.id}:user-action`, p_limit: 10, p_window_seconds: 60 })
  if (limited.error) return NextResponse.json({ error: 'Admin rate limit is unavailable; apply the operations migration.' }, { status: 503 })
  if (!limited.data) return NextResponse.json({ error: 'Too many account actions. Try again shortly.' }, { status: 429 })

  const existing = await admin.auth.admin.getUserById(targetId)
  if (existing.error || !existing.data.user) return NextResponse.json({ error: 'User not found.' }, { status: 404 })
  if (existing.data.user.app_metadata?.platform_role === 'super_admin') return NextResponse.json({ error: 'Super-admin accounts cannot be suspended here.' }, { status: 403 })

  const { data, error } = await admin.auth.admin.updateUserById(targetId, { ban_duration: action === 'suspend' ? '876000h' : 'none' })
  if (error || !data.user) return NextResponse.json({ error: 'Unable to update account status.' }, { status: 400 })
  const audit = await admin.from('platform_admin_audit_logs').insert({
    actor_id: user.id, action: `user.${action}`, target_type: 'auth_user', target_id: targetId, reason,
    details: { previousBannedUntil: existing.data.user.banned_until ?? null },
  })
  if (audit.error) return NextResponse.json({ error: 'Account status changed, but audit recording failed. Contact an administrator immediately.' }, { status: 503 })
  return NextResponse.json({ user: publicAdminUser(data.user) })
}
