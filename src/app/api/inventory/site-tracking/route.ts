// Cách quản lý vật tư khi xuất ra công trình: theo dõi tồn hay tính chi phí luôn.
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { defaultSiteTracking, resolveSiteTracking } from '@/lib/inventory/labels'

export async function GET() {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error

  const rows = await db.estimationCatalogItem.findMany({
    where: { is_active: true, item_type: { in: ['material', 'fixture', 'equipment'] } },
    select: { id: true, item_code: true, item_name: true, item_unit: true, item_group: true, item_type: true, site_tracking: true },
    orderBy: [{ item_group: 'asc' }, { item_name: 'asc' }],
  })
  return NextResponse.json({
    data: rows.map((r) => ({
      ...r,
      default_tracking: defaultSiteTracking(r.item_group),
      effective_tracking: resolveSiteTracking(r),
    })),
  })
}

/** body: { ids: string[], site_tracking: 'track' | 'expense' | null }  (null = theo nhóm) */
export async function PATCH(req: NextRequest) {
  const auth = await requirePermission(PERMISSIONS.inventoryManage)
  if (auth.error) return auth.error

  const body = await req.json().catch(() => ({}))
  const ids = Array.isArray(body?.ids) ? body.ids.map((x: any) => String(x || '').trim()).filter(Boolean) : []
  const value = body?.site_tracking == null || body.site_tracking === '' ? null : String(body.site_tracking)
  if (!ids.length) return NextResponse.json({ error: 'Chưa chọn vật tư' }, { status: 400 })
  if (value !== null && value !== 'track' && value !== 'expense') {
    return NextResponse.json({ error: 'Cách quản lý không hợp lệ' }, { status: 400 })
  }
  const res = await db.estimationCatalogItem.updateMany({ where: { id: { in: ids } }, data: { site_tracking: value } })
  return NextResponse.json({ data: { updated: res.count } })
}
