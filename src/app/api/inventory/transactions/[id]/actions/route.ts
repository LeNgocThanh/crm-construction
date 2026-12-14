import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { postInventoryTransaction } from '@/lib/inventory/engine'
import { syncPurchaseOrderReceiptSummary } from '@/lib/inventory/purchases'
import { syncResourcePlanActualsFromInventory } from '@/lib/projects/resource-plan-actuals'
import { createProjectTimelineEvent } from '@/lib/project-timeline'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'

function serTxn(txn: any) {
  return {
    ...txn,
    items: Array.isArray(txn.items)
      ? txn.items.map((it: any) => ({
        ...it,
        unit_price: it.unit_price != null ? Number(it.unit_price) : null,
        line_total: it.line_total != null ? Number(it.line_total) : null,
      }))
      : [],
  }
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await requirePermission(PERMISSIONS.inventoryManage)
  if (access.error) return access.error
  const session: any = access.ctx!.session

  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '').trim().toLowerCase()
  if (!action) return NextResponse.json({ error: 'Thiếu thao tác' }, { status: 400 })

  try {
    if (action === 'post') {
      const data = await postInventoryTransaction({
        txnId: params.id,
        actorUserId: String(session.user.id || ''),
        actorUsername: String(session.user.username || session.user.name || session.user.id || ''),
        allowNegative: Boolean(body?.allow_negative),
      })
      if ((data?.reference_type === 'project_resource_plan' || data?.reference_type === 'project_resource_plan_return') && data?.reference_id) {
        await syncResourcePlanActualsFromInventory(String(data.reference_id))
      }
      if (data?.reference_type === 'purchase_order' && data?.reference_id) {
        await syncPurchaseOrderReceiptSummary(String(data.reference_id))
      }
      if ((data?.reference_type === 'project_resource_plan' || data?.reference_type === 'project_resource_plan_return') && data?.reference_id) {
        const plan = await db.projectResourcePlan.findUnique({
          where: { id: String(data.reference_id) },
          select: { project_id: true, project: { select: { customer_id: true, project_name: true } } },
        })
        if (plan?.project_id) {
          await createProjectTimelineEvent({
            project_id: plan.project_id,
            customer_id: plan.project?.customer_id || null,
            event_key: data.reference_type === 'project_resource_plan_return' ? 'inventory_return_posted' : 'inventory_issue_posted',
            title: data.reference_type === 'project_resource_plan_return' ? 'Kho đã ghi sổ phiếu nhập lại' : 'Kho đã ghi sổ phiếu xuất',
            description: `${data.txn_code || data.id}`,
            source_ref_type: 'inventory_transaction',
            source_ref_id: data.id,
            actor_user_id: String(session.user.id || '') || null,
          })
        }
      }
      return NextResponse.json({ data: serTxn(data) })
    }

    if (action === 'accept' || action === 'adjust_requested' || action === 'reject') {
      const existing = await db.inventoryTransaction.findUnique({ where: { id: params.id } })
      if (!existing) return NextResponse.json({ error: 'Không tìm thấy phiếu kho' }, { status: 404 })
      if (existing.status !== 'draft') {
        return NextResponse.json({ error: 'Chỉ xử lý được phiếu nháp' }, { status: 400 })
      }
      const mapStatus: Record<string, string> = {
        accept: 'accepted',
        adjust_requested: 'adjust_requested',
        reject: 'rejected',
      }
      const noteTag = `[${action}_by:${String(session.user.username || session.user.name || session.user.id || '')} at ${new Date().toISOString()}]`
      const data = await db.inventoryTransaction.update({
        where: { id: params.id },
        data: {
          status: mapStatus[action],
          note: [existing.note, noteTag, body?.note ? String(body.note) : ''].filter(Boolean).join(' '),
        },
        include: { items: true },
      })
      if (data?.reference_type === 'purchase_order' && data?.reference_id) {
        await syncPurchaseOrderReceiptSummary(String(data.reference_id))
      }
      if ((data?.reference_type === 'project_resource_plan' || data?.reference_type === 'project_resource_plan_return') && data?.reference_id) {
        const plan = await db.projectResourcePlan.findUnique({
          where: { id: String(data.reference_id) },
          select: { project_id: true, project: { select: { customer_id: true } } },
        })
        if (plan?.project_id) {
          const titleMap: Record<string, string> = {
            accept: 'Kho chấp nhận phiếu nhập',
            adjust_requested: 'Kho yêu cầu điều chỉnh phiếu nhập',
            reject: 'Kho từ chối phiếu nhập',
          }
          const eventMap: Record<string, string> = {
            accept: 'inventory_issue_accepted',
            adjust_requested: 'inventory_issue_adjust_requested',
            reject: 'inventory_issue_rejected',
          }
          await createProjectTimelineEvent({
            project_id: plan.project_id,
            customer_id: plan.project?.customer_id || null,
            event_key: eventMap[action],
            title: titleMap[action],
            description: `${data.txn_code || data.id}`,
            source_ref_type: 'inventory_transaction',
            source_ref_id: data.id,
            actor_user_id: String(session.user.id || '') || null,
          })
        }
      }
      return NextResponse.json({ data: serTxn(data) })
    }

    if (action === 'cancel') {
      const existing = await db.inventoryTransaction.findUnique({ where: { id: params.id } })
      if (!existing) return NextResponse.json({ error: 'Không tìm thấy phiếu kho' }, { status: 404 })
      if (existing.status === 'posted') {
        return NextResponse.json({ error: 'Phiếu đã ghi sổ không thể hủy trực tiếp. Hãy tạo phiếu điều chỉnh để đảo lại.' }, { status: 400 })
      }
      const data = await db.inventoryTransaction.update({
        where: { id: params.id },
        data: {
          status: 'cancelled',
        note: [existing.note, `[cancelled_by:${String(session.user.username || session.user.name || session.user.id || '')} at ${new Date().toISOString()}]`]
            .filter(Boolean)
            .join(' '),
        },
        include: { items: true },
      })
      // Hủy phiếu nhận nháp thì trả lại số "đang nhận" trên đơn mua
      if (data?.reference_type === 'purchase_order' && data?.reference_id) {
        await syncPurchaseOrderReceiptSummary(String(data.reference_id))
      }
      if ((data?.reference_type === 'project_resource_plan' || data?.reference_type === 'project_resource_plan_return') && data?.reference_id) {
        const plan = await db.projectResourcePlan.findUnique({
          where: { id: String(data.reference_id) },
          select: { project_id: true, project: { select: { customer_id: true } } },
        })
        if (plan?.project_id) {
          await createProjectTimelineEvent({
            project_id: plan.project_id,
            customer_id: plan.project?.customer_id || null,
            event_key: 'inventory_issue_cancelled',
            title: 'Kho đã hủy phiếu nhập',
            description: `${data.txn_code || data.id}`,
            source_ref_type: 'inventory_transaction',
            source_ref_id: data.id,
            actor_user_id: String(session.user.id || '') || null,
          })
        }
      }
      return NextResponse.json({ data: serTxn(data) })
    }
  } catch (err: any) {
    const message = String(err?.message || 'Thao tác phiếu kho thất bại')
    console.error('[inventory/transactions/actions] error', { txnId: params.id, action, message })
    if (
      message.includes('Không đủ tồn kho') ||
      message.includes('Chỉ ghi sổ được phiếu nháp') ||
      message.includes('Phiếu kho chưa có dòng vật tư') ||
      message.includes('Không tìm thấy phiếu kho') ||
      message.includes('không hợp lệ') ||
      message.includes('Loại phiếu không hỗ trợ')
    ) {
      return NextResponse.json({ error: message }, { status: 400 })
    }
    if (
      message.includes('avg_unit_cost') ||
      message.includes('stock_value') ||
      message.includes('does not exist') ||
      message.includes('P2022')
    ) {
      return NextResponse.json(
        { error: 'CSDL chưa cập nhật cột kho mới. Hãy chạy: npx prisma db push && npx prisma generate' },
        { status: 500 },
      )
    }
    return NextResponse.json({ error: message }, { status: 500 })
  }

  return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 })
}
