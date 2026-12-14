'use client'

import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Html, Line } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import {
  buildWallPieces,
  createHipRoofGeometry,
  createShedRoofGeometry,
  faceSpan,
  wallPieceToBox,
  type BoxSpec,
  type Face,
  type FaceOpening,
} from './geometry'

export type PartMaterial = {
  color: string
  opacity?: number
  emissive?: string
  emissiveIntensity?: number
  roughness?: number
}

export type OpeningColors = { glass: string; door: string; vent: string }

type ClickHandler = (e: ThreeEvent<MouseEvent>) => void

function Mat({ m, side, flat }: { m: PartMaterial; side?: THREE.Side; flat?: boolean }) {
  const opacity = m.opacity ?? 1
  return (
    <meshStandardMaterial
      color={m.color}
      transparent={opacity < 1}
      opacity={opacity}
      depthWrite={opacity >= 1}
      emissive={m.emissive || '#000000'}
      emissiveIntensity={m.emissiveIntensity || 0}
      roughness={m.roughness ?? 0.85}
      metalness={0}
      side={side}
      flatShading={flat}
    />
  )
}

function Boxes({ boxes, material, onClick }: { boxes: BoxSpec[]; material: PartMaterial; onClick?: ClickHandler }) {
  return (
    <>
      {boxes.map((b, i) => (
        <mesh key={i} position={b.position} castShadow receiveShadow onClick={onClick}>
          <boxGeometry args={b.size} />
          <Mat m={material} />
        </mesh>
      ))}
    </>
  )
}

/** Tam kinh / canh cua dat giua chieu day tuong. */
function OpeningPanes({ openings, length, width, inset, colors, opacity, onClick }: {
  openings: FaceOpening[]
  length: number
  width: number
  /** khoang cach tu mep khoi vao tam tuong */
  inset: number
  colors: OpeningColors
  opacity: number
  onClick?: ClickHandler
}) {
  return (
    <>
      {openings.map((o, i) => {
        const cy = o.bottom + o.height / 2
        const side = o.face === 'left' || o.face === 'right'
        const pos: [number, number, number] =
          o.face === 'front' ? [o.offset, cy, width / 2 - inset]
            : o.face === 'back' ? [o.offset, cy, -width / 2 + inset]
              : o.face === 'left' ? [-length / 2 + inset, cy, o.offset]
                : [length / 2 - inset, cy, o.offset]
        const isGlass = o.kind === 'window'
        const color = o.kind === 'door' ? colors.door : o.kind === 'vent' ? colors.vent : colors.glass
        return (
          <mesh key={i} position={pos} rotation={[0, side ? Math.PI / 2 : 0, 0]} onClick={onClick}>
            <planeGeometry args={[o.width, o.height]} />
            <meshStandardMaterial
              color={color}
              transparent
              opacity={isGlass ? Math.min(opacity, 0.45) : Math.min(opacity, o.kind === 'door' ? 0.95 : 0.8)}
              roughness={isGlass ? 0.08 : 0.7}
              metalness={isGlass ? 0.3 : 0}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        )
      })}
    </>
  )
}

const FACES: Face[] = ['front', 'back', 'left', 'right']

/**
 * Phong dang "vo tuong": san + 4 vach mong, khoet dung o mo, khong tran
 * -> nhin tu tren xuong thay duoc bo tri ben trong.
 * Toa do local: tam day khoi.
 */
export function RoomShell({ length, width, height, openings, wall, floor, colors, thickness = 0.12, onClick }: {
  length: number
  width: number
  height: number
  openings: FaceOpening[]
  wall: PartMaterial
  floor: PartMaterial
  colors: OpeningColors
  thickness?: number
  onClick?: ClickHandler
}) {
  const t = Math.min(thickness, length / 4, width / 4)
  const boxes = useMemo(() => {
    const out: BoxSpec[] = []
    for (const face of FACES) {
      const span = faceSpan(face, length, width, t)
      const faceOpenings = openings.filter((o) => o.face === face)
      for (const piece of buildWallPieces(span, height, faceOpenings)) {
        out.push(wallPieceToBox(face, piece, length, width, t))
      }
    }
    return out
  }, [length, width, height, t, openings])

  return (
    <group>
      <mesh position={[0, 0.04, 0]} receiveShadow onClick={onClick}>
        <boxGeometry args={[length, 0.08, width]} />
        <Mat m={floor} />
      </mesh>
      <Boxes boxes={boxes} material={wall} onClick={onClick} />
      <OpeningPanes openings={openings} length={length} width={width} inset={t / 2} colors={colors} opacity={wall.opacity ?? 1} onClick={onClick} />
    </group>
  )
}

/** Block tuong (component wall): 1 tam dac day = width, khoet o mo truoc/sau xuyen qua. */
export function WallSlab({ length, width, height, openings, wall, colors, onClick }: {
  length: number
  width: number
  height: number
  openings: FaceOpening[]
  wall: PartMaterial
  colors: OpeningColors
  onClick?: ClickHandler
}) {
  const through = useMemo(() => openings.filter((o) => o.face === 'front' || o.face === 'back'), [openings])
  const boxes = useMemo<BoxSpec[]>(
    () => buildWallPieces(length, height, through).map((p) => ({
      position: [(p.u0 + p.u1) / 2, (p.v0 + p.v1) / 2, 0],
      size: [p.u1 - p.u0, p.v1 - p.v0, width],
    })),
    [length, width, height, through]
  )
  const panes = useMemo(() => through.map((o) => ({ ...o, face: 'front' as Face })), [through])
  return (
    <group>
      <Boxes boxes={boxes} material={wall} onClick={onClick} />
      <OpeningPanes openings={panes} length={length} width={width} inset={width / 2} colors={colors} opacity={wall.opacity ?? 1} onClick={onClick} />
    </group>
  )
}

function useDisposable<T extends THREE.BufferGeometry>(factory: () => T, deps: unknown[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const geometry = useMemo(factory, deps)
  useEffect(() => () => geometry.dispose(), [geometry])
  return geometry
}

function HipRoof({ length, width, height, material, onClick }: { length: number; width: number; height: number; material: PartMaterial; onClick?: ClickHandler }) {
  const geometry = useDisposable(() => createHipRoofGeometry(length, width, height), [length, width, height])
  return (
    <mesh geometry={geometry} castShadow receiveShadow onClick={onClick}>
      <Mat m={material} side={THREE.DoubleSide} flat />
    </mesh>
  )
}

function ShedRoof({ length, width, height, material, onClick }: { length: number; width: number; height: number; material: PartMaterial; onClick?: ClickHandler }) {
  const geometry = useDisposable(() => createShedRoofGeometry(length, width, height), [length, width, height])
  return (
    <mesh geometry={geometry} castShadow receiveShadow onClick={onClick}>
      <Mat m={material} side={THREE.DoubleSide} flat />
    </mesh>
  )
}

/**
 * Mai theo preset, chiem tron chieu cao block mai. Toa do local: tam day khoi.
 * - thai_basic: mai 4 mai, nok theo canh dai
 * - lean_to: mai don, cao phia sau
 * - terrace: san thuong (san + lan can)
 * - con lai / flat: tam mai bang
 */
export function RoofMesh({ preset, length, width, height, roof, parapet, onClick }: {
  preset: string
  length: number
  width: number
  height: number
  roof: PartMaterial
  parapet: PartMaterial
  onClick?: ClickHandler
}) {
  if (preset === 'thai_basic') return <HipRoof length={length} width={width} height={height} material={roof} onClick={onClick} />
  if (preset === 'lean_to') return <ShedRoof length={length} width={width} height={height} material={roof} onClick={onClick} />
  if (preset === 'terrace') {
    const slab = Math.min(0.15, height)
    const railH = Math.max(0.1, Math.min(1.0, height - slab))
    const t = 0.12
    const rails: BoxSpec[] = [
      { position: [0, slab + railH / 2, width / 2 - t / 2], size: [length, railH, t] },
      { position: [0, slab + railH / 2, -width / 2 + t / 2], size: [length, railH, t] },
      { position: [-length / 2 + t / 2, slab + railH / 2, 0], size: [t, railH, Math.max(0.1, width - 2 * t)] },
      { position: [length / 2 - t / 2, slab + railH / 2, 0], size: [t, railH, Math.max(0.1, width - 2 * t)] },
    ]
    return (
      <group>
        <mesh position={[0, slab / 2, 0]} castShadow receiveShadow onClick={onClick}>
          <boxGeometry args={[length, slab, width]} />
          <Mat m={roof} />
        </mesh>
        <Boxes boxes={rails} material={parapet} onClick={onClick} />
      </group>
    )
  }
  const slab = Math.min(0.25, height)
  return (
    <mesh position={[0, slab / 2, 0]} castShadow receiveShadow onClick={onClick}>
      <boxGeometry args={[length, slab, width]} />
      <Mat m={roof} />
    </mesh>
  )
}

/**
 * Duong kich thuoc cho block dang chon (toa do the gioi, min corner).
 * Dai (x) theo canh mat tien, sau (z) theo canh phai, cao (y) o goc truoc-phai.
 */
export function DimensionLines({ x, y, z, length, width, height, color = '#38bdf8' }: {
  x: number
  y: number
  z: number
  length: number
  width: number
  height: number
  color?: string
}) {
  const off = 0.45
  const tick = 0.18
  const front = z + width
  const right = x + length
  const label = (text: string) => (
    <div style={{ fontSize: 11, fontWeight: 700, color: '#0f172a', background: color, padding: '1px 6px', borderRadius: 5, whiteSpace: 'nowrap' }}>{text}</div>
  )
  const fmt = (v: number) => `${Number(v.toFixed(2))} m`
  return (
    <group raycast={() => null}>
      {/* Chieu dai */}
      <Line points={[[x, y + 0.02, front + off], [right, y + 0.02, front + off]]} color={color} lineWidth={1.5} />
      <Line points={[[x, y + 0.02, front + off - tick], [x, y + 0.02, front + off + tick]]} color={color} lineWidth={1.5} />
      <Line points={[[right, y + 0.02, front + off - tick], [right, y + 0.02, front + off + tick]]} color={color} lineWidth={1.5} />
      <Html position={[x + length / 2, y + 0.02, front + off + 0.3]} center style={{ pointerEvents: 'none' }}>{label(`Dài ${fmt(length)}`)}</Html>
      {/* Chieu sau */}
      <Line points={[[right + off, y + 0.02, z], [right + off, y + 0.02, front]]} color={color} lineWidth={1.5} />
      <Line points={[[right + off - tick, y + 0.02, z], [right + off + tick, y + 0.02, z]]} color={color} lineWidth={1.5} />
      <Line points={[[right + off - tick, y + 0.02, front], [right + off + tick, y + 0.02, front]]} color={color} lineWidth={1.5} />
      <Html position={[right + off + 0.3, y + 0.02, z + width / 2]} center style={{ pointerEvents: 'none' }}>{label(`Sâu ${fmt(width)}`)}</Html>
      {/* Chieu cao */}
      <Line points={[[right + off, y, front + off], [right + off, y + height, front + off]]} color={color} lineWidth={1.5} />
      <Html position={[right + off + 0.25, y + height / 2, front + off]} center style={{ pointerEvents: 'none' }}>{label(`Cao ${fmt(height)}`)}</Html>
    </group>
  )
}
