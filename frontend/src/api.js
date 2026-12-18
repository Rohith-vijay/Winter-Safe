const BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000'

export async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json()
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`)
  return data
}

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
      resolve({ dataUrl: c.toDataURL('image/jpeg', 0.92), width: c.width, height: c.height })
    }
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}
