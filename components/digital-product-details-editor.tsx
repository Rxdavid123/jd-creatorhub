'use client'

import { useEffect, useState } from 'react'
import { Loader2, Save } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

const categories = [
  ['canva_graphic_templates', 'Canva and graphic design templates'],
  ['digital_planners', 'Digital and printable planners'],
  ['ebooks_workbooks', 'E-books, guides and workbooks'],
  ['notion_templates', 'Notion templates and productivity systems'],
  ['ai_prompt_packs', 'AI prompt packs'],
  ['resume_templates', 'Resume and CV templates'],
  ['social_media_kits', 'Social media templates and kits'],
  ['website_assets', 'Website templates and digital assets'],
  ['courses_learning', 'Courses and learning materials'],
  ['business_tools', 'Spreadsheets and business tools'],
  ['stock_assets', 'Stock photography and design resources'],
  ['bundles', 'Digital bundles and collections'],
  ['other', 'Other digital products'],
] as const

const field = 'mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring'
const initial = { category: 'other', tags: '', preview_gallery: '', license_type: 'personal', license_terms: '', copyright_notice: '', customer_instructions: '', seo_title: '', seo_description: '', localized_content: '{}', available_countries: '*', regional_prices: '{}' }

export function DigitalProductDetailsEditor({ productId }: { productId: string }) {
  const [form, setForm] = useState(initial)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    createClient().from('digital_product_details').select('*').eq('product_id', productId).maybeSingle().then(({ data, error: loadError }) => {
      if (!active) return
      if (loadError) setError('Unable to load digital product details.')
      if (data) setForm({
        category: data.category,
        tags: (data.tags || []).join(', '),
        preview_gallery: (data.preview_gallery || []).join('\n'),
        license_type: data.license_type,
        license_terms: data.license_terms,
        copyright_notice: data.copyright_notice,
        customer_instructions: data.customer_instructions,
        seo_title: data.seo_title || '',
        seo_description: data.seo_description || '',
        localized_content: JSON.stringify(data.localized_content || {}, null, 2),
        available_countries: (data.available_countries || ['*']).join(', '),
        regional_prices: JSON.stringify(data.regional_prices || {}, null, 2),
      })
      setLoading(false)
    })
    return () => { active = false }
  }, [productId])

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    let localizedContent: unknown
    let regionalPrices: unknown
    try {
      localizedContent = JSON.parse(form.localized_content)
      regionalPrices = JSON.parse(form.regional_prices)
      if (!localizedContent || Array.isArray(localizedContent) || typeof localizedContent !== 'object' || !regionalPrices || Array.isArray(regionalPrices) || typeof regionalPrices !== 'object') throw new Error()
    } catch {
      setError('Localized content and regional prices must each be valid JSON objects.')
      setSaving(false)
      return
    }
    const payload = {
      product_id: productId,
      category: form.category,
      tags: [...new Set(form.tags.split(',').map(value => value.trim()).filter(Boolean))],
      preview_gallery: form.preview_gallery.split('\n').map(value => value.trim()).filter(Boolean),
      license_type: form.license_type,
      license_terms: form.license_terms.trim(),
      copyright_notice: form.copyright_notice.trim(),
      customer_instructions: form.customer_instructions.trim(),
      seo_title: form.seo_title.trim() || null,
      seo_description: form.seo_description.trim() || null,
      localized_content: localizedContent,
      available_countries: [...new Set(form.available_countries.split(',').map(value => value.trim().toUpperCase()).filter(Boolean))],
      regional_prices: regionalPrices,
      updated_at: new Date().toISOString(),
    }
    const { error: saveError } = await createClient().from('digital_product_details').upsert(payload, { onConflict: 'product_id' })
    if (saveError) setError('Unable to save details. Check country codes, tags, and secure preview image URLs.')
    else setNotice('Digital product details saved.')
    setSaving(false)
  }

  function update(key: keyof typeof form, value: string) { setForm(current => ({ ...current, [key]: value })) }
  if (loading) return <div className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm text-muted-foreground"><Loader2 size={15} className="animate-spin" /> Loading catalog details…</div>

  return <form onSubmit={save} className="space-y-4 rounded-2xl border bg-card p-5">
    <div><h3 className="font-semibold">Digital product details</h3><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Set discoverability, licensing, regional availability, and localized storefront copy. Regional price objects use verified minor units and ISO currency codes; checkout rates are not inferred.</p></div>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">{notice}</p>}
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-medium">Category<select className={field} value={form.category} onChange={event => update('category', event.target.value)}>{categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="text-sm font-medium">Tags, comma separated<input className={field} value={form.tags} onChange={event => update('tags', event.target.value)} placeholder="planner, productivity" /></label>
      <label className="text-sm font-medium">License type<select className={field} value={form.license_type} onChange={event => update('license_type', event.target.value)}><option value="personal">Personal use</option><option value="commercial">Commercial use</option><option value="extended_commercial">Extended commercial use</option><option value="creator_defined">Creator-defined</option></select></label>
      <label className="text-sm font-medium">Copyright notice<input className={field} value={form.copyright_notice} onChange={event => update('copyright_notice', event.target.value)} maxLength={500} /></label>
    </div>
    <label className="block text-sm font-medium">License terms<textarea className="mt-1 min-h-24 w-full rounded-lg border border-input bg-background p-3 text-sm" value={form.license_terms} onChange={event => update('license_terms', event.target.value)} maxLength={8000} /></label>
    <label className="block text-sm font-medium">Customer instructions<textarea className="mt-1 min-h-20 w-full rounded-lg border border-input bg-background p-3 text-sm" value={form.customer_instructions} onChange={event => update('customer_instructions', event.target.value)} maxLength={8000} /></label>
    <label className="block text-sm font-medium">Preview gallery URLs, one HTTPS URL per line<textarea className="mt-1 min-h-20 w-full rounded-lg border border-input bg-background p-3 text-sm" value={form.preview_gallery} onChange={event => update('preview_gallery', event.target.value)} placeholder="https://…" /></label>
    <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">SEO title<input className={field} value={form.seo_title} onChange={event => update('seo_title', event.target.value)} maxLength={160} /></label><label className="text-sm font-medium">SEO description<input className={field} value={form.seo_description} onChange={event => update('seo_description', event.target.value)} maxLength={320} /></label></div>
    <label className="block text-sm font-medium">Available countries (ISO 3166-1 alpha-2, comma separated; * means all)<input className={field} value={form.available_countries} onChange={event => update('available_countries', event.target.value)} placeholder="IN, US, GB" /></label>
    <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">Localized content (JSON object)<textarea className="mt-1 min-h-28 w-full rounded-lg border border-input bg-background p-3 font-mono text-xs" value={form.localized_content} onChange={event => update('localized_content', event.target.value)} /></label><label className="text-sm font-medium">Regional prices (JSON object; minor units)<textarea className="mt-1 min-h-28 w-full rounded-lg border border-input bg-background p-3 font-mono text-xs" value={form.regional_prices} onChange={event => update('regional_prices', event.target.value)} /></label></div>
    <button disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save details</button>
  </form>
}
