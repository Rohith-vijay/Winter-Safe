export const BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000'
export const IS_LOCAL = /localhost|127\.0\.0\.1/.test(BASE)

export async function api(path, { method = 'GET', body } = {}) {
  let r
  try {
    r = await fetch(BASE + path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('Cannot reach the Winter Safe service. Check your connection and try again.')
  }
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.error || `The service answered with an error (${r.status}).`)
  return data
}

// Any screen that creates or approves a card tells the shell, which refreshes counts on Today and in the sidebar.
export const cardsChanged = () => window.dispatchEvent(new Event('ws:cards'))

// Phone photos are large; the measurement only needs ~1280 px, so shrink before upload.
export function fileToDataUrl(file, maxSide = 1280) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const s = Math.min(1, maxSide / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * s)
      c.height = Math.round(img.height * s)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(img.src)
      resolve({ dataUrl: c.toDataURL('image/jpeg', 0.92), width: c.width, height: c.height })
    }
    img.onerror = () => reject(new Error('That file could not be read as a photo.'))
    img.src = URL.createObjectURL(file)
  })
}
