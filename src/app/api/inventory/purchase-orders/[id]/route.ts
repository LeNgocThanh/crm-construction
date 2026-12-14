import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { PurchaseError, getPurchaseOrderDetail, parseDate, parsePurchaseLines, purchaseErrorResponse } from '@/lib/inventory/purchases'

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error
  const data = await getPurchaseOrderDetail(params.id)
  if (!data) return NextResponse.json({ error: 'Không tìm thấy đơn mua' }, { status: 404 })
  return NextResponse.json({ data })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.inventoryManage)
  if (auth.error) return auth.error
  const actor = auth.ctx!.username || auth.ctx!.userId

  const body = await req.json().catch(() => ({}))
  try {
    const existing = await db.inventoryPurchaseOrder.findUnique({ where: { id: params.id } })
    if (!existing) throw new PurchaseError('Không tìm thấy đơn mua', 404)
    const lines = parsePurchaseLines(body?.items)
    const noPrice = body?.confirm ? lines.find((l) => !l.unit_price) : null
    if (noPrice) throw new PurchaseError(`Chưa có đơn giá: ${noPrice.material_name || noPrice.material_key}`)

    await db.$transaction(async (tx) => {
      const requestItems = existing.request_id
        ? await tx.inventoryPurchaseRequestItem.findMany({ where: { request_id: existing.request_id }, select: { id: true, material_key: true } })
        : []
      const ok = await tx.inventoryPurchaseOrder.updateMany({
        where: { id: params.id, status: 'draft' },
        data: {
          warehouse_id: body?.warehouse_id ? String(body.warehouse_id) : undefined,
          supplier_id: body?.supplier_id ? String(body.supplier_id) : undefined,
          order_date: body?.order_date ? parseDate(body.order_date, 'Ngày đặt')! : undefined,
          expected_date: body?.expected_date !== undefined ? parseDate(body.expected_date, 'Ngày dự kiến nhận') : undefined,
          note: body?.note !== undefined ? (body.note ? String(body.note).trim() : null) : undefined,
          ...(body?.confirm ? { status: 'confirmed', confirmed_by: actor, confirmed_at: new Date() } : {}),
        },
      })
      if (!ok.count) throw new PurchaseError('Chỉ được sửa đơn mua ở trạng thái nháp')
      await tx.inventoryPurchaseOrderItem.deleteMany({ where: { order_id: params.id } })
      await tx.inventoryPurchaseOrderItem.createMany({
        data: lines.map(({ quantity, unit_price, ...l }) => ({
          ...l,
          order_id: params.id,
          request_item_id: requestItems.find((r) => r.material_key === l.material_key)?.id || null,
          ordered_qty: quantity,
          unit_price: unit_price != null ? BigInt(unit_price) : null,
        })),
      })
    }, { timeout: 30000, maxWait: 10000 })
    return NextResponse.json({ data: await getPurchaseOrderDetail(params.id) })
  } catch (err) {
    return purchaseErrorResponse(err)
  }
}
