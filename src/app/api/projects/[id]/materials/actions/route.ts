// Thao tác với vật tư đang ở công trình: trả về kho, chuyển công trình khác, ghi đã dùng, báo hư hỏng/mất.
import { randomUUID } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission, hasPermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { computeProjectOnSite } from '@/lib/projects/material-ledger'
import { postInventoryTransactionTx } from '@/lib/inventory/engine'
import { createProjectTimelineEvent } from '@/lib/project-timeline'

type Action = 'return' | 'move' | 'use' | 'loss'
const ACTIONS: Action[] = ['return', 'move', 'use', 'loss']
const ACTION_LABEL: Record<Action, string> = {
  return: 'Trả vật tư về kho',
  move: 'Chuyển vật tư sang công trình khác',
  use: 'Ghi vật tư đã dùng',
  loss: 'Báo vật tư hư hỏng / mất',
}

class ActionError extends Error {}

function toNum(v: any) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function projectName(p: any) {
  return p?.project_name || (p?.customer?.full_name ? `Nhà ${p.customer.full_name}` : 'Dự án chưa đặt tên')
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.projectsWrite)
  if (auth.error) return auth.error
  const ctx = auth.ctx!

  const projectId = String(params.id || '').trim()
  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '') as Action
  if (!ACTIONS.includes(action)) return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 })
  if (action === 'return' && !hasPermission(ctx, PERMISSIONS.inventoryManage)) {
    return NextResponse.json({ error: 'Cần quyền quản lý kho để nhập trả vật tư về kho' }, { status: 403 })
  }

  const note = body?.note ? String(body.note).trim() : ''
  if (action === 'loss' && !note) return NextResponse.json({ error: 'Ghi rõ lý do hư hỏng / mất' }, { status: 400 })
  const happenedAt = body?.happened_at ? new Date(body.happened_at) : new Date()
  if (Number.isNaN(happenedAt.getTime())) return NextResponse.json({ error: 'Ngày không hợp lệ' }, { status: 400 })

  const merged = new Map<string, number>()
  for (const raw of Array.isArray(body?.items) ? body.items : []) {
    const key = String(raw?.material_key || '').trim()
    const qty = toNum(raw?.quantity)
    if (!key || qty <= 0) return NextResponse.json({ error: 'Dòng vật tư không hợp lệ (thiếu vật tư hoặc số lượng)' }, { status: 400 })
    merged.set(key, (merged.get(key) || 0) + qty)
  }
  if (!merged.size) return NextResponse.json({ error: 'Chọn ít nhất 1 vật tư' }, { status: 400 })

  const project = await db.constructionProject.findUnique({
    where: { id: projectId },
    select: { id: true, project_name: true, customer_id: true, customer: { select: { full_name: true } } },
  })
  if (!project) return NextResponse.json({ error: 'Không tìm thấy dự án' }, { status: 404 })

  let warehouse: { id: string; warehouse_name: string } | null = null
  let target: any = null
  if (action === 'return') {
    const wid = String(body?.warehouse_id || '').trim()
    if (!wid) return NextResponse.json({ error: 'Chọn kho nhận vật tư trả về' }, { status: 400 })
    warehouse = await db.warehouse.findUnique({ where: { id: wid }, select: { id: true, warehouse_name: true } })
    if (!warehouse) return NextResponse.json({ error: 'Kho không tồn tại' }, { status: 400 })
  }
  if (action === 'move') {
    const tid = String(body?.target_project_id || '').trim()
    if (!tid) return NextResponse.json({ error: 'Chọn công trình nhận' }, { status: 400 })
    if (tid === projectId) return NextResponse.json({ error: 'Công trình nhận phải khác công trình hiện tại' }, { status: 400 })
    target = await db.constructionProject.findUnique({
      where: { id: tid },
      select: { id: true, project_name: true, customer_id: true, customer: { select: { full_name: true } } },
    })
    if (!target) return NextResponse.json({ error: 'Công trình nhận không tồn tại' }, { status: 400 })
  }

  try {
    const result = await db.$transaction(async (tx) => {
      const onSite = await computeProjectOnSite(tx, projectId)
      const lines = Array.from(merged.entries()).map(([key, qty]) => {
        const m = onSite.get(key)
        const avail = m ? m.on_site_qty : 0
        if (!m || qty > avail + 1e-6) {
          throw new ActionError(`Không đủ vật tư tại công trình: ${m?.material_name || key} (còn ${Math.max(0, avail)}, cần ${qty})`)
        }
        const unitPrice = m.avg_unit_price
        return { m, qty, unitPrice, lineTotal: Math.round(qty * unitPrice) }
      })

      if (action === 'return') {
        const txn = await tx.inventoryTransaction.create({
          data: {
            txn_code: `TV-${stamp()}`,
            warehouse_id: warehouse!.id,
            txn_type: 'in',
            txn_date: happenedAt,
            reference_type: 'project_return',
            reference_id: projectId,
            project_id: projectId,
            status: 'draft',
            note: [`Trả về từ công trình ${projectName(project)}`, note].filter(Boolean).join(' · '),
            created_by: ctx.userId,
          },
        })
        for (const { m, qty, unitPrice } of lines) {
          // Thiếu giá tại công trình thì lấy giá vốn hiện tại của kho nhận để không kéo giá bình quân về 0
          let price = unitPrice
          if (price <= 0) {
            const st = await tx.warehouseStock.findUnique({
              where: { warehouse_id_material_key: { warehouse_id: warehouse!.id, material_key: m.material_key } },
              select: { avg_unit_cost: true },
            })
            price = Number(st?.avg_unit_cost || 0)
          }
          await tx.inventoryTransactionItem.create({
            data: {
              txn_id: txn.id,
              catalog_item_id: m.catalog_item_id,
              material_key: m.material_key,
              material_name: m.material_name,
              item_unit: m.item_unit,
              quantity: qty,
              unit_price: BigInt(Math.round(price)),
              line_total: BigInt(Math.round(qty * price)),
            },
          })
        }
        // Ghi sổ ngay: kho tăng tồn, sổ công trình ghi 'out'
        const posted = await postInventoryTransactionTx(tx, { txnId: txn.id, actorUserId: ctx.userId, actorUsername: ctx.username })
        return { txn_id: posted.id, txn_code: posted.txn_code }
      }

      const sourceId = randomUUID()
      const sourceType = action === 'move' ? 'site_transfer' : action === 'use' ? 'site_use' : 'site_loss'
      const prefix = action === 'move'
        ? `Chuyển sang ${projectName(target)}`
        : action === 'use' ? 'Đã dùng' : 'Hư hỏng / mất'
      for (const { m, qty, unitPrice, lineTotal } of lines) {
        const base = {
          source_type: sourceType,
          source_id: sourceId,
          catalog_item_id: m.catalog_item_id,
          material_key: m.material_key,
          material_name: m.material_name,
          item_unit: m.item_unit,
          quantity: qty,
          unit_price: unitPrice > 0 ? BigInt(unitPrice) : null,
          line_total: lineTotal > 0 ? BigInt(lineTotal) : null,
          happened_at: happenedAt,
          created_by: ctx.userId,
        }
        await tx.projectMaterialLedger.create({
          data: {
            ...base,
            project_id: projectId,
            direction: action === 'move' ? 'out' : 'consume',
            note: [prefix, note].filter(Boolean).join(': '),
          },
        })
        if (action === 'move') {
          await tx.projectMaterialLedger.create({
            data: {
              ...base,
              project_id: target.id,
              direction: 'in',
              note: [`Nhận từ ${projectName(project)}`, note].filter(Boolean).join(': '),
            },
          })
        }
      }
      return { source_id: sourceId }
    }, { timeout: 60000, maxWait: 10000 })

    const summary = Array.from(merged.entries()).length
    const desc = [
      `${summary} vật tư`,
      warehouse ? `về kho ${warehouse.warehouse_name}` : null,
      target ? `sang ${projectName(target)}` : null,
      note || null,
    ].filter(Boolean).join(' · ')
    await createProjectTimelineEvent({
      project_id: projectId,
      customer_id: project.customer_id,
      event_key: `material_${action}`,
      title: ACTION_LABEL[action],
      description: desc,
      source_ref_type: action === 'return' ? 'inventory_txn' : 'material_ledger',
      source_ref_id: (result as any).txn_id || (result as any).source_id,
      actor_user_id: ctx.userId,
      happened_at: happenedAt,
    }).catch(() => null)
    if (target) {
      await createProjectTimelineEvent({
        project_id: target.id,
        customer_id: target.customer_id,
        event_key: 'material_move_in',
        title: 'Nhận vật tư từ công trình khác',
        description: `${summary} vật tư từ ${projectName(project)}${note ? ` · ${note}` : ''}`,
        source_ref_type: 'material_ledger',
        source_ref_id: (result as any).source_id,
        actor_user_id: ctx.userId,
        happened_at: happenedAt,
      }).catch(() => null)
    }

    return NextResponse.json({ data: result }, { status: 201 })
  } catch (err: any) {
    const msg = String(err?.message || '')
    if (err instanceof ActionError || msg.startsWith('Không đủ tồn kho')) return NextResponse.json({ error: msg }, { status: 400 })
    if (err?.code === 'P2002') return NextResponse.json({ error: 'Trùng mã phiếu, thử lại sau vài giây' }, { status: 409 })
    throw err
  }
}
