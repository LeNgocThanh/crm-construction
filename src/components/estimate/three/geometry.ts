import * as THREE from 'three'

/**
 * Hinh hoc dung chung cho designer 3D. Toa do LOCAL cua block: tam o giua day khoi,
 * x in [-L/2, L/2], y in [0, H], z in [-W/2, W/2]. Mat 'front' = +Z (huong ra duong).
 */

export type Face = 'front' | 'back' | 'left' | 'right'
export type OpeningKind = 'door' | 'window' | 'vent'

/** O mo tren 1 mat: offset = tam o mo theo chieu ngang mat (tinh tu giua mat), bottom = cao do day o mo. */
export type FaceOpening = { face: Face; offset: number; bottom: number; width: number; height: number; kind: OpeningKind }

/** Hinh chu nhat 2D tren mat tuong: u = theo chieu ngang mat, v = theo chieu cao. */
export type WallPiece = { u0: number; u1: number; v0: number; v1: number }

const EPS = 0.01

/**
 * Chia 1 mat tuong (dai `span`, cao `height`) thanh cac manh dac, chua lai lo cho o mo.
 * u tinh tu -span/2 den span/2.
 */
export function buildWallPieces(span: number, height: number, openings: Array<{ offset: number; bottom: number; width: number; height: number }>): WallPiece[] {
  const half = span / 2
  const holes = openings
    .map((o) => ({
      u0: Math.max(-half, o.offset - o.width / 2),
      u1: Math.min(half, o.offset + o.width / 2),
      v0: Math.max(0, o.bottom),
      v1: Math.min(height, o.bottom + o.height),
    }))
    .filter((h) => h.u1 - h.u0 > EPS && h.v1 - h.v0 > EPS)
    .sort((a, b) => a.u0 - b.u0)

  if (holes.length === 0) return [{ u0: -half, u1: half, v0: 0, v1: height }]

  // Cat theo cac moc u cua lo; moi dai u: phan dac = [0, height] tru di cac lo phu dai do.
  const cuts = new Set<number>([-half, half])
  for (const h of holes) { cuts.add(h.u0); cuts.add(h.u1) }
  const us = Array.from(cuts).sort((a, b) => a - b)
  const pieces: WallPiece[] = []
  for (let i = 0; i < us.length - 1; i += 1) {
    const u0 = us[i]
    const u1 = us[i + 1]
    if (u1 - u0 <= EPS) continue
    const mid = (u0 + u1) / 2
    const covering = holes.filter((h) => h.u0 <= mid && h.u1 >= mid).sort((a, b) => a.v0 - b.v0)
    let v = 0
    for (const h of covering) {
      if (h.v0 - v > EPS) pieces.push({ u0, u1, v0: v, v1: h.v0 })
      v = Math.max(v, h.v1)
    }
    if (height - v > EPS) pieces.push({ u0, u1, v0: v, v1: height })
  }
  return mergeVertical(pieces)
}

/** Gop cac manh ke nhau cung khoang v de giam so mesh. */
function mergeVertical(pieces: WallPiece[]) {
  const out: WallPiece[] = []
  const sorted = [...pieces].sort((a, b) => a.v0 - b.v0 || a.v1 - b.v1 || a.u0 - b.u0)
  for (const p of sorted) {
    const last = out[out.length - 1]
    if (last && Math.abs(last.v0 - p.v0) < EPS && Math.abs(last.v1 - p.v1) < EPS && Math.abs(last.u1 - p.u0) < EPS) {
      last.u1 = p.u1
    } else {
      out.push({ ...p })
    }
  }
  return out
}

export type BoxSpec = { position: [number, number, number]; size: [number, number, number] }

/**
 * Doi manh tuong (u, v) cua 1 mat sang hop 3D trong toa do local block.
 * Tuong nam ben trong chu vi block, day `t`.
 */
export function wallPieceToBox(face: Face, piece: WallPiece, length: number, width: number, t: number): BoxSpec {
  const du = piece.u1 - piece.u0
  const dv = piece.v1 - piece.v0
  const cu = (piece.u0 + piece.u1) / 2
  const cv = (piece.v0 + piece.v1) / 2
  switch (face) {
    case 'front': return { position: [cu, cv, width / 2 - t / 2], size: [du, dv, t] }
    case 'back': return { position: [cu, cv, -width / 2 + t / 2], size: [du, dv, t] }
    // Mat trai/phai: u chay theo z. offset duong = ve phia mat tien (+Z), khop voi designer cu.
    case 'left': return { position: [-length / 2 + t / 2, cv, cu], size: [t, dv, du] }
    case 'right': return { position: [length / 2 - t / 2, cv, cu], size: [t, dv, du] }
  }
}

/** Mat trai/phai chay theo chieu rong; mat truoc/sau chay theo chieu dai. Mat ben ngan lai 2*t de khong chong goc. */
export function faceSpan(face: Face, length: number, width: number, t: number) {
  return face === 'left' || face === 'right' ? Math.max(0.1, width - 2 * t) : length
}

/** Mai 4 mai (mai Thai so bo) tren day chu nhat L x W, cao H. Nok chay theo canh dai. */
export function createHipRoofGeometry(length: number, width: number, height: number) {
  const L = length / 2
  const W = width / 2
  const alongX = length >= width
  const ridgeHalf = Math.max(0, (alongX ? length - width : width - length) / 2)
  const r1 = alongX ? new THREE.Vector3(-ridgeHalf, height, 0) : new THREE.Vector3(0, height, -ridgeHalf)
  const r2 = alongX ? new THREE.Vector3(ridgeHalf, height, 0) : new THREE.Vector3(0, height, ridgeHalf)
  const fl = new THREE.Vector3(-L, 0, W)
  const fr = new THREE.Vector3(L, 0, W)
  const bl = new THREE.Vector3(-L, 0, -W)
  const br = new THREE.Vector3(L, 0, -W)
  const tris: THREE.Vector3[][] = alongX
    ? [
        [fl, fr, r2], [fl, r2, r1], // mai truoc (hinh thang)
        [br, bl, r1], [br, r1, r2], // mai sau
        [bl, fl, r1], // dau hoi trai
        [fr, br, r2], // dau hoi phai
        [fl, bl, br], [fl, br, fr], // day
      ]
    : [
        [fl, fr, r2], // dau hoi truoc
        [br, bl, r1], // dau hoi sau
        [bl, fl, r2], [bl, r2, r1], // mai trai
        [fr, br, r1], [fr, r1, r2], // mai phai
        [fl, bl, br], [fl, br, fr],
      ]
  return trianglesToGeometry(tris)
}

/** Mai lech (mai don): cao o phia sau, thap o phia mat tien. */
export function createShedRoofGeometry(length: number, width: number, height: number, thickness = 0.15) {
  const L = length / 2
  const W = width / 2
  const t = Math.min(thickness, height)
  const v = {
    fbl: new THREE.Vector3(-L, 0, W), fbr: new THREE.Vector3(L, 0, W),
    ftl: new THREE.Vector3(-L, t, W), ftr: new THREE.Vector3(L, t, W),
    bbl: new THREE.Vector3(-L, 0, -W), bbr: new THREE.Vector3(L, 0, -W),
    btl: new THREE.Vector3(-L, height, -W), btr: new THREE.Vector3(L, height, -W),
  }
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => [[a, b, c], [a, c, d]]
  const tris = [
    ...quad(v.ftl, v.ftr, v.btr, v.btl), // mat mai
    ...quad(v.fbl, v.fbr, v.ftr, v.ftl), // dau truoc
    ...quad(v.bbr, v.bbl, v.btl, v.btr), // tuong sau
    ...quad(v.bbl, v.fbl, v.ftl, v.btl), // hoi trai
    ...quad(v.fbr, v.bbr, v.btr, v.ftr), // hoi phai
    ...quad(v.fbl, v.bbl, v.bbr, v.fbr), // day
  ]
  return trianglesToGeometry(tris)
}

function trianglesToGeometry(tris: THREE.Vector3[][]) {
  const positions: number[] = []
  for (const tri of tris) for (const p of tri) positions.push(p.x, p.y, p.z)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Doi OpeningVisual cu (tam o mo theo toa do local tam-khoi, y tinh tu giua than khoi)
 * sang FaceOpening theo mat.
 */
export function visualToFaceOpening(
  v: { x: number; y: number; z: number; w: number; h: number; rotateY?: number; kind: OpeningKind },
  bodyHeight: number
): FaceOpening {
  const side = Math.abs(Math.abs(v.rotateY || 0) - Math.PI / 2) < 0.01
  const face: Face = side ? (v.x < 0 ? 'left' : 'right') : (v.z < 0 ? 'back' : 'front')
  return {
    face,
    offset: side ? v.z : v.x,
    bottom: v.y + bodyHeight / 2 - v.h / 2,
    width: v.w,
    height: v.h,
    kind: v.kind,
  }
}
