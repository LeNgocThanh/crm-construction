import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import {
  PurchaseError, getPurchaseOrderDetail, lockPurchaseOrder, purchaseErrorResponse,
  receivePurchaseOrder, returnPurchaseOrder, syncPurchaseOrderReceiptSummary,
} from '@/lib/inventory/purchases'

/** Xác nhận / hủy / đóng / mở lại đơn mua. */
async function changeOrder(orderId: string, action: string, actor: string) {
  await db.$transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, orderId)
    const now = new Date()
    const save = (data: any) => tx.inventoryPurchaseOrder.update({ where: { id: orderId }, data })
    if (['cancel', 'close'].includes(action) && order.items.some((i) => Number(i.draft_receipt_qty) > 0)) {
      throw new PurchaseError('Đơn đang có phiếu nhận hàng nháp. Hãy ghi sổ hoặc hủy phiếu đó trước.')
    }
    if (action === 'confirm') {
      if (order.status !== 'draft') throw new PurchaseError('Chỉ được xác nhận đơn mua còn nháp')
      const noPrice = order.items.find((i) => !(Number(i.unit_price || 0) > 0))
      if (noPrice) throw new PurchaseError(`Chưa có đơn giá: ${noPrice.material_name || noPrice.material_key}`)
      await save({ status: 'confirmed', confirmed_by: actor, confirmed_at: now })
    } else if (action === 'cancel') {
      if (!['draft', 'confirmed'].includes(order.status)) {
        throw new PurchaseError('Đơn đã nhận hàng hoặc đã kết thúc, không hủy được. Nếu không nhận nốt, hãy đóng đơn.')
      }
      await save({ status: 'cancelled', cancelled_by: actor, cancelled_at: now })
      // Không còn đơn nào khác → đề nghị quay về "đã duyệt" để lên đơn lại
      if (order.request_id) {
        const others = await tx.inventoryPurchaseOrder.count({ where: { request_id: order.request_id, status: { not: 'cancelled' } } })
        if (!others) await tx.inventoryPurchaseRequest.updateMany({ where: { id: order.request_id, status: 'ordered' }, data: { status: 'approved' } })
      }
    } else if (action === 'close') {
      if (order.status !== 'partial_received') throw new PurchaseError('Chỉ đóng được đơn đang nhận dở')
      await save({ closed_at: now, closed_by: actor })
      await syncPurchaseOrderReceiptSummary(orderId, tx)
    } else {
      if (!order.closed_at) throw new PurchaseError('Đơn này chưa đóng')
      await save({ closed_at: null, closed_by: null })
      await syncPurchaseOrderReceiptSummary(orderId, tx)
    }
  }, { timeout: 30000, maxWait: 10000 })
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.inventoryManage)
  if (auth.error) return auth.error
  const ctx = auth.ctx!
  const actor = { id: ctx.userId, username: ctx.username || ctx.userId }

  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '').trim().toLowerCase()

  try {
    let txn: { id: string; txn_code: string; posted: boolean } | null = null
    if (action === 'receive') txn = await receivePurchaseOrder(params.id, body, actor)
    else if (action === 'return_goods') txn = await returnPurchaseOrder(params.id, body, actor)
    else if (['confirm', 'cancel', 'close', 'reopen'].includes(action)) await changeOrder(params.id, action, actor.username)
    else return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 })
    return NextResponse.json({ data: await getPurchaseOrderDetail(params.id), txn })
  } catch (err) {
    return purchaseErrorResponse(err)
  }
}
