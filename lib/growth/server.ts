import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const NO_STORE = { 'Cache-Control': 'no-store' }
export const campaignTypes = ['product', 'course', 'membership', 'booking'] as const
export const campaignChannels = ['email', 'whatsapp', 'multi'] as const
export const campaignStatuses = ['draft', 'scheduled', 'active', 'paused', 'archived'] as const
export const workflowTriggers = ['new_order', 'repeat_purchase', 'inactive_customer', 'abandoned_checkout'] as const
export const workflowActions = ['create_campaign_draft', 'prepare_whatsapp', 'prepare_email', 'dashboard_notification'] as const

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  return origin !== null && origin === new URL(request.url).origin
}

export async function getGrowthUser() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return { supabase, user }
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE })
}

export async function readJson(request: Request, maxLength = 16_000): Promise<Record<string, unknown> | null> {
  if (!isSameOrigin(request)) return null
  const raw = await request.text()
  if (raw.length > maxLength) return null
  try {
    const value: unknown = JSON.parse(raw)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch {
    return null
  }
}

export function isShortText(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max
}

export function isOptionalDate(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)))
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
