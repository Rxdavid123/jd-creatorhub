import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import test from 'node:test'

const manifest = (await import('../app/manifest.ts')).default()
const serviceWorkerSource = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8')
const navigationSource = await readFile(new URL('../components/dashboard/mobile-navigation.tsx', import.meta.url), 'utf8')
const offlinePage = await readFile(new URL('../public/offline.html', import.meta.url), 'utf8')

function createWorkerHarness(networkFetch = async () => new Response('network', { status: 200 })) {
  const listeners = new Map()
  const entries = new Map()
  const cache = {
    add: async (url) => entries.set(url, new Response('offline shell', { status: 200 })),
    match: async (request) => {
      const response = entries.get(typeof request === 'string' ? request : request.url)
      return response?.clone()
    },
    put: async (request, response) => entries.set(request.url, response),
  }
  const caches = {
    open: async () => cache,
    match: async (request) => cache.match(request),
    keys: async () => ['jd-creatorhub-shell-v0'],
    delete: async () => true,
  }
  const self = {
    location: { origin: 'https://creator.example' },
    clients: { claim: async () => undefined },
    addEventListener: (name, listener) => listeners.set(name, listener),
    skipWaiting: async () => undefined,
  }
  const context = { self, caches, fetch: networkFetch, URL, Response, Promise }
  vm.runInNewContext(serviceWorkerSource, context)
  return { listeners, entries, cache }
}

test('manifest defines a standalone JD CreatorHub app and branded icon', () => {
  assert.equal(manifest.name, 'JD CreatorHub')
  assert.equal(manifest.short_name, 'CreatorHub')
  assert.equal(manifest.start_url, '/dashboard')
  assert.equal(manifest.display, 'standalone')
  assert.ok(manifest.icons.some((icon) => icon.src === '/pwa-icon.svg' && icon.purpose.includes('maskable')))
})

test('mobile navigation exposes the key creator routes and an accessible secondary menu', () => {
  assert.match(navigationSource, /Primary mobile navigation/)
  for (const href of ['/dashboard', '/dashboard/orders', '/dashboard/products', '/dashboard/ai-studio', '/dashboard/ai-assistant', '/dashboard/communications']) {
    assert.ok(navigationSource.includes(href), `expected mobile navigation to include ${href}`)
  }
  assert.match(navigationSource, /aria-expanded=/)
  assert.match(navigationSource, /aria-label="Open more workspace navigation"/)
  assert.match(navigationSource, /<dialog ref=\{dialogRef\}/)
  assert.match(navigationSource, /dialog\.showModal\(\)/)
})

test('offline shell contains no account data and explains private-data restrictions', () => {
  assert.match(offlinePage, /private creator, customer, order, and payment information is not available offline/i)
  assert.doesNotMatch(offlinePage, /localStorage|sessionStorage|service_role|access_token/i)
})

test('service worker precaches only the generic offline page and never handles API responses', async () => {
  const { listeners, entries, cache } = createWorkerHarness()
  let installPromise
  listeners.get('install')({ waitUntil: (promise) => { installPromise = promise } })
  await installPromise
  assert.deepEqual([...entries.keys()], ['/offline.html'])

  let intercepted = false
  listeners.get('fetch')({
    request: { method: 'GET', url: 'https://creator.example/api/communications/notifications', mode: 'cors' },
    respondWith: () => { intercepted = true },
  })
  assert.equal(intercepted, false)
  assert.equal(entries.size, 1)
  assert.equal(typeof cache.put, 'function')
})

test('offline navigation returns only the generic fallback and never stores private routes', async () => {
  const { listeners, entries } = createWorkerHarness(async () => { throw new Error('offline') })
  let installPromise
  listeners.get('install')({ waitUntil: (promise) => { installPromise = promise } })
  await installPromise

  for (const url of [
    'https://creator.example/dashboard/orders',
    'https://creator.example/auth/callback?code=private-session-code',
  ]) {
    let responsePromise
    listeners.get('fetch')({
      request: { method: 'GET', url, mode: 'navigate' },
      respondWith: (promise) => { responsePromise = promise },
    })
    const result = await responsePromise
    assert.equal(await result.text(), 'offline shell')
  }

  assert.deepEqual([...entries.keys()], ['/offline.html'])
})
