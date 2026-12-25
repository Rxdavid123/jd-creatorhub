import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Content } from 'v0-cms/react'
import { cms } from '@/lib/cms'

export async function generateStaticParams() {
  const entries = await cms.getEntries('legal')
  return entries.filter(entry => entry.data.status === 'published').map(entry => ({ slug: entry.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const entry = await cms.getEntry('legal', slug)
  if (!entry || entry.data.status !== 'published') return { title: 'Page not found | JD CreatorHub' }
  return { title: `${entry.title} | JD CreatorHub`, description: entry.data.description }
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const entry = await cms.getEntry('legal', slug)
  if (!entry || entry.data.status !== 'published') notFound()

  return (
    <main className="min-h-screen bg-background px-5 py-12 text-foreground">
      <article className="mx-auto max-w-3xl">
        <Link href="/legal" className="text-sm font-medium text-primary hover:underline">Legal and trust center</Link>
        <header className="mt-8 border-b pb-6">
          <p className="text-sm text-muted-foreground">JD CreatorHub · Editable policy page</p>
          <h1 className="mt-3 text-balance text-4xl font-semibold tracking-tight">{entry.title}</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{entry.data.description}</p>
        </header>
        <div className="prose prose-slate mt-8 max-w-none dark:prose-invert [&_h2]:mt-8 [&_h2]:text-xl [&_li]:my-1 [&_p]:leading-7">
          <Content markdown={entry.body} />
        </div>
        <footer className="mt-12 border-t pt-6 text-sm text-muted-foreground">
          <p>For questions, contact the support address listed in the Contact and Support page.</p>
          <Link href="/legal/contact-support" className="mt-3 inline-block text-primary hover:underline">Contact support</Link>
        </footer>
      </article>
    </main>
  )
}
