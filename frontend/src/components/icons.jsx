import React from 'react'

// Small inline SVG icon set (stroke icons, 24x24 grid) so the app needs no icon library.
const Svg = ({ size = 18, children, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>{children}</svg>
)

export const Logo = (p) => <Svg {...p}><path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17" /><path d="m9 3.5 3 2 3-2M9 20.5l3-2 3 2" /></Svg>
export const Today = (p) => <Svg {...p}><rect x="3" y="4" width="18" height="17" rx="3" /><path d="M3 9h18M8 2v4M16 2v4" /><path d="M8 14h3v3H8z" /></Svg>
export const Fog = (p) => <Svg {...p}><path d="M4 9h13M7 13h13M4 17h11M9 5h8" /></Svg>
export const Ice = (p) => <Svg {...p}><path d="m3 20 6-9 4 5 3-4 5 8z" /><path d="M8 4h.01M12 6.5h.01M16 3.5h.01" /></Svg>
export const Snow = (p) => <Svg {...p}><path d="M12 3v18M4.5 7.5l15 9M19.5 7.5l-15 9" /></Svg>
export const Log = (p) => <Svg {...p}><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></Svg>
export const Camera = (p) => <Svg {...p}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></Svg>
export const Image = (p) => <Svg {...p}><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></Svg>
export const Check = (p) => <Svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>
export const UserCheck = (p) => <Svg {...p}><circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3-6 7-6s7 2 7 6M16 11l2 2 4-4" /></Svg>
export const EyeOff = (p) => <Svg {...p}><path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-3 3.5M6.6 7.6C4.2 9.2 3 12 3 12s4 6 9 6a9 9 0 0 0 4-.9" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></Svg>
export const Alert = (p) => <Svg {...p}><path d="M12 3.5 2.5 20h19z" /><path d="M12 10v4M12 17h.01" /></Svg>
export const Clock = (p) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>
export const Send = (p) => <Svg {...p}><path d="M21.5 2.5 10.5 13.5M21.5 2.5l-7 19-4-8-8-4z" /></Svg>
export const Refresh = (p) => <Svg {...p}><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" /></Svg>
export const Play = (p) => <Svg {...p}><path d="m7 4 13 8-13 8z" /></Svg>
export const Info = (p) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5h.01" /></Svg>
export const Arrow = (p) => <Svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>
export const Chevron = (p) => <Svg {...p}><path d="m9 6 6 6-6 6" /></Svg>
export const Sparkle = (p) => <Svg {...p}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></Svg>
export const Pin = (p) => <Svg {...p}><path d="M12 21s-7-6.2-7-11.5a7 7 0 1 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></Svg>
export const Route = (p) => <Svg {...p}><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="6" r="2.5" /><path d="M8.5 18H16a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h7.5" /></Svg>
export const Message = (p) => <Svg {...p}><path d="M4 5h16v11H9l-5 4z" /></Svg>
export const Cpu = (p) => <Svg {...p}><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" /></Svg>
export const Shield = (p) => <Svg {...p}><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></Svg>
export const Bus = (p) => <Svg {...p}><rect x="4" y="3" width="16" height="14" rx="3" /><path d="M4 10h16M8 17v3M16 17v3M8 13.5h.01M16 13.5h.01" /></Svg>
export const Mountain = (p) => <Svg {...p}><path d="m2 20 7-12 4 6 3-4 6 10z" /><path d="m7.5 10.5 1.5 1.5 1.5-1.5" /></Svg>
export const Mother = (p) => <Svg {...p}><circle cx="12" cy="5" r="2.5" /><path d="M9 21v-5l-1.5-1a3 3 0 0 1 1-5.2L10 9h4l1.2.6a5 5 0 0 1 .3 8.4L15 18v3" /></Svg>
export const Phone = (p) => <Svg {...p}><path d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 12l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 3 5a2 2 0 0 1 2-2" /></Svg>
export const Siren = (p) => <Svg {...p}><path d="M7 18v-6a5 5 0 0 1 10 0v6" /><path d="M5 21h14M12 2v2M4.2 5.2l1.4 1.4M19.8 5.2l-1.4 1.4" /></Svg>
export const Close = (p) => <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>
export const Locate = (p) => <Svg {...p}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="7" /></Svg>
export const Hospital = (p) => <Svg {...p}><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M12 8v8M8 12h8" /></Svg>
export const Flag = (p) => <Svg {...p}><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></Svg>
export const Moon = (p) => <Svg {...p}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5" /></Svg>
export const Globe = (p) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Svg>
export const Chat = (p) => <Svg {...p}><path d="M4 5h16v11H9l-5 4z" /></Svg>
export const Mail = (p) => <Svg {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></Svg>
export const Ban = (p) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="m6 6 12 12" /></Svg>
export const Dot = (p) => <Svg {...p}><circle cx="12" cy="12" r="4" /></Svg>
export const Beaker = (p) => <Svg {...p}><path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3" /><path d="M7 15h10" /></Svg>
