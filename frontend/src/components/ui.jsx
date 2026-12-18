import React, { createContext, useCallback, useContext, useState } from 'react'
import * as I from './icons.jsx'

// Small building blocks shared by every screen.

export function PageHead({ eyebrow, icon, title, lead, chips, actions }) {
  return (
    <header className="page-head">
      <div style={{ minWidth: 0 }}>
        {eyebrow && <div className="eyebrow">{icon}{eyebrow}</div>}
        <h1>{title}</h1>
        {lead && <p className="lead">{lead}</p>}
        {chips && <div className="meta">{chips}</div>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  )
}

export function Card({ icon, title, sub, right, children, pad = true, style }) {
  return (
    <section className="card" style={style}>
      {title && (
        <div className="card-head">
          {icon && <span className="ico">{icon}</span>}
          <div style={{ minWidth: 0 }}><h2>{title}</h2>{sub && <div className="sub">{sub}</div>}</div>
          {right && <div style={{ marginLeft: 'auto' }}>{right}</div>}
        </div>
      )}
      {pad ? <div className="card-body">{children}</div> : children}
    </section>
  )
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null
  return (
    <div className="alert error" role="alert">
      <I.Alert />
      <div className="spacer">{error}</div>
      {onRetry && <button className="btn sm" onClick={onRetry}><I.Refresh size={14} /> Try again</button>}
    </div>
  )
}

/** A long-running request: says what is happening and why it takes time. */
export function Working({ title, children }) {
  return (
    <div className="progress-note" role="status">
      <b>{title}</b>
      {children && <span>{children}</span>}
      <div className="progress-bar"><div /></div>
    </div>
  )
}

export function Skeleton({ h = 14, w = '100%', r = 8, style }) {
  return <div className="skel" style={{ height: h, width: w, borderRadius: r, ...style }} />
}

export function SkeletonCard({ lines = 4 }) {
  return (
    <div className="card card-pad" aria-busy="true">
      <Skeleton h={22} w="40%" />
      <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
        {Array.from({ length: lines }, (_, i) => <Skeleton key={i} w={`${92 - i * 9}%`} />)}
      </div>
    </div>
  )
}

export function Empty({ icon, title, children, action }) {
  return (
    <div className="empty">
      <div className="art">{icon}</div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action && <div style={{ marginTop: 10 }}>{action}</div>}
    </div>
  )
}

export function Note({ kind = 'note', icon, children }) {
  return <div className={`alert ${kind}`}>{icon || <I.Info size={17} />}<div>{children}</div></div>
}

// ---------------------------------------------------------------- toasts

const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((t) => {
    const id = Math.random().toString(36).slice(2)
    setItems((xs) => [...xs, { id, ...t }])
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), t.ms || 5000)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind || ''}`}>
            <span className="t-ico">{t.kind === 'error' ? <I.Alert size={14} /> : <I.Check size={14} />}</span>
            <div><b>{t.title}</b>{t.body && <span>{t.body}</span>}</div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}
