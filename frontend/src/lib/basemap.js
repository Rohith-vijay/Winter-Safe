// The real landscape under every map: Sentinel-2 cloudless satellite imagery (EOX, 10 m, a cloud-free mosaic of
// one year, not today's view), with OpenStreetMap labels and roads from OpenFreeMap's Liberty style on top.
// Before this the maps used a pale grey basemap plus a white snow tint, which made all of India look snow-covered.

export const SAT_TILES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/{z}/{y}/{x}.jpg'
export const SAT_ATTRIB = '<a href="https://s2maps.eu" target="_blank" rel="noreferrer">Sentinel-2 cloudless 2023 by EOX</a> (contains modified Copernicus Sentinel data 2023)'
const LIBERTY = 'https://tiles.openfreemap.org/styles/liberty'

export const satSource = () => ({ type: 'raster', tiles: [SAT_TILES], tileSize: 256, maxzoom: 15, attribution: SAT_ATTRIB })

const LIGHT_TEXT = { 'text-color': '#ffffff', 'text-halo-color': 'rgba(15,23,42,0.85)', 'text-halo-width': 1.4 }

// Liberty's filters compare feature numbers ('rank', 'ref_length') that are missing on some features, and
// MapLibre logs "Expected value to be of type number, but found null" for each. A missing value now simply
// fails the comparison: -1e9 for > and >=, 1e9 for < and <=.
const CMP = { '>': -1e9, '>=': -1e9, '<': 1e9, '<=': 1e9 }
export function nullSafe(e) {
  if (!Array.isArray(e)) return e
  if (e[0] in CMP && e.length === 3 && Array.isArray(e[1]) && e[1][0] === 'get' && typeof e[2] === 'number') {
    return [e[0], ['coalesce', e[1], CMP[e[0]]], e[2]]
  }
  return e.map(nullSafe)
}

// Satellite plus Liberty's labels and road lines. Fills (land use, water, buildings) are dropped: the imagery shows them.
export function satelliteFrom(liberty) {
  const keep = liberty.layers.filter((l) => {
    if (l.type === 'symbol') return !/one_way_arrow/.test(l.id)
    if (l.type === 'line') return l['source-layer'] === 'transportation' || l['source-layer'] === 'boundary'
    return false
  }).map((l) => {
    const out = { ...l, paint: { ...(l.paint || {}) } }
    if (l.filter) out.filter = nullSafe(l.filter)
    if (l.type === 'symbol' && l.layout?.['text-field']) Object.assign(out.paint, LIGHT_TEXT)
    if (l.type === 'line' && l['source-layer'] === 'transportation') out.paint['line-opacity'] = 0.55
    return out
  })
  const peaks = {
    id: 'peak-label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'mountain_peak', minzoom: 9,
    filter: ['has', 'name'],
    layout: { 'text-field': ['concat', '▲ ', ['get', 'name'], ['case', ['has', 'ele'], ['concat', '\n', ['to-string', ['get', 'ele']], ' m'], '']],
      'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.2] },
    paint: LIGHT_TEXT,
  }
  return {
    version: 8, glyphs: liberty.glyphs, sprite: liberty.sprite,
    sources: { sat: satSource(), openmaptiles: liberty.sources.openmaptiles },
    layers: [{ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-saturation': 0.05, 'raster-contrast': 0.08 } }, ...keep, peaks],
  }
}

let cached
// Fetched once per page. If OpenFreeMap is down, the map still shows the satellite imagery, without labels.
export function satelliteStyle() {
  if (!cached) {
    cached = fetch(LIBERTY).then((r) => r.json()).then(satelliteFrom).catch(() => ({
      version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { sat: satSource() }, layers: [{ id: 'sat', type: 'raster', source: 'sat' }],
    }))
  }
  return cached
}

// For zoomed-out maps (hero, Winter now): imagery only, no vector tiles (OpenFreeMap's low-zoom tiles are megabytes).
export const satelliteOnly = () => ({
  version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { sat: satSource() }, layers: [{ id: 'sat', type: 'raster', source: 'sat' }],
})
