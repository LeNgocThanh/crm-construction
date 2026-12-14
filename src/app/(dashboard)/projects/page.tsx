'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  HOUSE_TYPE_LABEL,
  HOUSE_TYPE_OPTIONS,
  PROJECT_STAGE_LABEL,
  PROJECT_STAGE_OPTIONS,
  PROJECT_STATUS_LABEL,
  RISK_LEVEL_COLOR,
  RISK_LEVEL_LABEL,
  formatDateVi,
  formatMoneyShort,
  normalizeCode,
  projectStageLabel,
  projectStatusColor,
} from '@/lib/project-labels'

// ───────────────────────── Types ─────────────────────────

type Project = {
  id: string
  customer_id: string
  project_name: string | null
  address: string | null
  house_type: string | null
  floors: number | null
  floor_area: number | null
  estimated_budget: number | null
  contract_value: number | null
  budget_baseline: number | null
  cost_committed: number | null
  cost_actual: number | null
  progress_planned_percent: number | null
  progress_actual_percent: number | null
  delay_days: number | null
  risk_level: string | null
  notes: string | null
  status: string
  stage: string | null
  start_date: string | null
  expected_end_date: string | null
  updated_at: string
  customer: { id: string; full_name: string | null; phone_number: string; status: string }
  latest_cashflow_gap_30d?: number | null
  labor_finance_summary?: { payable_amount: number; cash_gap_for_payable: number; warning_state: string } | null
}

type StatusOption = { key: string; name: string; color: string }
type CustomerOption = { id: string; full_name: string | null; phone_number: string }

type FormState = {
  customer_id: string
  project_name: string
  house_type: string
  address: string
  floors: string
  floor_area: string
  estimated_budget: string
  contract_value: string
  budget_baseline: string
  notes: string
  stage: string
  start_date: string
  expected_end_date: string
  status: string
}

type ViewMode = 'table' | 'cards'
type SortKey = 'updated' | 'name' | 'progress' | 'delay' | 'contract'
type QuickFilter = '' | 'delayed' | 'cash_gap' | 'labor_debt'

const VIEW_STORAGE_KEY = 'projects:view-mode'

const FALLBACK_STATUSES: StatusOption[] = Object.entries(PROJECT_STATUS_LABEL).map(([key, name]) => ({
  key,
  name,
  color: projectStatusColor(key),
}))

const emptyForm = (): FormState => ({
  customer_id: '',
  project_name: '',
  house_type: '',
  address: '',
  floors: '',
  floor_area: '',
  estimated_budget: '',
  contract_value: '',
  budget_baseline: '',
  notes: '',
  stage: '',
  start_date: '',
  expected_end_date: '',
  status: 'draft',
})

function numOrNull(v: string) {
  const s = String(v || '').replace(/[.,\s]/g, '').trim()
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function floatOrNull(v: string) {
  const s = String(v || '').replace(',', '.').trim()
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function stageKey(p: Project) {
  return p.stage ? normalizeCode(p.stage) : ''
}

function houseKey(v: string | null) {
  if (!v) return ''
  const k = normalizeCode(v)
  return HOUSE_TYPE_LABEL[k] ? k : v
}

function isDelayed(p: Project) {
  return Number(p.delay_days || 0) > 0
}
function hasCashGap(p: Project) {
  return p.latest_cashflow_gap_30d != null && Number(p.latest_cashflow_gap_30d) < 0
}
function hasLaborDebt(p: Project) {
  const s = p.labor_finance_summary
  return !!s && Number(s.payable_amount || 0) > 0 && (s.warning_state === 'missing' || s.warning_state === 'tight')
}

function mapProjectToForm(p: Project): FormState {
  const s = (v: number | null) => (v == null ? '' : String(v))
  return {
    customer_id: p.customer_id || '',
    project_name: p.project_name || '',
    house_type: houseKey(p.house_type),
    address: p.address || '',
    floors: s(p.floors),
    floor_area: s(p.floor_area),
    estimated_budget: s(p.estimated_budget),
    contract_value: s(p.contract_value),
    budget_baseline: s(p.budget_baseline),
    notes: p.notes || '',
    stage: p.stage ? normalizeCode(p.stage) : '',
    start_date: p.start_date ? p.start_date.slice(0, 10) : '',
    expected_end_date: p.expected_end_date ? p.expected_end_date.slice(0, 10) : '',
    status: p.status,
  }
}

function formToPayload(form: FormState) {
  return {
    customer_id: form.customer_id,
    project_name: form.project_name.trim() || null,
    house_type: form.house_type || null,
    address: form.address.trim() || null,
    floors: numOrNull(form.floors),
    floor_area: floatOrNull(form.floor_area),
    estimated_budget: numOrNull(form.estimated_budget),
    contract_value: numOrNull(form.contract_value),
    budget_baseline: numOrNull(form.budget_baseline),
    notes: form.notes.trim() || null,
    stage: form.stage || null,
    start_date: form.start_date || null,
    expected_end_date: form.expected_end_date || null,
    status: form.status,
  }
}

// ───────────────────────── Page ─────────────────────────

export default function ProjectsPage() {
  const router = useRouter()
  const [projects, setProjects] = useState<Project[]>([])
  const [statuses, setStatuses] = useState<StatusOption[]>(FALLBACK_STATUSES)
  const [loading, setLoading] = useState(true)

  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [stageFilter, setStageFilter] = useState('')
  const [riskFilter, setRiskFilter] = useState('')
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('')
  const [sortKey, setSortKey] = useState<SortKey>('updated')
  const [view, setView] = useState<ViewMode>('table')

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState<Project | null>(null)
  const [pendingDelete, setPendingDelete] = useState<Project | null>(null)

  const loadProjects = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/projects?limit=300', { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      setProjects(Array.isArray(json.data) ? json.data : [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadProjects()
    // Trạng thái lấy từ cấu hình; nếu không có quyền đọc cấu hình thì dùng nhãn dự phòng.
    fetch('/api/settings/project-statuses', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const rows = Array.isArray(j?.data) ? j.data : []
        if (rows.length) {
          setStatuses(rows.map((r: any) => ({
            key: String(r.status_key),
            name: String(r.status_name || r.status_key),
            color: projectStatusColor(r.status_key, r.color_hex),
          })))
        }
      })
      .catch(() => {})
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(VIEW_STORAGE_KEY) : null
    if (saved === 'cards' || saved === 'table') setView(saved)
  }, [loadProjects])

  // Mở form sửa khi đi từ nút "Sửa thông tin" trong khung dự án (?edit=<id>)
  useEffect(() => {
    if (loading || typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const editId = params.get('edit')
    if (params.get('create') === '1') openCreate()
    if (editId) {
      const target = projects.find((x) => x.id === editId)
      if (target) openEdit(target)
    }
    if (editId || params.has('create')) window.history.replaceState(null, '', '/projects')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  function changeView(v: ViewMode) {
    setView(v)
    try { window.localStorage.setItem(VIEW_STORAGE_KEY, v) } catch {}
  }

  function openCreate() {
    setEditing(null)
    setDrawerOpen(true)
  }

  function openEdit(p: Project) {
    setEditing(p)
    setDrawerOpen(true)
  }

  const statusMap = useMemo(() => new Map(statuses.map((s) => [s.key, s])), [statuses])

  const kpis = useMemo(() => ({
    total: projects.length,
    inProgress: projects.filter((p) => p.status === 'in_progress').length,
    delayed: projects.filter(isDelayed).length,
    cashGap: projects.filter(hasCashGap).length,
    laborDebt: projects.filter(hasLaborDebt).length,
  }), [projects])

  const statusCounts = useMemo(() => {
    const m = new Map<string, number>()
    projects.forEach((p) => m.set(p.status, (m.get(p.status) || 0) + 1))
    return m
  }, [projects])

  const filtered = useMemo(() => {
    const t = normalizeCode(q).replace(/_/g, ' ')
    let rows = projects.filter((p) => {
      if (statusFilter && p.status !== statusFilter) return false
      if (stageFilter && stageKey(p) !== stageFilter) return false
      if (riskFilter && (p.risk_level || '') !== riskFilter) return false
      if (quickFilter === 'delayed' && !isDelayed(p)) return false
      if (quickFilter === 'cash_gap' && !hasCashGap(p)) return false
      if (quickFilter === 'labor_debt' && !hasLaborDebt(p)) return false
      if (!t) return true
      const hay = normalizeCode(
        [p.project_name, p.customer?.full_name, p.customer?.phone_number, p.address].filter(Boolean).join(' '),
      ).replace(/_/g, ' ')
      return hay.includes(t)
    })
    const num = (v: number | null | undefined) => Number(v ?? -Infinity)
    rows = [...rows].sort((a, b) => {
      switch (sortKey) {
        case 'name': return String(a.project_name || '').localeCompare(String(b.project_name || ''), 'vi')
        case 'progress': return num(b.progress_actual_percent) - num(a.progress_actual_percent)
        case 'delay': return num(b.delay_days) - num(a.delay_days)
        case 'contract': return num(b.contract_value) - num(a.contract_value)
        default: return String(b.updated_at).localeCompare(String(a.updated_at))
      }
    })
    return rows
  }, [projects, q, statusFilter, stageFilter, riskFilter, quickFilter, sortKey])

  const hasFilter = !!(q || statusFilter || stageFilter || riskFilter || quickFilter)

  function clearFilters() {
    setQ('')
    setStatusFilter('')
    setStageFilter('')
    setRiskFilter('')
    setQuickFilter('')
  }

  async function confirmDelete() {
    const p = pendingDelete
    if (!p) return
    const res = await fetch(`/api/projects/${p.id}`, { method: 'DELETE' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(j.error || 'Không xóa được dự án')
      return
    }
    toast.success(`Đã xóa dự án "${p.project_name || 'không tên'}"`)
    setPendingDelete(null)
    await loadProjects()
  }

  const openProject = (p: Project) => router.push(`/projects/${p.id}/overview`)

  return (
    <div className="fade-up">
      <style>{`
        .proj-row { cursor: pointer; transition: background .12s; }
        .proj-row:hover { background: var(--surface2); }
        .proj-card { cursor: pointer; transition: border-color .15s, transform .15s, box-shadow .15s; }
        .proj-card:hover { border-color: var(--accent) !important; transform: translateY(-1px); box-shadow: var(--shadow-md); }
        .chip { transition: background .12s, border-color .12s, color .12s; }
        .chip:hover { border-color: var(--border3) !important; color: var(--text) !important; }
        .icon-btn { width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; border-radius: 7px; border: 1px solid transparent; background: transparent; color: var(--text3); cursor: pointer; }
        .icon-btn:hover { background: var(--surface3); color: var(--text); border-color: var(--border2); }
        .icon-btn.danger:hover { color: var(--red); }
      `}</style>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Dự án xây dựng</h1>
          <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 2 }}>
            Theo dõi tiến độ, chi phí và cảnh báo của tất cả dự án
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link className="btn-ghost" href="/projects/reports">Tổng quan & báo cáo</Link>
          <button className="btn-primary" onClick={openCreate}>+ Tạo dự án</button>
        </div>
      </div>

      {/* KPI strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 14 }}>
        <KpiCard label="Tổng dự án" value={kpis.total} active={!quickFilter && !statusFilter} onClick={() => { setQuickFilter(''); setStatusFilter('') }} />
        <KpiCard label="Đang thi công" value={kpis.inProgress} color="#f59e0b" active={statusFilter === 'in_progress' && !quickFilter}
          onClick={() => { setQuickFilter(''); setStatusFilter(statusFilter === 'in_progress' ? '' : 'in_progress') }} />
        <KpiCard label="Trễ tiến độ" value={kpis.delayed} color="var(--red)" active={quickFilter === 'delayed'}
          onClick={() => setQuickFilter(quickFilter === 'delayed' ? '' : 'delayed')} />
        <KpiCard label="Thiếu vốn 30 ngày" value={kpis.cashGap} color="#f97316" active={quickFilter === 'cash_gap'}
          onClick={() => setQuickFilter(quickFilter === 'cash_gap' ? '' : 'cash_gap')} />
        <KpiCard label="Thiếu tiền trả công" value={kpis.laborDebt} color="#a78bfa" active={quickFilter === 'labor_debt'}
          onClick={() => setQuickFilter(quickFilter === 'labor_debt' ? '' : 'labor_debt')} />
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 260px', minWidth: 220 }}>
            <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text4)', fontSize: 13 }}>🔍</span>
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Tìm theo tên dự án, khách hàng, số điện thoại, địa chỉ"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select className="select" style={{ width: 160 }} value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
            <option value="">Mọi giai đoạn</option>
            {PROJECT_STAGE_OPTIONS.map((k) => <option key={k} value={k}>{PROJECT_STAGE_LABEL[k]}</option>)}
          </select>
          <select className="select" style={{ width: 150 }} value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
            <option value="">Mọi mức rủi ro</option>
            {Object.entries(RISK_LEVEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="select" style={{ width: 170 }} value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
            <option value="updated">Mới cập nhật</option>
            <option value="name">Tên A → Z</option>
            <option value="progress">Tiến độ cao nhất</option>
            <option value="delay">Trễ nhiều nhất</option>
            <option value="contract">Giá trị HĐ lớn nhất</option>
          </select>
          <div style={{ display: 'inline-flex', border: '1px solid var(--border2)', borderRadius: 8, overflow: 'hidden', marginLeft: 'auto' }}>
            <ViewToggle active={view === 'table'} onClick={() => changeView('table')} label="Bảng" icon="☰" />
            <ViewToggle active={view === 'cards'} onClick={() => changeView('cards')} label="Thẻ" icon="▦" />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }}>
          <Chip active={!statusFilter} onClick={() => setStatusFilter('')}>Tất cả ({projects.length})</Chip>
          {statuses.map((s) => (
            <Chip key={s.key} active={statusFilter === s.key} color={s.color} onClick={() => setStatusFilter(statusFilter === s.key ? '' : s.key)}>
              {s.name} ({statusCounts.get(s.key) || 0})
            </Chip>
          ))}
          {hasFilter && (
            <button className="btn-ghost" style={{ fontSize: 12, padding: '4px 10px', marginLeft: 'auto' }} onClick={clearFilters}>
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      <div style={{ fontSize: 12, color: 'var(--text3)', margin: '0 2px 8px' }}>
        {loading ? 'Đang tải...' : `Hiển thị ${filtered.length} / ${projects.length} dự án`}
      </div>

      {/* List */}
      {loading ? (
        <div className="card" style={{ padding: 0 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ padding: 16, borderTop: i ? '1px solid var(--border)' : 'none' }}>
              <div style={{ height: 12, width: '40%', background: 'var(--surface3)', borderRadius: 6, marginBottom: 8 }} />
              <div style={{ height: 10, width: '25%', background: 'var(--surface2)', borderRadius: 6 }} />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ padding: '40px 20px', textAlign: 'center' }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>🏗️</div>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>{projects.length ? 'Không có dự án phù hợp bộ lọc' : 'Chưa có dự án nào'}</div>
          <div style={{ fontSize: 12.5, color: 'var(--text3)', marginBottom: 14 }}>
            {projects.length ? 'Thử đổi từ khóa hoặc bỏ bớt bộ lọc.' : 'Tạo dự án đầu tiên để bắt đầu theo dõi tiến độ và chi phí.'}
          </div>
          {projects.length ? (
            <button className="btn-ghost" onClick={clearFilters}>Xóa bộ lọc</button>
          ) : (
            <button className="btn-primary" onClick={openCreate}>+ Tạo dự án</button>
          )}
        </div>
      ) : view === 'table' ? (
        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 920 }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                <Th>Dự án</Th>
                <Th>Trạng thái</Th>
                <Th style={{ width: 200 }}>Tiến độ</Th>
                <Th align="right">Giá trị HĐ</Th>
                <Th align="right">Chi phí thực tế</Th>
                <Th>Thời gian</Th>
                <Th style={{ width: 92 }}>{' '}</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const st = statusMap.get(p.status)
                const costOver = p.contract_value != null && p.cost_actual != null && p.cost_actual > p.contract_value
                return (
                  <tr key={p.id} className="proj-row" style={{ borderTop: '1px solid var(--border)' }} onClick={() => openProject(p)}>
                    <Td>
                      <div style={{ fontWeight: 700, color: 'var(--text)' }}>{p.project_name || '(Chưa đặt tên)'}</div>
                      <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>
                        {p.customer?.full_name || '(Không tên)'} · {p.customer?.phone_number}
                      </div>
                      {p.address && <div style={{ fontSize: 12, color: 'var(--text4)' }}>📍 {p.address}</div>}
                      <WarningChips p={p} />
                    </Td>
                    <Td>
                      <StatusBadge name={st?.name || PROJECT_STATUS_LABEL[p.status] || p.status} color={st?.color || projectStatusColor(p.status)} />
                      <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 5 }}>{projectStageLabel(p.stage)}</div>
                      {p.risk_level && (
                        <div style={{ fontSize: 11.5, marginTop: 2, color: RISK_LEVEL_COLOR[p.risk_level] || 'var(--text3)' }}>
                          Rủi ro {String(RISK_LEVEL_LABEL[p.risk_level] || p.risk_level).toLowerCase()}
                        </div>
                      )}
                    </Td>
                    <Td><ProgressBar planned={p.progress_planned_percent} actual={p.progress_actual_percent} delay={p.delay_days} /></Td>
                    <Td align="right"><span style={{ fontWeight: 600 }}>{formatMoneyShort(p.contract_value)}</span></Td>
                    <Td align="right">
                      <span style={{ fontWeight: 600, color: costOver ? 'var(--red)' : undefined }}>{formatMoneyShort(p.cost_actual)}</span>
                      {p.cost_committed != null && (
                        <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>Cam kết {formatMoneyShort(p.cost_committed)}</div>
                      )}
                    </Td>
                    <Td>
                      <div style={{ fontSize: 12.5 }}>{formatDateVi(p.start_date)} → {formatDateVi(p.expected_end_date)}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text4)', marginTop: 2 }}>Cập nhật {formatDateVi(p.updated_at)}</div>
                    </Td>
                    <Td>
                      <RowActions onEdit={() => openEdit(p)} onDelete={() => setPendingDelete(p)} projectId={p.id} />
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
          {filtered.map((p) => {
            const st = statusMap.get(p.status)
            const costOver = p.contract_value != null && p.cost_actual != null && p.cost_actual > p.contract_value
            return (
              <div key={p.id} className="card proj-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }} onClick={() => openProject(p)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14.5, lineHeight: 1.3 }}>{p.project_name || '(Chưa đặt tên)'}</div>
                    <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 3 }}>
                      {p.customer?.full_name || '(Không tên)'} · {p.customer?.phone_number}
                    </div>
                  </div>
                  <RowActions onEdit={() => openEdit(p)} onDelete={() => setPendingDelete(p)} projectId={p.id} />
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <StatusBadge name={st?.name || PROJECT_STATUS_LABEL[p.status] || p.status} color={st?.color || projectStatusColor(p.status)} />
                  {p.stage && <span style={{ fontSize: 11.5, color: 'var(--text3)' }}>· {projectStageLabel(p.stage)}</span>}
                </div>
                <ProgressBar planned={p.progress_planned_percent} actual={p.progress_actual_percent} delay={p.delay_days} />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12 }}>
                  <div>
                    <div style={{ color: 'var(--text3)' }}>Giá trị HĐ</div>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>{formatMoneyShort(p.contract_value)}</div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text3)' }}>Chi phí thực tế</div>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: costOver ? 'var(--red)' : undefined }}>{formatMoneyShort(p.cost_actual)}</div>
                  </div>
                </div>
                <WarningChips p={p} />
                <div style={{ fontSize: 11.5, color: 'var(--text4)', borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>🗓 {formatDateVi(p.start_date)} → {formatDateVi(p.expected_end_date)}</span>
                  {p.address && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 140 }}>📍 {p.address}</span>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <ProjectDrawer
        open={drawerOpen}
        project={editing}
        statuses={statuses}
        onClose={() => setDrawerOpen(false)}
        onSaved={async () => { setDrawerOpen(false); await loadProjects() }}
      />

      <ConfirmDialog
        open={!!pendingDelete}
        title="Xóa dự án?"
        message={
          <>
            Dự án <b>{pendingDelete?.project_name || '(Chưa đặt tên)'}</b> cùng toàn bộ dữ liệu liên quan (nhật ký, kế hoạch, mốc tiến độ…) sẽ bị xóa.
            {' '}Thao tác này không hoàn tác được.
          </>
        }
        confirmLabel="Xóa dự án"
        danger
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  )
}

// ───────────────────────── Drawer: tạo / sửa ─────────────────────────

function ProjectDrawer({
  open, project, statuses, onClose, onSaved,
}: {
  open: boolean
  project: Project | null
  statuses: StatusOption[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [form, setForm] = useState<FormState>(emptyForm())
  const [customerLabel, setCustomerLabel] = useState('')
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({})
  const isEdit = !!project

  useEffect(() => {
    if (!open) return
    setErrors({})
    if (project) {
      setForm(mapProjectToForm(project))
      setCustomerLabel(`${project.customer?.full_name || '(Không tên)'} · ${project.customer?.phone_number || ''}`)
    } else {
      setForm(emptyForm())
      setCustomerLabel('')
    }
  }, [open, project])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, saving, onClose])

  function patch<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }))
  }

  function validate() {
    const e: Partial<Record<keyof FormState, string>> = {}
    if (!form.customer_id) e.customer_id = 'Vui lòng chọn khách hàng'
    if (!form.project_name.trim()) e.project_name = 'Nhập tên dự án để dễ tìm lại'
    if (form.start_date && form.expected_end_date && form.expected_end_date < form.start_date) {
      e.expected_end_date = 'Ngày kết thúc phải sau ngày bắt đầu'
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function submit() {
    if (!validate()) return
    setSaving(true)
    try {
      const res = await fetch(isEdit ? `/api/projects/${project!.id}` : '/api/projects', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formToPayload(form)),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || (isEdit ? 'Không cập nhật được dự án' : 'Không tạo được dự án'))
        return
      }
      const warnings: string[] = Array.isArray(j.warnings) ? j.warnings : []
      warnings.forEach((w) => toast.warning(String(w)))
      toast.success(isEdit ? 'Đã lưu thay đổi' : 'Đã tạo dự án')
      await onSaved()
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div
        onClick={() => !saving && onClose()}
        style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 300,
          opacity: open ? 1 : 0, pointerEvents: open ? 'auto' : 'none', transition: 'opacity .2s',
        }}
      />
      <aside
        aria-hidden={!open}
        style={{
          position: 'fixed', top: 0, right: 0, height: '100vh', width: 'min(560px, 100vw)', zIndex: 301,
          background: 'var(--surface)', borderLeft: '1px solid var(--border2)', boxShadow: 'var(--shadow-lg)',
          transform: open ? 'translateX(0)' : 'translateX(100%)', transition: 'transform .25s cubic-bezier(.4,0,.2,1)',
          display: 'flex', flexDirection: 'column',
        }}
      >
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>{isEdit ? 'Sửa thông tin dự án' : 'Tạo dự án mới'}</div>
            {isEdit && <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>{project?.project_name}</div>}
          </div>
          <button className="icon-btn" onClick={() => !saving && onClose()} title="Đóng (Esc)" style={{ fontSize: 18 }}>×</button>
        </div>

        {open && (
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
            <FormSection title="Thông tin chung">
              <Field label="Khách hàng" required error={errors.customer_id} full>
                <CustomerPicker
                  value={form.customer_id}
                  label={customerLabel}
                  onChange={(id, label) => { patch('customer_id', id); setCustomerLabel(label) }}
                />
              </Field>
              <Field label="Tên dự án" required error={errors.project_name} full>
                <input className="input" value={form.project_name} onChange={(e) => patch('project_name', e.target.value)} placeholder="VD: Nhà phố anh Nam - Cầu Giấy" />
              </Field>
              <Field label="Địa chỉ công trình" full>
                <input className="input" value={form.address} onChange={(e) => patch('address', e.target.value)} />
              </Field>
              <Field label="Loại công trình">
                <select className="select" value={form.house_type} onChange={(e) => patch('house_type', e.target.value)}>
                  <option value="">(Chưa chọn)</option>
                  {HOUSE_TYPE_OPTIONS.map((k) => <option key={k} value={k}>{HOUSE_TYPE_LABEL[k]}</option>)}
                  {form.house_type && !HOUSE_TYPE_LABEL[form.house_type] && <option value={form.house_type}>{form.house_type}</option>}
                </select>
              </Field>
              <Field label="Số tầng">
                <input className="input" type="number" min={0} value={form.floors} onChange={(e) => patch('floors', e.target.value)} />
              </Field>
              <Field label="Diện tích sàn (m²)">
                <input className="input" inputMode="decimal" value={form.floor_area} onChange={(e) => patch('floor_area', e.target.value)} />
              </Field>
            </FormSection>

            <FormSection title="Trạng thái & thời gian">
              <Field label="Trạng thái">
                <select className="select" value={form.status} onChange={(e) => patch('status', e.target.value)}>
                  {statuses.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
                  {!statuses.some((s) => s.key === form.status) && <option value={form.status}>{form.status}</option>}
                </select>
              </Field>
              <Field label="Giai đoạn">
                <select className="select" value={form.stage} onChange={(e) => patch('stage', e.target.value)}>
                  <option value="">(Chưa chọn)</option>
                  {PROJECT_STAGE_OPTIONS.map((k) => <option key={k} value={k}>{PROJECT_STAGE_LABEL[k]}</option>)}
                  {form.stage && !PROJECT_STAGE_LABEL[form.stage] && <option value={form.stage}>{form.stage}</option>}
                </select>
              </Field>
              <Field label="Ngày khởi công">
                <input className="input" type="date" value={form.start_date} onChange={(e) => patch('start_date', e.target.value)} />
              </Field>
              <Field label="Ngày dự kiến hoàn thành" error={errors.expected_end_date}>
                <input className="input" type="date" value={form.expected_end_date} onChange={(e) => patch('expected_end_date', e.target.value)} />
              </Field>
            </FormSection>

            <FormSection title="Tài chính">
              <Field label="Giá trị hợp đồng">
                <MoneyInput value={form.contract_value} onChange={(v) => patch('contract_value', v)} />
              </Field>
              <Field label="Ngân sách dự kiến">
                <MoneyInput value={form.estimated_budget} onChange={(v) => patch('estimated_budget', v)} />
              </Field>
              <Field label="Ngân sách gốc (baseline)">
                <MoneyInput value={form.budget_baseline} onChange={(v) => patch('budget_baseline', v)} />
              </Field>
            </FormSection>

            <FormSection title="Ghi chú">
              <Field label="Ghi chú" full>
                <textarea className="input" rows={3} value={form.notes} onChange={(e) => patch('notes', e.target.value)} />
              </Field>
            </FormSection>
          </div>
        )}

        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn-ghost" onClick={onClose} disabled={saving}>Hủy</button>
          <button className="btn-primary" onClick={submit} disabled={saving}>
            {saving ? 'Đang lưu...' : isEdit ? 'Lưu thay đổi' : 'Tạo dự án'}
          </button>
        </div>
      </aside>
    </>
  )
}

function CustomerPicker({ value, label, onChange }: { value: string; label: string; onChange: (id: string, label: string) => void }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<CustomerOption[]>([])
  const [searching, setSearching] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const t = setTimeout(async () => {
      setSearching(true)
      try {
        const qs = new URLSearchParams({ limit: '20' })
        if (query.trim()) qs.set('search', query.trim())
        const res = await fetch(`/api/customers?${qs.toString()}`, { cache: 'no-store' })
        const j = await res.json().catch(() => ({}))
        setOptions(Array.isArray(j.data) ? j.data : [])
      } finally {
        setSearching(false)
      }
    }, 250)
    return () => clearTimeout(t)
  }, [query, open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  return (
    <div ref={boxRef} style={{ position: 'relative' }}>
      <input
        className="input"
        value={open ? query : label}
        placeholder={value ? label : 'Gõ tên hoặc số điện thoại để tìm khách hàng'}
        onFocus={() => { setOpen(true); setQuery('') }}
        onChange={(e) => setQuery(e.target.value)}
      />
      {open && (
        <div
          style={{
            position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 10,
            background: 'var(--surface)', border: '1px solid var(--border2)', borderRadius: 8,
            boxShadow: 'var(--shadow-lg)', maxHeight: 260, overflowY: 'auto',
          }}
        >
          {searching && <div style={{ padding: '8px 12px', fontSize: 12, color: 'var(--text3)' }}>Đang tìm...</div>}
          {!searching && options.length === 0 && (
            <div style={{ padding: '10px 12px', fontSize: 12, color: 'var(--text3)' }}>
              Không tìm thấy khách hàng. <Link href="/customers/create" style={{ color: 'var(--accent)' }}>Tạo khách mới</Link>
            </div>
          )}
          {options.map((c) => {
            const text = `${c.full_name || '(Không tên)'} · ${c.phone_number}`
            return (
              <button
                key={c.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onChange(c.id, text); setOpen(false) }}
                style={{
                  display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', fontSize: 13,
                  background: c.id === value ? 'var(--accent-dim)' : 'transparent', border: 'none',
                  color: 'var(--text)', cursor: 'pointer', borderBottom: '1px solid var(--border)',
                }}
              >
                <div style={{ fontWeight: 600 }}>{c.full_name || '(Không tên)'}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{c.phone_number}</div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function MoneyInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const digits = String(value || '').replace(/\D/g, '')
  const display = digits ? Number(digits).toLocaleString('vi-VN') : ''
  return (
    <div style={{ position: 'relative' }}>
      <input
        className="input"
        inputMode="numeric"
        value={display}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
        style={{ paddingRight: 30, fontVariantNumeric: 'tabular-nums' }}
      />
      <span style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 12, color: 'var(--text4)' }}>đ</span>
      {digits && <div style={{ fontSize: 11, color: 'var(--text4)', marginTop: 3 }}>≈ {formatMoneyShort(Number(digits))}</div>}
    </div>
  )
}

// ───────────────────────── Small UI pieces ─────────────────────────

function ConfirmDialog({
  open, title, message, confirmLabel, danger, onCancel, onConfirm,
}: {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel: string
  danger?: boolean
  onCancel: () => void
  onConfirm: () => Promise<void> | void
}) {
  const [busy, setBusy] = useState(false)
  if (!open) return null
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 400, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={() => !busy && onCancel()}>
      <div className="card" style={{ width: 'min(440px, 100%)', padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 8 }}>{title}</div>
        <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.6, marginBottom: 18 }}>{message}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn-ghost" onClick={onCancel} disabled={busy}>Hủy</button>
          <button
            className="btn-primary"
            disabled={busy}
            style={danger ? { background: 'var(--red)', borderColor: 'var(--red)' } : undefined}
            onClick={async () => { setBusy(true); try { await onConfirm() } finally { setBusy(false) } }}
          >
            {busy ? 'Đang xử lý...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

function KpiCard({ label, value, color, active, onClick }: { label: string; value: number; color?: string; active?: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card"
      style={{
        padding: '12px 14px', textAlign: 'left', cursor: 'pointer', margin: 0,
        borderColor: active ? (color || 'var(--accent)') : undefined,
        boxShadow: active ? `0 0 0 1px ${color || 'var(--accent)'}` : undefined,
        background: 'var(--surface)', color: 'inherit', font: 'inherit',
      }}
    >
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color: value > 0 && color ? color : 'var(--text)', lineHeight: 1.1 }}>{value}</div>
    </button>
  )
}

function Chip({ active, color, onClick, children }: { active?: boolean; color?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="chip"
      onClick={onClick}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 11px', borderRadius: 999, fontSize: 12,
        cursor: 'pointer', fontWeight: active ? 600 : 500,
        border: `1px solid ${active ? (color || 'var(--accent)') : 'var(--border2)'}`,
        background: active ? `${color || '#6366f1'}22` : 'transparent',
        color: active ? 'var(--text)' : 'var(--text3)',
      }}
    >
      {color && <span style={{ width: 7, height: 7, borderRadius: '50%', background: color }} />}
      {children}
    </button>
  )
}

function ViewToggle({ active, onClick, label, icon }: { active: boolean; onClick: () => void; label: string; icon: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Xem dạng ${label.toLowerCase()}`}
      style={{
        padding: '6px 12px', fontSize: 12.5, border: 'none', cursor: 'pointer',
        background: active ? 'var(--accent-dim)' : 'transparent',
        color: active ? 'var(--text)' : 'var(--text3)', fontWeight: active ? 600 : 500,
      }}
    >
      {icon} {label}
    </button>
  )
}

function StatusBadge({ name, color }: { name: string; color: string }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 9px', borderRadius: 999, fontSize: 11.5, fontWeight: 600,
      color, background: `${color}1f`, border: `1px solid ${color}55`, whiteSpace: 'nowrap',
    }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: color }} />
      {name}
    </span>
  )
}

function ProgressBar({ planned, actual, delay }: { planned: number | null; actual: number | null; delay: number | null }) {
  const clamp = (v: number | null) => (v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(100, Number(v))))
  const pl = clamp(planned)
  const ac = clamp(actual)
  const behind = pl != null && ac != null && ac < pl
  const late = Number(delay || 0) > 0
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 4 }}>
        <span style={{ fontWeight: 700 }}>{ac != null ? `${ac}%` : '—'}</span>
        <span style={{ color: 'var(--text3)' }}>KH {pl != null ? `${pl}%` : '—'}</span>
      </div>
      <div style={{ position: 'relative', height: 6, borderRadius: 99, background: 'var(--surface3)', overflow: 'hidden' }}>
        {pl != null && <div style={{ position: 'absolute', inset: 0, width: `${pl}%`, background: 'rgba(148,163,184,0.35)' }} />}
        {ac != null && <div style={{ position: 'absolute', inset: 0, width: `${ac}%`, borderRadius: 99, background: behind || late ? '#f97316' : 'var(--green)' }} />}
      </div>
      {late && <div style={{ fontSize: 11, color: 'var(--red)', marginTop: 3 }}>Trễ {delay} ngày</div>}
    </div>
  )
}

function WarningChips({ p }: { p: Project }) {
  const chips: { text: string; color: string }[] = []
  if (hasCashGap(p)) chips.push({ text: `Thiếu vốn ${formatMoneyShort(Math.abs(Number(p.latest_cashflow_gap_30d)))}`, color: '#ef4444' })
  if (hasLaborDebt(p)) {
    const s = p.labor_finance_summary!
    chips.push({
      text: s.warning_state === 'missing' ? 'Thiếu tiền trả công' : 'Sắp thiếu tiền trả công',
      color: s.warning_state === 'missing' ? '#ef4444' : '#f59e0b',
    })
  }
  if (!chips.length) return null
  return (
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
      {chips.map((c) => (
        <span key={c.text} style={{ fontSize: 11, padding: '1px 8px', borderRadius: 999, color: c.color, background: `${c.color}18`, border: `1px solid ${c.color}44` }}>
          ⚠ {c.text}
        </span>
      ))}
    </div>
  )
}

function RowActions({ onEdit, onDelete, projectId }: { onEdit: () => void; onDelete: () => void; projectId: string }) {
  return (
    <div style={{ display: 'flex', gap: 2, justifyContent: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
      <Link className="icon-btn" href={`/projects/${projectId}/investor`} title="Báo cáo chủ đầu tư">📄</Link>
      <button className="icon-btn" onClick={onEdit} title="Sửa thông tin">✎</button>
      <button className="icon-btn danger" onClick={onDelete} title="Xóa dự án">🗑</button>
    </div>
  )
}

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text3)', marginBottom: 10 }}>
        {title}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>{children}</div>
    </div>
  )
}

function Field({ label, children, full = false, required, error }: { label: string; children: ReactNode; full?: boolean; required?: boolean; error?: string }) {
  return (
    <div style={full ? { gridColumn: '1 / -1' } : undefined}>
      <label style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginBottom: 5, fontWeight: 500 }}>
        {label}{required && <span style={{ color: 'var(--red)' }}> *</span>}
      </label>
      {children}
      {error && <div style={{ fontSize: 11.5, color: 'var(--red)', marginTop: 4 }}>{error}</div>}
    </div>
  )
}

function Th({ children, align, style }: { children: ReactNode; align?: 'left' | 'right'; style?: CSSProperties }) {
  return (
    <th style={{ textAlign: align || 'left', padding: '10px 14px', fontSize: 11.5, color: 'var(--text3)', fontWeight: 700, whiteSpace: 'nowrap', ...style }}>
      {children}
    </th>
  )
}

function Td({ children, align }: { children: ReactNode; align?: 'left' | 'right' }) {
  return <td style={{ verticalAlign: 'top', padding: '12px 14px', fontSize: 13, textAlign: align || 'left' }}>{children}</td>
}
