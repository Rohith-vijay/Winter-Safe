# Weather effects layer: contract for the effects owner

The effects layer (WinterSky.jsx, effects.css, winter.css) is owned by the visual-effects owner. The data side is owned by the map and logic owner. This page is the boundary between the two.

## What the layer reads

`src/lib/atmosphere.js` publishes one store. Read it with `useFx()` in React, or with `fx.get()` and `fx.subscribe()` in an animation loop (no re-render).

| Field | Meaning | Comes from |
|---|---|---|
| `conditions.snow` | 0..1. 0.12 is the normal few drifting flakes; 1 is heavy snow (about 1 cm/h and above) | The selected hour's forecast snowfall (`hour.wx.snow_cm_h`) |
| `conditions.haze` | 0..1 | Fog probability on fog trips; cloud and snowfall elsewhere |
| `conditions.frost` | true when the coldest predicted road surface (or the air) is at or below 0 °C | `hour.wx.surface_min_c` or `temp_c` |
| `conditions.ice` | true when the hour has a likely-icy stretch | The hour's reasons |
| `tier` | `off`, `paused`, `low` or `full` | Toggle, reduced motion, SOS, hidden tab, battery, device |

## Rules the layer must keep (tested in `frontend/test/`)

* `off` (Effects toggle off, `prefers-reduced-motion`, SOS open): draw nothing and run no animation frames.
* `paused` (tab hidden): no animation frames.
* `low` (battery under 20% and not charging, or 4 or fewer cores, or 2 GB memory or less): about a third of the particles.
* Everything sits in the backdrop (z-index -1) or on panel borders. Nothing covers text. `test/contrast.test.js` checks every panel's text against the panel composited over the darkest sky and over full fog. Add a row there for any new surface.
* One render loop for the particles. The map has its own WebGL loop; the skid wobble on the playback vehicle is CSS and never shakes the screen.

## What is in place now

A first working version, so the rules hold for the deadline: the existing snowfall scales its count, size and speed with `snow`; a fog haze div takes its opacity from `haze`; a frost edge and frosted panel borders appear with `frost`; the header has the Effects toggle. Restyling any of it is the effects owner's call.
