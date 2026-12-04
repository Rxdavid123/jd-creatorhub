import { createClient } from '@supabase/supabase-js'

const usage = `Usage:
  node scripts/platform-super-admin.mjs grant <existing-user-uuid> --confirm
  node scripts/platform-super-admin.mjs revoke <existing-user-uuid> --confirm

Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the local process environment.
This utility is manual only; it is not an application route or package script.`

const [action, userId, confirmation, ...extraArguments] = process.argv.slice(2)
const userIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function printUsage(message) {
  if (message) console.error(message)
  console.error(usage)
  process.exitCode = 1
}

function isMetadataObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function main() {
  if (action === '--help' || action === '-h') {
    console.log(usage)
    return
  }

  if (!['grant', 'revoke'].includes(action) || !userIdPattern.test(userId || '') || confirmation !== '--confirm' || extraArguments.length > 0) {
    printUsage('Provide an explicit action, an existing user UUID, and --confirm.')
    return
  }

  const supabaseUrl = process.env.SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceRoleKey) {
    printUsage('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be provided by a trusted local environment.')
    return
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  })

  const { data: lookup, error: lookupError } = await supabase.auth.admin.getUserById(userId)
  if (lookupError || !lookup.user) {
    printUsage('Could not verify an existing Supabase user for the supplied UUID.')
    return
  }

  const currentAppMetadata = isMetadataObject(lookup.user.app_metadata) ? lookup.user.app_metadata : {}
  const currentRole = currentAppMetadata.platform_role
  if (action === 'grant' && currentRole === 'super_admin') {
    console.log(`Verified: ${userId} already has app_metadata.platform_role=super_admin.`)
    return
  }
  if (action === 'revoke' && currentRole !== 'super_admin') {
    console.log(`Verified: ${userId} does not have app_metadata.platform_role=super_admin; no change made.`)
    return
  }

  const nextAppMetadata = {
    ...currentAppMetadata,
    platform_role: action === 'grant' ? 'super_admin' : null,
  }
  const { error: updateError } = await supabase.auth.admin.updateUserById(userId, {
    app_metadata: nextAppMetadata,
  })
  if (updateError) {
    printUsage(`Supabase did not accept the ${action} operation for ${userId}.`)
    return
  }

  const { data: verification, error: verificationError } = await supabase.auth.admin.getUserById(userId)
  if (verificationError || !verification.user) {
    printUsage(`The ${action} operation was submitted for ${userId}, but its result could not be verified. Check the account before retrying.`)
    return
  }

  const verifiedRole = isMetadataObject(verification.user.app_metadata)
    ? verification.user.app_metadata.platform_role
    : undefined
  const verified = action === 'grant'
    ? verifiedRole === 'super_admin'
    : verifiedRole !== 'super_admin'

  if (!verified) {
    printUsage(`The ${action} operation for ${userId} did not pass verification.`)
    return
  }

  const result = action === 'grant' ? 'has' : 'no longer has'
  console.log(`Verified: ${userId} ${result} app_metadata.platform_role=super_admin.`)
}

main().catch(() => {
  console.error('Bootstrap operation failed. Check Supabase connectivity and the supplied user UUID; no credentials were printed.')
  process.exitCode = 1
})
