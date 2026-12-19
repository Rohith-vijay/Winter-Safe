import React, { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { SEG } from '../lib/plan.js'
import { COLOR, WEIGHT } from '../lib/colors.js'

// The trip road on a map, recoloured for the selected hour. Lazy-loaded by Plan.jsx.
export default function RouteMap({ plan, hour, reports }) {
  const el = useRef(null)
  const map = useRef(null)
  const layer = useRef({ segs: [], pins: null })

  useEffect(() => {
    const m = L.map(el.current, { scrollWheelZoom: false, zoomSnap: 0.25, attributionControl: true })
    // OpenStreetMap tiles, shown in greyscale (CSS) so only the risk colours carry meaning.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m)
    map.current = m
    return () => m.remove()
  }, [])

  // Draw the road once per plan: a white casing, then one line per 200 m stretch (ice) or one for the route.
  useEffect(() => {
    const m = map.current
    if (!m || !plan) return
    layer.current.group?.remove()
    const g = L.layerGroup().addTo(m)
    const pts = plan.route.map((r) => [r[0], r[1]])
    // Soft dark halo, then a white casing: keeps the light amber and grey readable on the grey base map.
    L.polyline(pts, { color: '#0f172a', weight: 15, opacity: 0.16, interactive: false }).addTo(g)
    L.polyline(pts, { color: '#ffffff', weight: 12, opacity: 1, interactive: false }).addTo(g)
    const segs = []
    if (plan.trip.type === 'mountain_drive') {
      for (let i = 0; i < pts.length - 1; i++) segs.push(L.polyline([pts[i], pts[i + 1]], { weight: 6, lineCap: 'round', className: 'seg' }).addTo(g))
    } else {
      segs.push(L.polyline(pts, { weight: 6, lineCap: 'round', className: 'seg', dashArray: ['school_bus', 'fog_drive'].includes(plan.trip.type) ? null : '1 10' }).addTo(g))
    }
    const end = (p, label) => L.circleMarker(p, { radius: 7, color: '#ffffff', weight: 3, fillColor: '#1d3fae', fillOpacity: 1 })
      .bindTooltip(label, { direction: 'top', offset: [0, -6] }).addTo(g)
    end(pts[0], 'Start')
    end(pts[pts.length - 1], plan.trip.destination || 'End')
    const pass = plan.brief?.stretches?.find((s) => s.level === 'closure')
    if (pass) {
      L.marker([pass.lat, pass.lon], { icon: L.divIcon({ className: 'pass-pin', html: '<span>▲</span>', iconSize: [26, 26] }) })
        .bindTooltip(pass.label, { direction: 'top' }).addTo(g)
    }
    layer.current = { ...layer.current, group: g, segs }
    m.fitBounds(L.latLngBounds(pts), { padding: [36, 36], paddingBottomRight: [36, 64] })
  }, [plan])

  // Recolour for the selected hour (CSS transition on the SVG stroke gives the 200 ms change).
  useEffect(() => {
    const { segs } = layer.current
    if (!hour || !segs.length) return
    const paint = (s, lv) => s.setStyle({ color: COLOR[lv], weight: WEIGHT[lv] })
    if (hour.segments) segs.forEach((s, i) => paint(s, SEG[hour.segments[i]] || 'go'))
    else segs.forEach((s) => paint(s, hour.level))
  }, [hour, plan])

  // Live hazard pins: dashed ring while unconfirmed, solid when confirmed.
  useEffect(() => {
    const m = map.current
    if (!m) return
    layer.current.pins?.remove()
    const g = L.layerGroup().addTo(m)
    for (const r of reports || []) {
      const ok = r.state === 'confirmed'
      L.circleMarker([r.lat, r.lon], {
        radius: 10, weight: 3, color: ok ? '#9b1236' : '#9a5200', dashArray: ok ? null : '3 4', fillColor: ok ? '#9b1236' : '#e08a00', fillOpacity: ok ? 0.9 : 0.75,
      }).bindTooltip(`${r.kind} · ${r.age_min} min ago · ${ok ? 'confirmed' : 'unconfirmed'}`, { direction: 'top' }).addTo(g)
    }
    layer.current.pins = g
  }, [reports])

  return <div ref={el} className="plan-map" role="img" aria-label="Map of the trip road coloured by risk at the selected hour" />
}
