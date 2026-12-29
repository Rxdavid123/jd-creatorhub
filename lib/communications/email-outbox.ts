import { emailTemplates } from './email-templates'
import { shouldQueueEmail } from './policies'
export { retryDisposition } from './delivery-state'

export const communicationCategories = ['orders','products','affiliates','collaborations','messages','subscriptions','support','security','announcements'] as const
export type CommunicationCategory = typeof communicationCategories[number]
export type EmailQueueResult = { queued: true; id: string } | { queued: false; reason: 'email_opted_out' | 'invalid_request' }

type AdminDatabase = {
  from(table: string): any
}

export async function enqueueCommunicationEmail(
  admin: AdminDatabase,
  input: { recipientId: string; recipientEmail: string; category: CommunicationCategory; templateKey: string; variables: Record<string, unknown>; idempotencyKey: string },
): Promise<EmailQueueResult> {
  let variableBytes = 0
  try { variableBytes = JSON.stringify(input.variables).length } catch { return { queued: false, reason: 'invalid_request' } }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.recipientId) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.recipientEmail) || input.recipientEmail.length > 320 || !communicationCategories.includes(input.category) || !emailTemplates[input.templateKey] || input.idempotencyKey.length < 1 || input.idempotencyKey.length > 200 || !input.variables || Array.isArray(input.variables) || typeof input.variables !== 'object' || variableBytes > 24000) return { queued: false, reason: 'invalid_request' }
  if (input.category !== 'security') {
    const preference = await admin.from('platform_notification_preferences').select('categories').eq('user_id', input.recipientId).maybeSingle()
    if (preference.error) throw new Error('Unable to verify email preference.')
    if (!shouldQueueEmail(input.category, preference.data)) return { queued: false, reason: 'email_opted_out' }
  }
  const result = await admin.from('platform_email_outbox').upsert({
    recipient_id: input.recipientId,
    recipient_email: input.recipientEmail.trim().toLowerCase(),
    category: input.category,
    template_key: input.templateKey,
    variables: input.variables,
    idempotency_key: input.idempotencyKey,
    status: 'pending',
    next_attempt_at: new Date().toISOString(),
  }, { onConflict: 'idempotency_key', ignoreDuplicates: true }).select('id').maybeSingle()
  if (result.error) throw new Error('Unable to queue email communication.')
  if (result.data?.id) return { queued: true, id: result.data.id }
  const existing = await admin.from('platform_email_outbox').select('id').eq('idempotency_key', input.idempotencyKey).single()
  if (existing.error) throw new Error('Unable to resolve idempotent email queue request.')
  return { queued: true, id: existing.data.id }
}
