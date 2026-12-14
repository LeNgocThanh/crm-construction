// Tổng hợp vật tư tại công trình: tồn hiện tại, giá trị, lịch sử nhận / trả / chuyển / dùng.
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { SITE_ACTION_SOURCE_TYPES, computeProjectOnSite, loadSiteTrackingMap } from '@/lib/projects/material-ledger'

function projectName(p: any) {
  return p?.project_name || (p?.customer?.full_name ? `Nhà ${p.customer.full_name}` : 'Dự án chưa đặt tên')
}

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.projectsRead)
  if (auth.error) return auth.error

  const projectId = String(params.id || '').trim()
  const project = await db.constructionProject.findUnique({
    where: { id: projectId },
    select: { id: true, project_name: true, status: true, customer: { select: { full_name: true } } },
  })
  if (!project) return NextResponse.json({ error: 'Không tìm thấy dự án' }, { status: 404 })

  const [onSite, ledger, warehouses, otherProjects] = await Promise.all([
    computeProjectOnSite(db, projectId),
    db.projectMaterialLedger.findMany({
      where: { project_id: projectId },
      orderBy: [{ happened_at: 'desc' }, { created_at: 'desc' }],
      take: 500,
      include: { creator: { select: { full_name: true, username: true } as any } },
    }),
    db.warehouse.findMany({ where: { is_active: true }, select: { id: true, warehouse_name: true, warehouse_code: true }, orderBy: { warehouse_name: 'asc' } }),
    db.constructionProject.findMany({
      where: { id: { not: projectId }, status: { notIn: ['completed', 'cancelled'] } },
      select: { id: true, project_name: true, address: true, status: true, customer: { select: { full_name: true } } },
      orderBy: [{ updated_at: 'desc' }],
      take: 300,
    }),
  ])

  const materialsRaw = Array.from(onSite.values())
  const tracking = await loadSiteTrackingMap(db, materialsRaw.map((m) => String(m.catalog_item_id || '')))
  const materials = materialsRaw
    .map((m) => ({
      ...m,
      site_tracking: m.catalog_item_id ? (tracking.get(String(m.catalog_item_id)) || 'track') : 'track',
      on_site_value: Math.round(Math.max(0, m.on_site_qty) * m.avg_unit_price),
    }))
    .sort((a, b) => String(a.material_name || a.material_key).localeCompare(String(b.material_name || b.material_key), 'vi'))

  // Tên dự án đối ứng của các dòng chuyển công trình
  const transferIds = ledger.filter((r) => r.source_type === 'site_transfer' && r.source_id).map((r) => String(r.source_id))
  const counterpart = transferIds.length
    ? await db.projectMaterialLedger.findMany({
      where: { source_type: 'site_transfer', source_id: { in: transferIds }, project_id: { not: projectId } },
      select: { source_id: true, project: { select: { id: true, project_name: true, customer: { select: { full_name: true } } } } },
    })
    : []
  const counterpartBySource = new Map(counterpart.map((c: any) => [String(c.source_id), { id: c.project?.id, name: projectName(c.project) }]))

  const totals = materials.reduce((s, m) => {
    s.in_value += m.in_value
    s.out_value += m.out_value
    s.consume_value += m.consume_value
    if (m.site_tracking === 'track' && m.on_site_qty > 1e-9) {
      s.on_site_value += m.on_site_value
      s.on_site_items += 1
    }
    return s
  }, { in_value: 0, out_value: 0, consume_value: 0, on_site_value: 0, on_site_items: 0 })

  return NextResponse.json({
    data: {
      project: { id: project.id, name: projectName(project), status: project.status },
      materials: materials.map((m) => ({ ...m, last_happened_at: m.last_happened_at ? new Date(m.last_happened_at).toISOString() : null })),
      totals,
      history: ledger.map((r: any) => ({
        id: r.id,
        direction: r.direction,
        source_type: r.source_type,
        source_id: r.source_id,
        material_key: r.material_key,
        material_name: r.material_name,
        item_unit: r.item_unit,
        quantity: Number(r.quantity || 0),
        unit_price: r.unit_price != null ? Number(r.unit_price) : null,
        line_total: r.line_total != null ? Number(r.line_total) : null,
        note: r.note,
        happened_at: r.happened_at,
        created_by_name: r.creator?.full_name || r.creator?.username || null,
        counterpart_project: r.source_type === 'site_transfer' ? counterpartBySource.get(String(r.source_id)) || null : null,
        can_undo: SITE_ACTION_SOURCE_TYPES.includes(String(r.source_type)),
      })),
      warehouses,
      projects: otherProjects.map((p) => ({ id: p.id, name: projectName(p), address: p.address, status: p.status })),
    },
  })
}
