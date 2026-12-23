'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  formatDateVi,
  formatMoneyShort,
  projectStageLabel,
  projectStatusColor,
  projectStatusLabel,
  riskLevelLabel,
  RISK_LEVEL_COLOR,
} from '@/lib/project-labels'

export type ProjectHeaderData = {
  id: string
  project_name: string | null
  address: string | null
  status: string
  stage: string | null
  risk_level: string | null
  contract_value: number | null
  cost_actual: number | null
  progress_planned_percent: number | null
  progress_actual_percent: number | null
  delay_days: number | null
  start_date: string | null
  expected_end_date: string | null
  customer?: { id: string; full_name: string | null; phone_number: string } | null
  status_meta?: { status_name: string; color_hex: string | null } | null
}

type ProjectShellContextValue = {
  projectId: string
  project: ProjectHeaderData | null
  reload: () => Promise<void>
}

const ProjectShellContext = createContext<ProjectShellContextValue | null>(null)

/** Dữ liệu dự án dùng chung cho các tab bên trong khung dự án. */
export function useProjectShell() {
  return useContext(ProjectShellContext)
}

type TabDef = { key: string; label: string; href: string; match: (path: string) => boolean }

function buildTabs(base: string): TabDef[] {
  const starts = (seg: string) => (path: string) => path === `${base}/${seg}` || path.startsWith(`${base}/${seg}/`)
  return [
    { key: 'overview', label: 'Tổng quan', href: `${base}/overview`, match: starts('overview') },
    { key: 'planning', label: 'Kế hoạch', href: `${base}/planning`, match: starts('planning') },
    { key: 'operations', label: 'Vận hành', href: `${base}/operations`, match: starts('operations') },
    { key: 'materials', label: 'Vật tư', href: `${base}/materials`, match: starts('materials') },
    { key: 'diary', label: 'Nhật ký', href: `${base}/diary`, match: starts('diary') },
    { key: 'site-issues', label: 'Lỗi hiện trường', href: `${base}/site-issues`, match: starts('site-issues') },
    { key: 'labor', label: 'Nhân công', href: `${base}/labor`, match: starts('labor') },
    { key: 'investor', label: 'Báo cáo chủ đầu tư', href: `${base}/investor`, match: starts('investor') },
  ]
}

function buildDiarySubTabs(base: string): TabDef[] {
  return [
    { key: 'entry', label: 'Nhập nhật ký', href: `${base}/diary`, match: (p) => p === `${base}/diary` },
    { key: 'view', label: 'Dòng thời gian', href: `${base}/diary/view`, match: (p) => p.startsWith(`${base}/diary/view`) },
    { key: 'report', label: 'Báo cáo nhật ký', href: `${base}/diary/report`, match: (p) => p.startsWith(`${base}/diary/report`) },
  ]
}

function buildPlanningSubTabs(base: string): TabDef[] {
  return [
    { key: 'milestones', label: 'Tiến độ', href: `${base}/planning`, match: (p) => p === `${base}/planning` },
    { key: 'resources', label: 'Vật tư & nhân công', href: `${base}/planning/resources`, match: (p) => p.startsWith(`${base}/planning/resources`) },
  ]
}

function clampPercent(v: number | null | undefined) {
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  return Math.max(0, Math.min(100, n))
}

function Badge({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '2px 9px', borderRadius: 999, fontSize: 11.5, fontWeight: 600,
        color, background: `${color}1f`, border: `1px solid ${color}55`, whiteSpace: 'nowrap',
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: color }} />
      {children}
    </span>
  )
}

function ProgressBlock({ planned, actual, delay }: { planned: number | null; actual: number | null; delay: number | null }) {
  const behind = planned != null && actual != null && actual < planned
  const actualColor = behind ? 'var(--orange, #f97316)' : 'var(--green)'
  return (
    <div style={{ minWidth: 220 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text3)', marginBottom: 5 }}>
        <span>Tiến độ</span>
        <span>
          <b style={{ color: 'var(--text)' }}>{actual != null ? `${actual}%` : '-'}</b>
          {' '}/ kế hoạch {planned != null ? `${planned}%` : '-'}
        </span>
      </div>
      <div style={{ position: 'relative', height: 8, borderRadius: 99, background: 'var(--surface3)', overflow: 'hidden' }}>
        {planned != null && (
          <div style={{ position: 'absolute', inset: 0, width: `${planned}%`, background: 'rgba(148,163,184,0.35)' }} />
        )}
        {actual != null && (
          <div style={{ position: 'absolute', inset: 0, width: `${actual}%`, background: actualColor, borderRadius: 99 }} />
        )}
      </div>
      <div style={{ fontSize: 11, marginTop: 5, color: Number(delay || 0) > 0 ? 'var(--red)' : 'var(--text3)' }}>
        {Number(delay || 0) > 0 ? `Trễ ${delay} ngày` : 'Đúng tiến độ'}
      </div>
    </div>
  )
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div style={{ minWidth: 110 }}>
      <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 3 }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, color: tone || 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
    </div>
  )
}

export default function ProjectShell({ projectId, children }: { projectId: string; children: ReactNode }) {
  const pathname = usePathname() || ''
  const [project, setProject] = useState<ProjectHeaderData | null>(null)
  const [loadError, setLoadError] = useState('')

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${projectId}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setLoadError(String(json?.error || 'Không tải được dự án'))
        return
      }
      setLoadError('')
      setProject(json.data || null)
    } catch {
      setLoadError('Không tải được dự án')
    }
  }, [projectId])

  useEffect(() => { void reload() }, [reload])

  const base = `/projects/${projectId}`
  const tabs = buildTabs(base)
  const inDiary = pathname === `${base}/diary` || pathname.startsWith(`${base}/diary/`)
  const inPlanning = pathname === `${base}/planning` || pathname.startsWith(`${base}/planning/`)
  const inInvestor = pathname.startsWith(`${base}/investor`)

  const planned = clampPercent(project?.progress_planned_percent)
  const actual = clampPercent(project?.progress_actual_percent)
  const costOver = project?.contract_value != null && project?.cost_actual != null && project.cost_actual > project.contract_value
  const statusColor = projectStatusColor(project?.status, project?.status_meta?.color_hex)

  return (
    <ProjectShellContext.Provider value={{ projectId, project, reload }}>
      <style>{`
        .project-tab { transition: color .15s, border-color .15s, background .15s; }
        .project-tab:hover:not(.active) { color: var(--text) !important; background: var(--surface2); }
        .project-subtab:hover:not(.active) { color: var(--text) !important; }
        @media print {
          .project-shell-chrome { display: none !important; }
        }
      `}</style>

      <div className="project-shell-chrome">
        {/* Breadcrumb */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text3)', marginBottom: 8 }}>
          <Link href="/projects" style={{ color: 'var(--text3)', textDecoration: 'none' }}>Dự án</Link>
          <span>›</span>
          <span style={{ color: 'var(--text2)', fontWeight: 600 }}>{project?.project_name || 'Đang tải...'}</span>
        </div>

        {/* Header */}
        <div className="card" style={{ padding: '14px 16px', marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}>
          {loadError ? (
            <div style={{ color: 'var(--red)', fontSize: 13 }}>{loadError}</div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ minWidth: 0, flex: '1 1 320px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                  <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, lineHeight: 1.25 }}>
                    {project?.project_name || (project ? '(Chưa đặt tên dự án)' : '...')}
                  </h1>
                  {project && <Badge color={statusColor}>{projectStatusLabel(project.status, project.status_meta?.status_name)}</Badge>}
                  {project?.stage && <Badge color="#60a5fa">{projectStageLabel(project.stage)}</Badge>}
                  {project?.risk_level && (
                    <Badge color={RISK_LEVEL_COLOR[project.risk_level] || '#94a3b8'}>Rủi ro: {riskLevelLabel(project.risk_level)}</Badge>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text3)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                  {project?.customer && (
                    <Link href={`/customers/${project.customer.id}`} style={{ color: 'var(--text2)', textDecoration: 'none' }}>
                      👤 {project.customer.full_name || '(Không tên)'} · {project.customer.phone_number}
                    </Link>
                  )}
                  {project?.address && <span>📍 {project.address}</span>}
                  {project && (
                    <span>🗓 {formatDateVi(project.start_date)} → {formatDateVi(project.expected_end_date)}</span>
                  )}
                </div>
              </div>

              {project && (
                <div style={{ display: 'flex', gap: 22, alignItems: 'center', flexWrap: 'wrap' }}>
                  <ProgressBlock planned={planned} actual={actual} delay={project.delay_days} />
                  <Metric label="Giá trị hợp đồng" value={formatMoneyShort(project.contract_value)} />
                  <Metric label="Chi phí thực tế" value={formatMoneyShort(project.cost_actual)} tone={costOver ? 'var(--red)' : undefined} />
                  <Link className="btn-ghost" href={`/projects?edit=${projectId}`} style={{ alignSelf: 'center' }}>Sửa thông tin</Link>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tabs */}
        <div
          className="card"
          style={{
            position: 'sticky', top: 'var(--topbar-h, 56px)', zIndex: 20,
            padding: '0 8px', marginBottom: 14,
            borderTop: 'none', borderTopLeftRadius: 0, borderTopRightRadius: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
            overflowX: 'auto',
          }}
        >
          <nav style={{ display: 'flex', gap: 2 }}>
            {tabs.map((t) => {
              const active = t.match(pathname)
              return (
                <Link
                  key={t.key}
                  href={t.href}
                  className={`project-tab${active ? ' active' : ''}`}
                  style={{
                    padding: '11px 12px 9px',
                    fontSize: 13,
                    fontWeight: active ? 700 : 500,
                    color: active ? 'var(--accent-text, var(--accent))' : 'var(--text3)',
                    borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                    textDecoration: 'none',
                    whiteSpace: 'nowrap',
                    borderTopLeftRadius: 6, borderTopRightRadius: 6,
                  }}
                >
                  {t.label}
                </Link>
              )
            })}
          </nav>
          {inInvestor && (
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => window.print()}>In / Lưu PDF</button>
            </div>
          )}
        </div>

        {(inDiary || inPlanning) && (
          <div style={{ display: 'flex', gap: 4, marginTop: -6, marginBottom: 12 }}>
            {(inDiary ? buildDiarySubTabs(base) : buildPlanningSubTabs(base)).map((t) => {
              const active = t.match(pathname)
              return (
                <Link
                  key={t.key}
                  href={t.href}
                  className={`project-subtab${active ? ' active' : ''}`}
                  style={{
                    padding: '5px 12px', borderRadius: 999, fontSize: 12.5, textDecoration: 'none',
                    fontWeight: active ? 600 : 500,
                    color: active ? 'var(--text)' : 'var(--text3)',
                    background: active ? 'var(--surface3)' : 'transparent',
                    border: `1px solid ${active ? 'var(--border2)' : 'transparent'}`,
                  }}
                >
                  {t.label}
                </Link>
              )
            })}
          </div>
        )}
      </div>

      {children}
    </ProjectShellContext.Provider>
  )
}
