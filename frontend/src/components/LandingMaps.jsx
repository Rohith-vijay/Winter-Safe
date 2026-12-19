import React, { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { api } from '../api.js'
import { DEMO } from '../lib/demo.js'
import { fmtDay, fmtTime } from '../lib/time.js'
import { useFx } from '../lib/atmosphere.js'
import { DEM } from './WinterMap.jsx'
import * as I from './icons.jsx'

// Two maps for the landing page, loaded lazily after first paint:
//  HeroTerrain: a slow flight over the Himalaya above Shimla with haze over the plains (decorative).
//  WinterNow:   a coarse fog and snow grid from the forecast model, with the trips as places to click.

export function HeroTerrain() {
  const el = useRef(null)
  const { tier } = useFx()
  const map = useRef(null)
  useEffect(() => {
    // Terrain only: a snow-white ground, hillshade and 3D relief from the AWS elevation tiles. No basemap
    // tiles, so the hero never competes with the Winter now map for connections.
    const style = {
      version: 8,
      sources: { dem: { type: 'raster-dem', tiles: [DEM], tileSize: 256, encoding: 'terrarium', maxzoom: 11 } },
      layers: [
        { id: 'ground', type: 'background', paint: { 'background-color': '#f1f5f9' } },
        { id: 'hs', type: 'hillshade', source: 'dem', paint: { 'hillshade-shadow-color': '#475569', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#64748b', 'hillshade-exaggeration': 0.9 } },
      ],
      terrain: { source: 'dem', exaggeration: 1.6 },
      sky: { 'sky-color': '#c9d9ec', 'horizon-color': '#eef3f8', 'fog-color': '#eef2f6', 'horizon-fog-blend': 0.8, 'fog-ground-blend': 0.3, 'sky-horizon-blend': 0.8, 'atmosphere-blend': 0.7 },
    }
    const m = new maplibregl.Map({
      container: el.current, style, center: [77.9, 31.6], zoom: 8.2, pitch: 66, bearing: 20,
      interactive: false, attributionControl: { compact: true, customAttribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles on AWS</a>' }, fadeDuration: 0,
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
    // Relief only (small PNG tiles from Terrain Tiles on AWS): the vector basemap's zoomed-out tiles are
    // 0.5-1.6 MB each and took 5-12 s, and relief shows plains against mountains, which is the point here.
    const style = {
      version: 8,
      sources: { dem: { type: 'raster-dem', tiles: [DEM], tileSize: 256, encoding: 'terrarium', maxzoom: 7 } },
      layers: [
        { id: 'ground', type: 'background', paint: { 'background-color': '#f4f6f8' } },
        { id: 'relief', type: 'color-relief', source: 'dem', paint: { 'color-relief-color': ['interpolate', ['linear'], ['elevation'],
          -10, '#dbe7f3', 0, '#f4f6f8', 300, '#eef1f4', 1500, '#e2e7ed', 3000, '#ffffff', 6000, '#ffffff'] } },
        { id: 'hs', type: 'hillshade', source: 'dem', paint: { 'hillshade-shadow-color': '#64748b', 'hillshade-highlight-color': '#ffffff', 'hillshade-exaggeration': 0.55 } },
      ],
    }
    const m = new maplibregl.Map({
      container: el.current, style, bounds: [[69, 19.5], [92, 37]], fitBoundsOptions: { padding: 12 },
      attributionControl: { compact: true, customAttribution: 'Relief: <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles on AWS</a> · Weather: Open-Meteo' },
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, cooperativeGestures: true,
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
      m.addLayer({ id: 'fog', type: 'circle', source: 'fog', paint: { 'circle-radius': r, 'circle-color': '#64748b', 'circle-opacity': 0.42, 'circle-blur': 0.9 } })
      m.addLayer({ id: 'snow', type: 'circle', source: 'snow', paint: { 'circle-radius': r, 'circle-color': '#1d4ed8', 'circle-opacity': 0.28, 'circle-blur': 0.85 } })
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
