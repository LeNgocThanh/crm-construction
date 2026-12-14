import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireProjectAccess } from '@/lib/access-control'
import { buildInvestorReport } from '@/lib/projects/investor-report'

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireProjectAccess('read', params.id)
  if (auth.error) return auth.error
  if (!auth.ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const report = await buildInvestorReport(params.id)
  if (!report) return NextResponse.json({ error: 'Không tìm thấy dự án' }, { status: 404 })

  const share = await db.constructionProject.findUnique({
    where: { id: params.id },
    select: { investor_share_token: true, investor_share_expires_at: true },
  })
  return NextResponse.json({
    data: report,
    share: share?.investor_share_token
      ? {
          token: share.investor_share_token,
          path: `/share/investor/${share.investor_share_token}`,
          expires_at: share.investor_share_expires_at ? share.investor_share_expires_at.toISOString() : null,
          expired: !!share.investor_share_expires_at && share.investor_share_expires_at.getTime() < Date.now(),
        }
      : null,
  })
}
