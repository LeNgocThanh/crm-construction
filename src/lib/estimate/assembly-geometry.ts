/**
 * So lieu hinh hoc cap nha tinh tu cac block cua assembly (quy uoc mat bang 'plan').
 * Xem docs/ESTIMATE_STANDARD.md muc 3-4.
 *
 * - Tang (storey level): level co it nhat 1 block room / slab / wall. Level chi co tum/mai/mong khong tinh la tang.
 * - Footprint tang = hinh chu nhat bao cac block room/stair/wall/slab/column cua tang (theo x_m, y_m).
 * - Dien tich xay dung (footprint) = footprint tang lon nhat; neu khong co tang -> mong lon nhat -> block lon nhat (tru mai).
 * - Dien tich san = tong footprint cac tang + dien tich tum.
 * - Tuong xay (2 mat tinh 1 lan): (tong chu vi phong x cao + chu vi ngoai tang x cao) / 2
 *   (vach giua 2 phong bi dem 2 lan trong tong chu vi phong, tuong bao dem 1 lan -> cong chu vi ngoai roi chia 2).
 * - Block wall o tang da co phong duoc coi la mot phan vo bao (khong cong them); o tang khong co phong thi tinh rieng.
 */
import { convertLegacyAssembly, detectAssemblyCoordSystem, type LayoutBlock } from '@/lib/estimate/assembly-layout'

const STOREY_DEFINING = new Set(['room', 'slab', 'wall'])
const STOREY_EXTENT = new Set(['room', 'slab', 'wall', 'stair', 'column'])
const NON_FOOTPRINT = new Set(['roof', 'tum_roof'])

function num(v: unknown): number | null {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function pickPositive(obj: Record<string, unknown>, keys: string[]) {
  for (const k of keys) {
    const n = num(obj[k])
    if (n != null && n > 0) return n
  }
  return 0
}

function r2(v: number) {
  return Number(v.toFixed(2))
}

export type GeometryBlock = LayoutBlock & { id: string }

type BlockGeom = {
  id: string
  type: string
  level: number
  x: number
  y: number
  length: number
  width: number
  height: number
  area: number
  count: number
  openingArea: number
}

export type LevelGeometry = {
  level_index: number
  footprint_length_m: number
  footprint_width_m: number
  footprint_area_m2: number
  perimeter_m: number
  height_m: number
  room_count: number
  room_wall_gross_m2: number
  exterior_wall_gross_m2: number
  masonry_wall_gross_m2: number
  stair_area_m2: number
}

export type AssemblyGeometry = {
  storey_levels: number[]
  floors: number
  footprint_length_m: number
  footprint_width_m: number
  footprint_area_m2: number
  main_floor_area_total_m2: number
  tum_area_total_m2: number
  tum_wall_gross_m2: number
  floor_area_total_m2: number
  floor_height_avg_m: number
  stair_void_area_m2: number
  wall_masonry_gross_m2: number
  wall_masonry_net_m2: number
  wall_length_total_m: number
  wall_interior_finish_net_m2: number
  wall_exterior_finish_net_m2: number
  /** san BTCT treo cac tang tren tang thap nhat (tru lo thang) */
  suspended_slab_area_m2: number
  /** san mai / san thuong (= dien tich xay dung) */
  roof_slab_area_m2: number
  /** tong san BTCT = treo + mai + mai tum */
  slab_area_total_m2: number
  /** tran = mat duoi cua cac san ben tren moi tang (= slab_area_total) */
  ceiling_area_total_m2: number
  levels: LevelGeometry[]
  notes: string[]
}

/**
 * @param openingAreaByBlock dien tich o mo (m2) theo block id (da tinh o assembly-facts tu openings / opening_preset)
 * @param windowAreaTotal tong dien tich cua so (tru vao mat ngoai)
 */
export function computeAssemblyGeometry(
  blocks: GeometryBlock[],
  openingAreaByBlock: Map<string, number>,
  windowAreaTotal: number
): AssemblyGeometry {
  const notes: string[] = []
  const legacy = detectAssemblyCoordSystem(blocks) === 'legacy'
  const converted = legacy ? convertLegacyAssembly(blocks) : null
  if (legacy) notes.push('Assembly theo quy uoc toa do cu: da tu chuyen sang mat bang de tinh.')

  const geoms: BlockGeom[] = blocks.map((b) => {
    const d = ((converted?.get(b.id)) || b.dimensions_json || {}) as Record<string, unknown>
    const length = pickPositive(d, ['length_m', 'length', 'build_length_m'])
    const width = pickPositive(d, ['width_m', 'width', 'build_width_m'])
    const explicitArea = pickPositive(d, ['area_m2', 'area', 'floor_area', 'footprint_area'])
    return {
      id: b.id,
      type: String(b.component_type || '').trim().toLowerCase(),
      level: Math.max(0, Math.trunc(Number(b.level_index) || 0)),
      x: num(d.x_m) ?? 0,
      y: num(d.y_m) ?? 0,
      length,
      width,
      height: pickPositive(d, ['height_m', 'floor_height_m', 'height']),
      area: explicitArea > 0 ? explicitArea : length * width,
      count: Math.max(1, Math.trunc(num(d.count) ?? num(d.room_count) ?? num(d.qty) ?? 1)),
      openingArea: openingAreaByBlock.get(b.id) || 0,
    }
  })

  const byLevel = new Map<number, BlockGeom[]>()
  for (const g of geoms) {
    if (!byLevel.has(g.level)) byLevel.set(g.level, [])
    byLevel.get(g.level)!.push(g)
  }

  const storeyLevels = Array.from(byLevel.entries())
    .filter(([, list]) => list.some((g) => STOREY_DEFINING.has(g.type)))
    .map(([lv]) => lv)
    .sort((a, b) => a - b)

  const levels: LevelGeometry[] = []
  let wallOpeningOnStoreys = 0
  for (const lv of storeyLevels) {
    const list = byLevel.get(lv) || []
    const extent = list.filter((g) => STOREY_EXTENT.has(g.type) && g.length > 0 && g.width > 0)
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const g of extent) {
      minX = Math.min(minX, g.x)
      minY = Math.min(minY, g.y)
      maxX = Math.max(maxX, g.x + g.length)
      maxY = Math.max(maxY, g.y + g.width)
    }
    const fl = extent.length ? maxX - minX : 0
    const fw = extent.length ? maxY - minY : 0
    const rooms = list.filter((g) => g.type === 'room')
    const height = Math.max(0, ...list.filter((g) => g.type === 'room' || g.type === 'wall' || g.type === 'stair').map((g) => g.height))
    const roomWallGross = rooms.reduce((s, g) => s + 2 * (g.length + g.width) * g.height * g.count, 0)
    const perimeter = 2 * (fl + fw)
    const exteriorGross = perimeter * height
    let masonry = 0
    if (rooms.length > 0) {
      masonry = (roomWallGross + exteriorGross) / 2
    } else {
      // Tang khong co phong: tinh tung block tuong (chieu dai chay = canh dai, khong phai chu vi)
      for (const g of list.filter((x) => x.type === 'wall')) {
        masonry += Math.max(g.length, g.width) * g.height * g.count
      }
    }
    for (const g of list) if (g.type === 'room' || g.type === 'wall') wallOpeningOnStoreys += g.openingArea
    const stairArea = list.filter((g) => g.type === 'stair').reduce((s, g) => s + g.area * g.count, 0)
    levels.push({
      level_index: lv,
      footprint_length_m: r2(fl),
      footprint_width_m: r2(fw),
      footprint_area_m2: r2(fl * fw),
      perimeter_m: r2(perimeter),
      height_m: r2(height),
      room_count: rooms.reduce((s, g) => s + g.count, 0),
      room_wall_gross_m2: r2(roomWallGross),
      exterior_wall_gross_m2: r2(exteriorGross),
      masonry_wall_gross_m2: r2(masonry),
      stair_area_m2: r2(stairArea),
    })
  }

  // Footprint (dien tich xay dung)
  let footprintLength = 0
  let footprintWidth = 0
  let footprintArea = 0
  for (const l of levels) {
    if (l.footprint_area_m2 > footprintArea) {
      footprintArea = l.footprint_area_m2
      footprintLength = l.footprint_length_m
      footprintWidth = l.footprint_width_m
    }
  }
  if (footprintArea <= 0) {
    const fallback = [...geoms.filter((g) => g.type === 'foundation'), ...geoms.filter((g) => !NON_FOOTPRINT.has(g.type))]
      .filter((g) => g.length > 0 && g.width > 0)
      .sort((a, b) => b.area - a.area)[0]
    if (fallback) {
      footprintLength = fallback.length
      footprintWidth = fallback.width
      footprintArea = fallback.length * fallback.width
      notes.push(`Khong xac dinh duoc tang tu block phong/san/tuong: lay footprint theo block "${fallback.type}".`)
    }
  }

  const tumBlocks = geoms.filter((g) => g.type === 'tum')
  const tumArea = tumBlocks.reduce((s, g) => s + g.area * g.count, 0)
  const tumWallGross = tumBlocks.reduce((s, g) => s + 2 * (g.length + g.width) * g.height * g.count, 0)
  const tumOpening = tumBlocks.reduce((s, g) => s + g.openingArea, 0)

  const mainFloorArea = levels.reduce((s, l) => s + l.footprint_area_m2, 0)
  const heightSum = levels.reduce((s, l) => s + l.height_m, 0)
  const masonryGross = levels.reduce((s, l) => s + l.masonry_wall_gross_m2, 0) + tumWallGross
  const openingTotal = wallOpeningOnStoreys + tumOpening
  const masonryNet = Math.max(0, masonryGross - openingTotal)
  const wallLength = levels.reduce((s, l) => s + (l.height_m > 0 ? l.masonry_wall_gross_m2 / l.height_m : 0), 0)
    + tumBlocks.reduce((s, g) => s + 2 * (g.length + g.width) * g.count, 0)
  const roomWallGrossTotal = levels.reduce((s, l) => s + l.room_wall_gross_m2, 0) + tumWallGross
  const exteriorGrossTotal = levels.reduce((s, l) => s + l.exterior_wall_gross_m2, 0) + tumWallGross

  const suspendedSlab = levels.slice(1).reduce((s, l) => s + Math.max(0, l.footprint_area_m2 - l.stair_area_m2), 0)
  const slabTotal = suspendedSlab + footprintArea + tumArea

  if (levels.some((l) => l.room_count === 0)) {
    notes.push('Co tang khong co block phong: dien tich tuong tang do chi tinh tu block tuong.')
  }

  return {
    storey_levels: storeyLevels,
    floors: storeyLevels.length,
    footprint_length_m: r2(footprintLength),
    footprint_width_m: r2(footprintWidth),
    footprint_area_m2: r2(footprintArea),
    main_floor_area_total_m2: r2(mainFloorArea),
    tum_area_total_m2: r2(tumArea),
    tum_wall_gross_m2: r2(tumWallGross),
    floor_area_total_m2: r2(mainFloorArea + tumArea),
    floor_height_avg_m: levels.length ? r2(heightSum / levels.length) : 0,
    stair_void_area_m2: r2(Math.max(0, ...levels.map((l) => l.stair_area_m2))),
    wall_masonry_gross_m2: r2(masonryGross),
    wall_masonry_net_m2: r2(masonryNet),
    wall_length_total_m: r2(wallLength),
    wall_interior_finish_net_m2: r2(Math.max(0, roomWallGrossTotal - openingTotal)),
    wall_exterior_finish_net_m2: r2(Math.max(0, exteriorGrossTotal - windowAreaTotal)),
    suspended_slab_area_m2: r2(suspendedSlab),
    roof_slab_area_m2: r2(footprintArea),
    slab_area_total_m2: r2(slabTotal),
    ceiling_area_total_m2: r2(slabTotal),
    levels,
    notes,
  }
}
