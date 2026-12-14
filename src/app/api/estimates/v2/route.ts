import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { db } from '@/lib/db'

/**
 * Danh sach du toan V2 da luu (estimation_quotes, khong gom ban ghi engine v1 cu co recipe_id).
 * Query: page, limit, q (ten/sdt khach), status (draft | approved_as_correct), customer_id, from, to (yyyy-mm-dd)
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const sp = req.nextUrl.searchParams
  const page = Math.max(1, Math.trunc(Number(sp.get('page')) || 1))
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(sp.get('limit')) || 20)))
  const q = String(sp.get('q') || '').trim()
  const status = String(sp.get('status') || '').trim()
  const customerId = String(sp.get('customer_id') || '').trim()
  const from = String(sp.get('from') || '').trim()
  const to = String(sp.get('to') || '').trim()

  const and: any[] = [{ recipe_id: null }]
  if (status) and.push({ status })
  if (customerId) and.push({ customer_id: customerId })
  if (q) {
    and.push({
      customer: {
        OR: [
          { full_name: { contains: q, mode: 'insensitive' } },
          { phone_number: { contains: q } },
        ],
      },
    })
  }
  const createdAt: Record<string, Date> = {}
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) createdAt.gte = new Date(`${from}T00:00:00`)
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) createdAt.lte = new Date(`${to}T23:59:59.999`)
  if (Object.keys(createdAt).length) and.push({ created_at: createdAt })
  const where = { AND: and }

  const prismaAny = db as any
  const [total, rows] = await Promise.all([
    prismaAny.estimationQuote.count({ where }),
    prismaAny.estimationQuote.findMany({
      where,
      orderBy: { created_at: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        customer_id: true,
        region_code: true,
        quote_date: true,
        floor_area_total: true,
        floors: true,
        tum_count: true,
        finish_level: true,
        total_cost: true,
        pricing_mode: true,
        status: true,
        input_snapshot: true,
        result_snapshot: true,
        created_by: true,
        created_at: true,
        customer: { select: { id: true, full_name: true, phone_number: true } },
        _count: { select: { items: true } },
      },
    }),
  ])

  const creatorIds = Array.from(new Set(rows.map((r: any) => r.created_by).filter(Boolean))) as string[]
  const creators = creatorIds.length
    ? await db.user.findMany({ where: { id: { in: creatorIds } }, select: { id: true, full_name: true, username: true } })
    : []
  const creatorName = new Map(creators.map((u) => [u.id, u.full_name || u.username]))

  const data = rows.map((r: any) => {
    const input = (r.input_snapshot || {}) as Record<string, any>
    const result = (r.result_snapshot || {}) as Record<string, any>
    const extra = (input.extra_facts_json || {}) as Record<string, any>
    const area = Number(r.floor_area_total || 0)
    const totalCost = Number(r.total_cost || 0)
    return {
      id: r.id,
      created_at: r.created_at,
      quote_date: r.quote_date,
      customer: r.customer ? { id: r.customer.id, name: r.customer.full_name || r.customer.phone_number || '(không tên)', phone: r.customer.phone_number } : null,
      source: extra.assembly_id ? 'assembly' : 'form',
      assembly_id: extra.assembly_id ? String(extra.assembly_id) : null,
      assembly_name: extra.assembly_name ? String(extra.assembly_name) : null,
      house_type: input.house_type || null,
      style: input.style || null,
      finish_level: r.finish_level,
      region_code: r.region_code,
      floor_area_total: area || null,
      floors: r.floors,
      tum_count: r.tum_count,
      total_cost: totalCost,
      cost_per_m2: area > 0 ? Math.round(totalCost / area) : null,
      item_count: r._count?.items || 0,
      pricing_mode: r.pricing_mode,
      status: r.status,
      template_state: result?.template_profile?.template_state || input.template_state || null,
      created_by_name: r.created_by ? creatorName.get(r.created_by) || null : null,
    }
  })

  return NextResponse.json({
    data,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  })
}
