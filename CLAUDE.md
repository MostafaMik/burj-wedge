# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Burj Spatial Wedge** is a scroll-driven 3D web experience showcasing the Burj Khalifa. It combines React Three Fiber for 3D rendering, scroll-scrubbed video playback, and cinematic post-processing into a single immersive landing page.

## Commands

```bash
npm install          # Install dependencies
npm run dev          # Start dev server at http://localhost:5173
npm run build        # Production build → /dist
npm run preview      # Preview production build
npm run lint         # ESLint check (flat config, ESLint 9+)
```

There is no test framework configured.

## Architecture

### Single-Component Design

All application logic lives in `src/App.jsx` (~1000 lines). Sub-components are defined as functions within the same file rather than separate modules. The only external component is `src/components/Loader.jsx` (loading screen with progress bar).

### Four Scroll Phases

The experience is divided into phases based on scroll offset (`0.0 → 1.0` via Drei's `ScrollControls`):

| Phase | Scroll Range | What Happens |
|-------|-------------|--------------|
| 1 | `0.0 → 0.5` | Orbital camera descent around the tower |
| 2 | `0.5 → 0.58` | Accelerating dive to a glowing window → white flash transition |
| 3 | `0.6 → 0.9` | Scroll-scrubbed video walkthrough (imperatively controlled) |
| 4 | `0.9 → 1.0` | Blueprint floor plan SVG + call-to-action |

### Performance: Imperative DOM Updates

To avoid React re-renders during scroll, `ScrollDirector` (a non-rendering R3F component running in `useFrame`) updates the UI by calling `document.getElementById()` directly. This is intentional — do not refactor scroll-bound updates to use React state.

### Key Sub-Components (all in `src/App.jsx`)

- `CameraRig` — lerps camera position each frame based on scroll offset
- `ScrollDirector` — drives all DOM updates, HUD values, video scrubbing, and opacity fades
- `BurjModel` — loads `public/free__burj_khalifa_dubai.glb` via `useGLTF`, applies `MeshPhysicalMaterial`
- `SpireBeacon` — blinking aircraft warning light at tower tip
- `WindowGlow` — glowing window that triggers the Phase 2 white flash
- `FloatingParticles` — atmospheric particle drift using `useMemo` for vertex positions
- `GroundPlane` — `MeshReflectorMaterial` mirror surface
- `Effects` — `@react-three/postprocessing` pipeline (Bloom, ChromaticAberration, Noise, Vignette)
- `FloorPlan` — inline SVG architectural drawing (Phase 4)
- `EditorialOverlay` — scroll-bound text cards via Drei's `<Scroll html>`

### Static Assets

Large assets are in `/public/` and served directly:
- `free__burj_khalifa_dubai.glb` — 23.8 MB 3D model (loaded with `useGLTF` + preload)
- `walkthrough.mp4` — 33 MB video (kept at `z-index: -1` beneath canvas, revealed by canvas opacity fade)

### Key Dependencies

| Package | Purpose |
|---------|---------|
| `@react-three/fiber` ^9 | React renderer for Three.js |
| `@react-three/drei` ^10 | `ScrollControls`, `useGLTF`, `Environment`, `MeshReflectorMaterial` |
| `@react-three/postprocessing` ^3 | Effects compositing |
| `three` ^0.184 | Underlying WebGL library |

### Important Gotchas

- **React.StrictMode is disabled** in `src/main.jsx` to prevent WebGL context loss from double-mounting. Do not re-enable it.
- **Tone mapping:** `ACESFilmicToneMapping` with `1.1` exposure — changes here affect all material colors.
- **Video timing:** Phase 3 video scrubbing is driven by mapping scroll offset to `video.currentTime` imperatively; the video element is always in the DOM, hidden by canvas opacity.
- `frustumCulled: false` is set on model meshes — the tower must always render even when partially off-screen during the orbital camera descent.
