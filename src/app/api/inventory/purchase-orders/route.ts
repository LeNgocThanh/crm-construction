import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import {
  ORDER_INCLUDE, PurchaseError, parseDate, parsePurchaseLines, purchaseErrorResponse, purchaseOrderCode, serializePurchaseOrder,
} from '@/lib/inventory/purchases'

export async function GET(req: NextRequest) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error

  const sp = new URL(req.url).searchParams
  const get = (k: string) => String(sp.get(k) || '').trim()
  const pageSize = Math.min(100, Math.max(1, Number(sp.get('page_size') || 30)))
  const page = Math.max(1, Number(sp.get('page') || 1))

  const base: any = {}
  if (get('warehouse_id')) base.warehouse_id = get('warehouse_id')
  if (get('supplier_id')) base.supplier_id = get('supplier_id')
  if (get('request_id')) base.request_id = get('request_id')
  const q = get('q')
  if (q) {
    base.OR = [
      { order_code: { contains: q, mode: 'insensitive' } },
      { note: { contains: q, mode: 'insensitive' } },
      { items: { some: { material_key: { contains: q, mode: 'insensitive' } } } },
      { items: { some: { material_name: { contains: q, mode: 'insensitive' } } } },
    ]
  }
  const where = get('status') ? { ...base, status: get('status') } : base

  const [total, groups, rows] = await Promise.all([
    db.inventoryPurchaseOrder.count({ where }),
    db.inventoryPurchaseOrder.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    db.inventoryPurchaseOrder.findMany({
      where,
      include: ORDER_INCLUDE,
      orderBy: [{ order_date: 'desc' }, { created_at: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ])

  return NextResponse.json({
    data: rows.map(serializePurchaseOrder),
    status_counts: Object.fromEntries(groups.map((g) => [g.status, g._count._all])),
    pagination: { page, page_size: pageSize, total, total_pages: Math.max(1, Math.ceil(total / pageSize)) },
  })
}

export async function POST(req: NextRequest) {
  const access = await requirePermission(PERMISSIONS.inventoryManage)
  if (access.error) return access.error
  const ctx = access.ctx!
  const actor = ctx.username || ctx.userId

  const body = await req.json().catch(() => ({}))
  try {
    const requestId = String(body?.request_id || '').trim()
    const warehouseId = String(body?.warehouse_id || '').trim()
    const supplierId = String(body?.supplier_id || '').trim()
    if (!warehouseId) throw new PurchaseError('Chưa chọn kho nhận hàng')
    if (!supplierId) throw new PurchaseError('Chưa chọn nhà cung cấp')
    const lines = parsePurchaseLines(body?.items)
    const confirm = !!body?.confirm
    const noPrice = confirm ? lines.find((l) => !l.unit_price) : null
    if (noPrice) throw new PurchaseError(`Chưa có đơn giá: ${noPrice.material_name || noPrice.material_key}`)

    const created = await db.$transaction(async (tx) => {
      let requestItems: { id: string; material_key: string }[] = []
      if (requestId) {
        const request = await tx.inventoryPurchaseRequest.findUnique({ where: { id: requestId }, include: { items: true } })
        if (!request) throw new PurchaseError('Không tìm thấy đề nghị mua nguồn', 404)
        const ok = await tx.inventoryPurchaseRequest.updateMany({
          where: { id: requestId, status: { in: ['approved', 'ordered'] } },
          data: { status: 'ordered' },
        })
        if (!ok.count) throw new PurchaseError('Chỉ tạo đơn mua từ đề nghị đã duyệt')
        requestItems = request.items
      }
      return tx.inventoryPurchaseOrder.create({
        data: {
          order_code: String(body?.order_code || '').trim() || purchaseOrderCode(),
          request_id: requestId || null,
          warehouse_id: warehouseId,
          supplier_id: supplierId,
          order_date: parseDate(body?.order_date, 'Ngày đặt') || new Date(),
          expected_date: parseDate(body?.expected_date, 'Ngày dự kiến nhận'),
          status: confirm ? 'confirmed' : 'draft',
          ...(confirm ? { confirmed_by: actor, confirmed_at: new Date() } : {}),
          note: body?.note ? String(body.note).trim() : null,
          created_by: actor,
          items: {
            createMany: {
              data: lines.map(({ quantity, unit_price, ...l }) => ({
                ...l,
                request_item_id: requestItems.find((r) => r.material_key === l.material_key)?.id || null,
                ordered_qty: quantity,
                unit_price: unit_price != null ? BigInt(unit_price) : null,
              })),
            },
          },
        },
        include: ORDER_INCLUDE,
      })
    }, { timeout: 30000, maxWait: 10000 })
    return NextResponse.json({ data: serializePurchaseOrder(created) }, { status: 201 })
  } catch (err) {
    return purchaseErrorResponse(err)
  }
}
