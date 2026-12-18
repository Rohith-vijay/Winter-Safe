import React, { useRef, useState } from 'react'

// Setup step: on a clear-day photo, drag a box over each board, then over a patch of
// background right beside it. Done once per site; the phone then sits on the same mark daily.
export default function BoardPicker({ image, onDone }) {
  const [boxes, setBoxes] = useState([])     // completed {distance_m, box, background}
  const [pending, setPending] = useState(null) // {box} waiting for its background
  const [drag, setDrag] = useState(null)
  const [dist, setDist] = useState(10)
  const ref = useRef(null)
  const scale = () => image.width / ref.current.clientWidth
  const pos = (e) => {
    const r = ref.current.getBoundingClientRect()
    return [Math.round((e.clientX - r.left) * scale()), Math.round((e.clientY - r.top) * scale())]
  }
  const up = (e) => {
    if (!drag) return
    const [x, y] = pos(e)
    const b = [Math.min(drag[0], x), Math.min(drag[1], y), Math.max(drag[0], x), Math.max(drag[1], y)]
    setDrag(null)
    if (b[2] - b[0] < 4 || b[3] - b[1] < 4) return
    if (!pending) setPending({ box: b })
    else { setBoxes([...boxes, { distance_m: +dist, box: pending.box, background: b }]); setPending(null) }
  }
  const rect = (b, cls, k) => {
    const s = ref.current ? 1 / scale() : 1
    return <div key={k} className={cls} style={{ left: b[0] * s, top: b[1] * s, width: (b[2] - b[0]) * s, height: (b[3] - b[1]) * s }} />
  }
  return (
    <div>
      <p>{pending ? 'Now drag over the background beside that board.' : 'Drag a box over a board, then enter its distance.'}</p>
      <div className="row">
        <label>Board distance (m) <input type="number" value={dist} onChange={(e) => setDist(e.target.value)} style={{ width: 70 }} /></label>
        <button onClick={() => { setBoxes([]); setPending(null) }}>Reset</button>
        <button className="primary" disabled={boxes.length < 2} onClick={() => onDone(boxes)}>Save {boxes.length} boards</button>
      </div>
      <div className="picker" ref={ref} onMouseDown={(e) => { e.preventDefault(); setDrag(pos(e)) }} onMouseUp={up}>
        <img src={image.dataUrl} alt="clear day" draggable={false} />
        {boxes.map((b, i) => [rect(b.box, 'bx', 'b' + i), rect(b.background, 'bg', 'g' + i)])}
        {pending && rect(pending.box, 'bx', 'p')}
      </div>
    </div>
  )
}
