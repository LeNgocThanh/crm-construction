'use client'

import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { boundsCenter, boundsSize, type SceneBounds } from './SceneEnvironment'

export type CameraViewPreset = 'perspective' | 'front' | 'side' | 'top'

export const CAMERA_VIEW_OPTIONS: Array<{ value: CameraViewPreset; label: string }> = [
  { value: 'perspective', label: 'Phối cảnh' },
  { value: 'front', label: 'Mặt tiền' },
  { value: 'side', label: 'Mặt bên' },
  { value: 'top', label: 'Mặt bằng' },
]

// Mat tien = phia +Z (openings face 'front' duoc dat o +Z).
const VIEW_DIRECTIONS: Record<CameraViewPreset, [number, number, number]> = {
  perspective: [1, 0.78, 1.15],
  front: [0, 0.18, 1],
  side: [1, 0.18, 0],
  top: [0, 1, 0.0001],
}

/**
 * Dua camera ve goc nhin chuan va canh vua khung mo hinh.
 * Chi chay khi `fitKey` thay doi (doi assembly / tang / bam nut goc nhin),
 * khong tu nhay khi user dang keo tha block.
 */
export function CameraRig({ bounds, view, fitKey }: { bounds: SceneBounds; view: CameraViewPreset; fitKey: string | number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = useThree((s) => s.controls) as any
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null)
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds

  useEffect(() => {
    const b = boundsRef.current
    const [cx, cy, cz] = boundsCenter(b)
    const size = boundsSize(b)
    const radius = 0.5 * Math.sqrt(size[0] ** 2 + size[1] ** 2 + size[2] ** 2)
    const fov = THREE.MathUtils.degToRad(camera.fov || 45)
    const aspect = camera.aspect || 1.6
    const fitFov = aspect < 1 ? 2 * Math.atan(Math.tan(fov / 2) * aspect) : fov
    const distance = (radius / Math.sin(fitFov / 2)) * 1.08
    const dir = new THREE.Vector3(...VIEW_DIRECTIONS[view]).normalize()
    const target = new THREE.Vector3(cx, view === 'top' ? 0 : cy * 0.85, cz)
    goal.current = { pos: target.clone().add(dir.multiplyScalar(distance)), target }
    camera.far = Math.max(1000, distance * 10)
    camera.updateProjectionMatrix()
  }, [fitKey, view, camera])

  // Huy animation neu user tu xoay / zoom
  useEffect(() => {
    if (!controls?.addEventListener) return
    const stop = () => { goal.current = null }
    controls.addEventListener('start', stop)
    return () => controls.removeEventListener('start', stop)
  }, [controls])

  useFrame((_, delta) => {
    const g = goal.current
    if (!g) return
    const t = 1 - Math.exp(-delta * 7)
    camera.position.lerp(g.pos, t)
    if (controls?.target) {
      controls.target.lerp(g.target, t)
      controls.update()
    } else {
      camera.lookAt(g.target)
    }
    if (camera.position.distanceTo(g.pos) < 0.02) goal.current = null
  })

  return null
}
