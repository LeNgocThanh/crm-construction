import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { PurchaseError, REQUEST_INCLUDE, purchaseErrorResponse, serializePurchaseRequest } from '@/lib/inventory/purchases'

/** Thao tác → trạng thái được phép + thông báo khi sai trạng thái. */
const RULES: Record<string, { from: string[]; error: string }> = {
  submit: { from: ['draft'], error: 'Chỉ được trình duyệt từ trạng thái nháp' },
  approve: { from: ['draft', 'submitted'], error: 'Chỉ được duyệt đề nghị đang chờ hoặc còn nháp' },
  reject: { from: ['submitted', 'approved'], error: 'Chỉ được từ chối đề nghị đã trình hoặc đã duyệt' },
  reopen: { from: ['submitted', 'rejected'], error: 'Chỉ đưa về nháp được đề nghị đang chờ hoặc bị từ chối' },
  cancel: { from: ['draft', 'submitted', 'approved', 'rejected'], error: 'Đề nghị đã lên đơn mua hoặc đã hủy, không hủy được' },
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.inventoryManage)
  if (auth.error) return auth.error
  const actor = auth.ctx!.username || auth.ctx!.userId

  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '').trim().toLowerCase()
  const rule = RULES[action]
  if (!rule) return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 })

  try {
    const existing = await db.inventoryPurchaseRequest.findUnique({ where: { id: params.id } })
    if (!existing) throw new PurchaseError('Không tìm thấy đề nghị mua', 404)
    const reason = body?.reason ? String(body.reason).trim() : ''
    if (action === 'reject' && !reason) throw new PurchaseError('Ghi lý do từ chối')
    const now = new Date()
    const changes: Record<string, any> = {
      submit: { status: 'submitted' },
      approve: { status: 'approved', approved_by: actor, approved_at: now },
      reject: { status: 'rejected', rejected_by: actor, rejected_at: now, note: [existing.note, `Lý do từ chối: ${reason}`].filter(Boolean).join(' · ') },
      reopen: { status: 'draft' },
      cancel: { status: 'cancelled', cancelled_by: actor, cancelled_at: now },
    }
    // Điều kiện trạng thái nằm ngay trong câu cập nhật để hai người bấm cùng lúc không đè nhau
    const changed = await db.inventoryPurchaseRequest.updateMany({ where: { id: params.id, status: { in: rule.from } }, data: changes[action] })
    if (!changed.count) throw new PurchaseError(rule.error)
    const row = await db.inventoryPurchaseRequest.findUnique({ where: { id: params.id }, include: REQUEST_INCLUDE })
    return NextResponse.json({ data: serializePurchaseRequest(row) })
  } catch (err) {
    return purchaseErrorResponse(err)
  }
}
