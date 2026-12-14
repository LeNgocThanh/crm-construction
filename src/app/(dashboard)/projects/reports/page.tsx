'use client'

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  PROJECT_STATUS_LABEL,
  RISK_LEVEL_COLOR,
  RISK_LEVEL_LABEL,
  formatDateVi,
  formatMoneyShort,
  houseTypeLabel,
  projectStatusColor,
  projectStatusLabel,
  riskLevelLabel,
} from '@/lib/project-labels'

/**
 * Tổng quan & báo cáo dự án (Đợt D): gộp "Dashboard dự án" và "Báo cáo dự án".
 * /projects/dashboard tự chuyển về trang này.
 */

type ReportRow = {
  id: string
  project_name: string | null
  status: string | null
  house_type: string | null
  floors: number | null
  floor_area: number | null
  contract_value: number | null
  budget_current: number | null
  cost_actual: number | null
  cost_committed: number | null
  progress_planned_percent: number | null
  progress_actual_percent: number | null
  delay_days: number | null
  risk_level: string | null
  expected_end_date: string | null
  customer: { id: string; full_name: string | null; phone_number: string | null } | null
  latest_diary_at: string | null
  latest_diary_title: string | null
  latest_progress_total: number | null
  diary_recent_ok: boolean
  progress_stalled: boolean
  capital_state: 'enough' | 'tight' | 'missing'
  gap_30d: number | null
  demand_30d: number | null
  supply_30d: number | null
  labor_finance_summary?: { payable_amount: number; cash_gap_for_payable: number; warning_state: string } | null
  asset_count: number
  warning_count: number
  warning_items: string[]
  upcoming_milestone?: { milestone_name: string; due_date?: string | null; status_key?: string | null } | null
  completed_milestone?: { milestone_name: string; completed_at?: string | null } | null
}

type Summary = {
  total_projects: number
  in_progress_count: number
  completed_count: number
  paused_count: number
  contract_total: number
  budget_current_total: number
  cost_actual_total: number
  warning_projects_count: number
  delay_projects_count: number
  capital_missing_count: number
  capital_tight_count: number
  diary_missing_count: number
  labor_missing_count: number
}

type Breakdown = {
  by_status: Array<{ status: string; count: number; contract_value: number }>
  by_risk_level: Array<{ risk_level: string; count: number }>
  top_warning_projects: ReportRow[]
  top_capital_gap_projects: ReportRow[]
}

type Filters = { status: string; house_type: string; risk_level: string; capital_state: string; issue_only: boolean }
const EMPTY_FILTERS: Filters = { status: '', house_type: '', risk_level: '', capital_state: '', issue_only: false }

const CAPITAL_STATE: Record<string, { label: string; color: string }> = {
  missing: { label: 'Thiếu vốn', color: '#ef4444' },
  tight: { label: 'Sắp thiếu vốn', color: '#f59e0b' },
  enough: { label: 'Đủ vốn', color: '#22c55e' },
}

export default function ProjectReportsPage() {
  const router = useRouter()
  const [rows, setRows] = useState<ReportRow[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [breakdown, setBreakdown] = useState<Breakdown | null>(null)
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      const qs = new URLSearchParams({ limit: '400' })
      if (filters.status) qs.set('status', filters.status)
      if (filters.house_type) qs.set('house_type', filters.house_type)
      if (filters.risk_level) qs.set('risk_level', filters.risk_level)
      if (filters.capital_state) qs.set('capital_state', filters.capital_state)
      if (filters.issue_only) qs.set('issue_only', '1')
      const res = await fetch(`/api/projects/reports?${qs.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (cancelled) return
      setRows(Array.isArray(json?.data) ? json.data : [])
      setSummary(json?.summary || null)
      setBreakdown(json?.breakdown || null)
      setLoading(false)
    }
    void load()
    return () => { cancelled = true }
  }, [filters])

  const houseTypeOptions = useMemo(() => {
    const set = new Set<string>()
    rows.forEach((r) => { if (r.house_type) set.add(r.house_type) })
    if (filters.house_type) set.add(filters.house_type)
    return Array.from(set).sort((a, b) => houseTypeLabel(a).localeCompare(houseTypeLabel(b), 'vi'))
  }, [rows, filters.house_type])

  const topLaborDebt = useMemo(() => [...rows]
    .filter((r) => Number(r.labor_finance_summary?.payable_amount || 0) > 0)
    .sort((a, b) => Number(b.labor_finance_summary?.payable_amount || 0) - Number(a.labor_finance_summary?.payable_amount || 0))
    .slice(0, 5), [rows])

  const hasFilter = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS)
  const setF = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((p) => ({ ...p, [k]: v }))
  const costPct = summary && summary.contract_total > 0 ? Math.round((summary.cost_actual_total / summary.contract_total) * 100) : null
  const statusTotal = (breakdown?.by_status || []).reduce((s, x) => s + x.count, 0)

  return (
    <div className="fade-up">
      <style>{`
        .rp-row { cursor: pointer; transition: background .12s; }
        .rp-row:hover { background: var(--surface2); }
        .rp-item { display: block; padding: 9px 0; border-bottom: 1px solid var(--border); color: inherit; text-decoration: none; }
        .rp-item:last-child { border-bottom: none; }
        .rp-item:hover .rp-name { color: var(--accent); }
      `}</style>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Tổng quan & báo cáo dự án</h1>
          <div style={{ marginTop: 2, fontSize: 12.5, color: 'var(--text3)' }}>
            Tiến độ, tài chính và cảnh báo vận hành trên toàn bộ danh mục dự án
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link className="btn-ghost" href="/projects">Danh sách dự án</Link>
          <Link className="btn-ghost" href="/projects/diary-manager">Giám sát nhật ký</Link>
        </div>
      </div>

      {/* Bộ lọc */}
      <div className="card" style={{ padding: 12, marginBottom: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="select" style={{ width: 170 }} value={filters.status} onChange={(e) => setF('status', e.target.value)}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(PROJECT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="select" style={{ width: 160 }} value={filters.house_type} onChange={(e) => setF('house_type', e.target.value)}>
          <option value="">Mọi loại công trình</option>
          {houseTypeOptions.map((x) => <option key={x} value={x}>{houseTypeLabel(x)}</option>)}
        </select>
        <select className="select" style={{ width: 150 }} value={filters.risk_level} onChange={(e) => setF('risk_level', e.target.value)}>
          <option value="">Mọi mức rủi ro</option>
          {Object.entries(RISK_LEVEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="select" style={{ width: 160 }} value={filters.capital_state} onChange={(e) => setF('capital_state', e.target.value)}>
          <option value="">Mọi tình trạng vốn</option>
          <option value="enough">Đủ vốn</option>
          <option value="tight">Sắp thiếu vốn</option>
          <option value="missing">Thiếu vốn</option>
        </select>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
          <input type="checkbox" checked={filters.issue_only} onChange={(e) => setF('issue_only', e.target.checked)} />
          Chỉ dự án có cảnh báo
        </label>
        {hasFilter && (
          <button className="btn-ghost" style={{ fontSize: 12, marginLeft: 'auto' }} onClick={() => setFilters(EMPTY_FILTERS)}>Xóa bộ lọc</button>
        )}
      </div>

      {loading && !summary ? <div className="card" style={{ padding: 20 }}>Đang tải báo cáo...</div> : null}

      {summary ? (
        <div style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
          {/* Chỉ số */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12, marginBottom: 12 }}>
            <KpiGroup title="Danh mục dự án">
              <Kpi label="Tổng dự án" value={summary.total_projects} />
              <Kpi label="Đang thi công" value={summary.in_progress_count} color="#f59e0b" />
              <Kpi label="Hoàn thành" value={summary.completed_count} color="#22c55e" />
              <Kpi label="Tạm dừng" value={summary.paused_count} color="#a78bfa" />
            </KpiGroup>
            <KpiGroup title="Tài chính">
              <Kpi label="Giá trị hợp đồng" value={formatMoneyShort(summary.contract_total)} />
              <Kpi label="Ngân sách hiện tại" value={formatMoneyShort(summary.budget_current_total)} />
              <Kpi
                label="Chi phí thực tế"
                value={formatMoneyShort(summary.cost_actual_total)}
                sub={costPct != null ? `${costPct}% giá trị HĐ` : undefined}
                color={costPct != null && costPct > 100 ? '#ef4444' : undefined}
              />
            </KpiGroup>
            <KpiGroup title="Cảnh báo">
              <Kpi label="Có cảnh báo" value={summary.warning_projects_count} color="#f97316" alert />
              <Kpi label="Trễ tiến độ" value={summary.delay_projects_count} color="#ef4444" alert />
              <Kpi label="Thiếu vốn 30 ngày" value={summary.capital_missing_count} color="#ef4444" alert
                sub={summary.capital_tight_count ? `+${summary.capital_tight_count} sắp thiếu` : undefined} />
              <Kpi label="Thiếu nhật ký 3 ngày" value={summary.diary_missing_count} color="#f59e0b" alert />
              <Kpi label="Thiếu tiền trả công" value={summary.labor_missing_count} color="#a78bfa" alert />
            </KpiGroup>
          </div>

          {/* Phân tích */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginBottom: 12 }}>
            <Panel title="Phân bổ theo trạng thái">
              {(breakdown?.by_status || []).length === 0 ? <Empty>Chưa có dữ liệu.</Empty> : (breakdown?.by_status || []).map((s) => {
                const color = projectStatusColor(s.status)
                const pct = statusTotal ? (s.count / statusTotal) * 100 : 0
                return (
                  <div key={s.status} style={{ marginBottom: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                      <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: color, marginRight: 6 }} />{projectStatusLabel(s.status)}</span>
                      <span><b>{s.count}</b> <span style={{ color: 'var(--text3)' }}>· {formatMoneyShort(s.contract_value)}</span></span>
                    </div>
                    <div style={{ height: 6, borderRadius: 99, background: 'var(--surface3)', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 99 }} />
                    </div>
                  </div>
                )
              })}
            </Panel>

            <Panel title="Nhiều cảnh báo nhất">
              {(breakdown?.top_warning_projects || []).length === 0 ? <Empty>Không có dự án cảnh báo.</Empty> : (breakdown?.top_warning_projects || []).map((r) => (
                <Link key={r.id} href={`/projects/${r.id}/overview`} className="rp-item">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span className="rp-name" style={{ fontWeight: 600, fontSize: 13 }}>{r.project_name || 'Dự án'}</span>
                    <span style={{ fontSize: 12, color: '#f97316', fontWeight: 700, whiteSpace: 'nowrap' }}>{r.warning_count} cảnh báo</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text3)', marginTop: 2 }}>{r.warning_items.slice(0, 2).join(' · ') || '—'}</div>
                </Link>
              ))}
            </Panel>

            <Panel title="Thiếu vốn 30 ngày">
              {(breakdown?.top_capital_gap_projects || []).length === 0 ? <Empty>Không có dự án thiếu vốn.</Empty> : (breakdown?.top_capital_gap_projects || []).map((r) => (
                <Link key={r.id} href={`/projects/${r.id}/overview`} className="rp-item">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span className="rp-name" style={{ fontWeight: 600, fontSize: 13 }}>{r.project_name || 'Dự án'}</span>
                    <span style={{ fontSize: 12.5, color: '#ef4444', fontWeight: 700, whiteSpace: 'nowrap' }}>{formatMoneyShort(r.gap_30d)}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text3)', marginTop: 2 }}>Cần {formatMoneyShort(r.demand_30d)} · có {formatMoneyShort(r.supply_30d)}</div>
                </Link>
              ))}
            </Panel>

            <Panel title="Nợ công nhiều nhất" action={<Link className="btn-ghost" style={{ fontSize: 11.5, padding: '2px 8px' }} href="/labor/payments">Thanh toán công</Link>}>
              {topLaborDebt.length === 0 ? <Empty>Chưa có dự án nợ công.</Empty> : topLaborDebt.map((r) => {
                const st = r.labor_finance_summary?.warning_state
                const color = st === 'missing' ? '#ef4444' : st === 'tight' ? '#f59e0b' : '#22c55e'
                return (
                  <Link key={r.id} href={`/labor/payments?project_id=${r.id}`} className="rp-item">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span className="rp-name" style={{ fontWeight: 600, fontSize: 13 }}>{r.project_name || 'Dự án'}</span>
                      <span style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap' }}>{formatMoneyShort(r.labor_finance_summary?.payable_amount)}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color, marginTop: 2 }}>
                      {st === 'missing' ? 'Thiếu tiền trả công' : st === 'tight' ? 'Sắp thiếu tiền trả công' : 'Đủ tiền trả công'}
                    </div>
                  </Link>
                )
              })}
            </Panel>
          </div>

          {/* Bảng chi tiết */}
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px solid var(--border)' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Bảng chi tiết</div>
                <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>Bấm vào dòng để mở dự án</div>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text3)' }}>{rows.length.toLocaleString('vi-VN')} dự án</div>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1280 }}>
                <thead>
                  <tr style={{ background: 'var(--surface2)' }}>
                    <th style={th}>Dự án</th>
                    <th style={th}>Trạng thái</th>
                    <th style={{ ...th, width: 170 }}>Tiến độ</th>
                    <th style={th}>Mốc gần nhất</th>
                    <th style={{ ...th, textAlign: 'right' }}>Giá trị HĐ</th>
                    <th style={{ ...th, textAlign: 'right' }}>Chi phí thực tế</th>
                    <th style={th}>Vốn 30 ngày</th>
                    <th style={{ ...th, textAlign: 'right' }}>Nợ công</th>
                    <th style={th}>Nhật ký</th>
                    <th style={th}>Cảnh báo</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const cap = CAPITAL_STATE[r.capital_state] || CAPITAL_STATE.enough
                    const actual = r.progress_actual_percent ?? r.latest_progress_total
                    const late = Number(r.delay_days || 0) > 0
                    const costOver = r.contract_value != null && r.cost_actual != null && r.cost_actual > r.contract_value
                    return (
                      <tr key={r.id} className="rp-row" style={{ borderTop: '1px solid var(--border)' }} onClick={() => router.push(`/projects/${r.id}/overview`)}>
                        <td style={td}>
                          <div style={{ fontWeight: 700 }}>{r.project_name || r.id.slice(0, 8)}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{r.customer?.full_name || r.customer?.phone_number || '-'}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text4)' }}>
                            {[r.house_type ? houseTypeLabel(r.house_type) : null, r.floors ? `${r.floors} tầng` : null, r.floor_area ? `${r.floor_area} m²` : null].filter(Boolean).join(' · ') || '-'}
                          </div>
                        </td>
                        <td style={td}>
                          <StatusPill status={r.status} />
                          {r.risk_level && <div style={{ fontSize: 11.5, marginTop: 4, color: RISK_LEVEL_COLOR[r.risk_level] || 'var(--text3)' }}>Rủi ro {riskLevelLabel(r.risk_level).toLowerCase()}</div>}
                        </td>
                        <td style={td}>
                          <MiniProgress planned={r.progress_planned_percent} actual={actual} late={late} />
                          {late && <div style={{ fontSize: 11, color: 'var(--red)', marginTop: 3 }}>Trễ {r.delay_days} ngày</div>}
                          {r.progress_stalled && <div style={{ fontSize: 11, color: '#f59e0b', marginTop: 2 }}>Tiến độ đứng yên</div>}
                        </td>
                        <td style={td}>
                          <div style={{ fontWeight: 600 }}>{r.upcoming_milestone?.milestone_name || r.completed_milestone?.milestone_name || '-'}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>
                            {r.upcoming_milestone?.due_date ? `Hạn ${formatDateVi(r.upcoming_milestone.due_date)}` : r.completed_milestone?.completed_at ? `Xong ${formatDateVi(r.completed_milestone.completed_at)}` : ''}
                          </div>
                        </td>
                        <td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{formatMoneyShort(r.contract_value)}</td>
                        <td style={{ ...td, textAlign: 'right', fontWeight: 600, color: costOver ? 'var(--red)' : undefined }}>{formatMoneyShort(r.cost_actual)}</td>
                        <td style={td}>
                          <div style={{ color: cap.color, fontWeight: 600 }}>{cap.label}</div>
                          {r.gap_30d != null && <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{Number(r.gap_30d) >= 0 ? '+' : '−'}{formatMoneyShort(Math.abs(Number(r.gap_30d)))}</div>}
                        </td>
                        <td style={{ ...td, textAlign: 'right' }}>
                          {Number(r.labor_finance_summary?.payable_amount || 0) > 0 ? formatMoneyShort(r.labor_finance_summary?.payable_amount) : <span style={{ color: 'var(--text4)' }}>—</span>}
                        </td>
                        <td style={td}>
                          <div>{formatDateVi(r.latest_diary_at)}</div>
                          {!r.diary_recent_ok && <div style={{ fontSize: 11, color: '#f59e0b' }}>Thiếu 3 ngày</div>}
                        </td>
                        <td style={td}>
                          {r.warning_items.length ? (
                            <div style={{ display: 'grid', gap: 3 }} title={r.warning_items.join('\n')}>
                              {r.warning_items.slice(0, 2).map((w) => <div key={w} style={{ fontSize: 11.5, color: '#f97316' }}>⚠ {w}</div>)}
                              {r.warning_items.length > 2 && <div style={{ fontSize: 11, color: 'var(--text3)' }}>+{r.warning_items.length - 2} cảnh báo khác</div>}
                            </div>
                          ) : <span style={{ fontSize: 11.5, color: 'var(--green)' }}>✓ Ổn</span>}
                        </td>
                      </tr>
                    )
                  })}
                  {!rows.length ? (
                    <tr><td style={{ ...td, textAlign: 'center', color: 'var(--text3)', padding: 24 }} colSpan={10}>Không có dự án phù hợp với bộ lọc.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function KpiGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="card" style={{ padding: 14, margin: 0 }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text3)', marginBottom: 10 }}>{title}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 12 }}>{children}</div>
    </div>
  )
}

function Kpi({ label, value, sub, color, alert }: { label: string; value: ReactNode; sub?: string; color?: string; alert?: boolean }) {
  const isZero = typeof value === 'number' && value === 0
  const c = alert ? (isZero ? 'var(--text)' : color) : color
  return (
    <div>
      <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: c || 'var(--text)', lineHeight: 1.25, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--text3)' }}>{sub}</div>}
    </div>
  )
}

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="card" style={{ padding: 14, margin: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{title}</div>
        {action}
      </div>
      {children}
    </div>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 12.5, color: 'var(--text3)', padding: '6px 0' }}>{children}</div>
}

function StatusPill({ status }: { status: string | null }) {
  const color = projectStatusColor(status)
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 9px', borderRadius: 999, fontSize: 11.5, fontWeight: 600,
      color, background: `${color}1f`, border: `1px solid ${color}55`, whiteSpace: 'nowrap',
    }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: color }} />
      {projectStatusLabel(status)}
    </span>
  )
}

function MiniProgress({ planned, actual, late }: { planned: number | null; actual: number | null; late: boolean }) {
  const clamp = (v: number | null) => (v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(100, Number(v))))
  const pl = clamp(planned)
  const ac = clamp(actual)
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 3 }}>
        <b>{ac != null ? `${ac}%` : '—'}</b>
        <span style={{ color: 'var(--text3)' }}>KH {pl != null ? `${pl}%` : '—'}</span>
      </div>
      <div style={{ position: 'relative', height: 5, borderRadius: 99, background: 'var(--surface3)', overflow: 'hidden' }}>
        {pl != null && <div style={{ position: 'absolute', inset: 0, width: `${pl}%`, background: 'rgba(148,163,184,0.35)' }} />}
        {ac != null && <div style={{ position: 'absolute', inset: 0, width: `${ac}%`, background: late ? '#f97316' : 'var(--green)', borderRadius: 99 }} />}
      </div>
    </div>
  )
}

const th: CSSProperties = { textAlign: 'left', padding: '10px 12px', fontSize: 11.5, color: 'var(--text3)', fontWeight: 700, whiteSpace: 'nowrap' }
const td: CSSProperties = { padding: '10px 12px', fontSize: 12.5, verticalAlign: 'top' }
