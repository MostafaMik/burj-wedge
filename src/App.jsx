import { Suspense, useState, useRef, useMemo, useCallback } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import {
  ScrollControls,
  useScroll,
  Scroll,
  useGLTF,
  Environment,
  MeshReflectorMaterial,
  Stars,
  Sparkles,
} from '@react-three/drei'
import { EffectComposer, Bloom, Vignette, Noise, ChromaticAberration } from '@react-three/postprocessing'
import { BlendFunction } from 'postprocessing'
import * as THREE from 'three'
import { Loader } from './components/Loader'

/* ═══════════════════════════════════════════════════════════
   BURJ SPATIAL WEDGE — Apple-scroll hybrid
   Phase 1 — R3F tower descent              (offset 0    → 0.5)
   Phase 2 — push into a glowing window,
             screen flashes white           (offset 0.5  → 0.58)
   Phase 3 — scroll-scrubbed photoreal
             walkthrough video              (offset 0.60 → 0.90)
   Phase 4 — video fades, blueprint + CTA   (offset 0.90 → 1)
   ═══════════════════════════════════════════════════════════ */

const MODEL_PATH = '/free__burj_khalifa_dubai.glb'
const MODEL_SCALE = 7.04

// Camera — tower phase
const CAM_Y_TOP = 740
const CAM_Y_BOTTOM = 50
const CAM_RADIUS = 350
const CAM_ANGLE_START = Math.PI / 5
const CAM_ANGLE_END = CAM_ANGLE_START + Math.PI * 0.85
const LOOK_Y_OFFSET = -60

// Scroll phases
const SCROLL_PAGES = 11
const TOWER_END = 0.5    // descent complete
const PUSH_END = 0.58    // window push-in complete, white peak
const VIDEO_IN = 0.6     // video fully revealed
const VIDEO_OUT = 0.9    // video reaches its final frame

// Altitude HUD zones (metres above ground, top → bottom)
const ZONES = [
  { min: 585, name: 'Spire & Observation' },
  { min: 425, name: 'Corporate Suites' },
  { min: 160, name: 'Luxury Residences' },
  { min: 0, name: 'Armani Hotel' },
]

useGLTF.preload(MODEL_PATH)

/* ─── Camera Rig — descent, then dive into the window ─── */
function CameraRig() {
  const scroll = useScroll()
  const smoothOffset = useRef(0)
  const lookTarget = useRef(new THREE.Vector3())

  useFrame((state, delta) => {
    const lerpFactor = 1 - Math.pow(0.001, delta)
    smoothOffset.current = THREE.MathUtils.lerp(
      smoothOffset.current,
      scroll.offset,
      lerpFactor
    )
    const t = smoothOffset.current
    const time = state.clock.elapsedTime

    if (t < TOWER_END) {
      // ── Phase 1: orbital descent ──
      const towerT = t / TOWER_END
      const y = THREE.MathUtils.lerp(CAM_Y_TOP, CAM_Y_BOTTOM, towerT)
      const angle = THREE.MathUtils.lerp(CAM_ANGLE_START, CAM_ANGLE_END, towerT)
      const x = Math.sin(angle) * CAM_RADIUS
      const z = Math.cos(angle) * CAM_RADIUS

      // Handheld drift — slow breathing sway so the shot never feels static
      const swayX = Math.sin(time * 0.22) * 3.5
      const swayY = Math.sin(time * 0.31) * 2
      const swayZ = Math.cos(time * 0.27) * 3.5

      state.camera.position.set(x + swayX, y + swayY, z + swayZ)
      lookTarget.current.set(0, y + LOOK_Y_OFFSET, 0)
      state.camera.lookAt(lookTarget.current)
    } else {
      // ── Phase 2: accelerating dive toward the glowing window ──
      const pushT = THREE.MathUtils.clamp(
        (t - TOWER_END) / (PUSH_END - TOWER_END),
        0,
        1
      )
      const eased = pushT * pushT * (3 - 2 * pushT)
      const radius = THREE.MathUtils.lerp(CAM_RADIUS, 58, eased)
      const y = THREE.MathUtils.lerp(CAM_Y_BOTTOM, 95, eased)
      const angle = CAM_ANGLE_END

      state.camera.position.set(
        Math.sin(angle) * radius,
        y,
        Math.cos(angle) * radius
      )
      lookTarget.current.set(
        0,
        THREE.MathUtils.lerp(CAM_Y_BOTTOM + LOOK_Y_OFFSET, 95, eased),
        0
      )
      state.camera.lookAt(lookTarget.current)
    }
  })

  return null
}

/* ─── Scroll tracker ───
   Drives the HUD, the white flash, and the video scrub — all via
   direct DOM writes, zero React re-renders. */
function ScrollDirector() {
  const scroll = useScroll()

  useFrame(() => {
    const valueEl = document.getElementById('hud-altitude-value')
    const zoneEl = document.getElementById('hud-altitude-zone')
    const fillEl = document.getElementById('hud-progress-fill')
    const fadeEl = document.getElementById('scene-fade')
    const endFadeEl = document.getElementById('end-fade')
    const hudEl = document.getElementById('hud-root')
    const video = document.getElementById('walkthrough-video')
    if (!valueEl) return

    const t = scroll.offset

    // Elevation counts down only during the descent
    const towerT = Math.min(t / TOWER_END, 1)
    const elevation = Math.max(0, Math.round((1 - towerT) * 828))
    valueEl.textContent = String(elevation).padStart(3, '0')

    const zone = ZONES.find((z) => elevation >= z.min) || ZONES[ZONES.length - 1]
    if (zoneEl && zoneEl.textContent !== zone.name) zoneEl.textContent = zone.name
    if (fillEl) fillEl.style.transform = `scaleY(${t})`
    if (hudEl) hudEl.style.opacity = t < TOWER_END ? '1' : '0'

    // The video sits BELOW the page (z-index -1). During the video and
    // blueprint phases the canvas goes transparent to reveal it — the
    // white flash hides the swap.
    const canvasEl = document.querySelector('canvas')
    if (canvasEl) canvasEl.style.opacity = t > PUSH_END ? '0' : '1'

    // White flash: builds during the window dive, burns off over the video
    if (fadeEl) {
      let flash = 0
      if (t > 0.52 && t < PUSH_END) {
        flash = (t - 0.52) / (PUSH_END - 0.52)
      } else if (t >= PUSH_END && t < 0.63) {
        flash = 1 - (t - PUSH_END) / (0.63 - PUSH_END)
      }
      fadeEl.style.opacity = flash.toFixed(3)
    }

    // Black floor under the blueprint + CTA — covers canvas and video
    if (endFadeEl) {
      const black = THREE.MathUtils.clamp((t - VIDEO_OUT) / 0.03, 0, 1)
      endFadeEl.style.opacity = black.toFixed(3)
    }

    // Scroll-scrubbed video: the scrollbar is the play head
    if (video && video.duration) {
      const p = THREE.MathUtils.clamp(
        (t - VIDEO_IN) / (VIDEO_OUT - VIDEO_IN),
        0,
        1
      )
      const target = p * (video.duration - 0.05)
      if (!video.seeking && Math.abs(video.currentTime - target) > 0.02) {
        video.currentTime = target
      }

      let opacity = 0
      if (t > PUSH_END && t <= VIDEO_OUT) {
        opacity = 1
      } else if (t > VIDEO_OUT) {
        opacity = Math.max(0, 1 - (t - VIDEO_OUT) / 0.035)
      }
      video.style.opacity = opacity.toFixed(3)
    }
  })

  return null
}

/* ─── 3D Model — glass curtain-wall material ─── */
function BurjModel() {
  const { scene } = useGLTF(MODEL_PATH)

  useMemo(() => {
    // Glass curtain wall: highly reflective, slight cold tint,
    // clearcoat for the specular "hot" streaks bloom picks up
    const mainMaterial = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#aeb6c2'),
      roughness: 0.18,
      metalness: 0.85,
      clearcoat: 0.5,
      clearcoatRoughness: 0.25,
      reflectivity: 0.8,
      side: THREE.DoubleSide,
      envMapIntensity: 1.7,
    })

    scene.traverse((child) => {
      if (child.isMesh) {
        child.material = mainMaterial
        child.frustumCulled = false
        child.castShadow = true
        child.receiveShadow = true
      }
    })
  }, [scene])

  return <primitive object={scene} scale={[MODEL_SCALE, MODEL_SCALE, MODEL_SCALE]} />
}

/* ─── Spire beacon — blinking aircraft warning light ─── */
function SpireBeacon() {
  const { scene } = useGLTF(MODEL_PATH)
  const matRef = useRef()
  const lightRef = useRef()

  // Find the real top of the scaled model so the beacon sits on the tip
  const topY = useMemo(() => {
    const box = new THREE.Box3().setFromObject(scene)
    return box.max.y * MODEL_SCALE
  }, [scene])

  useFrame((state) => {
    // Sharp strobe pulse, like real aviation obstruction lights
    const pulse = Math.pow(Math.max(0, Math.sin(state.clock.elapsedTime * 1.8)), 12)
    if (matRef.current) matRef.current.emissiveIntensity = 1.5 + pulse * 20
    if (lightRef.current) lightRef.current.intensity = pulse * 40
  })

  return (
    <group position={[0, topY + 2, 0]}>
      <mesh>
        <sphereGeometry args={[1.8, 16, 16]} />
        <meshStandardMaterial
          ref={matRef}
          color="#200000"
          emissive="#ff2a1a"
          emissiveIntensity={1.5}
          toneMapped={false}
        />
      </mesh>
      <pointLight ref={lightRef} color="#ff3322" distance={150} decay={2} />
    </group>
  )
}

/* ─── The glowing window the camera dives into ─── */
function WindowGlow() {
  const scroll = useScroll()
  const matRef = useRef()
  const meshRef = useRef()
  const angle = CAM_ANGLE_END

  useFrame((state) => {
    // Soft warm flicker, like a lit residence at night
    if (matRef.current) {
      matRef.current.emissiveIntensity =
        2.4 + Math.sin(state.clock.elapsedTime * 2.3) * 0.3
    }
    // Once we're "inside" (white flash peak), the window has served
    // its purpose — hide it so its bloom never haunts later phases
    if (meshRef.current) {
      meshRef.current.visible = scroll.offset < PUSH_END
    }
  })

  return (
    <mesh
      ref={meshRef}
      position={[Math.sin(angle) * 55, 95, Math.cos(angle) * 55]}
      rotation={[0, angle, 0]}
    >
      <planeGeometry args={[10, 7]} />
      <meshStandardMaterial
        ref={matRef}
        color="#1a1206"
        emissive="#ffc878"
        emissiveIntensity={2.4}
        toneMapped={false}
      />
    </mesh>
  )
}

/* ─── Atmospheric particles ─── */
function FloatingParticles() {
  const count = 200
  const meshRef = useRef()

  const positions = useMemo(() => {
    const pos = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 600
      pos[i * 3 + 1] = Math.random() * 800
      pos[i * 3 + 2] = (Math.random() - 0.5) * 600
    }
    return pos
  }, [])

  useFrame((state) => {
    if (!meshRef.current) return
    const positions = meshRef.current.geometry.attributes.position.array
    for (let i = 0; i < count; i++) {
      // Gentle drift upward
      positions[i * 3 + 1] += 0.08
      if (positions[i * 3 + 1] > 800) positions[i * 3 + 1] = 0
      // Subtle horizontal sway
      positions[i * 3] += Math.sin(state.clock.elapsedTime * 0.3 + i) * 0.02
    }
    meshRef.current.geometry.attributes.position.needsUpdate = true
  })

  return (
    <points ref={meshRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          array={positions}
          count={count}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial
        size={1.5}
        color="#ffffff"
        transparent
        opacity={0.15}
        sizeAttenuation
        depthWrite={false}
      />
    </points>
  )
}

/* ─── Ground — true mirror reflections, like wet polished granite ─── */
function GroundPlane() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
      <planeGeometry args={[2400, 2400]} />
      <MeshReflectorMaterial
        blur={[400, 120]}
        resolution={1024}
        mixBlur={1}
        mixStrength={14}
        roughness={0.65}
        depthScale={1.2}
        minDepthThreshold={0.4}
        maxDepthThreshold={1.4}
        color="#070708"
        metalness={0.55}
        mirror={0.6}
      />
    </mesh>
  )
}

/* ─── Cinematic Lighting Rig (tower) ─── */
function LightingRig() {
  const scroll = useScroll()
  const keyLightRef = useRef()
  const rimLightRef = useRef()
  const smoothOffset = useRef(0)

  useFrame((state, delta) => {
    const lerpFactor = 1 - Math.pow(0.001, delta)
    smoothOffset.current = THREE.MathUtils.lerp(smoothOffset.current, scroll.offset, lerpFactor)
    const t = Math.min(smoothOffset.current / TOWER_END, 1)

    // Key light follows camera descent
    const y = THREE.MathUtils.lerp(CAM_Y_TOP, CAM_Y_BOTTOM, t)
    if (keyLightRef.current) {
      keyLightRef.current.position.set(400, y + 200, 300)
      keyLightRef.current.target.position.set(0, y - 50, 0)
      keyLightRef.current.target.updateMatrixWorld()
    }

    // Rim light on opposite side for silhouette edge
    if (rimLightRef.current) {
      const angle = THREE.MathUtils.lerp(CAM_ANGLE_START, CAM_ANGLE_END, t)
      rimLightRef.current.position.set(
        -Math.sin(angle) * 500,
        y + 100,
        -Math.cos(angle) * 500
      )
    }
  })

  return (
    <>
      {/* Ambient — very low for drama */}
      <ambientLight intensity={0.15} color="#1a1a2e" />

      {/* Key light — warm white, follows camera */}
      <directionalLight
        ref={keyLightRef}
        intensity={4}
        color="#fff5e6"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.001}
      >
        <orthographicCamera attach="shadow-camera" args={[-200, 200, 200, -200, 1, 2000]} />
      </directionalLight>

      {/* Rim/back light — cool blue, opposite camera */}
      <directionalLight
        ref={rimLightRef}
        intensity={3}
        color="#4a90d9"
      />

      {/* Top-down accent — cold white for spire highlights */}
      <directionalLight
        position={[0, 900, 0]}
        intensity={2}
        color="#e0e8ff"
      />

      {/* Low warm uplight — ground bounce */}
      <pointLight
        position={[0, 20, 0]}
        intensity={1.5}
        color="#ff9a56"
        distance={400}
        decay={2}
      />

      {/* Accent spot — highlights mid-tower detail */}
      <spotLight
        position={[300, 400, 200]}
        intensity={3}
        color="#ffffff"
        angle={0.15}
        penumbra={0.8}
        distance={800}
        decay={2}
      />
    </>
  )
}

/* ─── Post-Processing — cinematic lens stack ─── */
function Effects() {
  const aberrationOffset = useMemo(() => new THREE.Vector2(0.00045, 0.0003), [])

  return (
    <EffectComposer multisampling={4}>
      <Bloom
        intensity={0.75}
        luminanceThreshold={0.5}
        luminanceSmoothing={0.85}
        mipmapBlur
        radius={0.85}
      />
      <ChromaticAberration
        offset={aberrationOffset}
        radialModulation
        modulationOffset={0.4}
      />
      <Noise
        opacity={0.045}
        blendFunction={BlendFunction.OVERLAY}
      />
      <Vignette
        offset={0.25}
        darkness={0.75}
        eskil={false}
      />
    </EffectComposer>
  )
}

/* ─── Architectural floor plan — drawn in SVG, brutalist linework ─── */
function FloorPlan() {
  const wall = 'rgba(255, 255, 255, 0.85)'
  const thin = 'rgba(255, 255, 255, 0.4)'
  const label = 'rgba(255, 255, 255, 0.55)'
  const value = 'rgba(255, 255, 255, 0.9)'

  return (
    <svg
      className="floorplan"
      viewBox="0 0 760 500"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
    >
      {/* Outer walls */}
      <rect x="40" y="60" width="680" height="380" stroke={wall} strokeWidth="3" />

      {/* Window wall along the top — glazing ticks */}
      <line x1="40" y1="60" x2="720" y2="60" stroke={wall} strokeWidth="5" />
      {Array.from({ length: 34 }, (_, i) => (
        <line
          key={i}
          x1={50 + i * 20}
          y1="56"
          x2={50 + i * 20}
          y2="64"
          stroke={thin}
          strokeWidth="1"
        />
      ))}

      {/* Interior partitions */}
      <line x1="400" y1="60" x2="400" y2="210" stroke={wall} strokeWidth="2" />
      <line x1="40" y1="280" x2="330" y2="280" stroke={wall} strokeWidth="2" />
      <line x1="395" y1="280" x2="720" y2="280" stroke={wall} strokeWidth="2" />
      <line x1="500" y1="280" x2="500" y2="440" stroke={wall} strokeWidth="2" />
      <line x1="330" y1="280" x2="330" y2="375" stroke={wall} strokeWidth="2" />

      {/* Door swings */}
      <path d="M 330 375 A 45 45 0 0 1 375 420" stroke={thin} strokeWidth="1" />
      <line x1="330" y1="375" x2="330" y2="420" stroke={wall} strokeWidth="2" />
      <path d="M 400 210 A 50 50 0 0 1 450 260" stroke={thin} strokeWidth="1" />

      {/* Furniture — living */}
      <rect x="100" y="150" width="150" height="56" stroke={thin} strokeWidth="1" />
      <rect x="130" y="225" width="90" height="32" stroke={thin} strokeWidth="1" />
      {/* Kitchen island + run */}
      <rect x="470" y="120" width="120" height="40" stroke={thin} strokeWidth="1" />
      <line x1="700" y1="80" x2="700" y2="260" stroke={thin} strokeWidth="8" opacity="0.25" />
      {/* Bed */}
      <rect x="90" y="320" width="130" height="90" stroke={thin} strokeWidth="1" />
      <line x1="90" y1="345" x2="220" y2="345" stroke={thin} strokeWidth="1" />
      {/* Bath fixtures */}
      <rect x="530" y="310" width="70" height="36" rx="16" stroke={thin} strokeWidth="1" />
      <circle cx="660" cy="330" r="14" stroke={thin} strokeWidth="1" />

      {/* Dimension line — top */}
      <line x1="40" y1="30" x2="720" y2="30" stroke={thin} strokeWidth="1" />
      <line x1="40" y1="24" x2="40" y2="36" stroke={thin} strokeWidth="1" />
      <line x1="720" y1="24" x2="720" y2="36" stroke={thin} strokeWidth="1" />
      <text x="380" y="22" textAnchor="middle" fill={label} fontSize="11" letterSpacing="2" fontFamily="Inter, sans-serif">
        16.0 M — CONTINUOUS GLAZING
      </text>

      {/* Dimension line — left */}
      <line x1="18" y1="60" x2="18" y2="440" stroke={thin} strokeWidth="1" />
      <line x1="12" y1="60" x2="24" y2="60" stroke={thin} strokeWidth="1" />
      <line x1="12" y1="440" x2="24" y2="440" stroke={thin} strokeWidth="1" />
      <text x="10" y="250" fill={label} fontSize="11" letterSpacing="2" fontFamily="Inter, sans-serif" transform="rotate(-90 10 250)" textAnchor="middle">
        9.0 M
      </text>

      {/* Room labels */}
      <text x="220" y="120" textAnchor="middle" fill={value} fontSize="13" fontWeight="600" letterSpacing="3" fontFamily="Inter, sans-serif">LIVING</text>
      <text x="220" y="138" textAnchor="middle" fill={label} fontSize="10" letterSpacing="2" fontFamily="Inter, sans-serif">85 M²</text>

      <text x="560" y="105" textAnchor="middle" fill={value} fontSize="13" fontWeight="600" letterSpacing="3" fontFamily="Inter, sans-serif">KITCHEN</text>
      <text x="560" y="123" textAnchor="middle" fill={label} fontSize="10" letterSpacing="2" fontFamily="Inter, sans-serif">CALACATTA ISLAND</text>

      <text x="180" y="300" textAnchor="middle" fill={value} fontSize="13" fontWeight="600" letterSpacing="3" fontFamily="Inter, sans-serif">MASTER SUITE</text>
      <text x="180" y="318" textAnchor="middle" fill={label} fontSize="10" letterSpacing="2" fontFamily="Inter, sans-serif">42 M²</text>

      <text x="610" y="385" textAnchor="middle" fill={value} fontSize="13" fontWeight="600" letterSpacing="3" fontFamily="Inter, sans-serif">BATH</text>
      <text x="415" y="385" textAnchor="middle" fill={value} fontSize="12" fontWeight="600" letterSpacing="2" fontFamily="Inter, sans-serif" transform="rotate(-90 415 385)">ENTRY</text>

      <text x="560" y="225" textAnchor="middle" fill={label} fontSize="10" letterSpacing="2" fontFamily="Inter, sans-serif">DINING</text>
    </svg>
  )
}

/* ─── Editorial Overlay ─── */
function EditorialOverlay() {
  return (
    <Scroll html style={{ width: '100%', zIndex: 5 }}>
      {/* PAGE 0: OBSERVATION & SPIRE */}
      <section className="overlay-section overlay-section--right" style={{ top: '0vh' }}>
        <div className="overlay-card">
          <p className="overlay-card__eyebrow">Floors 154–163 — Observation</p>
          <h1 className="overlay-card__title">The Pinnacle</h1>
          <div className="overlay-card__divider" />
          <p className="overlay-card__body">
            828 metres. At the summit, a service elevator shaft and
            broadcast antenna pierce the sky. Level 148 — "At the Top Sky" —
            is the highest occupied floor, offering 360-degree views across
            the Arabian Gulf, the desert, and the city grid below.
          </p>
          <div className="overlay-card__specs">
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Spire height</span>
              <span className="overlay-card__spec-value">244 m</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Service elevator</span>
              <span className="overlay-card__spec-value">Floor 160</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Observatory</span>
              <span className="overlay-card__spec-value">Floors 124 & 148</span>
            </div>
          </div>
        </div>
      </section>

      {/* PAGE 1: CORPORATE SUITES */}
      <section className="overlay-section overlay-section--left" style={{ top: '100vh' }}>
        <div className="overlay-card">
          <p className="overlay-card__eyebrow">Floors 111–154 — Corporate Suites</p>
          <p className="overlay-card__stat">43</p>
          <h2 className="overlay-card__title" style={{ fontSize: 'clamp(1.5rem, 3vw, 2.25rem)' }}>
            Floors of boutique offices above the clouds
          </h2>
          <div className="overlay-card__divider" />
          <p className="overlay-card__body">
            The upper third narrows to a single wing of the Y-plan.
            Boutique office suites and the observatory elevator occupy
            these floors. The cross-section shrinks from a three-lobed
            footprint to a single slender column — reducing wind load
            by 40% compared to a conventional box tower.
          </p>
          <div className="overlay-card__specs">
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Floor plan</span>
              <span className="overlay-card__spec-value">Single wing</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Elevator system</span>
              <span className="overlay-card__spec-value">Boutique office express</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Wind sway (top)</span>
              <span className="overlay-card__spec-value">~2 m at peak</span>
            </div>
          </div>
        </div>
      </section>

      {/* PAGE 2: SKY LOBBIES & ELEVATORS */}
      <section className="overlay-section overlay-section--right" style={{ top: '200vh' }}>
        <div className="overlay-card">
          <p className="overlay-card__eyebrow">Floors 43 / 76 / 123 — Sky Lobbies</p>
          <p className="overlay-card__stat">10<span style={{ fontSize: '0.4em', fontWeight: 700 }}> m/s</span></p>
          <h2 className="overlay-card__title" style={{ fontSize: 'clamp(1.5rem, 3vw, 2.25rem)' }}>
            The vertical commute
          </h2>
          <div className="overlay-card__divider" />
          <p className="overlay-card__body">
            No single elevator serves the full tower. Double-deck express
            shuttles race to sky lobbies on floors 43, 76 and 123 — where
            passengers transfer to local lifts. Mechanical floors between
            zones house the chillers, pumps and switchgear that keep a
            vertical city of 35,000 people alive.
          </p>
          <div className="overlay-card__specs">
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Travel height</span>
              <span className="overlay-card__spec-value">504 m — world record</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Shuttle type</span>
              <span className="overlay-card__spec-value">Double-deck express</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Mechanical floors</span>
              <span className="overlay-card__spec-value">7 double-storey decks</span>
            </div>
          </div>
        </div>
      </section>

      {/* PAGE 3: Y-PLAN RESIDENCES */}
      <section className="overlay-section overlay-section--left" style={{ top: '300vh' }}>
        <div className="overlay-card">
          <p className="overlay-card__eyebrow">Floors 45–108 — Luxury Residences</p>
          <h2 className="overlay-card__title">The Y-Plan<br />Residences</h2>
          <div className="overlay-card__divider" />
          <p className="overlay-card__body">
            900 private residences arranged in a triaxial Y-shaped plan.
            Each of the three wings provides unobstructed views — no unit
            faces another. Luxury residential shuttles and local elevators
            serve dedicated lobby zones to prevent mixing with hotel or
            office traffic.
          </p>
          <div className="overlay-card__specs">
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Floor plan</span>
              <span className="overlay-card__spec-value">3-wing Y-shape</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Elevators</span>
              <span className="overlay-card__spec-value">Residential shuttle + locals</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Units</span>
              <span className="overlay-card__spec-value">900 residences</span>
            </div>
          </div>
        </div>
      </section>

      {/* PAGE 4: THE BUTTRESSED CORE */}
      <section className="overlay-section overlay-section--right" style={{ top: '400vh' }}>
        <div className="overlay-card">
          <p className="overlay-card__eyebrow">Structure — The Buttressed Core</p>
          <h2 className="overlay-card__title">A flower<br />cast in concrete</h2>
          <div className="overlay-card__divider" />
          <p className="overlay-card__body">
            The plan is borrowed from the Hymenocallis desert flower:
            a hexagonal core buttressed by three wings. Each wing braces
            the others, so the tower resists twisting winds without a
            single structural gimmick. As it rises, 27 setbacks spiral
            upward — deliberately confusing the wind so vortices never
            organise.
          </p>
          <div className="overlay-card__specs">
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Concrete</span>
              <span className="overlay-card__spec-value">330,000 m&sup3;</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Rebar</span>
              <span className="overlay-card__spec-value">39,000 tonnes</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Setbacks</span>
              <span className="overlay-card__spec-value">27 spiralling tiers</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Cladding</span>
              <span className="overlay-card__spec-value">26,000 glass panels</span>
            </div>
          </div>
        </div>
      </section>

      {/* PAGE 5: ARMANI HOTEL + the invitation */}
      <section className="overlay-section overlay-section--left" style={{ top: '500vh' }}>
        <div className="overlay-card">
          <p className="overlay-card__eyebrow">Floors 1–39 — Armani Hotel Dubai</p>
          <h2 className="overlay-card__title">Where the<br />Tower Meets<br />the Ground</h2>
          <div className="overlay-card__divider" />
          <p className="overlay-card__body">
            The widest section of the Y-plan houses the Armani Hotel —
            160 guest rooms designed by Giorgio Armani himself. Above,
            one window still glows. Keep scrolling — we're going in.
          </p>
          <div className="overlay-card__specs">
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Hotel rooms</span>
              <span className="overlay-card__spec-value">160</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Foundation depth</span>
              <span className="overlay-card__spec-value">50 m below ground</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Total elevators</span>
              <span className="overlay-card__spec-value">57 + 8 escalators</span>
            </div>
          </div>
        </div>
      </section>

      {/* PHASE 3: VIDEO WALKTHROUGH CARDS */}
      <section className="overlay-section overlay-section--left" style={{ top: '650vh' }}>
        <div className="overlay-card overlay-card--on-video">
          <p className="overlay-card__eyebrow">Residence 80.B — Entry</p>
          <h2 className="overlay-card__title">Step inside</h2>
          <div className="overlay-card__divider" />
          <p className="overlay-card__body">
            The walkthrough is yours to control — scroll to walk forward,
            stop to linger, scroll back to return. Wide-plank European oak
            runs the length of the residence under 3.2-metre ceilings.
          </p>
          <div className="overlay-card__specs">
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Total area</span>
              <span className="overlay-card__spec-value">170 m&sup2;</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Ceiling height</span>
              <span className="overlay-card__spec-value">3.2 m</span>
            </div>
          </div>
        </div>
      </section>

      <section className="overlay-section overlay-section--right" style={{ top: '760vh' }}>
        <div className="overlay-card overlay-card--on-video">
          <p className="overlay-card__eyebrow">Residence 80.B — Living</p>
          <h2 className="overlay-card__title">A room<br />above the world</h2>
          <div className="overlay-card__divider" />
          <p className="overlay-card__body">
            The living space runs the full width of the wing — 85 square
            metres ending in floor-to-ceiling glazing, 388 metres above
            the city.
          </p>
          <div className="overlay-card__specs">
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Living area</span>
              <span className="overlay-card__spec-value">85 m&sup2;</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Glazing</span>
              <span className="overlay-card__spec-value">Low-E double, full height</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Floor</span>
              <span className="overlay-card__spec-value">Smoked European oak</span>
            </div>
          </div>
        </div>
      </section>

      <section className="overlay-section overlay-section--left" style={{ top: '850vh' }}>
        <div className="overlay-card overlay-card--on-video">
          <p className="overlay-card__eyebrow">Residence 80.B — Kitchen</p>
          <h2 className="overlay-card__title">Marble,<br />oak, steel</h2>
          <div className="overlay-card__divider" />
          <p className="overlay-card__body">
            A 2.6-metre island cut from a single block of Calacatta
            marble. Cabinetry is smoked oak with recessed bronze pulls;
            appliances disappear behind full-height panels.
          </p>
          <div className="overlay-card__specs">
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Island</span>
              <span className="overlay-card__spec-value">Calacatta marble, 2.6 m</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Cabinetry</span>
              <span className="overlay-card__spec-value">Smoked oak + bronze</span>
            </div>
            <div className="overlay-card__spec-row">
              <span className="overlay-card__spec-label">Worktop</span>
              <span className="overlay-card__spec-value">40 mm mitred stone</span>
            </div>
          </div>
        </div>
      </section>

      {/* PHASE 4: BLUEPRINT */}
      <section className="overlay-section overlay-section--center" style={{ top: '930vh' }}>
        <div className="overlay-card overlay-card--plan">
          <p className="overlay-card__eyebrow" style={{ textAlign: 'center' }}>
            Residence 80.B — Floor Plan
          </p>
          <h2 className="overlay-card__title" style={{ textAlign: 'center' }}>
            What you just<br />walked through
          </h2>
          <FloorPlan />
        </div>
      </section>

      {/* PAGE 10: CTA */}
      <section className="overlay-section overlay-section--center" style={{ top: '1000vh' }}>
        <div className="cta-backdrop">
          <div className="overlay-card" style={{ textAlign: 'center' }}>
            <p className="overlay-card__eyebrow">Your Move</p>
            <h2 className="overlay-card__title">Build at this<br />scale.</h2>
            <div className="overlay-card__divider" style={{ margin: '1.5rem auto' }} />
            <p className="overlay-card__body" style={{ margin: '0 auto' }}>
              We design spatial experiences for the developments that
              define skylines. If your next project demands this level
              of craft — let's talk.
            </p>
            <button className="overlay-card__cta" type="button">
              Request a Proposal
            </button>
          </div>
        </div>
      </section>
    </Scroll>
  )
}

/* ─── App ─── */
export default function App() {
  const [loaded, setLoaded] = useState(false)
  const handleLoaded = useCallback(() => setLoaded(true), [])

  return (
    <>
      <Loader onLoaded={handleLoaded} />

      <Canvas
        gl={{
          antialias: true,
          alpha: false,
          powerPreference: 'high-performance',
          stencil: false,
        }}
        dpr={[1, 2]}
        shadows
        camera={{
          fov: 35,
          near: 0.4,
          far: 5000,
          position: [
            Math.sin(CAM_ANGLE_START) * CAM_RADIUS,
            CAM_Y_TOP,
            Math.cos(CAM_ANGLE_START) * CAM_RADIUS,
          ],
        }}
        style={{ position: 'fixed', inset: 0 }}
        onCreated={({ gl }) => {
          gl.setClearColor('#000000')
          gl.toneMapping = THREE.ACESFilmicToneMapping
          gl.toneMappingExposure = 1.1
          gl.shadowMap.enabled = true
          gl.shadowMap.type = THREE.PCFSoftShadowMap
        }}
      >
        {/* Subtle environment reflections — no visible background */}
        <Environment preset="city" background={false} environmentIntensity={0.65} />

        {/* Blue-black atmospheric haze — depth without killing the void */}
        <fog attach="fog" args={['#04060c', 550, 2100]} />

        {/* Distant starfield — barely-there night sky */}
        <Stars radius={1600} depth={400} count={3500} factor={10} saturation={0} fade speed={0.4} />

        <ScrollControls pages={SCROLL_PAGES} damping={0.35}>
          <LightingRig />
          <CameraRig />
          <ScrollDirector />
          <Suspense fallback={null}>
            <BurjModel />
            <SpireBeacon />
          </Suspense>
          <WindowGlow />
          <FloatingParticles />
          {/* Shimmering air — slow drifting motes hugging the tower */}
          <Sparkles
            count={140}
            scale={[320, 760, 320]}
            position={[0, 380, 0]}
            size={2.5}
            speed={0.25}
            opacity={0.35}
            color="#9db4ff"
          />
          <GroundPlane />
          <EditorialOverlay />
        </ScrollControls>

        <Effects />
      </Canvas>

      {/* Phase 3 — the scroll-scrubbed walkthrough. Never autoplays:
          ScrollDirector maps scroll position directly to currentTime. */}
      <video
        id="walkthrough-video"
        className="walkthrough-video"
        src="/walkthrough.mp4"
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
      />

      {/* Black floor under the blueprint + CTA phase */}
      <div id="end-fade" className="end-fade" />

      {/* White flash for the window-dive cut */}
      <div id="scene-fade" className="scene-fade" />

      <div className="scroll-hint">
        <div className="scroll-hint__line" />
        <span className="scroll-hint__label">Scroll to descend</span>
      </div>

      {/* Altitude HUD — updated imperatively by ScrollDirector */}
      <div id="hud-root" className="hud">
        <span className="hud__label">Elevation</span>
        <div className="hud__readout">
          <span id="hud-altitude-value" className="hud__value">828</span>
          <span className="hud__unit">m</span>
        </div>
        <span id="hud-altitude-zone" className="hud__zone">Spire &amp; Observation</span>
      </div>

      {/* Descent progress track */}
      <div className="hud-progress">
        <div id="hud-progress-fill" className="hud-progress__fill" />
      </div>
    </>
  )
}
