// Thẻ kho: lịch sử nhập / xuất / tồn của một vật tư trong một kho (chỉ phiếu đã ghi sổ).
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'

const TYPE_LABEL: Record<string, string> = {
  in: 'Nhập kho',
  out: 'Xuất kho',
  adjust: 'Điều chỉnh',
  transfer_in: 'Nhập chuyển kho',
  transfer_out: 'Xuất chuyển kho',
}

function signedQty(txnType: string, qty: number) {
  if (txnType === 'in' || txnType === 'transfer_in') return Math.abs(qty)
  if (txnType === 'out' || txnType === 'transfer_out') return -Math.abs(qty)
  return qty // điều chỉnh: số lượng đã mang dấu
}

function parseDate(value: string | null, endOfDay = false) {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return null
  if (endOfDay) d.setHours(23, 59, 59, 999)
  return d
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error

  const stock = await db.warehouseStock.findUnique({
    where: { id: params.id },
    include: { warehouse: { select: { id: true, warehouse_code: true, warehouse_name: true } } },
  })
  if (!stock) return NextResponse.json({ error: 'Không tìm thấy dòng tồn kho' }, { status: 404 })

  const sp = new URL(req.url).searchParams
  const from = parseDate(sp.get('from'))
  const to = parseDate(sp.get('to'), true)

  const lines = await db.inventoryTransactionItem.findMany({
    where: {
      material_key: stock.material_key,
      txn: { warehouse_id: stock.warehouse_id, status: 'posted', ...(to ? { txn_date: { lte: to } } : {}) },
    },
    select: {
      id: true,
      quantity: true,
      unit_price: true,
      note: true,
      txn: {
        select: {
          id: true, txn_code: true, txn_type: true, txn_date: true, note: true, reference_type: true, issue_purpose: true,
          supplier: { select: { supplier_name: true } },
        },
      },
    },
    orderBy: [{ txn: { txn_date: 'asc' } }, { created_at: 'asc' }],
  })

  let balance = 0
  let opening = 0
  let totalIn = 0
  let totalOut = 0
  const rows: any[] = []
  for (const line of lines) {
    const t = line.txn
    const delta = signedQty(String(t.txn_type), Number(line.quantity || 0))
    balance += delta
    if (from && t.txn_date < from) {
      opening = balance
      continue
    }
    if (delta >= 0) totalIn += delta
    else totalOut += -delta
    rows.push({
      id: line.id,
      txn_id: t.id,
      txn_code: t.txn_code,
      txn_type: t.txn_type,
      txn_type_label: TYPE_LABEL[String(t.txn_type)] || t.txn_type,
      txn_date: t.txn_date,
      in_qty: delta > 0 ? delta : 0,
      out_qty: delta < 0 ? -delta : 0,
      balance,
      unit_price: line.unit_price != null ? Number(line.unit_price) : null,
      partner: t.supplier?.supplier_name || null,
      note: line.note || t.note || null,
    })
  }

  return NextResponse.json({
    data: {
      stock: {
        id: stock.id,
        material_key: stock.material_key,
        material_name: stock.material_name,
        item_unit: stock.item_unit,
        on_hand_qty: Number(stock.on_hand_qty || 0),
        avg_unit_cost: stock.avg_unit_cost != null ? Number(stock.avg_unit_cost) : 0,
        stock_value: stock.stock_value != null ? Number(stock.stock_value) : 0,
        warehouse: stock.warehouse,
      },
      opening_qty: from ? opening : 0,
      total_in: totalIn,
      total_out: totalOut,
      closing_qty: balance,
      // tồn theo sổ khác tồn hiện tại → có phiếu cũ trước khi có thẻ kho / sửa tay
      mismatch: !to && Math.abs(balance - Number(stock.on_hand_qty || 0)) > 0.0001,
      rows: rows.reverse(), // mới nhất lên đầu
    },
  })
}
