import type { Prisma } from '@prisma/client'
import { resolveSiteTracking } from '@/lib/inventory/labels'

function toInt(v: any) {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n) : 0
}

function toNum(v: any) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export async function appendProjectLedgerFromInventoryTxn(
  tx: Prisma.TransactionClient,
  txnId: string,
  actorUserId?: string | null,
) {
  const txn = await tx.inventoryTransaction.findUnique({
    where: { id: txnId },
    include: { items: true },
  })
  if (!txn || txn.status !== 'posted') return { appended: 0, projectId: null as string | null }

  let projectId: string | null = null
  let direction: 'in' | 'out' | null = null
  if (txn.reference_type === 'project_resource_plan' && txn.txn_type === 'out') {
    const plan = await tx.projectResourcePlan.findUnique({
      where: { id: String(txn.reference_id || '') },
      select: { project_id: true },
    })
    projectId = plan?.project_id || null
    direction = 'in'
  } else if (txn.reference_type === 'project_resource_plan_return' && txn.txn_type === 'in') {
    const plan = await tx.projectResourcePlan.findUnique({
      where: { id: String(txn.reference_id || '') },
      select: { project_id: true },
    })
    projectId = plan?.project_id || null
    direction = 'out'
  } else if ((txn as any).project_id && txn.txn_type === 'out') {
    // Phiếu xuất cho công trình lập tay
    projectId = String((txn as any).project_id)
    direction = 'in'
  } else if ((txn as any).project_id && txn.txn_type === 'in') {
    // Phiếu nhập trả từ công trình về kho
    projectId = String((txn as any).project_id)
    direction = 'out'
  }
  if (!projectId || !direction) return { appended: 0, projectId: null as string | null }

  const existed = await tx.projectMaterialLedger.count({
    where: { source_type: 'inventory_txn', source_id: txn.id },
  })
  if (existed > 0) return { appended: 0, projectId }

  // Vật tư "xuất là tính chi phí luôn": vào công trình là coi như đã dùng hết
  const catalogIds = Array.from(new Set((txn.items || []).map((it) => String(it.catalog_item_id || '')).filter(Boolean)))
  const catalogRows = catalogIds.length
    ? await tx.estimationCatalogItem.findMany({ where: { id: { in: catalogIds } }, select: { id: true, site_tracking: true, item_group: true } })
    : []
  const trackingById = new Map(catalogRows.map((c) => [c.id, resolveSiteTracking(c)]))

  let appended = 0
  for (const it of txn.items || []) {
    const qty = toNum(it.quantity)
    if (!qty || qty <= 0) continue
    const unitPrice = toInt(it.unit_price)
    const line = toInt(it.line_total) || Math.round(qty * unitPrice)
    await tx.projectMaterialLedger.create({
      data: {
        project_id: projectId,
        direction,
        source_type: 'inventory_txn',
        source_id: txn.id,
        supplier_id: txn.supplier_id || null,
        catalog_item_id: it.catalog_item_id || null,
        material_key: String(it.material_key || ''),
        material_name: it.material_name || null,
        item_unit: it.item_unit || null,
        quantity: qty,
        unit_price: unitPrice > 0 ? BigInt(unitPrice) : null,
        line_total: line > 0 ? BigInt(line) : null,
        note: txn.txn_code || null,
        happened_at: txn.txn_date || new Date(),
        created_by: actorUserId || txn.created_by || null,
      },
    })
    appended += 1
    const tracking = it.catalog_item_id ? trackingById.get(String(it.catalog_item_id)) : 'track'
    if (direction === 'in' && tracking === 'expense') {
      await tx.projectMaterialLedger.create({
        data: {
          project_id: projectId,
          direction: 'consume',
          source_type: 'inventory_txn',
          source_id: txn.id,
          supplier_id: txn.supplier_id || null,
          catalog_item_id: it.catalog_item_id || null,
          material_key: String(it.material_key || ''),
          material_name: it.material_name || null,
          item_unit: it.item_unit || null,
          quantity: qty,
          unit_price: unitPrice > 0 ? BigInt(unitPrice) : null,
          line_total: line > 0 ? BigInt(line) : null,
          note: `${txn.txn_code || ''} · tính chi phí khi xuất`.trim(),
          happened_at: txn.txn_date || new Date(),
          created_by: actorUserId || txn.created_by || null,
        },
      })
      appended += 1
    }
  }
  return { appended, projectId }
}


/** Map catalog_item_id → 'track' | 'expense' theo cấu hình vật tư (null = theo nhóm). */
export async function loadSiteTrackingMap(tx: Prisma.TransactionClient | any, catalogIds: string[]) {
  const ids = Array.from(new Set(catalogIds.filter(Boolean)))
  const rows = ids.length
    ? await tx.estimationCatalogItem.findMany({ where: { id: { in: ids } }, select: { id: true, site_tracking: true, item_group: true } })
    : []
  return new Map<string, 'track' | 'expense'>(rows.map((c: any) => [c.id, resolveSiteTracking(c)]))
}

/**
 * Với các dòng 'in' vừa ghi vào sổ công trình: vật tư "xuất là tính chi phí" thì ghi thêm dòng 'consume'
 * cùng số lượng để không còn tồn tại công trình.
 */
export async function appendExpenseConsumeRows(tx: Prisma.TransactionClient | any, inRows: any[]) {
  const map = await loadSiteTrackingMap(tx, inRows.map((r) => String(r.catalog_item_id || '')))
  let n = 0
  for (const r of inRows) {
    if (!r.catalog_item_id || map.get(String(r.catalog_item_id)) !== 'expense') continue
    await tx.projectMaterialLedger.create({
      data: { ...r, direction: 'consume', note: `${r.note || ''} · tính chi phí khi nhận`.trim() },
    })
    n += 1
  }
  return n
}

export type OnSiteMaterial = {
  material_key: string
  material_name: string | null
  item_unit: string | null
  catalog_item_id: string | null
  in_qty: number
  out_qty: number
  consume_qty: number
  return_qty: number
  adjust_qty: number
  on_site_qty: number
  in_value: number
  out_value: number
  consume_value: number
  /** Đơn giá bình quân các lần nhận vào công trình */
  avg_unit_price: number
  last_happened_at: Date | null
}

/** Tổng hợp tồn vật tư tại công trình theo từng mã vật tư từ sổ vật tư công trình. */
export async function computeProjectOnSite(tx: Prisma.TransactionClient | any, projectId: string) {
  const rows = await tx.projectMaterialLedger.findMany({
    where: { project_id: projectId },
    orderBy: [{ happened_at: 'asc' }, { created_at: 'asc' }],
  })
  const byKey = new Map<string, OnSiteMaterial & { _in_priced_qty: number; _in_priced_value: number }>()
  for (const r of rows) {
    const key = String(r.material_key || '').trim()
    if (!key) continue
    const curr = byKey.get(key) || {
      material_key: key,
      material_name: r.material_name || null,
      item_unit: r.item_unit || null,
      catalog_item_id: r.catalog_item_id || null,
      in_qty: 0, out_qty: 0, consume_qty: 0, return_qty: 0, adjust_qty: 0, on_site_qty: 0,
      in_value: 0, out_value: 0, consume_value: 0, avg_unit_price: 0,
      last_happened_at: null,
      _in_priced_qty: 0, _in_priced_value: 0,
    }
    const qty = toNum(r.quantity)
    const value = toNum(r.line_total)
    const dir = String(r.direction || '')
    if (dir === 'in') {
      curr.in_qty += qty
      curr.in_value += value
      if (value > 0) { curr._in_priced_qty += qty; curr._in_priced_value += value }
    } else if (dir === 'out') { curr.out_qty += qty; curr.out_value += value }
    else if (dir === 'consume') { curr.consume_qty += qty; curr.consume_value += value }
    else if (dir === 'return') curr.return_qty += qty
    else if (dir === 'adjust') curr.adjust_qty += qty
    if (!curr.material_name && r.material_name) curr.material_name = r.material_name
    if (!curr.item_unit && r.item_unit) curr.item_unit = r.item_unit
    if (!curr.catalog_item_id && r.catalog_item_id) curr.catalog_item_id = r.catalog_item_id
    curr.last_happened_at = r.happened_at || curr.last_happened_at
    byKey.set(key, curr)
  }
  const out = new Map<string, OnSiteMaterial>()
  for (const [key, c] of Array.from(byKey.entries())) {
    const { _in_priced_qty, _in_priced_value, ...rest } = c
    const onSite = c.in_qty - c.out_qty - c.consume_qty - c.return_qty + c.adjust_qty
    out.set(key, {
      ...rest,
      on_site_qty: Math.round(onSite * 1000) / 1000,
      avg_unit_price: _in_priced_qty > 0 ? Math.round(_in_priced_value / _in_priced_qty) : 0,
    })
  }
  return out
}

/** Nguồn ghi sổ do thao tác tại công trình (được phép hoàn tác). */
export const SITE_ACTION_SOURCE_TYPES = ['site_use', 'site_loss', 'site_transfer']
