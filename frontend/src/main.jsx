import React from 'react'
import { createRoot } from 'react-dom/client'
// Fonts are bundled with the app (no font CDN), so it renders the same offline or on a slow school network.
import '@fontsource-variable/inter'
import '@fontsource-variable/fraunces'
import '@fontsource/noto-sans-devanagari/400.css'
import '@fontsource/noto-sans-devanagari/600.css'
import './styles.css'
import './product.css'
import './winter.css'
import './effects.css'
import './round3.css'
import './immersive.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<App />)

// Installable app: the service worker keeps the shell, the last plans and the SOS screen working offline.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
