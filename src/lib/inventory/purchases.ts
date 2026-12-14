// Nghiệp vụ mua hàng kho: đề nghị mua → đơn mua → nhận hàng → trả hàng NCC (chỉ server).
import type { Prisma } from '@prisma/client'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { postInventoryTransactionTx } from '@/lib/inventory/engine'
import { normalizeAttachments } from '@/lib/inventory/txn-input'

type Client = Prisma.TransactionClient | typeof db

const EPS = 1e-6
const round3 = (n: number) => Math.round(n * 1000) / 1000

/** Phiếu nhận hàng của đơn mua. */
export const PO_RECEIPT_REF = 'purchase_order'
/** Trả hàng NCC, trừ tiền (không giao bù). */
export const PO_RETURN_REF = 'purchase_return'
/** Trả hàng NCC để đổi, NCC giao bù → đơn mở lại phần đã trả. */
export const PO_EXCHANGE_REF = 'purchase_exchange'
export const PO_REFS = [PO_RECEIPT_REF, PO_RETURN_REF, PO_EXCHANGE_REF]

export class PurchaseError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

/** Đổi lỗi nghiệp vụ / lỗi khóa CSDL thường gặp thành câu trả lời dễ hiểu; lỗi lạ thì ném tiếp. */
export function purchaseErrorResponse(err: any) {
  if (err instanceof PurchaseError) return NextResponse.json({ error: err.message }, { status: err.status })
  if (err?.code === 'P2002') return NextResponse.json({ error: 'Mã phiếu đã tồn tại' }, { status: 409 })
  if (err?.code === 'P2003') return NextResponse.json({ error: 'Vật tư, kho, nhà cung cấp hoặc dự án không còn tồn tại' }, { status: 400 })
  const msg = String(err?.message || '')
  if (msg.startsWith('Không đủ tồn kho')) return NextResponse.json({ error: msg }, { status: 400 })
  throw err
}

function stampCode(prefix: string) {
  const iso = new Date(Date.now() + 7 * 3600_000).toISOString() // giờ Việt Nam
  const rand = Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, '0')
  return `${prefix}-${iso.slice(2, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}${rand}`
}
export const purchaseRequestCode = () => stampCode('PR')
export const purchaseOrderCode = () => stampCode('PO')

export function toOptionalNumber(value: any) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function parseDate(value: any, label: string): Date | null {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) throw new PurchaseError(`${label} không hợp lệ`)
  return d
}

export type PurchaseLine = {
  catalog_item_id: string | null
  material_key: string
  material_name: string | null
  item_unit: string | null
  quantity: number
  unit_price: number | null
  note: string | null
}

/** Kiểm tra các dòng vật tư của đề nghị / đơn mua. */
export function parsePurchaseLines(raw: any): PurchaseLine[] {
  const list = Array.isArray(raw) ? raw : []
  if (!list.length) throw new PurchaseError('Cần ít nhất 1 dòng vật tư')
  const seen = new Set<string>()
  return list.map((x: any) => {
    const key = String(x?.material_key || '').trim()
    const name = x?.material_name ? String(x.material_name).trim() : null
    const qty = toOptionalNumber(x?.ordered_qty ?? x?.quantity)
    if (!key) throw new PurchaseError('Có dòng chưa chọn vật tư')
    if (qty == null || qty <= 0) throw new PurchaseError(`Số lượng chưa hợp lệ: ${name || key}`)
    if (seen.has(key)) throw new PurchaseError(`Vật tư bị lặp: ${name || key}`)
    seen.add(key)
    const price = toOptionalNumber(x?.unit_price ?? x?.suggested_unit_price)
    if (price != null && price < 0) throw new PurchaseError(`Đơn giá chưa hợp lệ: ${name || key}`)
    return {
      catalog_item_id: x?.catalog_item_id ? String(x.catalog_item_id) : null,
      material_key: key,
      material_name: name,
      item_unit: x?.item_unit ? String(x.item_unit).trim() : null,
      quantity: qty,
      unit_price: price != null && price > 0 ? Math.round(price) : null,
      note: x?.note ? String(x.note).trim() : null,
    }
  })
}

const PARTY = {
  warehouse: { select: { id: true, warehouse_code: true, warehouse_name: true } },
  supplier: { select: { id: true, supplier_code: true, supplier_name: true } },
}
const PROJECT_LITE = { select: { id: true, project_name: true, customer: { select: { full_name: true } } } }

export const REQUEST_INCLUDE = {
  ...PARTY,
  project: PROJECT_LITE,
  items: { orderBy: { created_at: 'asc' } },
  purchase_orders: {
    select: { id: true, order_code: true, status: true, items: { select: { material_key: true, ordered_qty: true } } },
    orderBy: { created_at: 'asc' },
  },
} satisfies Prisma.InventoryPurchaseRequestInclude

export const ORDER_INCLUDE = {
  ...PARTY,
  request: { select: { id: true, request_code: true, status: true, project: PROJECT_LITE } },
  items: { orderBy: { created_at: 'asc' } },
} satisfies Prisma.InventoryPurchaseOrderInclude

export function projectLite(p: any) {
  if (!p) return null
  return { id: p.id as string, project_name: String(p.project_name || (p.customer?.full_name ? `Nhà ${p.customer.full_name}` : 'Dự án chưa đặt tên')) }
}

export function serializePurchaseRequest(row: any) {
  const ordered = new Map<string, number>()
  for (const o of row?.purchase_orders || []) {
    if (o.status === 'cancelled') continue
    for (const it of o.items || []) ordered.set(it.material_key, (ordered.get(it.material_key) || 0) + Number(it.ordered_qty || 0))
  }
  const items = (row?.items || []).map((item: any) => {
    const quantity = Number(item.quantity || 0)
    const orderedQty = ordered.get(item.material_key) || 0
    return {
      ...item,
      quantity,
      suggested_unit_price: item.suggested_unit_price != null ? Number(item.suggested_unit_price) : null,
      ordered_qty: round3(orderedQty),
      unordered_qty: round3(Math.max(0, quantity - orderedQty)),
    }
  })
  return {
    ...row,
    project: projectLite(row?.project),
    items,
    purchase_orders: (row?.purchase_orders || []).map((o: any) => ({ id: o.id, order_code: o.order_code, status: o.status })),
    total_value: items.reduce((s: number, x: any) => s + Math.round(x.quantity * (x.suggested_unit_price || 0)), 0),
  }
}

export function serializePurchaseOrder(row: any) {
  const items = (row?.items || []).map((item: any) => {
    const orderedQty = Number(item.ordered_qty || 0)
    const receivedQty = Number(item.received_qty || 0)
    const draftReceiptQty = Number(item.draft_receipt_qty || 0)
    return {
      ...item,
      ordered_qty: orderedQty,
      received_qty: receivedQty,
      draft_receipt_qty: draftReceiptQty,
      remaining_qty: round3(Math.max(0, orderedQty - receivedQty - draftReceiptQty)),
      unit_price: item.unit_price != null ? Number(item.unit_price) : null,
    }
  })
  return {
    ...row,
    request: row?.request ? { ...row.request, project: projectLite(row.request.project) } : null,
    items,
    total_value: items.reduce((s: number, x: any) => s + Math.round(x.ordered_qty * (x.unit_price || 0)), 0),
  }
}

/** Phiếu nhận / trả gắn với đơn mua, và số lượng từng vật tư theo trạng thái. */
async function loadOrderMovements(client: Client, orderId: string) {
  const txns = await client.inventoryTransaction.findMany({
    where: { reference_type: { in: PO_REFS }, reference_id: orderId },
    include: { items: true },
    orderBy: [{ txn_date: 'asc' }, { created_at: 'asc' }],
  })
  const draft = new Map<string, number>()
  const received = new Map<string, number>()
  const refunded = new Map<string, number>()
  const exchanged = new Map<string, number>()
  const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) || 0) + v)
  for (const t of txns) {
    for (const it of t.items) {
      const key = String(it.material_key || '').trim()
      const qty = Number(it.quantity || 0)
      if (t.reference_type === PO_RECEIPT_REF && t.txn_type === 'in') {
        if (t.status === 'draft') add(draft, key, qty)
        if (t.status === 'posted') add(received, key, qty)
      } else if (t.status === 'posted' && t.reference_type === PO_RETURN_REF) add(refunded, key, qty)
      else if (t.status === 'posted' && t.reference_type === PO_EXCHANGE_REF) add(exchanged, key, qty)
    }
  }
  return { txns, draft, received, refunded, exchanged }
}

/** Tính lại số đã nhận / đang nhận trên đơn mua từ các phiếu kho, và cập nhật trạng thái đơn. */
export async function syncPurchaseOrderReceiptSummary(orderId: string, client: Client = db) {
  const order = await client.inventoryPurchaseOrder.findUnique({ where: { id: orderId }, include: { items: true } })
  if (!order) return null
  const mv = await loadOrderMovements(client, orderId)

  let allDone = order.items.length > 0
  let anyReceived = false
  for (const item of order.items) {
    const key = String(item.material_key || '').trim()
    const receivedQty = round3(Math.max(0, (mv.received.get(key) || 0) - (mv.exchanged.get(key) || 0)))
    if (receivedQty + EPS < Number(item.ordered_qty || 0)) allDone = false
    if (receivedQty > EPS) anyReceived = true
    await client.inventoryPurchaseOrderItem.update({
      where: { id: item.id },
      data: { received_qty: receivedQty, draft_receipt_qty: round3(mv.draft.get(key) || 0) },
    })
  }

  let status = order.status
  if (!['cancelled', 'draft'].includes(status)) {
    if (order.closed_at || allDone) status = 'completed'
    else status = anyReceived ? 'partial_received' : 'confirmed'
  }
  return client.inventoryPurchaseOrder.update({ where: { id: orderId }, data: { status }, include: ORDER_INCLUDE })
}

/** Đơn mua kèm danh sách phiếu nhận / trả và số còn có thể trả cho NCC. */
export async function getPurchaseOrderDetail(orderId: string) {
  const row = await db.inventoryPurchaseOrder.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE })
  if (!row) return null
  const mv = await loadOrderMovements(db, orderId)
  const base = serializePurchaseOrder(row)
  return {
    ...base,
    items: base.items.map((it: any) => {
      const refunded = mv.refunded.get(it.material_key) || 0
      const exchanged = mv.exchanged.get(it.material_key) || 0
      return {
        ...it,
        refunded_qty: round3(refunded),
        exchanged_qty: round3(exchanged),
        returnable_qty: round3(Math.max(0, (mv.received.get(it.material_key) || 0) - refunded - exchanged)),
      }
    }),
    movements: mv.txns.map((t) => ({
      id: t.id,
      txn_code: t.txn_code,
      kind: t.reference_type,
      status: t.status,
      txn_date: t.txn_date,
      attachment_count: Array.isArray(t.attachments_json) ? t.attachments_json.length : 0,
      items: t.items.map((i) => ({ material_key: i.material_key, material_name: i.material_name, item_unit: i.item_unit, quantity: i.quantity })),
    })),
  }
}

/** Khóa đơn mua trong transaction để hai người nhận cùng lúc không vượt số đặt. */
export async function lockPurchaseOrder(tx: Prisma.TransactionClient, orderId: string) {
  await tx.$queryRaw`SELECT id FROM inventory_purchase_orders WHERE id = ${orderId} FOR UPDATE`
  const order = await tx.inventoryPurchaseOrder.findUnique({ where: { id: orderId }, include: { items: true } })
  if (!order) throw new PurchaseError('Không tìm thấy đơn mua', 404)
  return order
}

type Actor = { id: string; username: string }

function parseQtyLines(raw: any) {
  const out: { material_key: string; quantity: number; unit_price: number | null }[] = []
  for (const x of Array.isArray(raw) ? raw : []) {
    const key = String(x?.material_key || '').trim()
    const qty = toOptionalNumber(x?.quantity)
    if (!key || !qty) continue
    if (qty < 0) throw new PurchaseError(`Số lượng chưa hợp lệ: ${key}`)
    if (out.some((o) => o.material_key === key)) throw new PurchaseError(`Vật tư bị lặp: ${key}`)
    out.push({ material_key: key, quantity: qty, unit_price: toOptionalNumber(x?.unit_price) })
  }
  if (!out.length) throw new PurchaseError('Nhập số lượng ít nhất 1 vật tư')
  return out
}

/** Nhận hàng theo đơn: tạo phiếu nhập (nháp hoặc ghi sổ ngay). Giá sửa được theo hóa đơn thực tế. */
export async function receivePurchaseOrder(orderId: string, body: any, actor: Actor) {
  const lines = parseQtyLines(body?.items)
  const txnDate = parseDate(body?.txn_date, 'Ngày nhận') || new Date()
  const note = body?.note ? String(body.note).trim() : ''
  return db.$transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, orderId)
    if (!['confirmed', 'partial_received'].includes(order.status)) {
      throw new PurchaseError('Chỉ nhận hàng được với đơn đã xác nhận hoặc đang nhận dở')
    }
    const mv = await loadOrderMovements(tx, orderId)
    const data = lines.map((l) => {
      const it = order.items.find((x) => x.material_key === l.material_key)
      if (!it) throw new PurchaseError(`Vật tư không có trong đơn mua: ${l.material_key}`)
      const key = it.material_key
      const name = it.material_name || key
      const remaining = round3(Number(it.ordered_qty) - (mv.received.get(key) || 0) + (mv.exchanged.get(key) || 0) - (mv.draft.get(key) || 0))
      if (l.quantity > remaining + EPS) throw new PurchaseError(`${name}: chỉ còn ${Math.max(0, remaining)} chưa nhận, đang nhập ${l.quantity}`)
      const price = l.unit_price ?? Number(it.unit_price || 0)
      if (!(price > 0)) throw new PurchaseError(`Chưa có đơn giá: ${name}`)
      return {
        catalog_item_id: it.catalog_item_id,
        material_key: key,
        material_name: it.material_name,
        item_unit: it.item_unit,
        quantity: l.quantity,
        unit_price: BigInt(Math.round(price)),
        line_total: BigInt(Math.round(l.quantity * price)),
      }
    })
    const txn = await tx.inventoryTransaction.create({
      data: {
        txn_code: stampCode('GRN'),
        warehouse_id: order.warehouse_id,
        txn_type: 'in',
        txn_date: txnDate,
        supplier_id: order.supplier_id,
        reference_type: PO_RECEIPT_REF,
        reference_id: order.id,
        attachments_json: normalizeAttachments(body?.attachments) ?? undefined,
        status: 'draft',
        note: [`Nhận hàng từ đơn mua ${order.order_code}`, note].filter(Boolean).join(' · '),
        created_by: actor.id,
        items: { createMany: { data } },
      },
    })
    if (body?.post) await postInventoryTransactionTx(tx, { txnId: txn.id, actorUserId: actor.id, actorUsername: actor.username })
    await syncPurchaseOrderReceiptSummary(orderId, tx)
    return { id: txn.id, txn_code: txn.txn_code, posted: !!body?.post }
  }, { timeout: 60000, maxWait: 10000 })
}

/** Trả hàng cho NCC: xuất kho và ghi sổ ngay. mode = refund (trừ tiền) | exchange (NCC giao bù). */
export async function returnPurchaseOrder(orderId: string, body: any, actor: Actor) {
  const lines = parseQtyLines(body?.items)
  const mode = String(body?.mode || '')
  if (!['refund', 'exchange'].includes(mode)) throw new PurchaseError('Chọn cách xử lý: trừ tiền hay giao bù')
  const reason = body?.note ? String(body.note).trim() : ''
  if (!reason) throw new PurchaseError('Ghi rõ lý do trả hàng')
  const txnDate = parseDate(body?.txn_date, 'Ngày trả') || new Date()
  return db.$transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, orderId)
    const mv = await loadOrderMovements(tx, orderId)
    const data = lines.map((l) => {
      const key = l.material_key
      const it = order.items.find((x) => x.material_key === key)
      const returnable = round3((mv.received.get(key) || 0) - (mv.refunded.get(key) || 0) - (mv.exchanged.get(key) || 0))
      if (!it || l.quantity > returnable + EPS) {
        throw new PurchaseError(`${it?.material_name || key}: chỉ trả được tối đa ${Math.max(0, returnable)} (số đã nhận chưa trả)`)
      }
      return { catalog_item_id: it.catalog_item_id, material_key: key, material_name: it.material_name, item_unit: it.item_unit, quantity: l.quantity }
    })
    const txn = await tx.inventoryTransaction.create({
      data: {
        txn_code: stampCode('TNCC'),
        warehouse_id: order.warehouse_id,
        txn_type: 'out',
        issue_purpose: 'supplier_return',
        txn_date: txnDate,
        supplier_id: order.supplier_id,
        reference_type: mode === 'exchange' ? PO_EXCHANGE_REF : PO_RETURN_REF,
        reference_id: order.id,
        attachments_json: normalizeAttachments(body?.attachments) ?? undefined,
        status: 'draft',
        note: `Trả hàng đơn mua ${order.order_code} (${mode === 'exchange' ? 'NCC giao bù' : 'trừ tiền'}) · ${reason}`,
        created_by: actor.id,
        items: { createMany: { data } },
      },
    })
    await postInventoryTransactionTx(tx, { txnId: txn.id, actorUserId: actor.id, actorUsername: actor.username })
    // Giao bù thì phải nhận thêm được, kể cả khi đơn đã đóng
    if (mode === 'exchange' && order.closed_at) {
      await tx.inventoryPurchaseOrder.update({ where: { id: orderId }, data: { closed_at: null, closed_by: null } })
    }
    await syncPurchaseOrderReceiptSummary(orderId, tx)
    return { id: txn.id, txn_code: txn.txn_code, posted: true }
  }, { timeout: 60000, maxWait: 10000 })
}
