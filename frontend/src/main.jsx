import React from 'react'
import { createRoot } from 'react-dom/client'
// Fonts are bundled with the app (no font CDN), so it renders the same offline or on a slow school network.
import '@fontsource-variable/inter'
import '@fontsource/noto-sans-devanagari/400.css'
import '@fontsource/noto-sans-devanagari/600.css'
import 'leaflet/dist/leaflet.css'
import './styles.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<App />)
