import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { ProductData } from '@/components/supabase-store-features'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug: rawSlug } = await params
  const slug = decodeURIComponent(rawSlug).toLowerCase()

  try {
    const client = await createClient()
    const { data: product } = await client.from('products')
      .select('name,description,stores!inner(store_name)')
      .eq('slug', slug).eq('status', 'published').eq('stores.is_published', true).maybeSingle()
    if (!product) return { title: 'Product not found | JD CreatorHub', robots: { index: false, follow: false } }
    const storeName = product.stores?.[0]?.store_name || 'Creator'
    const description = product.description?.trim().slice(0, 160) || `Explore ${product.name} from ${storeName} on JD CreatorHub.`
    const title = `${product.name} by ${storeName} | JD CreatorHub`
    return { title, description, openGraph: { title, description, type: 'website' } }
  } catch {
    return { title: 'Digital product | JD CreatorHub' }
  }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return <ProductData slug={decodeURIComponent(slug)} />
}
