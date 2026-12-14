import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { Prisma } from '@prisma/client'
import { syncPurchaseOrderReceiptSummary } from '@/lib/inventory/purchases'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { TxnInputError, normalizeAttachments, resolveTxnProjectId } from '@/lib/inventory/txn-input'
import { collectCloudinaryUrls, releaseRemovedUrlsInBackground, releaseUnusedFilesInBackground } from '@/lib/file-records'

function toNum(v: any): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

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

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error
  const row = await db.inventoryTransaction.findUnique({
    where: { id: params.id },
    include: {
      warehouse: { select: { id: true, warehouse_code: true, warehouse_name: true } },
      supplier: { select: { id: true, supplier_code: true, supplier_name: true } },
      project: { select: { id: true, project_name: true, address: true } },
      items: true,
    },
  })
  if (!row) return NextResponse.json({ error: 'Không tìm thấy phiếu kho' }, { status: 404 })
  return NextResponse.json({ data: serTxn(row) })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await requirePermission(PERMISSIONS.inventoryManage)
  if (access.error) return access.error

  const existing = await db.inventoryTransaction.findUnique({ where: { id: params.id } })
  if (!existing) return NextResponse.json({ error: 'Không tìm thấy phiếu kho' }, { status: 404 })
  if (!['draft', 'adjust_requested'].includes(String(existing.status || ''))) {
    return NextResponse.json({ error: 'Chỉ sửa được phiếu nháp hoặc phiếu đang được yêu cầu điều chỉnh' }, { status: 400 })
  }
  const requiresUnitPrice = existing.txn_type === 'in' || existing.txn_type === 'transfer_in'
  const isAdjust = existing.txn_type === 'adjust'

  const body = await req.json()
  const patch: any = {}
  const nextTxnType = String(body?.txn_type || existing.txn_type || '')
  const rawIssuePurpose = body?.issue_purpose !== undefined
    ? (body?.issue_purpose ? String(body.issue_purpose).trim() : '')
    : String((existing as any).issue_purpose || '')
  if (body?.txn_date !== undefined) patch.txn_date = body.txn_date ? new Date(body.txn_date) : existing.txn_date
  if (body?.supplier_id !== undefined) patch.supplier_id = body.supplier_id ? String(body.supplier_id) : null
  if (body?.reference_type !== undefined) patch.reference_type = body.reference_type ? String(body.reference_type) : null
  if (body?.reference_id !== undefined) patch.reference_id = body.reference_id ? String(body.reference_id) : null
  if (body?.issue_purpose !== undefined || nextTxnType === 'out') {
    const nextReferenceType = body?.reference_type !== undefined
      ? (body.reference_type ? String(body.reference_type) : '')
      : String(existing.reference_type || '')
    const normalizedPurpose = nextTxnType === 'out'
      ? (rawIssuePurpose || (nextReferenceType === 'project_resource_plan' ? 'project_supply' : ''))
      : ''
    if (nextTxnType === 'out' && !normalizedPurpose) {
      return NextResponse.json({ error: 'Phiếu xuất kho cần chọn mục đích xuất' }, { status: 400 })
    }
    patch.issue_purpose = normalizedPurpose || null
  }
  if (body?.note !== undefined) patch.note = body.note ? String(body.note) : null
  if (body?.attachments !== undefined) patch.attachments_json = normalizeAttachments(body.attachments) ?? Prisma.DbNull

  // Dự án: chỉ phiếu xuất cho công trình mới gắn dự án
  const nextPurpose = patch.issue_purpose !== undefined ? patch.issue_purpose : (existing as any).issue_purpose
  try {
    const nextProjectId = await resolveTxnProjectId({
      txnType: nextTxnType,
      issuePurpose: nextPurpose || null,
      projectId: body?.project_id !== undefined ? body.project_id : (existing as any).project_id,
      referenceType: patch.reference_type !== undefined ? patch.reference_type : existing.reference_type,
      referenceId: patch.reference_id !== undefined ? patch.reference_id : existing.reference_id,
    })
    patch.project_id = nextProjectId
  } catch (err: any) {
    if (err instanceof TxnInputError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }

  try {
  const updated = await db.$transaction(async (tx) => {
    await tx.inventoryTransaction.update({ where: { id: params.id }, data: patch })

    if (Array.isArray(body?.items)) {
      await tx.inventoryTransactionItem.deleteMany({ where: { txn_id: params.id } })
      for (const raw of body.items) {
        const materialKey = String(raw?.material_key || '').trim()
        const qty = toNum(raw?.quantity)
        if (!materialKey || qty == null) {
          throw new TxnInputError('Dòng vật tư không hợp lệ (thiếu vật tư hoặc số lượng)')
        }
        if (isAdjust ? qty === 0 : qty <= 0) {
          throw new TxnInputError(isAdjust
            ? 'Phiếu điều chỉnh cần số lượng khác 0 (âm: giảm, dương: tăng)'
            : 'Dòng vật tư không hợp lệ (thiếu vật tư hoặc số lượng)')
        }
        const unitPrice = toNum(raw?.unit_price)
        if (requiresUnitPrice && (unitPrice == null || unitPrice <= 0)) {
          throw new TxnInputError(`Phiếu nhập cần đơn giá > 0 cho vật tư ${materialKey}`)
        }
        const lineTotal = unitPrice != null ? Math.round(unitPrice * qty) : null
        await tx.inventoryTransactionItem.create({
          data: {
            txn_id: params.id,
            catalog_item_id: raw?.catalog_item_id ? String(raw.catalog_item_id) : null,
            material_key: materialKey,
            material_name: raw?.material_name ? String(raw.material_name) : null,
            item_unit: raw?.item_unit ? String(raw.item_unit) : null,
            quantity: qty,
            unit_price: unitPrice != null ? BigInt(Math.round(unitPrice)) : null,
            line_total: lineTotal != null ? BigInt(lineTotal) : null,
            note: raw?.note ? String(raw.note) : null,
          },
        })
      }
    }

    return tx.inventoryTransaction.findUnique({
      where: { id: params.id },
      include: {
        warehouse: { select: { id: true, warehouse_code: true, warehouse_name: true } },
        supplier: { select: { id: true, supplier_code: true, supplier_name: true } },
        project: { select: { id: true, project_name: true, address: true } },
        items: true,
      },
    })
  })

  if (existing.reference_type === 'purchase_order' && existing.reference_id) await syncPurchaseOrderReceiptSummary(String(existing.reference_id))
  if (body?.attachments !== undefined) releaseRemovedUrlsInBackground((existing as any).attachments_json, (updated as any)?.attachments_json)
  return NextResponse.json({ data: serTxn(updated) })
  } catch (err: any) {
    if (err instanceof TxnInputError) return NextResponse.json({ error: err.message }, { status: 400 })
    if (err?.code === 'P2003') return NextResponse.json({ error: 'Vật tư hoặc dự án không còn tồn tại' }, { status: 400 })
    throw err
  }
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  const access = await requirePermission(PERMISSIONS.inventoryManage)
  if (access.error) return access.error

  const existing = await db.inventoryTransaction.findUnique({ where: { id: params.id } })
  if (!existing) return NextResponse.json({ error: 'Không tìm thấy phiếu kho' }, { status: 404 })
  if (existing.status !== 'cancelled') {
    return NextResponse.json({ error: 'Chỉ xóa được phiếu đã hủy' }, { status: 400 })
  }
  const purchaseOrderId = existing.reference_type === 'purchase_order' && existing.reference_id
    ? String(existing.reference_id)
    : null

  await db.$transaction(async (tx) => {
    await tx.inventoryTransactionItem.deleteMany({ where: { txn_id: params.id } })
    await tx.inventoryTransaction.delete({ where: { id: params.id } })
  })
  const files = collectCloudinaryUrls((existing as any).attachments_json)
  if (files.length) releaseUnusedFilesInBackground(files.map((file_url) => ({ file_url })))
  if (purchaseOrderId) {
    await syncPurchaseOrderReceiptSummary(purchaseOrderId)
  }
  return NextResponse.json({ ok: true })
}
