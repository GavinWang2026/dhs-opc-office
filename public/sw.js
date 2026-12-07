const CACHE = 'opc-office-v2'
const HASHED_ASSET = /^\/assets\/.+[.-][A-Za-z0-9_-]{6,}\.[A-Za-z0-9]+$/

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['/']))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

function cacheResponse(request, response) {
  if (!response || response.status !== 200 || response.type === 'opaque') return Promise.resolve()
  return caches
    .open(CACHE)
    .then((cache) => cache.put(request, response.clone()))
    .catch(() => {})
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request)
    await cacheResponse(request, response)
    return response
  } catch {
    const cached = await caches.match(request, { ignoreSearch: true })
    const root = await caches.match('/')
    return cached || root || Response.error()
  }
}

async function cacheFirstAsset(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  await cacheResponse(request, response)
  return response
}

async function staleWhileRevalidate(event) {
  const request = event.request
  const cached = await caches.match(request)
  const network = fetch(request)
    .then(async (response) => {
      await cacheResponse(request, response)
      return response
    })
    .catch(() => null)

  if (cached) {
    event.waitUntil(network)
    return cached
  }
  return (await network) || Response.error()
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/gw') || url.pathname.startsWith('/api')) return

  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(networkFirstNavigation(request))
    return
  }

  if (url.pathname.startsWith('/assets/') && HASHED_ASSET.test(url.pathname)) {
    event.respondWith(cacheFirstAsset(request))
    return
  }

  event.respondWith(staleWhileRevalidate(event))
})
