'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import {
  PROJECT_DOCUMENT_ACCESS_LEVEL_OPTIONS,
  PROJECT_DOCUMENT_SCOPE_OPTIONS,
  PROJECT_DOCUMENT_TYPE_OPTIONS,
  projectDocumentAccessLevelLabel,
  projectDocumentScopeLabel,
  projectDocumentTypeLabel,
} from '@/lib/projects/document-taxonomy'
import { getUserDisplayName } from '@/lib/user-display'
import { toast } from 'sonner'
import FileUpload from '@/components/common/FileUpload'
import { cldDownloadUrl, formatFileSize, mediaKind } from '@/lib/media-url'
import { useProjectShell } from '@/components/project/ProjectShell'
import {
  RISK_LEVEL_COLOR,
  RISK_LEVEL_LABEL,
  formatDateVi,
  formatMoneyShort,
  houseTypeLabel,
  projectStageLabel,
  riskLevelLabel,
} from '@/lib/project-labels'

function fmtMoney(n: number | null | undefined) {
  if (n == null) return '-'
  return Number(n).toLocaleString('vi-VN') + ' đ'
}
function fmtDate(s?: string | null) {
  if (!s) return '-'
  return new Date(s).toLocaleString('vi-VN')
}
function fmtGapSigned(n: number | null | undefined) {
  const val = Number(n || 0)
  const sign = val >= 0 ? '+' : '-'
  return `${sign}${Math.abs(val).toLocaleString('vi-VN')} đ`
}
function cashStateLabel(gap: number | null | undefined) {
  return Number(gap || 0) >= 0 ? 'Đủ vốn' : 'Thiếu vốn'
}

function milestoneStatusLabel(m: any) {
  return m?.status_ref?.status_name || m?.status_key || '-'
}

function milestoneStatusColor(statusKey?: string | null) {
  switch (String(statusKey || '')) {
    case 'in_progress': return '#f59e0b'
    case 'completed': return 'var(--green)'
    case 'blocked': return 'var(--red)'
    case 'cancelled': return 'var(--text3)'
    default: return '#64748b'
  }
}

function planRoleLabel(value?: string | null) {
  switch (String(value || 'primary')) {
    case 'backup': return 'Dự phòng'
    case 'supplement': return 'Bổ sung'
    default: return 'Chính'
  }
}

function planRoleColor(value?: string | null) {
  switch (String(value || 'primary')) {
    case 'backup': return 'var(--blue)'
    case 'supplement': return '#f97316'
    default: return 'var(--green)'
  }
}

export default function ProjectOverviewPage() {
  const params = useParams<{ id: string }>()
  const id = String(params?.id || '')
  const shell = useProjectShell()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState<any>(null)
  const [timelineRows, setTimelineRows] = useState<any[]>([])
  const [siteIssueSummary, setSiteIssueSummary] = useState({
    open_count: 0,
    overdue_count: 0,
    waiting_verify_count: 0,
  })
  const [timelineMilestoneFilter, setTimelineMilestoneFilter] = useState('')
  const [timelineGroupFilter, setTimelineGroupFilter] = useState('')
  const [docScopeFilter, setDocScopeFilter] = useState('')
  const [docTypeFilter, setDocTypeFilter] = useState('')
  const [docAccessFilter, setDocAccessFilter] = useState('')
  const [savingSnapshot, setSavingSnapshot] = useState(false)
  const [showSnapshotGuide, setShowSnapshotGuide] = useState(false)
  const [snapshotForm, setSnapshotForm] = useState({
    snapshot_type: 'month_end',
    period_key: new Date().toISOString().slice(0, 7),
    milestone_id: '',
    budget_current: '',
    budget_allocated: '',
    cost_committed: '',
    cost_actual: '',
    cash_on_hand: '',
    receivable_planned_30d: '',
    payable_planned_30d: '',
    progress_planned_percent: '',
    progress_actual_percent: '',
    delay_days: '',
    risk_level: '',
    note: '',
  })
  const [editingDocId, setEditingDocId] = useState('')
  const [docForm, setDocForm] = useState({
    title: '',
    file_url: '',
    file_name: '',
    file_record_id: '',
    document_scope: 'internal',
    document_type: 'other',
    access_level: 'team_only',
    note: '',
  })

  async function load() {
    if (!id) return
    setLoading(true)
    setError('')
    const timelineUrl = timelineMilestoneFilter
      ? `/api/projects/${id}/timeline?milestone_id=${encodeURIComponent(timelineMilestoneFilter)}`
      : `/api/projects/${id}/timeline`
    const [viewRes, timelineRes, siteIssuesRes] = await Promise.all([
      fetch(`/api/projects/${id}/investor-view`, { cache: 'no-store' }),
      fetch(timelineUrl, { cache: 'no-store' }),
      fetch(`/api/projects/${id}/site-issues?page=1&pageSize=1`, { cache: 'no-store' }),
    ])
    const [viewJson, timelineJson, siteIssuesJson] = await Promise.all([
      viewRes.json().catch(() => ({})),
      timelineRes.json().catch(() => ({})),
      siteIssuesRes.json().catch(() => ({})),
    ])
    if (!viewRes.ok) {
      setError(String(viewJson?.error || 'Không tải được dữ liệu dự án'))
      setLoading(false)
      return
    }
    setData(viewJson?.data || null)
    setTimelineRows(Array.isArray(timelineJson?.data) ? timelineJson.data : [])
    setSiteIssueSummary({
      open_count: Number(siteIssuesJson?.summary?.open_count || 0),
      overdue_count: Number(siteIssuesJson?.summary?.overdue_count || 0),
      waiting_verify_count: Number(siteIssuesJson?.summary?.waiting_verify_count || 0),
    })
    setLoading(false)
  }

  useEffect(() => {
    load()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, timelineMilestoneFilter])

  const resourcePlans = useMemo(() => (Array.isArray(data?.resources?.plans) ? data.resources.plans : []), [data])
  const resourceItems = useMemo(() => (Array.isArray(data?.resources?.items) ? data.resources.items : []), [data])
  const milestones = useMemo(() => (Array.isArray(data?.milestones) ? data.milestones : []), [data])
  const executionAxis = data?.execution_axis || {}

  if (loading && !data) return <div className="card" style={{ padding: 16 }}>Đang tải dữ liệu...</div>
  if (error) return <div className="card" style={{ padding: 16, color: 'var(--red)' }}>{error}</div>
  if (!data) return <div style={{ padding: 16 }}>Không có dữ liệu</div>

  const ov = data.overview || {}
  const pay = data.payments || {}
  const summary = pay.summary || {}
  const docs = Array.isArray(data.documents) ? data.documents : []
  const cashflowSnapshots = Array.isArray(data?.cashflow?.snapshots) ? data.cashflow.snapshots : []
  const projectAssets = Array.isArray(data?.assets) ? data.assets : []
  const laborFinance = ov?.labor_finance_summary || {}
  const filteredDocs = docs.filter((d: any) => {
    const okScope = !docScopeFilter || String(d?.document_scope || '') === docScopeFilter
    const okType = !docTypeFilter || String(d?.document_type || '') === docTypeFilter
    const okAccess = !docAccessFilter || String(d?.access_level || '') === docAccessFilter
    return okScope && okType && okAccess
  })
  const laborPaymentTimelineRows = timelineRows.filter((ev: any) => String(ev?.event_key || '').startsWith('labor_payment_batch_'))
  const filteredTimelineRows = timelineRows.filter((ev: any) => {
    const eventKey = String(ev?.event_key || '')
    if (!timelineGroupFilter) return true
    if (timelineGroupFilter === 'planning') return eventKey.startsWith('resource_plan_') || eventKey.startsWith('milestone_')
    if (timelineGroupFilter === 'materials') return eventKey.includes('inventory_') || eventKey.includes('direct_purchase') || eventKey === 'active_material_plan_changed'
    if (timelineGroupFilter === 'labor') return eventKey.startsWith('labor_') || eventKey === 'active_labor_plan_changed'
    return true
  })

  function resetDocForm() {
    setEditingDocId('')
    setDocForm({
      title: '',
      file_url: '',
      file_name: '',
      file_record_id: '',
      document_scope: 'internal',
      document_type: 'other',
      access_level: 'team_only',
      note: '',
    })
  }

  async function saveSnapshot() {
    setSavingSnapshot(true)
    const res = await fetch(`/api/projects/${id}/cashflow-snapshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auto_fill_from_payments: true,
        snapshot_type: snapshotForm.snapshot_type,
        period_key: snapshotForm.period_key || null,
        milestone_id: snapshotForm.milestone_id || null,
        budget_current: snapshotForm.budget_current || null,
        budget_allocated: snapshotForm.budget_allocated || null,
        cost_committed: snapshotForm.cost_committed || null,
        cost_actual: snapshotForm.cost_actual || null,
        cash_on_hand: snapshotForm.cash_on_hand || null,
        receivable_planned_30d: snapshotForm.receivable_planned_30d || null,
        payable_planned_30d: snapshotForm.payable_planned_30d || null,
        progress_planned_percent: snapshotForm.progress_planned_percent || null,
        progress_actual_percent: snapshotForm.progress_actual_percent || null,
        delay_days: snapshotForm.delay_days || null,
        risk_level: snapshotForm.risk_level || null,
        note: snapshotForm.note || null,
      }),
    })
    setSavingSnapshot(false)
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(String(j?.error || 'Không lưu được snapshot'))
      return
    }
    setSnapshotForm({
      snapshot_type: 'month_end',
      period_key: new Date().toISOString().slice(0, 7),
      milestone_id: '',
      budget_current: '',
      budget_allocated: '',
      cost_committed: '',
      cost_actual: '',
      cash_on_hand: '',
      receivable_planned_30d: '',
      payable_planned_30d: '',
      progress_planned_percent: '',
      progress_actual_percent: '',
      delay_days: '',
      risk_level: '',
      note: '',
    })
    toast.success('Đã lưu snapshot')
    await load()
    await shell?.reload()
  }

  async function fillReceivableFromPayments() {
    const res = await fetch(`/api/projects/${id}/cashflow-snapshots?mode=suggest_from_payments`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(String(j?.error || 'Không nạp được dự kiến thu từ thanh toán'))
      return
    }
    const val = j?.data?.receivable_planned_30d
    setSnapshotForm((p) => ({ ...p, receivable_planned_30d: val != null ? String(val) : '' }))
  }
  async function fillCostsFromOperations() {
    const res = await fetch(`/api/projects/${id}/cashflow-snapshots?mode=suggest_from_operations`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(String(j?.error || 'Không nạp được chi phí từ vận hành'))
      return
    }
    setSnapshotForm((p) => ({
      ...p,
      cost_committed: j?.data?.cost_committed != null ? String(j.data.cost_committed) : p.cost_committed,
      cost_actual: j?.data?.cost_actual != null ? String(j.data.cost_actual) : p.cost_actual,
    }))
  }

  async function saveDocument() {
    if (!docForm.title.trim() || !docForm.file_url.trim()) {
      toast.error('Vui lòng nhập tên tài liệu và upload file (hoặc dán link)')
      return
    }
    const isEdit = !!editingDocId
    const url = isEdit ? `/api/projects/${id}/documents/${editingDocId}` : `/api/projects/${id}/documents`
    const res = await fetch(url, {
      method: isEdit ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: docForm.title.trim(),
        file_url: docForm.file_url.trim(),
        file_name: docForm.file_name.trim() || null,
        ...(docForm.file_record_id ? { file_record_id: docForm.file_record_id } : {}),
        document_scope: docForm.document_scope,
        document_type: docForm.document_type,
        access_level: docForm.access_level,
        note: docForm.note.trim() || null,
      }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(String(j?.error || 'Không lưu được tài liệu'))
      return
    }
    toast.success(isEdit ? 'Đã lưu tài liệu' : 'Đã thêm tài liệu')
    await load()
    resetDocForm()
  }

  async function removeDocument(docId: string) {
    if (!window.confirm('Xóa tài liệu này?')) return
    const res = await fetch(`/api/projects/${id}/documents/${docId}`, { method: 'DELETE' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(String(j?.error || 'Không xóa được tài liệu'))
      return
    }
    if (editingDocId === docId) resetDocForm()
    await load()
  }

  // ── Cần chú ý: gom mọi cảnh báo về một chỗ ──
  const nowMs = Date.now()
  const attention: { level: 'red' | 'orange' | 'blue'; text: string; href?: string; action?: string }[] = []
  const delayDays = Number(ov.delay_days || 0)
  if (delayDays > 0) attention.push({ level: 'red', text: `Dự án đang trễ ${delayDays} ngày so với kế hoạch`, href: `/projects/${id}/planning`, action: 'Xem kế hoạch' })
  const overdueMilestones = milestones.filter((m: any) =>
    m?.due_date && new Date(String(m.due_date)).getTime() < nowMs && !['completed', 'cancelled'].includes(String(m?.status_key || '')))
  if (overdueMilestones.length) {
    attention.push({
      level: 'red',
      text: `${overdueMilestones.length} mốc tiến độ đã quá hạn: ${overdueMilestones.slice(0, 3).map((m: any) => m.milestone_name).join(', ')}${overdueMilestones.length > 3 ? '…' : ''}`,
      href: `/projects/${id}/planning`, action: 'Cập nhật mốc',
    })
  }
  if (ov.contract_value != null && ov.cost_actual != null && Number(ov.cost_actual) > Number(ov.contract_value)) {
    attention.push({ level: 'red', text: `Chi phí thực tế (${formatMoneyShort(ov.cost_actual)}) đã vượt giá trị hợp đồng (${formatMoneyShort(ov.contract_value)})`, href: `/projects/${id}/operations`, action: 'Xem vận hành' })
  }
  const gap30 = Number(ov?.cashflow_summary?.gap_30d || 0)
  if (gap30 < 0) attention.push({ level: 'orange', text: `Thiếu vốn ${formatMoneyShort(Math.abs(gap30))} trong 30 ngày tới`, action: 'Xem dòng tiền', href: '#cashflow' })
  if (Number(laborFinance.payable_amount || 0) > 0 && Number(laborFinance.cash_gap_for_payable || 0) < 0) {
    attention.push({ level: 'orange', text: `Còn nợ công ${formatMoneyShort(laborFinance.payable_amount)}, nguồn tiền hiện tại không đủ trả`, href: `/labor/payments?project_id=${id}`, action: 'Thanh toán công' })
  }
  if (siteIssueSummary.overdue_count > 0) attention.push({ level: 'orange', text: `${siteIssueSummary.overdue_count} lỗi hiện trường đã quá hạn xử lý`, href: `/projects/${id}/site-issues`, action: 'Xử lý lỗi' })
  if (siteIssueSummary.waiting_verify_count > 0) attention.push({ level: 'blue', text: `${siteIssueSummary.waiting_verify_count} lỗi hiện trường đang chờ xác nhận`, href: `/projects/${id}/site-issues`, action: 'Xác nhận' })
  const nextDueMs = pay.next_due?.due_date ? new Date(String(pay.next_due.due_date)).getTime() : null
  if (nextDueMs != null && nextDueMs - nowMs < 7 * 86400000) {
    attention.push({
      level: nextDueMs < nowMs ? 'orange' : 'blue',
      text: `${nextDueMs < nowMs ? 'Đợt thu đã quá hạn' : 'Sắp đến hạn thu'}: ${pay.next_due?.milestone_name || 'đợt thanh toán'} (${formatDateVi(pay.next_due?.due_date)})`,
      action: 'Xem thanh toán', href: '#payments',
    })
  }
  if (Array.isArray(executionAxis?.warnings)) {
    executionAxis.warnings.forEach((w: string) => attention.push({ level: 'blue', text: String(w), href: `/projects/${id}/planning/resources`, action: 'Kế hoạch' }))
  }
  if (!milestones.length) attention.push({ level: 'blue', text: 'Dự án chưa có mốc tiến độ — áp dụng mẫu tiến độ để bắt đầu theo dõi', href: `/projects/${id}/planning`, action: 'Lập mốc' })

  const levelColor = { red: 'var(--red)', orange: '#f97316', blue: 'var(--blue)' } as const
  const plannedPct = ov.progress_planned_percent != null ? Math.max(0, Math.min(100, Number(ov.progress_planned_percent))) : null
  const actualPct = ov.progress_actual_percent != null ? Math.max(0, Math.min(100, Number(ov.progress_actual_percent))) : null
  const costUsedPct = ov.contract_value && ov.cost_actual != null ? Math.round((Number(ov.cost_actual) / Number(ov.contract_value)) * 100) : null
  const paidPct = Number(summary.total_planned || 0) > 0 ? Math.round((Number(summary.total_paid || 0) / Number(summary.total_planned)) * 100) : null
  const doneMilestones = milestones.filter((m: any) => String(m?.status_key) === 'completed').length

  return (
    <div className="fade-up">
      <style>{`
        .ov-details { margin-bottom: 12px; }
        .ov-details > summary { list-style: none; cursor: pointer; padding: 12px 14px; display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 14px; }
        .ov-details > summary::-webkit-details-marker { display: none; }
        .ov-details > summary::after { content: '›'; font-size: 18px; color: var(--text3); transition: transform .15s; }
        .ov-details[open] > summary::after { transform: rotate(90deg); }
        .ov-details[open] > summary { border-bottom: 1px solid var(--border); }
        .ov-details > .ov-body { padding: 12px 14px; }
        .ov-attn:hover { background: var(--surface2); }
        .ov-kv { display: flex; justify-content: space-between; gap: 10px; padding: 6px 0; border-bottom: 1px dashed var(--border); font-size: 13px; }
        .ov-kv:last-child { border-bottom: none; }
        .ov-kv > span:first-child { color: var(--text3); }
        .ov-sum-note { font-weight: 500; font-size: 12.5px; color: var(--text3); margin-left: auto; margin-right: 8px; }
      `}</style>

      {/* ── Chỉ số chính ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 12 }}>
        <KpiTile
          label="Tiến độ thi công"
          value={actualPct != null ? `${actualPct}%` : '—'}
          sub={<>Kế hoạch {plannedPct != null ? `${plannedPct}%` : '—'} · {delayDays > 0 ? <span style={{ color: 'var(--red)' }}>trễ {delayDays} ngày</span> : 'đúng tiến độ'}</>}
          bar={{ value: actualPct, marker: plannedPct, color: delayDays > 0 ? '#f97316' : 'var(--green)' }}
        />
        <KpiTile
          label="Chi phí thực tế / Hợp đồng"
          value={formatMoneyShort(ov.cost_actual)}
          valueColor={costUsedPct != null && costUsedPct > 100 ? 'var(--red)' : undefined}
          sub={<>HĐ {formatMoneyShort(ov.contract_value)}{costUsedPct != null ? ` · đã dùng ${costUsedPct}%` : ''}</>}
          bar={costUsedPct != null ? { value: Math.min(100, costUsedPct), color: costUsedPct > 100 ? 'var(--red)' : costUsedPct > 85 ? '#f97316' : 'var(--blue)' } : undefined}
        />
        <KpiTile
          label="Đã thu từ chủ đầu tư"
          value={formatMoneyShort(summary.total_paid)}
          sub={<>Còn lại {formatMoneyShort(summary.outstanding)}{pay.next_due?.due_date ? ` · kỳ tới ${formatDateVi(pay.next_due.due_date)}` : ''}</>}
          bar={paidPct != null ? { value: Math.min(100, paidPct), color: 'var(--green)' } : undefined}
        />
        <KpiTile
          label="Vốn 30 ngày tới"
          value={`${gap30 < 0 ? '−' : '+'}${formatMoneyShort(Math.abs(gap30))}`}
          valueColor={gap30 < 0 ? 'var(--red)' : 'var(--green)'}
          sub={<>Cần {formatMoneyShort(ov?.cashflow_summary?.demand_30d)} · có {formatMoneyShort(ov?.cashflow_summary?.supply_30d)}</>}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(280px, 1fr)', gap: 12, marginBottom: 12, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          {/* ── Cần chú ý ── */}
          <div className="card" style={{ padding: 0, margin: 0, overflow: 'hidden' }}>
            <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Cần chú ý</div>
              <span style={{ fontSize: 12, color: attention.length ? '#f97316' : 'var(--green)', fontWeight: 600 }}>
                {attention.length ? `${attention.length} việc` : 'Ổn định'}
              </span>
            </div>
            {attention.length === 0 ? (
              <div style={{ padding: '16px 14px', fontSize: 13, color: 'var(--green)' }}>✓ Không có vấn đề cần xử lý. Dự án đang vận hành ổn định.</div>
            ) : (
              attention.map((a, i) => (
                <div key={i} className="ov-attn" style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 14px', borderTop: i ? '1px solid var(--border)' : 'none' }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: levelColor[a.level], flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 13 }}>{a.text}</span>
                  {a.href && a.action && (
                    a.href.startsWith('#')
                      ? <button type="button" className="btn-ghost" style={{ fontSize: 12, padding: '3px 10px', whiteSpace: 'nowrap' }} onClick={() => openSection(a.href!.slice(1))}>{a.action}</button>
                      : <Link href={a.href} className="btn-ghost" style={{ fontSize: 12, padding: '3px 10px', whiteSpace: 'nowrap' }}>{a.action}</Link>
                  )}
                </div>
              ))
            )}
          </div>

          {/* ── Mốc tiến độ ── */}
          <div className="card" style={{ padding: 14, margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>
                Mốc tiến độ <span style={{ fontWeight: 500, color: 'var(--text3)', fontSize: 12.5 }}>· {doneMilestones}/{milestones.length} hoàn thành</span>
              </div>
              <Link className="btn-ghost" style={{ fontSize: 12, padding: '3px 10px' }} href={`/projects/${id}/planning`}>Quản lý mốc</Link>
            </div>
            {!milestones.length ? (
              <div style={{ fontSize: 13, color: 'var(--text3)' }}>Chưa có mốc tiến độ nào.</div>
            ) : (
              <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
                <div style={{ display: 'flex', minWidth: Math.max(milestones.length * 130, 400), position: 'relative' }}>
                  <div style={{ position: 'absolute', top: 8, left: 65, right: 65, height: 2, background: 'var(--border2)' }} />
                  {milestones.map((m: any) => {
                    const color = milestoneStatusColor(m?.status_key)
                    const done = String(m?.status_key) === 'completed'
                    const overdue = !done && m?.due_date && new Date(String(m.due_date)).getTime() < nowMs && String(m?.status_key) !== 'cancelled'
                    return (
                      <div key={m.id} style={{ flex: 1, minWidth: 130, textAlign: 'center', position: 'relative', padding: '0 6px' }} title={m.description || ''}>
                        <div style={{
                          width: 18, height: 18, borderRadius: '50%', margin: '0 auto 8px', position: 'relative', zIndex: 1,
                          background: done ? color : 'var(--surface)', border: `3px solid ${overdue ? 'var(--red)' : color}`,
                          boxShadow: String(m?.status_key) === 'in_progress' ? '0 0 0 4px rgba(245,158,11,0.2)' : undefined,
                        }} />
                        <div style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.3 }}>{m.milestone_name}</div>
                        <div style={{ fontSize: 11.5, color: overdue ? 'var(--red)' : 'var(--text3)', marginTop: 2 }}>
                          {m?.completed_at ? `Xong ${formatDateVi(m.completed_at)}` : `Hạn ${formatDateVi(m?.due_date)}`}
                        </div>
                        <div style={{ fontSize: 11, color, fontWeight: 600, marginTop: 1 }}>{milestoneStatusLabel(m)}</div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Cột phải ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card" style={{ padding: 14, margin: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Thông tin công trình</div>
            <div className="ov-kv"><span>Loại công trình</span><b>{houseTypeLabel(ov.house_type)}</b></div>
            <div className="ov-kv"><span>Quy mô</span><b>{ov.floors ? `${ov.floors} tầng` : '-'}{ov.floor_area ? ` · ${Number(ov.floor_area).toLocaleString('vi-VN')} m²` : ''}</b></div>
            <div className="ov-kv"><span>Ngân sách dự kiến</span><b>{formatMoneyShort(ov.estimated_budget)}</b></div>
            <div className="ov-kv"><span>Ngân sách gốc / hiện tại</span><b>{formatMoneyShort(ov.budget_baseline)} / {formatMoneyShort(ov.budget_current)}</b></div>
            <div className="ov-kv"><span>Chi phí cam kết</span><b>{formatMoneyShort(ov.cost_committed)}</b></div>
            <div className="ov-kv"><span>Mức rủi ro</span><b style={{ color: ov.risk_level ? RISK_LEVEL_COLOR[ov.risk_level] : undefined }}>{riskLevelLabel(ov.risk_level)}</b></div>
          </div>

          <div className="card" style={{ padding: 14, margin: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Đang vận hành</div>
            <div className="ov-kv"><span>Giai đoạn</span><b>{projectStageLabel(executionAxis?.current_stage || ov.stage)}</b></div>
            {executionAxis?.suggested_stage && executionAxis.suggested_stage !== (executionAxis?.current_stage || ov.stage) && (
              <div className="ov-kv"><span>Giai đoạn đề xuất</span><b style={{ color: 'var(--blue)' }}>{projectStageLabel(executionAxis.suggested_stage)}</b></div>
            )}
            <div className="ov-kv"><span>Mốc đang chạy</span><b style={{ textAlign: 'right' }}>{executionAxis?.active_milestone?.milestone_name || '-'}</b></div>
            <div className="ov-kv">
              <span>KH vật tư</span>
              <b style={{ textAlign: 'right' }}>
                {executionAxis?.active_material_plan?.plan_name || '-'}
                {executionAxis?.active_material_plan?.plan_name ? <span style={{ marginLeft: 6, fontSize: 11, color: planRoleColor(executionAxis?.active_material_plan?.plan_role) }}>{planRoleLabel(executionAxis?.active_material_plan?.plan_role)}</span> : null}
              </b>
            </div>
            <div className="ov-kv">
              <span>KH nhân công</span>
              <b style={{ textAlign: 'right' }}>
                {executionAxis?.active_labor_plan?.plan_name || '-'}
                {executionAxis?.active_labor_plan?.plan_name ? <span style={{ marginLeft: 6, fontSize: 11, color: planRoleColor(executionAxis?.active_labor_plan?.plan_role) }}>{planRoleLabel(executionAxis?.active_labor_plan?.plan_role)}</span> : null}
              </b>
            </div>
          </div>

          <Link href={`/projects/${id}/site-issues`} className="card" style={{ padding: 14, margin: 0, textDecoration: 'none', color: 'inherit', display: 'block' }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>Lỗi hiện trường</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, textAlign: 'center' }}>
              <MiniStat label="Đang mở" value={siteIssueSummary.open_count} />
              <MiniStat label="Quá hạn" value={siteIssueSummary.overdue_count} color="#f97316" />
              <MiniStat label="Chờ xác nhận" value={siteIssueSummary.waiting_verify_count} color="var(--blue)" />
            </div>
          </Link>
        </div>
      </div>

      {/* ── Các phần chi tiết (thu gọn) ── */}
      <details className="card ov-details" style={{ padding: 0 }} id="payments">
        <summary>
          <span>Thanh toán từ chủ đầu tư</span>
          <span className="ov-sum-note">Đã thu {formatMoneyShort(summary.total_paid)} / {formatMoneyShort(summary.total_planned)}</span>
        </summary>
        <div className="ov-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(150px, 1fr))', gap: 8, fontSize: 13 }}>
            <div>Tổng kế hoạch thu: <b>{fmtMoney(summary.total_planned)}</b></div>
            <div>Đã thu: <b>{fmtMoney(summary.total_paid)}</b></div>
            <div>Còn lại: <b>{fmtMoney(summary.outstanding)}</b></div>
            <div>Kỳ thu gần nhất: <b>{formatDateVi(pay.next_due?.due_date)}</b></div>
          </div>
        </div>
      </details>

      <details className="card ov-details" style={{ padding: 0 }} id="cashflow">
        <summary>
          <span>Dòng tiền & snapshot vận hành</span>
          <span className="ov-sum-note" style={{ color: gap30 < 0 ? 'var(--red)' : undefined }}>
            {cashStateLabel(ov?.cashflow_summary?.gap_30d)} · {cashflowSnapshots.length} snapshot
          </span>
        </summary>
        <div className="ov-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(150px, 1fr))', gap: 8, marginBottom: 12, fontSize: 13 }}>
            <div>Nhu cầu 30 ngày: <b>{fmtMoney(ov?.cashflow_summary?.demand_30d)}</b></div>
            <div>Cung ứng 30 ngày: <b>{fmtMoney(ov?.cashflow_summary?.supply_30d)}</b></div>
            <div>Chênh lệch: <b style={{ color: gap30 < 0 ? 'var(--red)' : 'var(--green)' }}>{fmtGapSigned(ov?.cashflow_summary?.gap_30d)}</b></div>
            <div>Nguồn tiền hiện tại: <b>{fmtMoney(ov.cash_on_hand)}</b></div>
            <div>Dự kiến thu 30 ngày: <b>{fmtMoney(ov.receivable_planned_30d)}</b></div>
            <div>Dự kiến chi 30 ngày: <b>{fmtMoney(ov.payable_planned_30d)}</b></div>
            <div>Ngân sách phân bổ: <b>{fmtMoney(ov.budget_allocated)}</b></div>
          </div>

          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', marginBottom: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>Lưu snapshot mới</div>
                <div style={{ fontSize: 12, color: 'var(--text3)' }}>Chốt số liệu theo tháng, theo thời điểm hoặc theo mốc tiến độ để so sánh về sau.</div>
              </div>
              <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => setShowSnapshotGuide((v) => !v)}>
                {showSnapshotGuide ? 'Ẩn hướng dẫn' : 'Hướng dẫn'}
              </button>
            </div>
            {showSnapshotGuide ? (
              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 12, color: 'var(--text3)', lineHeight: 1.6 }}>
                <div><b>Kiểu cập nhật:</b> theo tháng để chốt số cuối tháng, theo thời điểm để lưu một mốc bất kỳ, theo mốc tiến độ để gắn với một mốc cụ thể.</div>
                <div><b>Kỳ tháng / Mốc tiến độ:</b> chỉ nhập khi chọn kiểu cập nhật tương ứng; không dùng thì để trống.</div>
                <div><b>Ngân sách, chi phí, nguồn tiền:</b> là số liệu tại thời điểm snapshot, dùng để so sánh mức dùng vốn và thiếu vốn.</div>
                <div><b>Dự kiến thu 30 ngày:</b> nút <b>Nạp từ thanh toán</b> tự lấy từ các đợt thanh toán chưa thu hết.</div>
                <div><b>Chi phí cam kết / thực tế:</b> nút <b>Nạp từ vận hành</b> tự tổng hợp từ kế hoạch đã duyệt, phiếu mua trực tiếp và vật tư đã xuất.</div>
                <div><b>Tiến độ, số ngày trễ, rủi ro:</b> trạng thái vận hành tại thời điểm snapshot.</div>
                <div><b>Ghi chú:</b> giải thích nguyên nhân, ví dụ chậm tiến độ, thay đổi ngân sách.</div>
              </div>
            ) : null}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(160px, 1fr))', gap: 8, marginBottom: 8 }}>
              <SnapField label="Kiểu cập nhật">
                <select className="select" value={snapshotForm.snapshot_type} onChange={(e) => setSnapshotForm((p) => ({ ...p, snapshot_type: e.target.value }))}>
                  <option value="month_end">Theo tháng</option>
                  <option value="event">Theo thời điểm</option>
                  <option value="milestone">Theo mốc tiến độ</option>
                </select>
              </SnapField>
              <SnapField label="Kỳ tháng (YYYY-MM)">
                <input className="input" value={snapshotForm.period_key} onChange={(e) => setSnapshotForm((p) => ({ ...p, period_key: e.target.value }))} disabled={snapshotForm.snapshot_type !== 'month_end'} />
              </SnapField>
              <SnapField label="Mốc tiến độ">
                <select className="select" value={snapshotForm.milestone_id} onChange={(e) => setSnapshotForm((p) => ({ ...p, milestone_id: e.target.value }))} disabled={snapshotForm.snapshot_type !== 'milestone'}>
                  <option value="">(Không chọn)</option>
                  {milestones.map((m: any) => <option key={m.id} value={m.id}>{m.milestone_name}</option>)}
                </select>
              </SnapField>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(150px, 1fr))', gap: 8 }}>
              <SnapField label="Ngân sách hiện tại"><input className="input" value={snapshotForm.budget_current} onChange={(e) => setSnapshotForm((p) => ({ ...p, budget_current: e.target.value }))} /></SnapField>
              <SnapField label="Ngân sách phân bổ"><input className="input" value={snapshotForm.budget_allocated} onChange={(e) => setSnapshotForm((p) => ({ ...p, budget_allocated: e.target.value }))} /></SnapField>
              <SnapField label="Chi phí cam kết" action={<button className="btn-ghost" style={{ fontSize: 10, padding: '1px 6px' }} onClick={fillCostsFromOperations}>Nạp từ vận hành</button>}>
                <input className="input" value={snapshotForm.cost_committed} onChange={(e) => setSnapshotForm((p) => ({ ...p, cost_committed: e.target.value }))} />
              </SnapField>
              <SnapField label="Chi phí thực tế"><input className="input" value={snapshotForm.cost_actual} onChange={(e) => setSnapshotForm((p) => ({ ...p, cost_actual: e.target.value }))} /></SnapField>
              <SnapField label="Nguồn tiền hiện tại"><input className="input" value={snapshotForm.cash_on_hand} onChange={(e) => setSnapshotForm((p) => ({ ...p, cash_on_hand: e.target.value }))} /></SnapField>
              <SnapField label="Dự kiến thu 30 ngày" action={<button className="btn-ghost" style={{ fontSize: 10, padding: '1px 6px' }} onClick={fillReceivableFromPayments}>Nạp từ thanh toán</button>}>
                <input className="input" value={snapshotForm.receivable_planned_30d} onChange={(e) => setSnapshotForm((p) => ({ ...p, receivable_planned_30d: e.target.value }))} />
              </SnapField>
              <SnapField label="Dự kiến chi 30 ngày"><input className="input" value={snapshotForm.payable_planned_30d} onChange={(e) => setSnapshotForm((p) => ({ ...p, payable_planned_30d: e.target.value }))} /></SnapField>
              <SnapField label="Mức độ rủi ro">
                <select className="select" value={snapshotForm.risk_level} onChange={(e) => setSnapshotForm((p) => ({ ...p, risk_level: e.target.value }))}>
                  <option value="">(Không chọn)</option>
                  {Object.entries(RISK_LEVEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </SnapField>
              <SnapField label="Tiến độ kế hoạch (%)"><input className="input" value={snapshotForm.progress_planned_percent} onChange={(e) => setSnapshotForm((p) => ({ ...p, progress_planned_percent: e.target.value }))} /></SnapField>
              <SnapField label="Tiến độ thực tế (%)"><input className="input" value={snapshotForm.progress_actual_percent} onChange={(e) => setSnapshotForm((p) => ({ ...p, progress_actual_percent: e.target.value }))} /></SnapField>
              <SnapField label="Số ngày trễ"><input className="input" value={snapshotForm.delay_days} onChange={(e) => setSnapshotForm((p) => ({ ...p, delay_days: e.target.value }))} /></SnapField>
              <SnapField label="Ghi chú"><input className="input" value={snapshotForm.note} onChange={(e) => setSnapshotForm((p) => ({ ...p, note: e.target.value }))} /></SnapField>
            </div>
            <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn-primary" onClick={saveSnapshot} disabled={savingSnapshot}>{savingSnapshot ? 'Đang lưu...' : 'Lưu snapshot'}</button>
            </div>
          </div>

          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Lịch sử snapshot</div>
          <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
            {cashflowSnapshots.map((s: any) => (
              <div key={s.id} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                  {formatDateVi(s.snapshot_date)} · {s.snapshot_type === 'month_end' ? `Theo tháng ${s.period_key || ''}` : s.snapshot_type === 'milestone' ? `Theo mốc ${s?.milestone?.milestone_name || '-'}` : 'Theo thời điểm'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                  Nhu cầu {formatMoneyShort(s.demand_30d)} · Cung ứng {formatMoneyShort(s.supply_30d)} · Chênh lệch <span style={{ color: Number(s.gap_30d || 0) < 0 ? 'var(--red)' : 'var(--green)' }}>{fmtGapSigned(s.gap_30d)}</span>
                  {s.note ? ` · ${s.note}` : ''}
                </div>
              </div>
            ))}
            {!cashflowSnapshots.length ? <div style={{ padding: 10, fontSize: 12, color: 'var(--text3)' }}>Chưa có snapshot.</div> : null}
          </div>
        </div>
      </details>

      <details className="card ov-details" style={{ padding: 0 }}>
        <summary>
          <span>Tài chính nhân công</span>
          <span className="ov-sum-note" style={{ color: Number(laborFinance.payable_amount || 0) > 0 ? '#f97316' : undefined }}>
            Còn phải trả {formatMoneyShort(laborFinance.payable_amount)}
          </span>
        </summary>
        <div className="ov-body">
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
            <Link className="btn-ghost" style={{ fontSize: 12 }} href={`/labor/payments?project_id=${id}`}>Mở thanh toán công</Link>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(150px, 1fr))', gap: 8, marginBottom: 12, fontSize: 13 }}>
            <div>Kế hoạch nhân công: <b>{fmtMoney(laborFinance.planned_cost)}</b></div>
            <div>Công thực tế đã ghi nhận: <b>{fmtMoney(laborFinance.actual_cost)}</b></div>
            <div>Đã chi nhân công: <b>{fmtMoney(laborFinance.paid_amount)}</b></div>
            <div>Còn phải trả: <b style={{ color: Number(laborFinance.payable_amount || 0) > 0 ? '#f97316' : 'var(--green)' }}>{fmtMoney(laborFinance.payable_amount)}</b></div>
            <div>Tổng công kế hoạch: <b>{Number(laborFinance.planned_qty || 0).toLocaleString('vi-VN')}</b></div>
            <div>Tổng công thực tế: <b>{Number(laborFinance.actual_qty || 0).toLocaleString('vi-VN')}</b></div>
            <div>Lệch kế hoạch: <b style={{ color: Number(laborFinance.planned_gap_amount || 0) < 0 ? 'var(--red)' : 'var(--green)' }}>{fmtGapSigned(laborFinance.planned_gap_amount)}</b></div>
            <div>Dư tiền trả công: <b style={{ color: Number(laborFinance.cash_gap_for_payable || 0) < 0 ? 'var(--red)' : 'var(--green)' }}>{fmtGapSigned(laborFinance.cash_gap_for_payable)}</b></div>
          </div>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Lịch sử đợt thanh toán công</div>
          <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
            {laborPaymentTimelineRows.map((ev: any) => (
              <div key={`labor_${ev.id}`} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>{ev.title || ev.event_key}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{fmtDate(ev.happened_at)} · {ev.actor ? getUserDisplayName(ev.actor) : '-'}</div>
                {ev.description ? <div style={{ fontSize: 12, marginTop: 4 }}>{ev.description}</div> : null}
              </div>
            ))}
            {!laborPaymentTimelineRows.length ? <div style={{ padding: 10, fontSize: 12, color: 'var(--text3)' }}>Chưa có đợt thanh toán công.</div> : null}
          </div>
        </div>
      </details>

      <details className="card ov-details" style={{ padding: 0 }}>
        <summary>
          <span>Kế hoạch vật tư / nhân công</span>
          <span className="ov-sum-note">{resourcePlans.length} kế hoạch · {resourceItems.length} dòng</span>
        </summary>
        <div className="ov-body">
          <div style={{ maxHeight: 280, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
            {resourcePlans.map((p: any) => {
              const items = resourceItems.filter((x: any) => x.plan_id === p.id)
              const total = items.reduce((s: number, x: any) => s + Number(x.estimated_cost || 0), 0)
              return (
                <div key={p.id} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{p.plan_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text3)' }}>{p.status || '-'} · {items.length} dòng</div>
                  </div>
                  <b style={{ fontSize: 13 }}>{formatMoneyShort(total)}</b>
                </div>
              )
            })}
            {!resourcePlans.length ? <div style={{ padding: 10, fontSize: 12, color: 'var(--text3)' }}>Chưa có kế hoạch.</div> : null}
          </div>
          <div style={{ marginTop: 8 }}>
            <Link className="btn-ghost" style={{ fontSize: 12 }} href={`/projects/${id}/planning`}>Mở trang kế hoạch</Link>
          </div>
        </div>
      </details>

      <details className="card ov-details" style={{ padding: 0 }}>
        <summary>
          <span>Tài liệu dự án</span>
          <span className="ov-sum-note">{docs.length} tài liệu</span>
        </summary>
        <div className="ov-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 10 }}>
            <select className="select" value={docScopeFilter} onChange={(e) => setDocScopeFilter(e.target.value)}>
              <option value="">Tất cả phạm vi</option>
              {PROJECT_DOCUMENT_SCOPE_OPTIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
            <select className="select" value={docTypeFilter} onChange={(e) => setDocTypeFilter(e.target.value)}>
              <option value="">Tất cả loại</option>
              {PROJECT_DOCUMENT_TYPE_OPTIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
            <select className="select" value={docAccessFilter} onChange={(e) => setDocAccessFilter(e.target.value)}>
              <option value="">Tất cả mức truy cập</option>
              {PROJECT_DOCUMENT_ACCESS_LEVEL_OPTIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
          </div>
          <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, marginBottom: 12 }}>
            {filteredDocs.map((d: any) => (
              <div key={d.id} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>📄 {d.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                    {projectDocumentTypeLabel(d.document_type)} · {projectDocumentScopeLabel(d.document_scope)} · {projectDocumentAccessLevelLabel(d.access_level)} · {formatDateVi(d.uploaded_at)}
                    {d.file_size_bytes ? ` · ${formatFileSize(Number(d.file_size_bytes))}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <a className="btn-ghost" style={{ fontSize: 11 }} href={d.file_url} target="_blank" rel="noreferrer">Mở</a>
                  <a className="btn-ghost" style={{ fontSize: 11 }} href={cldDownloadUrl(d.file_url, d.file_name || d.title)}>Tải về</a>
                  <button className="btn-ghost" style={{ fontSize: 11 }} onClick={() => {
                    setEditingDocId(String(d.id || ''))
                    setDocForm({
                      title: String(d.title || ''),
                      file_url: String(d.file_url || ''),
                      file_name: String(d.file_name || ''),
                      file_record_id: String(d.file_record_id || ''),
                      document_scope: String(d.document_scope || 'internal'),
                      document_type: String(d.document_type || 'other'),
                      access_level: String(d.access_level || 'team_only'),
                      note: String(d.note || ''),
                    })
                  }}>Sửa</button>
                  <button className="btn-ghost" style={{ fontSize: 11, color: 'var(--red)' }} onClick={() => removeDocument(String(d.id || ''))}>Xóa</button>
                </div>
              </div>
            ))}
            {!filteredDocs.length ? <div style={{ padding: 10, fontSize: 12, color: 'var(--text3)' }}>Không có tài liệu theo bộ lọc đang chọn.</div> : null}
          </div>

          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>{editingDocId ? 'Sửa tài liệu' : 'Thêm tài liệu'}</div>
            <div style={{ marginBottom: 10 }}>
              {docForm.file_url ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                  <span style={{ fontSize: 20 }}>{mediaKind(docForm.file_url) === 'image' ? '🖼️' : mediaKind(docForm.file_url) === 'pdf' ? '📕' : '📄'}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{docForm.file_name || docForm.file_url}</div>
                    <a href={docForm.file_url} target="_blank" rel="noreferrer" style={{ fontSize: 11.5, color: 'var(--accent)' }}>Xem file</a>
                  </div>
                  <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => setDocForm((p) => ({ ...p, file_url: '', file_name: '', file_record_id: '' }))}>Đổi file</button>
                </div>
              ) : (
                <FileUpload
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.dwg,.zip,.rar,image/*"
                  fields={{ purpose: 'project_document', tag: docForm.document_type, owner_type: 'project', owner_id: id }}
                  onUploaded={(files) => {
                    const f = files[0]
                    if (!f) return
                    setDocForm((p) => ({
                      ...p,
                      file_url: String(f.file_url || ''),
                      file_name: String(f.file_name || f.display_name || ''),
                      file_record_id: String(f.id || ''),
                      title: p.title.trim() ? p.title : String(f.file_name || '').replace(/\.[^.]+$/, ''),
                    }))
                  }}
                  label="Kéo thả tài liệu vào đây hoặc bấm để chọn"
                  hint="PDF, Word, Excel, bản vẽ, ảnh… tối đa 10MB"
                />
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.6fr', gap: 8, marginBottom: 8 }}>
              <SnapField label="Tên tài liệu"><input className="input" value={docForm.title} onChange={(e) => setDocForm((p) => ({ ...p, title: e.target.value }))} /></SnapField>
              <SnapField label="Hoặc dán link file (nếu file nằm nơi khác)">
                <input className="input" value={docForm.file_url} placeholder="https://..." onChange={(e) => setDocForm((p) => ({ ...p, file_url: e.target.value, file_record_id: '' }))} />
              </SnapField>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 8 }}>
              <SnapField label="Phạm vi">
                <select className="select" value={docForm.document_scope} onChange={(e) => setDocForm((p) => ({ ...p, document_scope: e.target.value }))}>
                  {PROJECT_DOCUMENT_SCOPE_OPTIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                </select>
              </SnapField>
              <SnapField label="Loại tài liệu">
                <select className="select" value={docForm.document_type} onChange={(e) => setDocForm((p) => ({ ...p, document_type: e.target.value }))}>
                  {PROJECT_DOCUMENT_TYPE_OPTIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                </select>
              </SnapField>
              <SnapField label="Mức truy cập">
                <select className="select" value={docForm.access_level} onChange={(e) => setDocForm((p) => ({ ...p, access_level: e.target.value }))}>
                  {PROJECT_DOCUMENT_ACCESS_LEVEL_OPTIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                </select>
              </SnapField>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'end' }}>
              <SnapField label="Ghi chú"><input className="input" value={docForm.note} onChange={(e) => setDocForm((p) => ({ ...p, note: e.target.value }))} /></SnapField>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn-primary" onClick={saveDocument}>{editingDocId ? 'Lưu sửa' : '+ Thêm tài liệu'}</button>
                {editingDocId ? <button className="btn-ghost" onClick={resetDocForm}>Hủy</button> : null}
              </div>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text4)', marginTop: 6 }}>Tài liệu phạm vi “Gửi chủ đầu tư” sẽ hiện trong báo cáo chủ đầu tư.</div>
          </div>
        </div>
      </details>

      <details className="card ov-details" style={{ padding: 0 }}>
        <summary>
          <span>Tài sản đang ở dự án</span>
          <span className="ov-sum-note">{projectAssets.length} tài sản</span>
        </summary>
        <div className="ov-body">
          <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
            {projectAssets.map((a: any) => (
              <div key={a.id} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{a.asset_name} <span style={{ color: 'var(--text3)', fontWeight: 400 }}>({a.asset_code})</span></div>
                  <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                    {a.asset_type_data?.type_name || a.asset_type || '-'} · {a.status || '-'} · {a.condition_status || '-'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                    Người giữ: {a.current_holder ? getUserDisplayName(a.current_holder) : '-'} · Vị trí: {a.current_location || '-'}
                  </div>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text4)', whiteSpace: 'nowrap' }}>{formatDateVi(a.updated_at)}</div>
              </div>
            ))}
            {!projectAssets.length ? <div style={{ padding: 10, fontSize: 12, color: 'var(--text3)' }}>Chưa có tài sản nào đang gắn với dự án này.</div> : null}
          </div>
        </div>
      </details>

      <details className="card ov-details" style={{ padding: 0 }}>
        <summary>
          <span>Nhật ký hoạt động</span>
          <span className="ov-sum-note">{timelineRows.length} sự kiện</span>
        </summary>
        <div className="ov-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
            <select className="select" value={timelineGroupFilter} onChange={(e) => setTimelineGroupFilter(e.target.value)}>
              <option value="">Tất cả nhóm</option>
              <option value="planning">Kế hoạch / tiến độ</option>
              <option value="materials">Vật tư / kho</option>
              <option value="labor">Nhân công / thanh toán công</option>
            </select>
            <select className="select" value={timelineMilestoneFilter} onChange={(e) => setTimelineMilestoneFilter(e.target.value)}>
              <option value="">Tất cả mốc tiến độ</option>
              {milestones.map((m: any) => <option key={m.id} value={m.id}>{m.milestone_name}</option>)}
            </select>
          </div>
          <div style={{ maxHeight: 340, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
            {filteredTimelineRows.map((ev: any) => (
              <div key={ev.id} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                  {ev.title || ev.event_key}
                  {ev?.milestone?.milestone_name ? <span style={{ fontWeight: 400, color: 'var(--text3)' }}> · {ev.milestone.milestone_name}</span> : null}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{fmtDate(ev.happened_at)} · {ev.actor ? getUserDisplayName(ev.actor) : 'Hệ thống'}</div>
                {ev.description ? <div style={{ fontSize: 12, marginTop: 4 }}>{ev.description}</div> : null}
              </div>
            ))}
            {!filteredTimelineRows.length ? <div style={{ padding: 10, fontSize: 12, color: 'var(--text3)' }}>Chưa có sự kiện theo bộ lọc đang chọn.</div> : null}
          </div>
        </div>
      </details>
    </div>
  )
}

/** Mở một mục thu gọn và cuộn tới đó. */
function openSection(elementId: string) {
  const el = document.getElementById(elementId) as HTMLDetailsElement | null
  if (!el) return
  el.open = true
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function KpiTile({ label, value, sub, valueColor, bar }: {
  label: string
  value: string
  sub?: ReactNode
  valueColor?: string
  bar?: { value: number | null; marker?: number | null; color: string }
}) {
  return (
    <div className="card" style={{ padding: '14px 16px', margin: 0 }}>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, lineHeight: 1.1, color: valueColor || 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {bar && (
        <div style={{ position: 'relative', height: 6, borderRadius: 99, background: 'var(--surface3)', overflow: 'hidden', margin: '10px 0 2px' }}>
          {bar.marker != null && <div style={{ position: 'absolute', inset: 0, width: `${bar.marker}%`, background: 'rgba(148,163,184,0.35)' }} />}
          {bar.value != null && <div style={{ position: 'absolute', inset: 0, width: `${bar.value}%`, background: bar.color, borderRadius: 99 }} />}
        </div>
      )}
      {sub && <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 6 }}>{sub}</div>}
    </div>
  )
}

function MiniStat({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div>
      <div style={{ fontSize: 20, fontWeight: 800, color: value > 0 && color ? color : 'var(--text)' }}>{value}</div>
      <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{label}</div>
    </div>
  )
}

function SnapField({ label, children, action }: { label: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 11.5, color: 'var(--text3)', marginBottom: 4, display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center', minHeight: 18 }}>
        <span>{label}</span>
        {action}
      </div>
      {children}
    </div>
  )
}
