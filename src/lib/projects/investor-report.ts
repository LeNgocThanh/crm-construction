// Dữ liệu báo cáo gửi chủ đầu tư.
// Chỉ gồm thông tin CĐT được phép xem: tiến độ, mốc, lịch thanh toán, nhật ký đánh dấu "CĐT xem được",
// tài liệu phạm vi "Gửi chủ đầu tư". Không có chi phí nội bộ, dòng tiền, nhân công.
import { db } from '@/lib/db'

export type InvestorReportMilestone = {
  id: string
  name: string
  due_date: string | null
  completed_at: string | null
  status_key: string
  status_name: string
}

export type InvestorReportPayment = {
  id: string
  name: string
  due_date: string | null
  amount: number | null
  paid: number
  status: string
}

export type InvestorReportDiary = {
  id: string
  entry_date: string
  title: string
  summary: string | null
  progress_percent_total: number | null
  next_plan: string | null
  weather: string | null
  media: { url: string; type: string; caption: string | null }[]
}

export type InvestorReportDocument = {
  id: string
  title: string
  file_url: string
  document_type: string
  uploaded_at: string
}

export type InvestorReportData = {
  generated_at: string
  project: {
    id: string
    project_name: string | null
    address: string | null
    house_type: string | null
    floors: number | null
    floor_area: number | null
    status: string
    status_name: string | null
    status_color: string | null
    stage: string | null
    start_date: string | null
    expected_end_date: string | null
    actual_end_date: string | null
    contract_value: number | null
    progress_planned_percent: number | null
    progress_actual_percent: number | null
    delay_days: number | null
  }
  customer: { full_name: string | null } | null
  milestones: InvestorReportMilestone[]
  payments: {
    plans: InvestorReportPayment[]
    total_planned: number
    total_paid: number
    outstanding: number
  }
  diary: InvestorReportDiary[]
  documents: InvestorReportDocument[]
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)
const num = (v: unknown) => (v == null ? null : Number(v))

export async function buildInvestorReport(projectId: string, opts: { diaryLimit?: number } = {}): Promise<InvestorReportData | null> {
  const project = await db.constructionProject.findUnique({
    where: { id: projectId },
    include: { customer: { select: { full_name: true } } },
  })
  if (!project) return null

  const [statusMeta, milestones, plans, payments, diary, documents] = await Promise.all([
    (db as any).projectStatus.findUnique({ where: { status_key: project.status } }).catch(() => null),
    db.projectMilestone.findMany({
      where: { project_id: projectId, is_active: true },
      include: { status_ref: { select: { status_name: true } } },
      orderBy: [{ sort_order: 'asc' }, { due_date: 'asc' }],
    }),
    db.projectPaymentPlan.findMany({
      where: { project_id: projectId, is_active: true, status: { not: 'cancelled' } },
      orderBy: [{ sort_order: 'asc' }, { due_date: 'asc' }],
    }),
    db.projectPayment.findMany({
      where: { project_id: projectId },
      select: { payment_plan_id: true, amount: true },
    }),
    db.projectDiaryEntry.findMany({
      where: { project_id: projectId, is_investor_visible: true },
      orderBy: [{ entry_date: 'desc' }, { created_at: 'desc' }],
      take: opts.diaryLimit ?? 10,
      include: { media: { orderBy: { sort_order: 'asc' }, take: 8 } },
    }),
    db.projectDocument.findMany({
      where: { project_id: projectId, is_active: true, document_scope: 'investor_visible' },
      orderBy: { uploaded_at: 'desc' },
    }),
  ])

  const paidByPlan = new Map<string, number>()
  let totalPaid = 0
  for (const p of payments) {
    const amt = Number(p.amount || 0)
    totalPaid += amt
    if (p.payment_plan_id) paidByPlan.set(p.payment_plan_id, (paidByPlan.get(p.payment_plan_id) || 0) + amt)
  }
  const planRows: InvestorReportPayment[] = plans.map((pl) => ({
    id: pl.id,
    name: pl.milestone_name,
    due_date: iso(pl.due_date),
    amount: num(pl.amount),
    paid: paidByPlan.get(pl.id) || 0,
    status: pl.status,
  }))
  const totalPlanned = planRows.reduce((s, r) => s + Number(r.amount || 0), 0)

  return {
    generated_at: new Date().toISOString(),
    project: {
      id: project.id,
      project_name: project.project_name,
      address: project.address,
      house_type: project.house_type,
      floors: project.floors,
      floor_area: project.floor_area,
      status: project.status,
      status_name: statusMeta?.status_name || null,
      status_color: statusMeta?.color_hex || null,
      stage: project.stage,
      start_date: iso(project.start_date),
      expected_end_date: iso(project.expected_end_date),
      actual_end_date: iso(project.actual_end_date),
      contract_value: num(project.contract_value),
      progress_planned_percent: project.progress_planned_percent,
      progress_actual_percent: project.progress_actual_percent,
      delay_days: project.delay_days,
    },
    customer: project.customer ? { full_name: project.customer.full_name } : null,
    milestones: milestones.map((m) => ({
      id: m.id,
      name: m.milestone_name,
      due_date: iso(m.due_date),
      completed_at: iso(m.completed_at),
      status_key: m.status_key,
      status_name: m.status_ref?.status_name || m.status_key,
    })),
    payments: {
      plans: planRows,
      total_planned: totalPlanned,
      total_paid: totalPaid,
      outstanding: Math.max(0, totalPlanned - totalPaid),
    },
    diary: diary.map((e) => ({
      id: e.id,
      entry_date: e.entry_date.toISOString(),
      title: e.title,
      summary: e.summary,
      progress_percent_total: e.progress_percent_total,
      next_plan: e.next_plan,
      weather: e.weather,
      media: e.media
        .filter((m) => !!m.file_url)
        .map((m) => ({ url: m.file_url, type: String(m.file_type || 'image'), caption: m.caption })),
    })),
    documents: documents.map((d) => ({
      id: d.id,
      title: d.title,
      file_url: d.file_url,
      document_type: d.document_type,
      uploaded_at: d.uploaded_at.toISOString(),
    })),
  }
}

/** Tìm dự án theo mã chia sẻ còn hiệu lực. */
export async function findProjectIdByShareToken(token: string): Promise<string | null> {
  const t = String(token || '').trim()
  if (!t || t.length < 20) return null
  const row = await db.constructionProject.findUnique({
    where: { investor_share_token: t },
    select: { id: true, investor_share_expires_at: true },
  })
  if (!row) return null
  if (row.investor_share_expires_at && row.investor_share_expires_at.getTime() < Date.now()) return null
  return row.id
}
