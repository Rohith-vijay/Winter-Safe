// Winter Safe service worker.
// Keeps the app shell, the last trip plans and the SOS screen (numbers, steps) usable with no network.
// Calls to 112 / 108 and the SMS / WhatsApp hand-off are phone features, so they work offline too.
const SHELL = 'ws-shell-v1'
const DATA = 'ws-data-v1'
const CORE = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, DATA].includes(k)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()))
})

const networkFirst = async (req, cacheName) => {
  const cache = await caches.open(cacheName)
  try {
    const res = await fetch(req)
    if (res.ok) cache.put(req, res.clone())
    return res
  } catch {
    const hit = await cache.match(req)
    if (hit) return hit
    throw new Error('offline')
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return                      // SOS POSTs: the page has its own offline fallback
  const url = new URL(req.url)
  if (req.mode === 'navigate') {
    e.respondWith(networkFirst(req, SHELL).catch(() => caches.match('/index.html')))
    return
  }
  if (url.origin === location.origin && url.pathname.startsWith('/assets/')) {
    // Hashed build files never change: cache first.
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone()
      caches.open(SHELL).then((c) => c.put(req, copy))
      return res
    })))
    return
  }
  if (/\/(trips|reports|cards)(\/|\?|$)/.test(url.pathname)) {
    e.respondWith(networkFirst(req, DATA))              // last plan stays readable offline
  }
})
