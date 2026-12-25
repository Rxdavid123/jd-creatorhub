export function getPublicSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!url || !key) {
    throw new Error(
      'Supabase client configuration is incomplete. Set NEXT_PUBLIC_SUPABASE_URL and either NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY.',
    )
  }

  try {
    const parsedUrl = new URL(url)
    const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(parsedUrl.hostname)
    if (parsedUrl.protocol !== 'https:' && !(parsedUrl.protocol === 'http:' && localHost)) throw new Error()
  } catch {
    throw new Error('Supabase client configuration is invalid. Check NEXT_PUBLIC_SUPABASE_URL.')
  }

  return { url, key }
}
