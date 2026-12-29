import Link from 'next/link'
import { cms } from '@/lib/cms'

export const metadata = {
  title: 'Legal and Trust Center | JD CreatorHub',
  description: 'Terms, privacy, refund, digital license, intellectual property, and support information for JD CreatorHub.',
}

export default async function LegalIndexPage() {
  const entries = (await cms.getEntries('legal')).filter(entry => entry.data.status === 'published')
  return (
    <main className="min-h-screen bg-background px-5 py-12 text-foreground">
      <section className="mx-auto max-w-3xl">
        <Link href="/" className="text-sm font-semibold text-primary hover:underline">JD CreatorHub</Link>
        <header className="mt-10">
          <p className="text-sm font-medium text-primary">Trust and transparency</p>
          <h1 className="mt-2 text-balance text-4xl font-semibold tracking-tight">Legal and support</h1>
          <p className="mt-4 max-w-2xl text-pretty leading-relaxed text-muted-foreground">Review the terms, privacy information, refund conditions, and license before buying or selling digital products.</p>
        </header>
        <ul className="mt-8 divide-y rounded-2xl border bg-card">
          {entries.map(entry => (
            <li key={entry.slug}>
              <Link href={`/legal/${entry.slug}`} className="flex items-center justify-between gap-4 p-5 hover:bg-muted/50">
                <span><span className="block font-medium">{entry.title}</span><span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{entry.data.description}</span></span>
                <span aria-hidden="true" className="text-primary">→</span>
              </Link>
            </li>
          ))}
        </ul>
        {!entries.length && <p className="mt-8 rounded-xl border border-dashed p-6 text-sm text-muted-foreground">Legal content is being prepared. Please contact support before completing a purchase.</p>}
      </section>
    </main>
  )
}
