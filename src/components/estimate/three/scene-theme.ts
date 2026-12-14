/**
 * Theme hien thi cho designer 3D.
 *
 * - solid: mau theo cong nang phong (space_type), nen toi, de thao tac.
 * - xray: trong suot de canh chong lap.
 * - presentation: mo hinh trang kieu sa ban kien truc, nen sang, de chup dua vao proposal.
 */

export type SceneViewMode = 'solid' | 'xray' | 'presentation'

export type SceneTheme = {
  background: string
  fogColor: string
  hemisphereSky: string
  hemisphereGround: string
  hemisphereIntensity: number
  keyLightIntensity: number
  fillLightIntensity: number
  groundColor: string
  gridCell: string
  gridSection: string
  showGrid: boolean
  showAxes: boolean
  contactShadowOpacity: number
  edgeColor: string
  edgeOpacity: number
  opaque: boolean
  bodyOpacity: number
}

export const SCENE_THEMES: Record<SceneViewMode, SceneTheme> = {
  solid: {
    background: '#0f172a',
    fogColor: '#0f172a',
    hemisphereSky: '#e0f2fe',
    hemisphereGround: '#1e293b',
    hemisphereIntensity: 0.55,
    keyLightIntensity: 1.6,
    fillLightIntensity: 0.35,
    groundColor: '#111c30',
    gridCell: '#1e2b44',
    gridSection: '#334155',
    showGrid: true,
    showAxes: true,
    contactShadowOpacity: 0.55,
    edgeColor: '#0b1220',
    edgeOpacity: 0.6,
    opaque: true,
    bodyOpacity: 1,
  },
  xray: {
    background: '#0d1526',
    fogColor: '#0d1526',
    hemisphereSky: '#e0f2fe',
    hemisphereGround: '#1e293b',
    hemisphereIntensity: 0.8,
    keyLightIntensity: 0.9,
    fillLightIntensity: 0.3,
    groundColor: '#0f1a2e',
    gridCell: '#22304a',
    gridSection: '#334155',
    showGrid: true,
    showAxes: true,
    contactShadowOpacity: 0,
    edgeColor: '#93c5fd',
    edgeOpacity: 0.45,
    opaque: false,
    bodyOpacity: 0.22,
  },
  presentation: {
    background: '#eef1f5',
    fogColor: '#eef1f5',
    hemisphereSky: '#ffffff',
    hemisphereGround: '#cbd5e1',
    hemisphereIntensity: 0.75,
    keyLightIntensity: 1.9,
    fillLightIntensity: 0.45,
    groundColor: '#e2e8f0',
    gridCell: '#dbe1ea',
    gridSection: '#cbd5e1',
    showGrid: false,
    showAxes: false,
    contactShadowOpacity: 0.42,
    edgeColor: '#64748b',
    edgeOpacity: 0.55,
    opaque: true,
    bodyOpacity: 1,
  },
}

/** Bang mau kien truc cho che do presentation (mo hinh trang). */
export const MAQUETTE_COLORS: Record<string, string> = {
  foundation: '#a8a29e',
  basement: '#a8a29e',
  slab: '#d6d3d1',
  wall: '#f8f6f1',
  room: '#f5f3ee',
  column: '#e7e5e4',
  stair: '#e7e5e4',
  ceiling: '#f1f5f9',
  tum: '#f5f3ee',
  roof: '#b45f3c',
  tum_roof: '#b45f3c',
}

export const MAQUETTE_MATERIALS = {
  roofTile: '#b45f3c',
  terrace: '#d6d3d1',
  glass: '#9cc7e0',
  door: '#8b5a2b',
  vent: '#94a3b8',
  stair: '#e7e5e4',
}

/** Mau theo cong nang phong, dung cho che do solid. */
export const SPACE_TYPE_COLORS: Record<string, { color: string; label: string }> = {
  living_room: { color: '#f59e0b', label: 'Phòng khách' },
  bedroom: { color: '#60a5fa', label: 'Phòng ngủ' },
  master_bedroom: { color: '#3b82f6', label: 'Phòng ngủ master' },
  kitchen: { color: '#f97316', label: 'Bếp' },
  wc: { color: '#2dd4bf', label: 'WC' },
  hallway: { color: '#cbd5e1', label: 'Hành lang' },
  stair: { color: '#f43f5e', label: 'Cầu thang' },
  balcony: { color: '#a3e635', label: 'Ban công' },
  garage: { color: '#94a3b8', label: 'Gara' },
  storage: { color: '#a8a29e', label: 'Kho' },
  tum: { color: '#a78bfa', label: 'Tum' },
  roof: { color: '#64748b', label: 'Mái / sân thượng' },
  foundation: { color: '#78716c', label: 'Móng' },
  other: { color: '#c084fc', label: 'Khác' },
}

export function getSpaceTypeKey(dimensions: Record<string, unknown> | null | undefined, draftSpaceType?: string) {
  const raw = draftSpaceType ?? (dimensions && typeof dimensions === 'object' ? (dimensions as any).space_type : '')
  return String(raw || '').trim().toLowerCase()
}

export function getSpaceTypeColor(spaceType: string) {
  return SPACE_TYPE_COLORS[spaceType]?.color || null
}
