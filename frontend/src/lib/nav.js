// Navigation is the URL hash (#mountain), so a refresh or a shared link opens the same screen.
export const go = (id) => { window.location.hash = id; window.scrollTo({ top: 0 }) }
