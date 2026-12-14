// Hoàn tác một thao tác tại công trình (ghi đã dùng, báo hư hỏng/mất, chuyển công trình).
// Phiếu kho (xuất cho công trình, trả về kho) không hoàn tác ở đây: dùng phiếu điều chỉnh bên kho.
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { SITE_ACTION_SOURCE_TYPES, computeProjectOnSite } from '@/lib/projects/material-ledger'

class UndoError extends Error {}

export async function DELETE(_: NextRequest, { params }: { params: { id: string; rowId: string } }) {
  const auth = await requirePermission(PERMISSIONS.projectsWrite)
  if (auth.error) return auth.error

  const row = await db.projectMaterialLedger.findUnique({ where: { id: String(params.rowId || '') } })
  if (!row || row.project_id !== params.id) return NextResponse.json({ error: 'Không tìm thấy dòng sổ vật tư' }, { status: 404 })
  if (!SITE_ACTION_SOURCE_TYPES.includes(String(row.source_type)) || !row.source_id) {
    return NextResponse.json({ error: 'Dòng này sinh từ phiếu kho / mua hàng, không hoàn tác ở đây' }, { status: 400 })
  }

  try {
    const removed = await db.$transaction(async (tx) => {
      // Cả nhóm cùng thao tác (cùng source_id) bị hoàn tác một lần để hai đầu chuyển công trình luôn khớp
      const group = await tx.projectMaterialLedger.findMany({ where: { source_type: row.source_type, source_id: row.source_id } })
      if (row.source_type === 'site_transfer') {
        // Công trình nhận phải còn đủ vật tư thì mới rút lại được
        const inRows = group.filter((g) => g.direction === 'in')
        const byProject = new Map<string, typeof inRows>()
        for (const r of inRows) byProject.set(r.project_id, [...(byProject.get(r.project_id) || []), r])
        for (const [pid, rows] of Array.from(byProject.entries())) {
          const onSite = await computeProjectOnSite(tx, pid)
          for (const r of rows) {
            const avail = onSite.get(r.material_key)?.on_site_qty ?? 0
            if (avail + 1e-6 < Number(r.quantity || 0)) {
              throw new UndoError(`Công trình nhận đã dùng/chuyển tiếp ${r.material_name || r.material_key}, không hoàn tác được`)
            }
          }
        }
      }
      await tx.projectMaterialLedger.deleteMany({ where: { id: { in: group.map((g) => g.id) } } })
      return group.length
    })
    return NextResponse.json({ data: { removed } })
  } catch (err: any) {
    if (err instanceof UndoError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }
}
