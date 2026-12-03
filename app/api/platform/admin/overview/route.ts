import { NextResponse } from 'next/server'
import { getPlatformAdminOverview, getPlatformUserContext, userCanManagePlatform } from '@/lib/platform-subscription-server'

export async function GET() {
  const { supabase, user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!userCanManagePlatform(user)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })

  const result = await getPlatformAdminOverview(supabase)
  if (result.error) return NextResponse.json({ error: 'Unable to load platform administration data.' }, { status: 503 })
  return NextResponse.json(result.data)
}
