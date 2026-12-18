import React from 'react'

// Small inline SVG icon set (stroke icons, 24x24 grid) so the app needs no icon library.
const Svg = ({ size = 18, children, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>{children}</svg>
)

export const Logo = (p) => (
  <Svg {...p}><path d="M12 2v20M4.9 6l14.2 12M19.1 6 4.9 18" /><path d="m9 4 3 2 3-2M9 20l3-2 3 2" /></Svg>
)
export const Fog = (p) => (
  <Svg {...p}><path d="M4 9h13M7 13h13M4 17h11M9 5h8" /></Svg>
)
export const Ice = (p) => (
  <Svg {...p}><path d="m3 20 6-9 4 5 3-4 5 8z" /><path d="M8 4h.01M12 6h.01M16 3h.01" /></Svg>
)
export const Snow = (p) => (
  <Svg {...p}><path d="M12 3v18M5 7.5l14 9M19 7.5l-14 9" /></Svg>
)
export const Log = (p) => (
  <Svg {...p}><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></Svg>
)
export const Camera = (p) => (
  <Svg {...p}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></Svg>
)
export const Image = (p) => (
  <Svg {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></Svg>
)
export const Check = (p) => (
  <Svg {...p}><path d="m5 12 5 5 9-10" /></Svg>
)
export const UserCheck = (p) => (
  <Svg {...p}><circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3-6 7-6s7 2 7 6M16 11l2 2 4-4" /></Svg>
)
export const EyeOff = (p) => (
  <Svg {...p}><path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-3 3.5M6.6 7.6C4.2 9.2 3 12 3 12s4 6 9 6a9 9 0 0 0 4-.9" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></Svg>
)
export const Alert = (p) => (
  <Svg {...p}><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></Svg>
)
export const Clock = (p) => (
  <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>
)
export const Send = (p) => (
  <Svg {...p}><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" /></Svg>
)
export const Refresh = (p) => (
  <Svg {...p}><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" /></Svg>
)
export const Play = (p) => (
  <Svg {...p}><path d="m7 4 13 8-13 8z" /></Svg>
)
export const Info = (p) => (
  <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5h.01" /></Svg>
)
