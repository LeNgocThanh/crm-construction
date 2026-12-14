// Danh sách dự án gọn cho ô chọn "xuất cho công trình" (không tính số liệu tài chính như /api/projects).
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'

export async function GET() {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error

  const rows = await db.constructionProject.findMany({
    select: {
      id: true,
      project_name: true,
      address: true,
      status: true,
      customer: { select: { full_name: true } },
    },
    orderBy: [{ updated_at: 'desc' }],
    take: 500,
  })
  return NextResponse.json({
    data: rows.map((p) => ({
      id: p.id,
      project_name: p.project_name || (p.customer?.full_name ? `Nhà ${p.customer.full_name}` : 'Dự án chưa đặt tên'),
      address: p.address || null,
      status: p.status || null,
      customer_name: p.customer?.full_name || null,
    })),
  })
}
