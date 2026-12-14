'use client'

import { useLayoutEffect, useRef } from 'react'
import * as THREE from 'three'
import { ContactShadows, Grid } from '@react-three/drei'
import type { SceneTheme } from './scene-theme'

export type SceneBounds = {
  min: [number, number, number]
  max: [number, number, number]
}

export function boundsCenter(b: SceneBounds): [number, number, number] {
  return [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]
}

export function boundsSize(b: SceneBounds): [number, number, number] {
  return [
    Math.max(1, b.max[0] - b.min[0]),
    Math.max(1, b.max[1] - b.min[1]),
    Math.max(1, b.max[2] - b.min[2]),
  ]
}

/**
 * Anh sang + mat dat + bong do cho designer 3D.
 * Vung do bong cua den chinh duoc tinh theo kich thuoc mo hinh de bong khong bi cat.
 */
export function SceneEnvironment({ theme, bounds }: { theme: SceneTheme; bounds: SceneBounds }) {
  const lightRef = useRef<THREE.DirectionalLight>(null)
  const center = boundsCenter(bounds)
  const size = boundsSize(bounds)
  const radius = Math.max(size[0], size[1], size[2]) * 0.75 + 4

  useLayoutEffect(() => {
    const light = lightRef.current
    if (!light) return
    light.target.position.set(center[0], 0, center[2])
    light.target.updateMatrixWorld()
    const cam = light.shadow.camera
    cam.left = -radius
    cam.right = radius
    cam.top = radius
    cam.bottom = -radius
    cam.near = 0.5
    cam.far = radius * 5
    cam.updateProjectionMatrix()
  }, [center[0], center[2], radius])

  const groundSize = Math.max(60, radius * 6)

  return (
    <>
      <color attach="background" args={[theme.background]} />
      <fog attach="fog" args={[theme.fogColor, radius * 6, radius * 14]} />
      <hemisphereLight args={[theme.hemisphereSky, theme.hemisphereGround, theme.hemisphereIntensity]} />
      <directionalLight
        ref={lightRef}
        position={[center[0] + radius * 1.1, radius * 1.8, center[2] + radius * 0.8]}
        intensity={theme.keyLightIntensity}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[center[0] - radius, radius * 0.8, center[2] - radius]} intensity={theme.fillLightIntensity} />

      {/* Mat dat nhan bong that tu den chinh */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], -0.01, center[2]]} receiveShadow>
        <planeGeometry args={[groundSize, groundSize]} />
        <meshStandardMaterial color={theme.groundColor} roughness={1} metalness={0} />
      </mesh>

      {theme.contactShadowOpacity > 0 && (
        <ContactShadows
          position={[center[0], 0.005, center[2]]}
          scale={radius * 3}
          resolution={1024}
          far={Math.max(4, size[1])}
          blur={2.4}
          opacity={theme.contactShadowOpacity}
        />
      )}

      {theme.showGrid && (
        <Grid
          args={[120, 120]}
          position={[0, 0.002, 0]}
          cellSize={1}
          cellThickness={0.3}
          sectionSize={5}
          sectionThickness={0.7}
          cellColor={theme.gridCell}
          sectionColor={theme.gridSection}
          fadeDistance={Math.max(80, radius * 8)}
          fadeStrength={1}
          infiniteGrid
        />
      )}
    </>
  )
}
