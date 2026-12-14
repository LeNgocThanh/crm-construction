import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import {
  PurchaseError, REQUEST_INCLUDE, parseDate, parsePurchaseLines, purchaseErrorResponse, purchaseRequestCode, serializePurchaseRequest,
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
  if (get('project_id')) base.project_id = get('project_id')
  const q = get('q')
  if (q) {
    base.OR = [
      { request_code: { contains: q, mode: 'insensitive' } },
      { note: { contains: q, mode: 'insensitive' } },
      { items: { some: { material_key: { contains: q, mode: 'insensitive' } } } },
      { items: { some: { material_name: { contains: q, mode: 'insensitive' } } } },
    ]
  }
  const where = get('status') ? { ...base, status: get('status') } : base

  const [total, groups, rows] = await Promise.all([
    db.inventoryPurchaseRequest.count({ where }),
    db.inventoryPurchaseRequest.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    db.inventoryPurchaseRequest.findMany({
      where,
      include: REQUEST_INCLUDE,
      orderBy: [{ request_date: 'desc' }, { created_at: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ])

  return NextResponse.json({
    data: rows.map(serializePurchaseRequest),
    status_counts: Object.fromEntries(groups.map((g) => [g.status, g._count._all])),
    pagination: { page, page_size: pageSize, total, total_pages: Math.max(1, Math.ceil(total / pageSize)) },
  })
}

export async function POST(req: NextRequest) {
  const access = await requirePermission(PERMISSIONS.inventoryManage)
  if (access.error) return access.error
  const ctx = access.ctx!

  const body = await req.json().catch(() => ({}))
  try {
    const warehouseId = String(body?.warehouse_id || '').trim()
    if (!warehouseId) throw new PurchaseError('Chưa chọn kho nhận hàng')
    const lines = parsePurchaseLines(body?.items)
    let projectId = body?.project_id ? String(body.project_id) : null
    let sourceId: string | null = null
    const sourceType = ['low_stock', 'project_plan'].includes(body?.source_type) ? String(body.source_type) : null
    if (sourceType === 'project_plan') {
      const plan = await db.projectResourcePlan.findUnique({ where: { id: String(body?.source_id || '') }, select: { id: true, project_id: true } })
      if (!plan) throw new PurchaseError('Không tìm thấy kế hoạch vật tư')
      sourceId = plan.id
      projectId = plan.project_id
    }

    const created = await db.inventoryPurchaseRequest.create({
      data: {
        request_code: String(body?.request_code || '').trim() || purchaseRequestCode(),
        warehouse_id: warehouseId,
        supplier_id: body?.supplier_id ? String(body.supplier_id) : null,
        project_id: projectId,
        source_type: sourceType,
        source_id: sourceId,
        request_date: parseDate(body?.request_date, 'Ngày đề nghị') || new Date(),
        needed_date: parseDate(body?.needed_date, 'Ngày cần hàng'),
        status: body?.submit ? 'submitted' : 'draft',
        note: body?.note ? String(body.note).trim() : null,
        created_by: ctx.username || ctx.userId,
        items: {
          createMany: {
            data: lines.map(({ unit_price, ...l }) => ({ ...l, suggested_unit_price: unit_price != null ? BigInt(unit_price) : null })),
          },
        },
      },
      include: REQUEST_INCLUDE,
    })
    return NextResponse.json({ data: serializePurchaseRequest(created) }, { status: 201 })
  } catch (err) {
    return purchaseErrorResponse(err)
  }
}
