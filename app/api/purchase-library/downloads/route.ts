import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { adminClient } from '@/lib/courses'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const BUCKET = 'product-files'
const SIGNED_URL_SECONDS = 60

export async function POST(request: Request) {
  const session = await (await createClient()).auth.getUser()
  const user = session.data.user
  if (!user || !user.email_confirmed_at) return NextResponse.json({ error: 'Sign in with a confirmed email to access purchases.' }, { status: 401 })

  const body = await request.json().catch(() => null)
  const orderId = typeof body?.orderId === 'string' ? body.orderId : ''
  const productId = typeof body?.productId === 'string' ? body.productId : ''
  if (!UUID.test(orderId) || !UUID.test(productId)) return NextResponse.json({ error: 'Invalid purchase reference.' }, { status: 400 })

  try {
    const client = adminClient()
    const [{ data: order }, { data: item }] = await Promise.all([
      client.from('orders').select('id,created_at,status').eq('id', orderId).eq('customer_user_id', user.id).maybeSingle(),
      client.from('order_items').select('product_id').eq('order_id', orderId).eq('product_id', productId).maybeSingle(),
    ])
    if (!order || !item || order.status === 'cancelled') return NextResponse.json({ error: 'This purchase is not eligible for download.' }, { status: 403 })

    const { data: files, error: filesError } = await client.from('product_files')
      .select('id,original_filename,mime_type,storage_path,max_downloads_per_order,version_number')
      .eq('product_id', productId).eq('is_current', true).order('created_at', { ascending: true })
    if (filesError) return NextResponse.json({ error: 'Unable to load purchased files.' }, { status: 500 })
    if (!files?.length) return NextResponse.json({ downloads: [] }, { headers: { 'Cache-Control': 'no-store' } })

    const downloads = []
    for (const file of files) {
      const { data: allowed, error: authorizationError } = await client.rpc('authorize_digital_product_download', {
        p_order_id: orderId,
        p_product_id: productId,
        p_file_id: file.id,
        p_customer_user_id: user.id,
      })
      if (authorizationError) return NextResponse.json({ error: 'Download authorization is unavailable.' }, { status: 503 })
      if (allowed !== true) continue
      const { data: signed, error: signingError } = await client.storage.from(BUCKET)
        .createSignedUrl(file.storage_path, SIGNED_URL_SECONDS, { download: file.original_filename })
      if (signingError || !signed?.signedUrl) return NextResponse.json({ error: 'Unable to prepare a secure download.' }, { status: 500 })
      downloads.push({ id: file.id, name: file.original_filename, mimeType: file.mime_type, version: file.version_number, url: signed.signedUrl, expiresIn: SIGNED_URL_SECONDS })
    }

    return NextResponse.json({ downloads }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Unable to prepare a secure download.' }, { status: 500 })
  }
}
