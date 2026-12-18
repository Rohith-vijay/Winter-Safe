import React from 'react'
import { Alert, Info } from './icons.jsx'

// Small building blocks shared by every view.

export function ViewHead({ title, lead, chips }) {
  return (
    <div className="view-head">
      <div>
        <h1>{title}</h1>
        {lead && <p>{lead}</p>}
        {chips && <div className="meta">{chips}</div>}
      </div>
    </div>
  )
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null
  return (
    <div className="alert error" role="alert">
      <Alert />
      <div className="spacer">{error}</div>
      {onRetry && <button className="btn" onClick={onRetry}>Try again</button>}
    </div>
  )
}

export function Loading({ children }) {
  return <div className="loading" role="status"><span className="spin" />{children}</div>
}

export function Empty({ icon, title, children }) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  )
}

export function Note({ kind = 'note', children }) {
  return <div className={`alert ${kind}`}><Info /><div>{children}</div></div>
}
