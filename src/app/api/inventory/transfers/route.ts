import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { postInventoryTransactionTx } from '@/lib/inventory/engine'

function toNum(v: any) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/**
 * Chuyển kho một phiếu: tạo cặp phiếu xuất chuyển (kho đi) + nhập chuyển (kho đến),
 * ghi sổ ngay cả hai, giá nhập bên kho đến = giá vốn bình quân bên kho đi.
 */
export async function POST(req: NextRequest) {
  const access = await requirePermission(PERMISSIONS.inventoryManage)
  if (access.error) return access.error
  const ctx = access.ctx!

  const body = await req.json().catch(() => ({}))
  const fromId = String(body?.from_warehouse_id || '').trim()
  const toId = String(body?.to_warehouse_id || '').trim()
  if (!fromId || !toId) return NextResponse.json({ error: 'Chọn kho đi và kho đến' }, { status: 400 })
  if (fromId === toId) return NextResponse.json({ error: 'Kho đi và kho đến phải khác nhau' }, { status: 400 })

  const rawItems = Array.isArray(body?.items) ? body.items : []
  const merged = new Map<string, any>()
  for (const raw of rawItems) {
    const key = String(raw?.material_key || '').trim()
    const qty = toNum(raw?.quantity)
    if (!key || qty <= 0) return NextResponse.json({ error: 'Dòng vật tư không hợp lệ (thiếu vật tư hoặc số lượng)' }, { status: 400 })
    const curr = merged.get(key)
    if (curr) curr.quantity += qty
    else merged.set(key, { ...raw, material_key: key, quantity: qty })
  }
  const items = Array.from(merged.values())
  if (!items.length) return NextResponse.json({ error: 'Phiếu chuyển kho cần ít nhất 1 dòng vật tư' }, { status: 400 })

  const warehouses = await db.warehouse.findMany({ where: { id: { in: [fromId, toId] } }, select: { id: true, warehouse_name: true } as any })
  const nameOf = (id: string) => String((warehouses as any[]).find((w) => w.id === id)?.warehouse_name || '')
  if (warehouses.length !== 2) return NextResponse.json({ error: 'Kho không tồn tại' }, { status: 400 })

  const txnDate = body?.txn_date ? new Date(body.txn_date) : new Date()
  if (Number.isNaN(txnDate.getTime())) return NextResponse.json({ error: 'Ngày chuyển không hợp lệ' }, { status: 400 })
  const baseCode = String(body?.txn_code || '').trim() || `CK-${stamp()}`
  const userNote = body?.note ? String(body.note).trim() : ''

  try {
    const result = await db.$transaction(async (tx) => {
      const common = {
        txn_date: txnDate,
        reference_type: 'transfer',
        status: 'draft',
        created_by: ctx.userId,
      }
      const outTxn = await tx.inventoryTransaction.create({
        data: {
          ...common,
          txn_code: `${baseCode}-X`,
          warehouse_id: fromId,
          txn_type: 'transfer_out',
          note: [`Chuyển đến ${nameOf(toId)}`, userNote].filter(Boolean).join(' · '),
        },
      })
      const inTxn = await tx.inventoryTransaction.create({
        data: {
          ...common,
          txn_code: `${baseCode}-N`,
          warehouse_id: toId,
          txn_type: 'transfer_in',
          reference_id: outTxn.id,
          note: [`Chuyển từ ${nameOf(fromId)}`, userNote].filter(Boolean).join(' · '),
        },
      })
      await tx.inventoryTransaction.update({ where: { id: outTxn.id }, data: { reference_id: inTxn.id } })

      for (const it of items) {
        await tx.inventoryTransactionItem.create({
          data: {
            txn_id: outTxn.id,
            catalog_item_id: it.catalog_item_id ? String(it.catalog_item_id) : null,
            material_key: it.material_key,
            material_name: it.material_name ? String(it.material_name) : null,
            item_unit: it.item_unit ? String(it.item_unit) : null,
            quantity: it.quantity,
            note: it.note ? String(it.note) : null,
          },
        })
      }

      // Ghi sổ bên xuất trước: engine kiểm tra đủ tồn và ghi giá vốn vào từng dòng
      const postedOut = await postInventoryTransactionTx(tx, { txnId: outTxn.id, actorUserId: ctx.userId, actorUsername: ctx.username })
      for (const it of postedOut.items) {
        await tx.inventoryTransactionItem.create({
          data: {
            txn_id: inTxn.id,
            catalog_item_id: it.catalog_item_id,
            material_key: it.material_key,
            material_name: it.material_name,
            item_unit: it.item_unit,
            quantity: it.quantity,
            unit_price: it.unit_price ?? BigInt(0),
            line_total: it.line_total ?? BigInt(0),
            note: it.note,
          },
        })
      }
      const postedIn = await postInventoryTransactionTx(tx, { txnId: inTxn.id, actorUserId: ctx.userId, actorUsername: ctx.username })
      return { out: postedOut, in: postedIn }
    }, { timeout: 60000, maxWait: 10000 })

    const total = result.out.items.reduce((s, it) => s + Number(it.line_total || 0), 0)
    return NextResponse.json({
      data: {
        out_txn_id: result.out.id,
        out_txn_code: result.out.txn_code,
        in_txn_id: result.in.id,
        in_txn_code: result.in.txn_code,
        item_count: result.out.items.length,
        total_value: total,
      },
    }, { status: 201 })
  } catch (err: any) {
    if (err?.code === 'P2002') return NextResponse.json({ error: 'Mã phiếu đã tồn tại' }, { status: 409 })
    if (err?.code === 'P2003') return NextResponse.json({ error: 'Vật tư hoặc kho không còn tồn tại' }, { status: 400 })
    const msg = String(err?.message || '')
    if (msg.startsWith('Không đủ tồn kho') || msg.includes('không hợp lệ')) {
      return NextResponse.json({ error: msg }, { status: 400 })
    }
    throw err
  }
}
