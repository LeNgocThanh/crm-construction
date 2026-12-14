'use client'

import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

/**
 * Vien canh cua mot hop. Geometry duoc tao lai chi khi kich thuoc doi,
 * va duoc dispose de khong ro bo nho GPU khi keo tha.
 */
export function BoxEdges({
  size,
  position,
  color,
  opacity = 1,
}: {
  size: [number, number, number]
  position: [number, number, number]
  color: string
  opacity?: number
}) {
  const [l, h, w] = size
  const geometry = useMemo(() => {
    const box = new THREE.BoxGeometry(l, h, w)
    const edges = new THREE.EdgesGeometry(box)
    box.dispose()
    return edges
  }, [l, h, w])

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <lineSegments position={position} geometry={geometry} raycast={() => null}>
      <lineBasicMaterial color={color} transparent={opacity < 1} opacity={opacity} />
    </lineSegments>
  )
}
