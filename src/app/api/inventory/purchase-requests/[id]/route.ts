import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { PurchaseError, REQUEST_INCLUDE, parseDate, parsePurchaseLines, purchaseErrorResponse, serializePurchaseRequest } from '@/lib/inventory/purchases'

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error
  const row = await db.inventoryPurchaseRequest.findUnique({ where: { id: params.id }, include: REQUEST_INCLUDE })
  if (!row) return NextResponse.json({ error: 'Không tìm thấy đề nghị mua' }, { status: 404 })
  return NextResponse.json({ data: serializePurchaseRequest(row) })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.inventoryManage)
  if (auth.error) return auth.error

  const body = await req.json().catch(() => ({}))
  try {
    const existing = await db.inventoryPurchaseRequest.findUnique({ where: { id: params.id } })
    if (!existing) throw new PurchaseError('Không tìm thấy đề nghị mua', 404)
    const lines = body?.items !== undefined ? parsePurchaseLines(body.items) : null

    const updated = await db.$transaction(async (tx) => {
      const ok = await tx.inventoryPurchaseRequest.updateMany({
        where: { id: params.id, status: 'draft' },
        data: {
          warehouse_id: body?.warehouse_id ? String(body.warehouse_id) : undefined,
          supplier_id: body?.supplier_id !== undefined ? (body.supplier_id ? String(body.supplier_id) : null) : undefined,
          // Đề nghị lập từ kế hoạch vật tư thì dự án đi theo kế hoạch
          project_id: body?.project_id !== undefined && existing.source_type !== 'project_plan' ? (body.project_id ? String(body.project_id) : null) : undefined,
          request_date: body?.request_date ? parseDate(body.request_date, 'Ngày đề nghị')! : undefined,
          needed_date: body?.needed_date !== undefined ? parseDate(body.needed_date, 'Ngày cần hàng') : undefined,
          note: body?.note !== undefined ? (body.note ? String(body.note).trim() : null) : undefined,
          status: body?.submit ? 'submitted' : undefined,
        },
      })
      if (!ok.count) throw new PurchaseError('Chỉ được sửa đề nghị mua ở trạng thái nháp')
      if (lines) {
        await tx.inventoryPurchaseRequestItem.deleteMany({ where: { request_id: params.id } })
        await tx.inventoryPurchaseRequestItem.createMany({
          data: lines.map(({ unit_price, ...l }) => ({ ...l, request_id: params.id, suggested_unit_price: unit_price != null ? BigInt(unit_price) : null })),
        })
      }
      return tx.inventoryPurchaseRequest.findUnique({ where: { id: params.id }, include: REQUEST_INCLUDE })
    }, { timeout: 30000, maxWait: 10000 })
    return NextResponse.json({ data: serializePurchaseRequest(updated) })
  } catch (err) {
    return purchaseErrorResponse(err)
  }
}
