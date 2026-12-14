import { randomBytes } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireProjectAccess } from '@/lib/access-control'
import { createProjectTimelineEvent } from '@/lib/project-timeline'

const ALLOWED_DAYS = [7, 30, 90, 0] // 0 = không hết hạn

/** Tạo (hoặc tạo lại) link chia sẻ báo cáo chủ đầu tư. Link cũ mất hiệu lực ngay. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireProjectAccess('write', params.id)
  if (auth.error) return auth.error
  if (!auth.ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const days = Number(body?.days ?? 30)
  if (!ALLOWED_DAYS.includes(days)) return NextResponse.json({ error: 'Thời hạn không hợp lệ' }, { status: 400 })

  const project = await db.constructionProject.findUnique({ where: { id: params.id }, select: { id: true, customer_id: true } })
  if (!project) return NextResponse.json({ error: 'Không tìm thấy dự án' }, { status: 404 })

  const token = randomBytes(24).toString('base64url')
  const expiresAt = days > 0 ? new Date(Date.now() + days * 86400000) : null
  await db.constructionProject.update({
    where: { id: params.id },
    data: { investor_share_token: token, investor_share_expires_at: expiresAt },
  })
  await createProjectTimelineEvent({
    project_id: project.id,
    customer_id: project.customer_id,
    event_key: 'investor_share_created',
    title: 'Tạo link chia sẻ báo cáo chủ đầu tư',
    description: days > 0 ? `Hiệu lực ${days} ngày` : 'Không hết hạn',
    source_ref_type: 'project',
    source_ref_id: project.id,
    actor_user_id: auth.ctx.userId,
  }).catch(() => null)

  return NextResponse.json({
    data: {
      token,
      path: `/share/investor/${token}`,
      expires_at: expiresAt ? expiresAt.toISOString() : null,
      expired: false,
    },
  })
}

/** Thu hồi link chia sẻ. */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireProjectAccess('write', params.id)
  if (auth.error) return auth.error
  if (!auth.ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const project = await db.constructionProject.findUnique({ where: { id: params.id }, select: { id: true, customer_id: true } })
  if (!project) return NextResponse.json({ error: 'Không tìm thấy dự án' }, { status: 404 })

  await db.constructionProject.update({
    where: { id: params.id },
    data: { investor_share_token: null, investor_share_expires_at: null },
  })
  await createProjectTimelineEvent({
    project_id: project.id,
    customer_id: project.customer_id,
    event_key: 'investor_share_revoked',
    title: 'Thu hồi link chia sẻ báo cáo chủ đầu tư',
    source_ref_type: 'project',
    source_ref_id: project.id,
    actor_user_id: auth.ctx.userId,
  }).catch(() => null)
  return NextResponse.json({ data: null })
}
