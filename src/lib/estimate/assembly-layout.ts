/**
 * Quy uoc toa do assembly (coord_system = 'plan'):
 *
 *   x_m          : toa do mat bang theo chieu dai (ngang mat tien)
 *   y_m          : toa do mat bang theo chieu sau (tu mat tien vao trong)
 *   level_index  : tang; cao do san tang duoc TU TINH tu chieu cao cac tang ben duoi
 *   z_m          : do lech cao do them so voi san tang (nha lech tang...), mac dinh 0
 *
 * Toa do the gioi 3D (three.js, Y huong len):
 *   world.x = x_m
 *   world.y = cao do san tang + z_m   (mong/ham: nam duoi mat dat)
 *   world.z = -(y_m + width)   (mat tien huong ve +Z, xem toWorldPlacement)
 *
 * Quy uoc cu ('legacy'): y_m la cao do, z_m la chieu sau. Dung `detectAssemblyCoordSystem`
 * de nhan biet va `convertLegacyAssembly` de chuyen doi.
 */

export const COORD_SYSTEM_PLAN = 'plan'
export const DEFAULT_LEVEL_HEIGHT_M = 3.3

export type CoordSystem = 'plan' | 'legacy'

export type LayoutBlock = {
  id: string
  component_type: string
  level_index: number
  dimensions_json?: Record<string, unknown> | null
}

export type ResolvedDims = {
  length: number
  width: number
  height: number
  x: number
  y: number
  z: number
}

type Footprint = { x: number; y: number; length: number; width: number }
export type LevelInfo = { levelIndex: number; base: number; height: number; footprints: Footprint[] }

export type WorldPlacement = {
  /** goc toa do the gioi (min corner) */
  x: number
  y: number
  z: number
  length: number
  width: number
  height: number
  levelBase: number
}

const ROOF_TYPES = new Set(['roof', 'tum_roof'])
const BELOW_GROUND_TYPES = new Set(['foundation', 'basement'])
const THIN_TYPES = new Set(['slab', 'ceiling'])

function num(v: unknown) {
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}

function pickPositive(obj: Record<string, unknown>, keys: string[]) {
  for (const k of keys) {
    const x = num(obj[k])
    if (x != null && x > 0) return x
  }
  return null
}

function normType(t: unknown) {
  return String(t || '').trim().toLowerCase()
}

export function minSizeByComponentType(componentType: string | null | undefined) {
  return THIN_TYPES.has(normType(componentType)) ? 0.1 : 0.5
}

/** Kich thuoc + toa do du lieu (chua doi sang the gioi) cua mot block. */
export function resolveBlockDims(block: LayoutBlock, override?: Partial<Record<'x_m' | 'y_m' | 'z_m' | 'length_m' | 'width_m' | 'height_m', number>>): ResolvedDims {
  const d = (block.dimensions_json && typeof block.dimensions_json === 'object' ? block.dimensions_json : {}) as Record<string, unknown>
  const minDim = minSizeByComponentType(block.component_type)
  const area = pickPositive(d, ['area_m2', 'area', 'floor_area', 'footprint_area'])
  const length = override?.length_m ?? Math.max(minDim, pickPositive(d, ['length_m', 'length', 'build_length_m']) || Math.max(2, Math.sqrt(area || 25)))
  const width = override?.width_m ?? Math.max(minDim, pickPositive(d, ['width_m', 'width', 'build_width_m']) || 4)
  const defaultHeight = Math.max(2.8, area ? Math.sqrt(area) * 0.25 : 3.6)
  const height = override?.height_m ?? Math.max(minDim, pickPositive(d, ['height_m', 'floor_height_m', 'height']) || defaultHeight)
  return {
    length,
    width,
    height,
    x: override?.x_m ?? num(d.x_m) ?? 0,
    y: override?.y_m ?? num(d.y_m) ?? 0,
    z: override?.z_m ?? num(d.z_m) ?? 0,
  }
}

/**
 * Nhan biet quy uoc toa do cua ca assembly.
 * - Co block danh dau coord_system = 'plan' -> plan.
 * - Khong co dau, nhung co block khai bao z_m -> legacy (du lieu tao tu designer cu).
 * - Con lai (vd seed mau chi co x_m / y_m) -> plan.
 */
export function detectAssemblyCoordSystem(blocks: LayoutBlock[]): CoordSystem {
  let hasZ = false
  for (const b of blocks) {
    const d = (b.dimensions_json || {}) as Record<string, unknown>
    if (d.coord_system === COORD_SYSTEM_PLAN) return 'plan'
    if (d.z_m != null && d.z_m !== '') hasZ = true
  }
  return hasZ ? 'legacy' : 'plan'
}

/**
 * Cao do san va chieu cao tung tang.
 * Chieu cao tang = dinh cao nhat (z_m + height) cua cac block thuoc tang, khong tinh mong / ham / mai
 * (vd san 0.2 + phong 3.0 + tran 0.1 xep chong => tang cao 3.3).
 * Tang chi co mong / mai => cao 0. Tang bi bo trong (khong co block nao) => DEFAULT_LEVEL_HEIGHT_M.
 */
export function computeLevels(blocks: LayoutBlock[], dimsOf: (b: LayoutBlock) => ResolvedDims): Map<number, LevelInfo> {
  const heightByLevel = new Map<number, number>()
  const footprintsByLevel = new Map<number, Footprint[]>()
  const presentLevels = new Set<number>()
  let maxLevel = 0
  for (const b of blocks) {
    const lv = Math.max(0, Math.trunc(Number(b.level_index) || 0))
    maxLevel = Math.max(maxLevel, lv)
    presentLevels.add(lv)
    const type = normType(b.component_type)
    if (BELOW_GROUND_TYPES.has(type) || ROOF_TYPES.has(type)) continue
    const d = dimsOf(b)
    const top = Math.max(0, d.z) + d.height
    heightByLevel.set(lv, Math.max(heightByLevel.get(lv) || 0, top))
    if (!THIN_TYPES.has(type)) {
      const list = footprintsByLevel.get(lv) || []
      list.push({ x: d.x, y: d.y, length: d.length, width: d.width })
      footprintsByLevel.set(lv, list)
    }
  }
  const out = new Map<number, LevelInfo>()
  let base = 0
  for (let lv = 0; lv <= maxLevel; lv += 1) {
    const h = heightByLevel.get(lv) ?? (presentLevels.has(lv) ? 0 : DEFAULT_LEVEL_HEIGHT_M)
    out.set(lv, { levelIndex: lv, base: Number(base.toFixed(3)), height: Number(h.toFixed(3)), footprints: footprintsByLevel.get(lv) || [] })
    base += h
  }
  return out
}

/** Ty le dien tich mai duoc cac khoi tang (phong, tuong, thang, tum) cung tang che phu. */
function roofCoverage(roof: Footprint, footprints: Footprint[]) {
  const area = roof.length * roof.width
  if (area <= 0) return 0
  let covered = 0
  for (const f of footprints) {
    const ix = Math.min(roof.x + roof.length, f.x + f.length) - Math.max(roof.x, f.x)
    const iy = Math.min(roof.y + roof.width, f.y + f.width) - Math.max(roof.y, f.y)
    if (ix > 0 && iy > 0) covered += ix * iy
  }
  return Math.min(1, covered / area)
}

/**
 * Cao do day mai:
 * - Tang cua mai co phong che phu > 50% dien tich mai (vd nha cap 4: mai cung tang 0 voi phong) -> dat len dinh tang.
 * - Nguoc lai (tang danh rieng cho mai, hoac chi co tum nho nho len) -> dat o san tang.
 */
function roofSeatElevation(dims: ResolvedDims, level: LevelInfo | undefined) {
  if (!level) return 0
  const coverage = roofCoverage({ x: dims.x, y: dims.y, length: dims.length, width: dims.width }, level.footprints)
  return coverage > 0.5 ? level.base + level.height : level.base
}

export function levelBaseOf(levels: Map<number, LevelInfo>, levelIndex: number) {
  const lv = Math.max(0, Math.trunc(Number(levelIndex) || 0))
  return levels.get(lv)?.base ?? 0
}

/**
 * Dat block vao toa do the gioi theo quy uoc plan.
 * Mat tien (y_m = 0) huong ve phia +Z: block chiem world.z trong [-(y_m + width), -y_m].
 * Nhin tu ngoai duong vao (camera o +Z), x_m tang sang phai; mat 'front' cua block = phia +Z.
 */
export function toWorldPlacement(block: LayoutBlock, dims: ResolvedDims, levels: Map<number, LevelInfo>): WorldPlacement {
  const type = normType(block.component_type)
  const levelBase = ROOF_TYPES.has(type)
    ? roofSeatElevation(dims, levels.get(Math.max(0, Math.trunc(Number(block.level_index) || 0))))
    : levelBaseOf(levels, block.level_index)
  const baseY = BELOW_GROUND_TYPES.has(type) ? -dims.height + dims.z : levelBase + dims.z
  return {
    x: dims.x,
    y: baseY,
    z: -(dims.y + dims.width),
    length: dims.length,
    width: dims.width,
    height: dims.height,
    levelBase: BELOW_GROUND_TYPES.has(type) ? 0 : levelBase,
  }
}

/** Nguoc lai: tu goc the gioi (min corner) -> x_m / y_m / z_m du lieu. */
export function worldToDataCoords(
  block: LayoutBlock,
  world: { x: number; y: number; z: number },
  size: { length?: number; width: number; height: number },
  levels: Map<number, LevelInfo>
) {
  const type = normType(block.component_type)
  const planY = -world.z - size.width
  const seat = ROOF_TYPES.has(type)
    ? roofSeatElevation({ x: world.x, y: planY, z: 0, length: size.length ?? 0, width: size.width, height: size.height }, levels.get(Math.max(0, Math.trunc(Number(block.level_index) || 0))))
    : levelBaseOf(levels, block.level_index)
  const zOffset = BELOW_GROUND_TYPES.has(type) ? world.y + size.height : world.y - seat
  return { x_m: world.x, y_m: planY, z_m: zOffset }
}

/**
 * Chuyen ca assembly tu quy uoc cu (y_m = cao do, z_m = chieu sau) sang plan.
 * - y_m moi = z_m cu (chieu sau mat bang).
 * - z_m moi = cao do cu - cao do thap nhat cua tang do (giu thu tu xep chong san / phong / tran trong tang).
 * - Mong / ham: dat ngay duoi mat dat (z_m = 0).
 * Tra ve map block id -> dimensions_json moi.
 */
export function convertLegacyAssembly(blocks: LayoutBlock[]): Map<string, Record<string, unknown>> {
  const levelMin = new Map<number, number>()
  for (const b of blocks) {
    if (BELOW_GROUND_TYPES.has(normType(b.component_type))) continue
    const lv = Math.max(0, Math.trunc(Number(b.level_index) || 0))
    const oldElevation = num((b.dimensions_json as any)?.y_m) ?? 0
    levelMin.set(lv, Math.min(levelMin.get(lv) ?? Infinity, oldElevation))
  }
  const out = new Map<string, Record<string, unknown>>()
  for (const b of blocks) {
    const d = { ...((b.dimensions_json || {}) as Record<string, unknown>) }
    const lv = Math.max(0, Math.trunc(Number(b.level_index) || 0))
    const oldElevation = num(d.y_m) ?? 0
    const oldDepth = num(d.z_m) ?? 0
    const zOffset = BELOW_GROUND_TYPES.has(normType(b.component_type)) ? 0 : oldElevation - (levelMin.get(lv) ?? 0)
    d.y_m = Number(oldDepth.toFixed(2))
    d.z_m = Number(zOffset.toFixed(2))
    d.coord_system = COORD_SYSTEM_PLAN
    out.set(b.id, d)
  }
  return out
}
