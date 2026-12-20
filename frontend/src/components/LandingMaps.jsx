import React, { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { api } from '../api.js'
import { DEMO } from '../lib/demo.js'
import { fmtDay, fmtTime } from '../lib/time.js'
import { useFx } from '../lib/atmosphere.js'
import { DEM } from './WinterMap.jsx'
import { SAT_ATTRIB, satSource } from '../lib/basemap.js'
import * as I from './icons.jsx'

// Two maps for the landing page, loaded lazily after first paint:
//  HeroTerrain: a slow flight over the Himalaya above Shimla with haze over the plains (decorative).
//  WinterNow:   a coarse fog and snow grid from the forecast model, with the trips as places to click.

export function HeroTerrain() {
  const el = useRef(null)
  const { tier } = useFx()
  const map = useRef(null)
  useEffect(() => {
    // The real Himalaya above Shimla: Sentinel-2 imagery draped on 3D relief from the AWS elevation tiles.
    const style = {
      version: 8,
      sources: { sat: satSource(), dem: { type: 'raster-dem', tiles: [DEM], tileSize: 256, encoding: 'terrarium', maxzoom: 11 } },
      layers: [{ id: 'sat', type: 'raster', source: 'sat' }],
      terrain: { source: 'dem', exaggeration: 1.6 },
      sky: { 'sky-color': '#9fbfe0', 'horizon-color': '#dfe8f2', 'fog-color': '#c9d4e0', 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.6, 'sky-horizon-blend': 0.7, 'atmosphere-blend': 0.6 },
    }
    const m = new maplibregl.Map({
      container: el.current, style, center: [77.9, 31.6], zoom: 8.2, pitch: 66, bearing: 20,
      interactive: false, attributionControl: { compact: true, customAttribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles on AWS</a>' }, fadeDuration: 0, maxTileCacheSize: 60,
    })
    map.current = m
    return () => m.remove()
  }, [])
  // Slow fly-over; stops with reduced motion, the Effects toggle, SOS or a hidden tab.
  useEffect(() => {
    const m = map.current
    if (!m || tier === 'off' || tier === 'paused') return undefined
    let raf = 0, last = performance.now()
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now
      if (m.isStyleLoaded()) m.setBearing(m.getBearing() + dt * (tier === 'low' ? 0.6 : 1.4))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [tier])
  return <div ref={el} className="hero-map" aria-hidden="true" />
}

// A few reference places so the relief reads as north India (labels only, not data).
const CITIES = [['Delhi', 28.61, 77.21], ['Agra', 27.18, 78.01], ['Patna', 25.59, 85.14], ['Kanpur', 26.45, 80.33],
  ['Chandigarh', 30.73, 76.78], ['Srinagar', 34.08, 74.8], ['Jaipur', 26.91, 75.79], ['Dehradun', 30.32, 78.03]]

const fc = (features) => ({ type: 'FeatureCollection', features })

export function WinterNow({ t }) {
  const el = useRef(null)
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const tRef = useRef(t)
  tRef.current = t
  useEffect(() => {
    api(`/winter-now${DEMO ? '?demo=1' : ''}`).then(setData).catch(setErr)
  }, [])
  useEffect(() => {
    if (!data) return undefined
    // Satellite imagery only (small JPEG tiles): the vector basemap's zoomed-out tiles are 0.5-1.6 MB each.
    // Places are our own labels below.
    const style = {
      version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { sat: satSource() },
      layers: [{ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-brightness-max': 0.92 } }],
    }
    const m = new maplibregl.Map({
      container: el.current, style, bounds: [[69, 19.5], [92, 37]], fitBoundsOptions: { padding: 12 },
      attributionControl: { compact: true, customAttribution: 'Weather: Open-Meteo' }, dragRotate: false, pitchWithRotate: false, cooperativeGestures: true,
    })
    const markers = []
    m.on('load', () => {
      for (const c of CITIES) {
        const e = document.createElement('span')
        e.className = 'wn-city'
        e.textContent = c[0]
        e.setAttribute('aria-hidden', 'true')
        markers.push(new maplibregl.Marker({ element: e }).setLngLat([c[2], c[1]]).addTo(m))
      }
      const pt = (c) => ({ type: 'Feature', properties: { vis: c.vis_m ?? -1, snow: c.snow_cm_h ?? 0 }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })
      m.addSource('fog', { type: 'geojson', data: fc(data.cells.filter((c) => c.fog).map(pt)) })
      m.addSource('snow', { type: 'geojson', data: fc(data.cells.filter((c) => c.snow).map(pt)) })
      const r = ['interpolate', ['exponential', 2], ['zoom'], 3, 22, 6, 80]
      // On satellite imagery the cells need body and an edge to read, on a phone too: a filled disc plus a ring.
      m.addLayer({ id: 'fog', type: 'circle', source: 'fog', paint: { 'circle-radius': r, 'circle-color': '#e2e8f0', 'circle-opacity': 0.55, 'circle-blur': 0.35,
        'circle-stroke-color': '#f8fafc', 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.9 } })
      m.addLayer({ id: 'snow', type: 'circle', source: 'snow', paint: { 'circle-radius': r, 'circle-color': '#38bdf8', 'circle-opacity': 0.5, 'circle-blur': 0.3,
        'circle-stroke-color': '#e0f2fe', 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.9 } })
      m.addLayer({ id: 'snow-dot', type: 'circle', source: 'snow', paint: { 'circle-radius': 3, 'circle-color': '#ffffff', 'circle-stroke-color': '#1d4ed8', 'circle-stroke-width': 1.5 } })
      for (const g of data.regions) {
        const a = document.createElement('a')
        a.href = `#plan/${g.trip}`
        a.className = `wn-pin ${g.hazard}`
        a.innerHTML = `<span class="wn-dot"></span><span class="wn-name">${g.name}</span>`
        a.setAttribute('aria-label', `${g.name}: ${tRef.current('wn_open')}`)
        markers.push(new maplibregl.Marker({ element: a, anchor: 'left' }).setLngLat([g.lon, g.lat]).addTo(m))
      }
    })
    return () => { markers.forEach((x) => x.remove()); m.remove() }
  }, [data])
  if (err) return <p className="hint">{t('wn_error')}</p>
  return (
    <div className="wn">
      <div ref={el} className="wn-map" role="img" aria-label={t('wn_label')} />
      <div className="wn-legend">
        <span><i className="wn-sw fog" /> <I.Fog size={14} /> {t('wn_fog', { m: data?.thresholds.fog_vis_m ?? 1000 })}</span>
        <span><i className="wn-sw snow" /> <I.Snow size={14} /> {t('wn_snow')}</span>
        <span><i className="wn-sw pin" /> {t('wn_trips')}</span>
      </div>
      <p className="hint wn-src">
        {data ? t(DEMO ? 'wn_when_demo' : 'wn_when', { day: fmtDay(data.at), time: fmtTime(data.at) }) : t('loading')}{' '}
        {t('wn_source')}
      </p>
      {data && <p className="sr-only">{t('wn_counts', { fog: data.counts.fog, snow: data.counts.snow, cells: data.counts.cells })}</p>}
    </div>
  )
}
