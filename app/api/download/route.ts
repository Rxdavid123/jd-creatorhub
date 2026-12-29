import { NextResponse } from 'next/server'
import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const BUCKET = 'product-files'
const SIGNED_URL_SECONDS = 60

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Server configuration is incomplete.')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const token = url.searchParams.get('token') || ''
  const productId = url.searchParams.get('productId') || ''
  if (!/^[a-f0-9]{64}$/i.test(token) || !/^[0-9a-f-]{36}$/.test(productId)) {
    return NextResponse.json({ error: 'Download authorization is invalid.' }, { status: 400 })
  }

  try {
    const client = admin()
    const tokenHash = hashToken(token)
    const { data: files, error: filesError } = await client
      .from('product_files')
      .select('id,original_filename,mime_type,storage_path')
      .eq('product_id', productId)
      .eq('is_current', true)
      .order('created_at', { ascending: true })
    if (filesError) return NextResponse.json({ error: 'Unable to load the purchased files.' }, { status: 500 })

    const downloads = []
    for (const file of files || []) {
      const { data: allowed, error: authorizationError } = await client.rpc('authorize_guest_digital_product_download', {
        p_token_hash: tokenHash,
        p_product_id: productId,
        p_file_id: file.id,
      })
      if (authorizationError) return NextResponse.json({ error: 'Download authorization is unavailable.' }, { status: 503 })
      if (allowed !== true) continue
      const { data: signed, error: signedError } = await client.storage.from(BUCKET).createSignedUrl(file.storage_path, SIGNED_URL_SECONDS, { download: file.original_filename })
      if (signedError || !signed?.signedUrl) return NextResponse.json({ error: 'Unable to prepare a secure download.' }, { status: 500 })
      downloads.push({ id: file.id, name: file.original_filename, mimeType: file.mime_type, url: signed.signedUrl, expiresIn: SIGNED_URL_SECONDS })
    }
    if (!downloads.length) return NextResponse.json({ error: 'Download authorization is invalid, expired, or exhausted.' }, { status: 403 })

    return NextResponse.json({ downloads }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Unable to prepare a secure download.' }, { status: 500 })
  }
}
