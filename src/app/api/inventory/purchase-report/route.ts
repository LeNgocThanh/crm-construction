// Tổng hợp giá trị mua theo nhà cung cấp và theo tháng (chỉ tính phiếu đã ghi sổ / đã xác nhận).
// Giá trị thuần = nhận vào kho + mua thẳng về công trình − hàng trả lại NCC (tính theo giá mua).
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { PO_EXCHANGE_REF, PO_RECEIPT_REF, PO_RETURN_REF } from '@/lib/inventory/purchases'

const monthOf = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 7)

/** YYYY-MM-DD theo giờ Việt Nam → thời điểm UTC. */
function vnDay(value: string | null, plusDays = 0) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const t = Date.parse(`${value}T00:00:00+07:00`)
  return Number.isNaN(t) ? undefined : new Date(t + plusDays * 86400_000)
}

type Kind = 'warehouse_value' | 'direct_value' | 'return_value'
type Row = Record<Kind | 'net_value', number> & { key: string; supplier_name: string; receipt_count: number; months: Record<string, number> }

export async function GET(req: NextRequest) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error

  const sp = new URL(req.url).searchParams
  const range = { gte: vnDay(sp.get('from')), lt: vnDay(sp.get('to'), 1) }
  const warehouseId = String(sp.get('warehouse_id') || '').trim()
  const posted = { status: 'posted', txn_date: range, ...(warehouseId ? { warehouse_id: warehouseId } : {}) }

  const [receipts, returns, direct] = await Promise.all([
    db.inventoryTransaction.findMany({
      where: { ...posted, txn_type: 'in', OR: [{ reference_type: null }, { reference_type: { in: ['', 'manual', PO_RECEIPT_REF] } }] },
      select: { txn_date: true, supplier_id: true, supplier: { select: { supplier_name: true } }, items: { select: { line_total: true } } },
    }),
    db.inventoryTransaction.findMany({
      where: { ...posted, txn_type: 'out', reference_type: { in: [PO_RETURN_REF, PO_EXCHANGE_REF] } },
      select: { txn_date: true, reference_id: true, supplier_id: true, supplier: { select: { supplier_name: true } }, items: { select: { material_key: true, quantity: true } } },
    }),
    // Mua thẳng không qua kho → bỏ khi đang lọc theo một kho
    warehouseId ? Promise.resolve([]) : db.projectDirectPurchase.findMany({
      where: { status: 'confirmed', purchase_date: range },
      select: { purchase_date: true, supplier_id: true, supplier_name: true, supplier: { select: { supplier_name: true } }, items: { select: { line_total: true } } },
    }),
  ])

  // Giá mua bình quân từng vật tư trên các phiếu nhận của đơn, để định giá hàng trả (phiếu xuất kho thì ghi theo giá vốn)
  const orderIds = Array.from(new Set(returns.map((r) => String(r.reference_id || ''))))
  const orderReceipts = await db.inventoryTransaction.findMany({
    where: { status: 'posted', txn_type: 'in', reference_type: PO_RECEIPT_REF, reference_id: { in: orderIds } },
    select: { reference_id: true, items: { select: { material_key: true, quantity: true, line_total: true } } },
  })
  const bought = new Map<string, { qty: number; value: number }>()
  for (const r of orderReceipts) {
    for (const i of r.items) {
      const k = `${r.reference_id}|${i.material_key}`
      const cur = bought.get(k) || { qty: 0, value: 0 }
      bought.set(k, { qty: cur.qty + Number(i.quantity || 0), value: cur.value + Number(i.line_total || 0) })
    }
  }

  const suppliers = new Map<string, Row>()
  const months: Record<string, number> = {}
  let unknownSupplierValue = 0

  function add(id: string | null, name: string | null | undefined, date: Date, kind: Kind, value: number) {
    if (!id && !name) { unknownSupplierValue += value; return }
    const key = id || `name:${String(name).trim().toLowerCase()}`
    const row = suppliers.get(key) || { key, supplier_name: name || '—', warehouse_value: 0, direct_value: 0, return_value: 0, net_value: 0, receipt_count: 0, months: {} }
    const signed = kind === 'return_value' ? -value : value
    const m = monthOf(date)
    row[kind] += value
    row.net_value += signed
    if (kind !== 'return_value') row.receipt_count += 1
    row.months[m] = (row.months[m] || 0) + signed
    months[m] = (months[m] || 0) + signed
    suppliers.set(key, row)
  }

  const sum = (items: { line_total: bigint | null }[]) => items.reduce((s, i) => s + Number(i.line_total || 0), 0)
  for (const r of receipts) add(r.supplier_id, r.supplier?.supplier_name, r.txn_date, 'warehouse_value', sum(r.items))
  for (const d of direct) add(d.supplier_id, d.supplier?.supplier_name || d.supplier_name, d.purchase_date, 'direct_value', sum(d.items))
  for (const r of returns) {
    const value = r.items.reduce((s, i) => {
      const b = bought.get(`${r.reference_id}|${i.material_key}`)
      return s + (b && b.qty > 0 ? Math.round((b.value / b.qty) * Number(i.quantity || 0)) : 0)
    }, 0)
    add(r.supplier_id, r.supplier?.supplier_name, r.txn_date, 'return_value', value)
  }

  const rows = Array.from(suppliers.values()).sort((a, b) => b.net_value - a.net_value)
  const total = (k: Kind | 'net_value') => rows.reduce((s, r) => s + r[k], 0)
  return NextResponse.json({
    data: {
      suppliers: rows,
      months: Object.keys(months).sort().map((m) => ({ month: m, net_value: months[m] })),
      totals: { warehouse_value: total('warehouse_value'), direct_value: total('direct_value'), return_value: total('return_value'), net_value: total('net_value') },
      unknown_supplier_value: unknownSupplierValue,
    },
  })
}
