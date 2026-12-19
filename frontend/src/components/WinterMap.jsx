import React, { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import { satelliteStyle } from '../lib/basemap.js'
import 'maplibre-gl/dist/maplibre-gl.css'
import { COLOR } from '../lib/colors.js'

// A winter map in 3D: an open light basemap (OpenFreeMap Positron, no key, no cost), terrain from the public
// Terrain Tiles on AWS Open Data (Terrarium PNG), hillshade, sky and haze, and the trip's zones drawn on the road.
// Lazy-loaded by Plan.jsx; Plan falls back to the Leaflet 2D map when WebGL is unavailable.

export const STYLE = 'https://tiles.openfreemap.org/styles/liberty'   // labels only; the base is satellite (lib/basemap.js)
export const DEM = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'
// Above this the terrain gets a white tone. Illustrative, not observed snow cover (the legend says so).
export const SNOW_TONE_M = 2500

// One style per zone. Colour is never the only cue: width, dash and the legend icon differ too.
export const ZONE_STYLE = {
  danger: { color: COLOR.avoid, width: 9 },
  skid: { color: '#2563eb', width: 5, dash: [0.6, 1.6] },
  slow: { color: '#b45309', width: 5, dash: [2, 1.5] },
  fog: { color: '#64748b', width: 30, blur: 8, opacity: 0.45 },
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export function webglOK() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch { return false }
}

const fc = (features) => ({ type: 'FeatureCollection', features })

function routeFeatures(plan, hour, playback) {
  if (playback?.stretches?.length) {
    return playback.stretches.map((s, i) => ({
      type: 'Feature', id: i,
      properties: { level: s.level === 'high' ? 'avoid' : s.level === 'none' ? 'go' : s.level === 'caution' ? 'caution' : (s.level || 'go'),
        zones: s.zones.join(' '), speed: speedOf(s.zones) },
      geometry: { type: 'LineString', coordinates: s.path },
    }))
  }
  const pts = plan.route.map((r) => [r[1], r[0]])
  const lv = hour?.level || 'go'
  return [{ type: 'Feature', properties: { level: lv, zones: '', speed: '' }, geometry: { type: 'LineString', coordinates: pts } }]
}

const SLOW_KMH = { skid: 15, sharp_bend: 20, fog: 20, shaded_cold: 25, steep: 30 }
function speedOf(zones) {
  const v = zones.map((z) => SLOW_KMH[z]).filter(Boolean)
  return v.length && !zones.includes('danger') ? `${Math.min(...v)} km/h` : ''
}

// Ambient haze from the hour's own data: fog chance on fog trips, snowfall and cloud on mountain and snow trips.
export function hazeFor(hour) {
  if (!hour) return 0.1
  const fog = hour.reasons?.find((r) => r.code === 'fog')
  if (fog?.probability != null) return Math.min(0.9, 0.1 + fog.probability)
  const w = hour.wx || {}
  return Math.min(0.8, 0.08 + (w.snow_cm_h || 0) * 0.25 + (w.cloud_pct || 0) / 400)
}

export default function WinterMap({ plan, hour, playback, progress = null, reports = [], flat, label = 'Map of the trip road' }) {
  const el = useRef(null)
  const map = useRef(null)
  const ready = useRef(false)
  const car = useRef(null)
  const pins = useRef([])
  const corners = useRef([])
  const [loaded, setLoaded] = useState(false)
  const mountain = plan.trip.type === 'mountain_drive'
  const threeD = mountain && !flat

  // ---- create once
  useEffect(() => {
    setLoaded(false)
    let dead = false
    let m = null
    const pts = plan.route.map((r) => [r[1], r[0]])
    const b = pts.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]))
    satelliteStyle().then((style) => {
    if (dead || !el.current) return
    m = new maplibregl.Map({
      container: el.current, style, bounds: b, fitBoundsOptions: { padding: 48 },
      attributionControl: { compact: true }, maxPitch: 75, cooperativeGestures: false, dragRotate: true,
    })
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
    m.on('load', () => {
      // Satellite imagery with OSM place names, points of interest and peaks (lib/basemap.js).
      const firstSymbol = m.getStyle().layers.find((l) => l.type === 'symbol')?.id
      m.addSource('dem', { type: 'raster-dem', tiles: [DEM], tileSize: 256, encoding: 'terrarium', maxzoom: 14,
        attribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles on AWS</a>' })
      m.addLayer({ id: 'hillshade', type: 'hillshade', source: 'dem',
        paint: { 'hillshade-shadow-color': '#0b1220', 'hillshade-highlight-color': 'rgba(255,255,255,0)', 'hillshade-accent-color': '#1e293b', 'hillshade-exaggeration': 0.25 } }, firstSymbol)

      // Places the route passes through (OpenStreetMap, data/landmarks.json): a dot and a name at each.
      m.addSource('along', { type: 'geojson', data: fc((plan.trip.along || []).map((p) => ({ type: 'Feature',
        properties: { label: p.name, km: p.km }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }))) })
      m.addLayer({ id: 'along-dot', type: 'circle', source: 'along',
        paint: { 'circle-radius': 4, 'circle-color': '#ffffff', 'circle-stroke-color': '#0f172a', 'circle-stroke-width': 1.5 } })
      m.addLayer({ id: 'along-label', type: 'symbol', source: 'along',
        layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, 1.1],
          'text-anchor': 'top', 'text-optional': true },
        paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(15,23,42,0.9)', 'text-halo-width': 1.6 } })
      m.addSource('route', { type: 'geojson', data: fc([]) })
      const lvl = ['match', ['get', 'level'], 'avoid', COLOR.avoid, 'caution', COLOR.caution, COLOR.go]
      m.addLayer({ id: 'r-halo', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0f172a', 'line-opacity': 0.18, 'line-width': 15 } })
      m.addLayer({ id: 'r-case', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 11 } })
      m.addLayer({ id: 'z-fog', type: 'line', source: 'route', filter: ['in', 'fog', ['get', 'zones']],
        layout: { 'line-cap': 'round' }, paint: { 'line-color': ZONE_STYLE.fog.color, 'line-width': ZONE_STYLE.fog.width, 'line-blur': ZONE_STYLE.fog.blur, 'line-opacity': ZONE_STYLE.fog.opacity } }, 'r-halo')
      m.addLayer({ id: 'r-base', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': lvl, 'line-width': ['match', ['get', 'level'], 'avoid', 7, 'caution', 6, 4] } })
      m.addLayer({ id: 'z-slow', type: 'line', source: 'route', filter: ['in', 'slow', ['get', 'zones']],
        paint: { 'line-color': ZONE_STYLE.slow.color, 'line-width': ZONE_STYLE.slow.width, 'line-dasharray': ZONE_STYLE.slow.dash } })
      m.addLayer({ id: 'z-skid', type: 'line', source: 'route', filter: ['in', 'skid', ['get', 'zones']],
        layout: { 'line-cap': 'round' }, paint: { 'line-color': ZONE_STYLE.skid.color, 'line-width': ZONE_STYLE.skid.width, 'line-dasharray': ZONE_STYLE.skid.dash, 'line-offset': 5 } })
      m.addLayer({ id: 'z-danger', type: 'line', source: 'route', filter: ['in', 'danger', ['get', 'zones']],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ZONE_STYLE.danger.color, 'line-width': ZONE_STYLE.danger.width, 'line-opacity': 0.95 } })
      m.addLayer({ id: 'z-speed', type: 'symbol', source: 'route', filter: ['!=', ['get', 'speed'], ''],
        layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'speed'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-allow-overlap': false, 'symbol-spacing': 400 },
        paint: { 'text-color': '#7c2d12', 'text-halo-color': '#ffffff', 'text-halo-width': 2 } })
      ready.current = true
      setLoaded(true)
      el.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
    })
    // DOM markers placed before the terrain tiles arrive sit at sea level; re-seat them once heights are known.
    const reseat = () => [...corners.current, ...pins.current, car.current].forEach((mk) => mk && mk.setLngLat(mk.getLngLat()))
    m.on('idle', reseat)
    m.on('terrain', reseat)
    map.current = m
    })
    return () => { dead = true; ready.current = false; setLoaded(false); car.current = null; m?.remove(); map.current = null }
  }, [plan.trip.id])

  // ---- 2D / 3D
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    const pts = plan.route.map((r) => [r[1], r[0]])
    const b = pts.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]))
    const d = reduced() ? 0 : 900
    if (threeD) {
      m.setTerrain({ source: 'dem', exaggeration: 1.5 })
      m.fitBounds(b, { pitch: 58, bearing: -20, padding: { top: 70, bottom: 30, left: 30, right: 30 }, duration: d })
    } else {
      m.setTerrain(null)
      m.fitBounds(b, { pitch: 0, bearing: 0, padding: 48, duration: d })
    }
  }, [threeD, loaded])

  // ---- sky and haze follow the selected hour
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    const h = hazeFor(hour)
    m.setSky({ 'sky-color': '#bfd3ea', 'horizon-color': '#eaf0f6', 'fog-color': '#b8c4d2',
      'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.3 + h * 0.6, 'fog-ground-blend': Math.max(0.05, 0.9 - h), 'atmosphere-blend': 0.6 })
  }, [hour, loaded])

  // ---- road, zones and deep corners for the selected departure
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    m.getSource('route')?.setData(fc(routeFeatures(plan, hour, playback)))
    corners.current.forEach((c) => c.remove())
    corners.current = (playback?.stretches || []).filter((s) => s.zones.includes('deep_corner')).map((s) => {
      const e = document.createElement('div')
      e.className = 'wm-corner'
      e.setAttribute('aria-hidden', 'true')
      e.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      return new maplibregl.Marker({ element: e }).setLngLat(s.path[0]).addTo(m)
    })
  }, [plan, hour, playback, loaded])

  // ---- slow pulse on danger zones (off with reduced motion)
  useEffect(() => {
    const m = map.current
    if (!m || !loaded || reduced()) return
    let raf = 0
    const tick = (t) => {
      if (!document.hidden && m.getLayer('z-danger')) m.setPaintProperty('z-danger', 'line-opacity', 0.7 + 0.25 * Math.sin(t / 650))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [loaded])

  // ---- live report pins with an age ring
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    pins.current.forEach((p) => p.remove())
    pins.current = reports.map((r) => {
      const e = document.createElement('div')
      const ok = r.state === 'confirmed'
      e.className = `wm-pin ${ok ? 'ok' : ''}`
      e.style.setProperty('--age', Math.min(1, (r.age_min || 0) / 120))
      e.title = `${r.kind} · ${r.age_min} min · ${ok ? 'confirmed' : 'unconfirmed'}`
      e.innerHTML = '<span class="ring"></span><span class="dot"></span>'
      return new maplibregl.Marker({ element: e }).setLngLat([r.lon, r.lat]).addTo(m)
    })
  }, [reports, loaded])

  // ---- playback vehicle and follow camera
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    const st = playback?.stretches
    if (progress == null || !st?.length) { car.current?.remove(); car.current = null; return }
    const f = Math.max(0, Math.min(st.length - 1e-6, progress * st.length))
    const s = st[Math.floor(f)]
    const k = f - Math.floor(f)
    const p = s.path
    const seg = Math.min(p.length - 2, Math.floor(k * (p.length - 1)))
    const u = k * (p.length - 1) - seg
    const a = p[seg], b = p[seg + 1] || p[seg]
    const pos = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
    if (!car.current) {
      const e = document.createElement('div')
      e.className = 'wm-car'
      e.innerHTML = '<span></span>'
      car.current = new maplibregl.Marker({ element: e, rotationAlignment: 'map' }).setLngLat(pos).addTo(m)
    }
    const bearing = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI
    car.current.setLngLat(pos).setRotation(bearing)
    car.current.getElement().classList.toggle('skid', s.zones.includes('skid') && !reduced())
    const cur = m.getBearing()
    const turn = ((bearing - cur + 540) % 360) - 180      // shortest way round, so 170 -> -170 does not spin
    m.jumpTo({ center: pos, ...(threeD ? { bearing: cur + turn * 0.08, zoom: Math.max(m.getZoom(), 14) } : {}) })
  }, [progress, playback, loaded, threeD])

  return <div ref={el} className="plan-map wm" role="img" aria-label={label} />
}
