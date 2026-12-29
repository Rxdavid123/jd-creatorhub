import assert from 'node:assert/strict'
import test from 'node:test'

const { ADMIN_USER_ID_PATTERN, calculateVerifiedRevenue, parseAdminReason, parseDateRangeDays, publicAdminUser } = await import('../lib/admin/operations.ts')

test('admin revenue keeps verified creator and platform amounts distinct by currency', () => {
  const revenue = calculateVerifiedRevenue([
    { amount_minor: '1250', status: 'captured', currency: 'INR' },
    { amount_minor: 100, status: 'failed', currency: 'INR' },
    { amount_minor: 9900, status: 'authorized', currency: 'USD' },
  ], [
    { amount_minor: 400, status: 'paid', currency: 'INR' },
    { amount_minor: 50, status: 'refunded', currency: 'INR' },
    { amount_minor: 200, status: 'pending', currency: 'USD' },
  ])
  assert.deepEqual(revenue, [
    { currency: 'INR', creatorGrossMinor: 1250, platformCollectedMinor: 400, refundsMinor: 50, failedCreatorPayments: 1 },
    { currency: 'USD', creatorGrossMinor: 0, platformCollectedMinor: 0, refundsMinor: 0, failedCreatorPayments: 0 },
  ])
})

test('admin input validators constrain IDs, reasons, and date ranges', () => {
  assert.equal(ADMIN_USER_ID_PATTERN.test('f8e02d4e-7149-4e3e-9d9f-8a28d7621d21'), true)
  assert.equal(ADMIN_USER_ID_PATTERN.test('not-an-id'), false)
  assert.equal(parseAdminReason('  reviewed identity mismatch  '), 'reviewed identity mismatch')
  assert.equal(parseAdminReason('no'), null)
  assert.equal(parseAdminReason('x'.repeat(1001)), null)
  assert.equal(parseDateRangeDays('7'), 7)
  assert.equal(parseDateRangeDays('365'), 30)
})

test('public admin user projection excludes unneeded auth metadata', () => {
  const result = publicAdminUser({
    id: 'user-id', email: 'creator@example.test', created_at: '2026-01-01T00:00:00.000Z',
    last_sign_in_at: '2026-01-05T00:00:00.000Z', banned_until: '2099-01-01T00:00:00.000Z',
    app_metadata: { platform_role: 'super_admin', provider: 'email', access_token: 'must-not-leak' },
    user_metadata: { first_name: 'Mira', last_name: 'Lane', private_note: 'must-not-leak' },
  })
  assert.deepEqual(result, {
    id: 'user-id', email: 'creator@example.test', displayName: 'Mira Lane', createdAt: '2026-01-01T00:00:00.000Z',
    lastSignInAt: '2026-01-05T00:00:00.000Z', suspended: true, isSuperAdmin: true,
  })
})
