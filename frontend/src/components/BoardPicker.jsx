import React, { useEffect, useRef, useState } from 'react'
import * as I from './icons.jsx'

const PRESETS = [10, 20, 35, 50, 75]

// Setup, once per site, on a calibration photo taken on a day with good visibility.
// For each board: pick its distance, drag a box over the board, then over plain background beside it.
// Pointer events (not mouse events) so it works with a finger on a phone as well as a mouse.
export default function BoardPicker({ image, onDone, onCancel, busy }) {
  const [boxes, setBoxes] = useState([])        // done: {distance_m, box, background}
  const [pending, setPending] = useState(null)  // board box waiting for its background
  const [drag, setDrag] = useState(null)        // {start:[x,y], now:[x,y]} in image pixels
  const [dist, setDist] = useState(PRESETS[0])
  const [shown, setShown] = useState(0)         // displayed width, to convert image px <-> screen px
  const ref = useRef(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setShown(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const k = shown ? image.width / shown : 1     // image pixels per screen pixel

  const pos = (e) => {
    const r = ref.current.getBoundingClientRect()
    const x = Math.max(0, Math.min(r.width, e.clientX - r.left))
    const y = Math.max(0, Math.min(r.height, e.clientY - r.top))
    return [Math.round(x * k), Math.round(y * k)]
  }
  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = pos(e); setDrag({ start: p, now: p }) }
  const move = (e) => { if (drag) setDrag({ ...drag, now: pos(e) }) }
  const up = () => {
    if (!drag) return
    const [a, b] = [drag.start, drag.now]
    const box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
    setDrag(null)
    if (box[2] - box[0] < 4 || box[3] - box[1] < 4) return     // a tap, not a box
    if (!pending) { setPending({ box }); return }
    const next = [...boxes.filter((x) => x.distance_m !== dist), { distance_m: dist, box: pending.box, background: box }]
    setBoxes(next); setPending(null)
    const free = PRESETS.find((d) => !next.some((x) => x.distance_m === d))
    if (free) setDist(free)
  }
  const undo = () => { if (pending) setPending(null); else setBoxes(boxes.slice(0, -1)) }

  const rect = (b, cls, key, tag) => (
    <div key={key} className={cls} style={{ left: b[0] / k, top: b[1] / k, width: (b[2] - b[0]) / k, height: (b[3] - b[1]) / k }}>
      {tag && <span className="tag">{tag}</span>}
    </div>
  )
  const live = drag && [Math.min(drag.start[0], drag.now[0]), Math.min(drag.start[1], drag.now[1]),
    Math.max(drag.start[0], drag.now[0]), Math.max(drag.start[1], drag.now[1])]
  const used = new Set(boxes.map((b) => b.distance_m))
  const allDone = !pending && PRESETS.every((d) => used.has(d))

  return (
    <div>
      <div className="picker-guide">
        <span className="dot">{allDone ? <I.Check size={14} /> : pending ? 2 : 1}</span>
        <span>{allDone ? <>All 5 boards marked. Save them, or drag again to redo the <b>{dist} m</b> board.</> : pending
          ? <>Now drag over <b>plain background right beside</b> the {dist} m board.</>
          : <>Drag a box tightly over the <b>{dist} m board</b>.</>}</span>
      </div>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="dist-chips" role="group" aria-label="Board distance">
          {PRESETS.map((d) => (
            <button key={d} className={d === dist ? 'on' : used.has(d) ? 'used' : ''} disabled={!!pending}
              onClick={() => setDist(d)}>{used.has(d) && d !== dist ? '✓ ' : ''}{d} m</button>
          ))}
        </div>
        <div className="legend"><span><i style={{ background: '#ff4d4f' }} />board</span><span><i style={{ background: '#4ea1ff' }} />background</span></div>
      </div>

      <div className="picker" ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
        <img src={image.dataUrl} alt="Calibration photo of the marker boards" draggable={false} />
        {shown > 0 && boxes.map((b, i) => [rect(b.box, 'bx', 'b' + i, `${b.distance_m} m`), rect(b.background, 'bg', 'g' + i)])}
        {shown > 0 && pending && rect(pending.box, 'bx', 'p', `${dist} m`)}
        {shown > 0 && live && rect(live, 'live', 'live')}
      </div>

      <div className="row">
        <button className="btn" onClick={undo} disabled={!pending && !boxes.length}>Undo</button>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
        <span className="spacer" />
        <button className="btn primary" disabled={boxes.length < 2 || busy} onClick={() => onDone(boxes)}>
          {busy ? <span className="spin" /> : <I.Check />} Save {boxes.length} board{boxes.length === 1 ? '' : 's'}
        </button>
      </div>
      <p className="hint" style={{ marginTop: 8 }}>At least 2 boards; all 5 give the best range. Keep the phone on the same mark every morning.</p>
    </div>
  )
}
