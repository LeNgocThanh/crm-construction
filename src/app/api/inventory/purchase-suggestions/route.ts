// Gợi ý dòng đề nghị mua: từ hàng sắp hết trong kho, hoặc từ phần còn thiếu của kế hoạch vật tư dự án.
// Số đề xuất = cần có − đang tồn − đang chờ về (đề nghị chưa lên đơn + đơn mua chưa nhận).
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { projectLite } from '@/lib/inventory/purchases'

const round3 = (n: number) => Math.round(n * 1000) / 1000

type Need = { material_key: string; material_name: string | null; item_unit: string | null; target: number; price: number | null }

export async function GET(req: NextRequest) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error

  const sp = new URL(req.url).searchParams
  const source = String(sp.get('source') || '')
  const warehouseId = String(sp.get('warehouse_id') || '').trim()
  const planId = String(sp.get('plan_id') || '').trim()
  if (!warehouseId) return NextResponse.json({ error: 'Chưa chọn kho nhận hàng' }, { status: 400 })
  if (!['low_stock', 'project_plan'].includes(source)) return NextResponse.json({ error: 'Nguồn gợi ý không hợp lệ' }, { status: 400 })

  const needs = new Map<string, Need>()
  let project: { id: string; project_name: string } | null = null
  let planName: string | null = null

  const stocks = await db.warehouseStock.findMany({ where: { warehouse_id: warehouseId } })
  const stockByKey = new Map(stocks.map((s) => [s.material_key, s]))

  if (source === 'low_stock') {
    for (const s of stocks) {
      const min = Number(s.min_qty || 0)
      if (!(min > 0) || Number(s.on_hand_qty || 0) > min) continue
      // Có mức tối đa thì mua đầy tới đó; không có thì mua đủ gấp đôi mức tối thiểu để khỏi báo lại ngay
      const target = Number(s.max_qty || 0) > min ? Number(s.max_qty) : min * 2
      needs.set(s.material_key, { material_key: s.material_key, material_name: s.material_name, item_unit: s.item_unit, target, price: null })
    }
  } else {
    const plan = await db.projectResourcePlan.findUnique({
      where: { id: planId },
      include: {
        items: { where: { is_active: true, resource_kind: 'material' } },
        project: { select: { id: true, project_name: true, customer: { select: { full_name: true } } } },
      },
    })
    if (!plan) return NextResponse.json({ error: 'Không tìm thấy kế hoạch vật tư' }, { status: 404 })
    planName = plan.plan_name
    project = projectLite(plan.project)
    const received = new Map<string, number>()
    for (const it of plan.items) {
      const key = String(it.item_key || '').trim()
      if (!key) continue
      const cur = needs.get(key) || { material_key: key, material_name: it.item_name, item_unit: it.unit, target: 0, price: null }
      cur.target += Number(it.quantity || 0)
      if (it.unit_cost) cur.price = Number(it.unit_cost)
      needs.set(key, cur)
      // Số thực nhận ghi theo mã vật tư, lặp lại trên mọi dòng trùng mã → chỉ trừ một lần
      received.set(key, Math.max(received.get(key) || 0, Number(it.actual_received_qty || 0)))
    }
    for (const [key, n] of Array.from(needs.entries())) {
      n.target -= received.get(key) || 0
      if (n.target <= 1e-6) needs.delete(key)
    }
  }

  const keys = Array.from(needs.keys())
  const inKeys = { in: keys }
  const [catalog, openOrders, openRequests, priceLogs] = await Promise.all([
    db.estimationCatalogItem.findMany({ where: { item_code: inKeys }, select: { id: true, item_code: true, item_name: true, item_unit: true } }),
    db.inventoryPurchaseOrderItem.findMany({
      where: { material_key: inKeys, order: { warehouse_id: warehouseId, status: { in: ['draft', 'confirmed', 'partial_received'] } } },
      select: { material_key: true, ordered_qty: true, received_qty: true },
    }),
    db.inventoryPurchaseRequestItem.findMany({
      where: { material_key: inKeys, request: { warehouse_id: warehouseId, status: { in: ['draft', 'submitted', 'approved'] } } },
      select: { material_key: true, quantity: true },
    }),
    db.inventoryMaterialPriceLog.findMany({
      where: { material_key: inKeys, price_kind: 'inventory_in' },
      orderBy: { effective_at: 'desc' },
      distinct: ['material_key'],
      select: { material_key: true, unit_price: true },
    }),
  ])

  const incoming = new Map<string, number>()
  const addIncoming = (k: string, v: number) => incoming.set(k, (incoming.get(k) || 0) + v)
  for (const o of openOrders) addIncoming(o.material_key, Math.max(0, Number(o.ordered_qty) - Number(o.received_qty)))
  for (const r of openRequests) addIncoming(r.material_key, Number(r.quantity))
  const catByCode = new Map(catalog.map((c) => [c.item_code, c]))
  const priceByKey = new Map(priceLogs.map((p) => [p.material_key, Number(p.unit_price)]))

  const items = Array.from(needs.values()).map((n) => {
    const c = catByCode.get(n.material_key)
    const onHand = Number(stockByKey.get(n.material_key)?.on_hand_qty || 0)
    const inc = incoming.get(n.material_key) || 0
    return {
      catalog_item_id: c?.id || null,
      material_key: n.material_key,
      material_name: c?.item_name || n.material_name || n.material_key,
      item_unit: c?.item_unit || n.item_unit || null,
      need_qty: round3(n.target),
      on_hand_qty: round3(onHand),
      incoming_qty: round3(inc),
      suggested_qty: round3(Math.max(0, n.target - onHand - inc)),
      suggested_unit_price: priceByKey.get(n.material_key) || n.price || null,
    }
  })
  return NextResponse.json({ data: { items, project, plan_name: planName } })
}
