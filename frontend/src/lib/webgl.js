// True when the browser can draw WebGL. The plan screen uses the flat Leaflet map when this is false.
export function hasWebGL(doc = typeof document !== 'undefined' ? document : null) {
  try {
    const c = doc?.createElement('canvas')
    return !!(c && (c.getContext('webgl2') || c.getContext('webgl')))
  } catch { return false }
}
