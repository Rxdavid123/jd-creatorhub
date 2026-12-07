export const providerInvoiceWindow = 25

const knownProviderStatuses = new Set([
  'created',
  'authenticated',
  'active',
  'pending',
  'halted',
  'paused',
  'cancelled',
  'completed',
  'expired',
])

export type ProviderSubscriptionSnapshot = {
  status: string
  cancelAtCycleEnd: boolean
  cycleEndSeconds: number | null
}

export type ProviderSubscriptionReading =
  | { ok: true; snapshot: ProviderSubscriptionSnapshot }
  | { ok: false; reason: 'subscription_mismatch' | 'plan_mismatch' | 'malformed' }

export type LocalSubscriptionContext = {
  hasSubscriptionRow: boolean
  localStatus: string | null
  localPeriodEndMs: number | null
}

export type ProviderSyncAction =
  | { type: 'set_cancel_requested'; cancelAtPeriodEnd: boolean }
  | { type: 'finish'; finalStatus: 'canceled' | 'expired' }
  | { type: 'record_failure'; final: boolean }
  | { type: 'mark_authenticated' }
  | { type: 'reconcile_invoices' }

export type ProviderInvoiceCandidate = {
  invoiceId: string
  paymentId: string
  billingStartSeconds: number
  billingEndSeconds: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function readProviderSubscription(
  entity: unknown,
  expected: { subscriptionId: string; planId: string },
): ProviderSubscriptionReading {
  if (!isRecord(entity)) return { ok: false, reason: 'malformed' }
  if (entity.id !== expected.subscriptionId) return { ok: false, reason: 'subscription_mismatch' }
  if (entity.plan_id !== expected.planId) return { ok: false, reason: 'plan_mismatch' }
  if (typeof entity.status !== 'string' || !knownProviderStatuses.has(entity.status)) return { ok: false, reason: 'malformed' }

  const cancelFlag = entity.cancel_at_cycle_end
  if (typeof cancelFlag !== 'boolean' && cancelFlag !== 0 && cancelFlag !== 1) return { ok: false, reason: 'malformed' }

  const cycleEnd = entity.current_end
  const hasCycleEnd = cycleEnd !== undefined && cycleEnd !== null
  if (hasCycleEnd && !isPositiveSafeInteger(cycleEnd)) return { ok: false, reason: 'malformed' }

  return {
    ok: true,
    snapshot: {
      status: entity.status,
      cancelAtCycleEnd: cancelFlag === true || cancelFlag === 1,
      cycleEndSeconds: hasCycleEnd ? cycleEnd : null,
    },
  }
}

function canReconcileInvoices(local: LocalSubscriptionContext) {
  return local.hasSubscriptionRow
    && (local.localStatus === 'active' || local.localStatus === 'past_due')
    && local.localPeriodEndMs !== null
}

export function planProviderSyncActions(
  snapshot: ProviderSubscriptionSnapshot,
  local: LocalSubscriptionContext,
  nowMs: number,
): ProviderSyncAction[] {
  const cancelFlagAction: ProviderSyncAction[] = local.hasSubscriptionRow
    ? [{ type: 'set_cancel_requested', cancelAtPeriodEnd: snapshot.cancelAtCycleEnd }]
    : []
  const localPeriodEnded = local.localPeriodEndMs !== null && local.localPeriodEndMs <= nowMs

  switch (snapshot.status) {
    case 'authenticated':
      return [{ type: 'mark_authenticated' }]
    case 'active':
      return [
        ...cancelFlagAction,
        ...(canReconcileInvoices(local) ? [{ type: 'reconcile_invoices' as const }] : []),
      ]
    case 'pending':
      return [{ type: 'record_failure', final: false }, ...cancelFlagAction]
    case 'halted':
      return [
        { type: 'record_failure', final: true },
        ...cancelFlagAction,
        ...(local.hasSubscriptionRow && localPeriodEnded ? [{ type: 'finish' as const, finalStatus: 'expired' as const }] : []),
      ]
    case 'cancelled': {
      const cycleEndMs = snapshot.cycleEndSeconds === null ? null : snapshot.cycleEndSeconds * 1000
      const cancellationScheduledForFuture = snapshot.cancelAtCycleEnd && cycleEndMs !== null && cycleEndMs > nowMs
      if (cancellationScheduledForFuture && local.hasSubscriptionRow) {
        return [{ type: 'set_cancel_requested', cancelAtPeriodEnd: true }]
      }
      return [{ type: 'finish', finalStatus: 'canceled' }]
    }
    case 'completed':
    case 'expired':
      return [{ type: 'finish', finalStatus: 'expired' }]
    default:
      return []
  }
}

export function selectUnpaidPeriodInvoices(
  response: unknown,
  subscriptionId: string,
  localPeriodEndMs: number,
): { candidates: ProviderInvoiceCandidate[]; truncated: boolean } {
  const record = isRecord(response) ? response : {}
  const items = Array.isArray(record.items) ? record.items : []
  const truncated = typeof record.count === 'number' && record.count >= providerInvoiceWindow

  const candidates: ProviderInvoiceCandidate[] = []
  for (const item of items) {
    if (!isRecord(item) || item.status !== 'paid') continue
    if (item.subscription_id !== undefined && item.subscription_id !== subscriptionId) continue
    if (typeof item.id !== 'string' || !/^inv_[A-Za-z0-9]+$/.test(item.id)) continue
    if (typeof item.payment_id !== 'string' || !/^pay_[A-Za-z0-9]+$/.test(item.payment_id)) continue

    const billingStart = item.billing_start
    const billingEnd = item.billing_end
    if (!isPositiveSafeInteger(billingStart) || !isPositiveSafeInteger(billingEnd) || billingEnd <= billingStart) continue
    if (billingStart * 1000 < localPeriodEndMs) continue

    candidates.push({
      invoiceId: item.id,
      paymentId: item.payment_id,
      billingStartSeconds: billingStart,
      billingEndSeconds: billingEnd,
    })
  }

  candidates.sort((a, b) => a.billingStartSeconds - b.billingStartSeconds)
  return { candidates, truncated }
}

export function describeSyncOutcome(summary: { applied: number; blocked: number; truncated: boolean }): string {
  const parts: string[] = []
  if (summary.blocked > 0) {
    parts.push('Some provider payments could not be verified yet, so their billing records were left unchanged.')
  } else if (summary.applied > 0) {
    parts.push(`Subscription status refreshed. ${summary.applied} verified payment${summary.applied === 1 ? ' was' : 's were'} recorded.`)
  } else {
    parts.push('Subscription status is up to date.')
  }
  if (summary.truncated) parts.push(`Only the ${providerInvoiceWindow} most recent provider invoices were checked.`)
  return parts.join(' ')
}
