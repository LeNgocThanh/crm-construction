// Sửa mức tồn tối thiểu / tối đa của một dòng tồn kho.
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'

function parseLevel(value: unknown): number | null | undefined {
  if (value === undefined) return undefined
  if (value === null || String(value).trim() === '') return null
  const n = Number(String(value).replace(/\s/g, '').replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) return NaN
  return n
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(PERMISSIONS.inventoryWrite)
  if (auth.error) return auth.error

  const body = await req.json().catch(() => ({}))
  const minQty = parseLevel(body?.min_qty)
  const maxQty = parseLevel(body?.max_qty)
  if (Number.isNaN(minQty) || Number.isNaN(maxQty)) {
    return NextResponse.json({ error: 'Mức tồn phải là số không âm' }, { status: 400 })
  }

  const current = await db.warehouseStock.findUnique({ where: { id: params.id }, select: { min_qty: true, max_qty: true } })
  if (!current) return NextResponse.json({ error: 'Không tìm thấy dòng tồn kho' }, { status: 404 })

  const nextMin = minQty === undefined ? current.min_qty : minQty
  const nextMax = maxQty === undefined ? current.max_qty : maxQty
  if (nextMin != null && nextMax != null && nextMax > 0 && nextMin > nextMax) {
    return NextResponse.json({ error: 'Mức tối thiểu không được lớn hơn mức tối đa' }, { status: 400 })
  }

  const row = await db.warehouseStock.update({
    where: { id: params.id },
    data: {
      ...(minQty !== undefined ? { min_qty: minQty } : {}),
      ...(maxQty !== undefined ? { max_qty: maxQty } : {}),
    },
    select: { id: true, min_qty: true, max_qty: true },
  })
  return NextResponse.json({ data: row })
}
