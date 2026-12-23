'use client'
// Kế hoạch › Vật tư & nhân công: danh sách kế hoạch bên trái, chi tiết kế hoạch đang chọn bên phải.
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { getProjectPlanDirectEditGuard } from '@/lib/projects/execution-axis'
import {
  Badge, Empty, NUM, ORANGE, PLAN_ROLE_OPTIONS, TD, TH,
  api, categoryLabel, executionStateMeta, executionStateReasons, fmtDate, fmtMoney, fmtQty,
  planRoleLabel, planScheduleMeta, planStatusMeta,
} from '@/components/project/planning/shared'
import { ItemDrawer, PlanDrawer, planToForm, type Lookups, type PlanFormInit } from '@/components/project/planning/PlanDrawers'

type Tab = 'items' | 'actual' | 'txns'
type ItemDrawerState = { kind: 'material' | 'labor'; item?: any } | null

const TXN_STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: 'Nháp', color: '#94a3b8' },
  posted: { label: 'Đã ghi sổ', color: '#22c55e' },
  cancelled: { label: 'Đã hủy', color: '#64748b' },
}

function planShortage(items: any[], planId: string) {
  const rows = items.filter((x) => x.plan_id === planId && x.resource_kind === 'material')
  const map = new Map<string, { planned: number; received: number }>()
  for (const r of rows) {
    const k = String(r.item_key || r.id)
    const prev = map.get(k) || { planned: 0, received: 0 }
    prev.planned += Number(r.quantity || 0)
    prev.received += Number(r.actual_received_qty || 0)
    map.set(k, prev)
  }
  const list = Array.from(map.values())
  return { total: list.length, shortage: list.filter((x) => x.received < x.planned).length }
}

export default function ProjectResourcePlansPage() {
  const params = useParams<{ id: string }>()
  const id = String(params?.id || '')
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState<any>(null)
  const [lookups, setLookups] = useState<Lookups>({ materials: [], trades: [], suppliers: [], subcontractors: [], milestones: [] })
  const [actual, setActual] = useState<any>(null)
  const [tab, setTab] = useState<Tab>('items')
  const [kindFilter, setKindFilter] = useState<'all' | 'material' | 'labor'>('all')
  const [planDrawer, setPlanDrawer] = useState<PlanFormInit | null>(null)
  const [itemDrawer, setItemDrawer] = useState<ItemDrawerState>(null)
  const [onlyOutOfPlan, setOnlyOutOfPlan] = useState(false)

  const selectedId = searchParams.get('plan') || ''
  const selectPlan = useCallback((planId: string) => {
    const sp = new URLSearchParams(searchParams.toString())
    if (planId) sp.set('plan', planId); else sp.delete('plan')
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false })
  }, [pathname, router, searchParams])

  const load = useCallback(async () => {
    if (!id) return
    const r = await api(`/api/projects/${id}/investor-view`)
    if (!r.ok) { setError(r.error || 'Không tải được dữ liệu dự án'); setLoading(false); return }
    setData(r.json?.data || null)
    setError('')
    setLoading(false)
  }, [id])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    let alive = true
    Promise.all([
      api('/api/settings/estimate/materials?active_only=true'),
      api('/api/labor/trades?active_only=true'),
      api('/api/settings/suppliers?active_only=true'),
      api('/api/subcontractors?active_only=true'),
    ]).then(([m, l, s, sub]) => {
      if (!alive) return
      const arr = (x: any) => (Array.isArray(x?.json?.data) ? x.json.data : [])
      setLookups((prev) => ({
        ...prev,
        materials: arr(m).map((x: any) => ({ material_key: String(x?.material_key || '').trim(), material_name: String(x?.material_name || '').trim(), unit: String(x?.unit || '').trim() })).filter((x: any) => x.material_key && x.material_name),
        trades: arr(l).map((x: any) => ({ id: String(x?.id || ''), trade_key: String(x?.trade_key || ''), trade_name: String(x?.trade_name || ''), unit_text: x?.unit_text || null })).filter((x: any) => x.id && x.trade_name),
        suppliers: arr(s).map((x: any) => ({ id: String(x?.id || ''), supplier_name: String(x?.supplier_name || ''), supplier_code: String(x?.supplier_code || '') })).filter((x: any) => x.id && x.supplier_name),
        subcontractors: arr(sub).map((x: any) => ({ id: String(x?.id || ''), supplier_name: String(x?.supplier_name || ''), supplier_code: String(x?.supplier_code || '') })).filter((x: any) => x.id && x.supplier_name),
      }))
    })
    return () => { alive = false }
  }, [])

  const axis = data?.execution_axis || {}
  const plans: any[] = useMemo(() => {
    const list = Array.isArray(data?.resources?.plans) ? [...data.resources.plans] : []
    return list.sort((a, b) => new Date(String(a?.planned_start_date || a?.created_at || 0)).getTime() - new Date(String(b?.planned_start_date || b?.created_at || 0)).getTime())
  }, [data])
  const items: any[] = Array.isArray(data?.resources?.items) ? data.resources.items : []
  const txns: any[] = Array.isArray(data?.resources?.inventory_transactions) ? data.resources.inventory_transactions : []
  const milestones: any[] = Array.isArray(data?.milestones) ? data.milestones : []

  useEffect(() => {
    setLookups((prev) => ({ ...prev, milestones: milestones.map((m: any) => ({ id: String(m.id), milestone_name: String(m.milestone_name || ''), status_key: String(m.status_key || '') })) }))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  const plan = plans.find((p) => p.id === selectedId) || plans.find((p) => p.is_active_material_plan) || plans[0] || null
  const planItems = items.filter((x) => x.plan_id === plan?.id)
  const shownItems = planItems.filter((x) => kindFilter === 'all' || x.resource_kind === kindFilter)
  const planTxns = txns.filter((x) => String(x?.reference_id || '') === String(plan?.id || ''))
  const guard = getProjectPlanDirectEditGuard(plan, axis)
  const kinds: string[] = Array.isArray(plan?.plan_kinds) ? plan.plan_kinds : []

  useEffect(() => {
    if (!plan?.id) { setActual(null); return }
    let alive = true
    setActual(null)
    api(`/api/projects/${id}/resource-plans/${plan.id}/actual-summary`).then((r) => { if (alive) setActual(r.ok ? r.json?.data || null : null) })
    return () => { alive = false }
  }, [id, plan?.id, data])

  async function setRole(role: string) {
    if (!plan) return
    const r = await api(`/api/projects/${id}/resource-plans/${plan.id}/activation`, { method: 'POST', body: { action: 'set_role', plan_role: role } })
    if (!r.ok) return toast.error(r.error)
    toast.success(`Đã đặt vai trò: ${planRoleLabel(role)}`)
    load()
  }

  async function activate(kind: 'material' | 'labor') {
    if (!plan) return
    const r = await api(`/api/projects/${id}/resource-plans/${plan.id}/activation`, { method: 'POST', body: { action: 'activate', resource_kind: kind } })
    if (!r.ok) return toast.error(r.error)
    toast.success(kind === 'material' ? 'Đã đặt làm kế hoạch vật tư đang vận hành' : 'Đã đặt làm kế hoạch nhân công đang vận hành')
    load()
  }

  async function removePlan() {
    if (!plan || !confirm(`Xóa kế hoạch "${plan.plan_name}" cùng các hạng mục của nó?`)) return
    const r = await api(`/api/projects/${id}/resource-plans/${plan.id}`, { method: 'DELETE' })
    if (!r.ok) return toast.error(r.error)
    toast.success('Đã xóa kế hoạch')
    selectPlan('')
    load()
  }

  async function removeItem(it: any) {
    if (!confirm(`Xóa hạng mục "${it.item_name}"?`)) return
    const r = await api(`/api/projects/${id}/resource-items/${it.id}`, { method: 'DELETE' })
    if (!r.ok) return toast.error(r.error)
    toast.success('Đã xóa hạng mục')
    load()
  }

  if (loading) return <div style={{ padding: 16, color: 'var(--text3)' }}>Đang tải kế hoạch…</div>
  if (error) return <div style={{ padding: 16, color: 'var(--red)' }}>{error}</div>

  const exec = executionStateMeta(plan?.execution_state)
  const sched = planScheduleMeta(plan)
  const st = planStatusMeta(plan?.status)
  const reasons = executionStateReasons(plan)
  const itemLocked = String(plan?.status || '') === 'locked' || String(plan?.execution_state || '') === 'locked'
  const planTotal = planItems.reduce((s, x) => s + Number(x.estimated_cost || 0), 0)

  return (
    <div className="fade-up" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Kế hoạch vật tư &amp; nhân công</h2>
          <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 4, maxWidth: 760, lineHeight: 1.5 }}>
            Mỗi kế hoạch gom vật tư và nhân công cần cho một giai đoạn. Trang <b>Vận hành</b> chỉ lấy kế hoạch được đặt là <b>đang vận hành</b> để xuất kho, mua thẳng và chấm công.
          </div>
        </div>
        <button className="btn-primary" onClick={() => setPlanDrawer({ status: 'draft', plan_role: 'primary' })}>+ Kế hoạch mới</button>
      </div>

      {!plans.length ? (
        <div className="card"><Empty>Dự án chưa có kế hoạch. Bấm <b>+ Kế hoạch mới</b> để bắt đầu, rồi thêm vật tư và nhân công vào kế hoạch.</Empty></div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 300px) minmax(0, 1fr)', gap: 12, alignItems: 'start' }}>
          {/* Danh sách kế hoạch */}
          <div className="card" style={{ padding: 6, display: 'grid', gap: 4, position: 'sticky', top: 'calc(var(--topbar-h, 56px) + 56px)', maxHeight: 'calc(100vh - 140px)', overflowY: 'auto' }}>
            {plans.map((p) => {
              const active = p.id === plan?.id
              const s = planStatusMeta(p.status)
              const sh = planShortage(items, p.id)
              return (
                <button
                  key={p.id}
                  onClick={() => selectPlan(p.id)}
                  style={{
                    textAlign: 'left', padding: '9px 10px', borderRadius: 8, cursor: 'pointer',
                    border: `1px solid ${active ? 'var(--accent)' : 'transparent'}`,
                    background: active ? 'var(--accent-dim, var(--surface2))' : 'transparent', color: 'var(--text)',
                  }}
                >
                  <div style={{ fontWeight: 650, fontSize: 13, marginBottom: 4 }}>{p.plan_name}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 4 }}>
                    <Badge color={s.color}>{s.label}</Badge>
                    {p.plan_role && p.plan_role !== 'primary' ? <Badge color="#a78bfa">{planRoleLabel(p.plan_role)}</Badge> : null}
                    {p.is_active_material_plan ? <Badge color="var(--green)">Vật tư đang vận hành</Badge> : null}
                    {p.is_active_labor_plan ? <Badge color="var(--green)">Nhân công đang vận hành</Badge> : null}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>
                    {p.planned_start_date ? `${fmtDate(p.planned_start_date)} → ${fmtDate(p.planned_end_date)}` : 'Chưa đặt thời gian'}
                    {p?.milestone?.milestone_name ? ` · ${p.milestone.milestone_name}` : ''}
                  </div>
                  {sh.total ? (
                    <div style={{ fontSize: 11.5, marginTop: 2, color: sh.shortage ? ORANGE : 'var(--green)' }}>
                      {sh.shortage ? `Thiếu ${sh.shortage}/${sh.total} vật tư` : `Đủ ${sh.total} vật tư`}
                    </div>
                  ) : null}
                </button>
              )
            })}
          </div>

          {/* Chi tiết kế hoạch */}
          {plan ? (
            <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
              <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 800 }}>{plan.plan_name}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                      <Badge color={st.color}>{st.label}</Badge>
                      <Badge color={exec.color}>{exec.label}</Badge>
                      <Badge color={sched.color}>{sched.label}</Badge>
                      {plan.is_active_material_plan ? <Badge color="var(--green)">Vật tư đang vận hành</Badge> : null}
                      {plan.is_active_labor_plan ? <Badge color="var(--green)">Nhân công đang vận hành</Badge> : null}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      className="btn-ghost"
                      disabled={!guard.can_edit}
                      title={guard.can_edit ? '' : 'Kế hoạch đã phát sinh thực tế hoặc đã khóa'}
                      onClick={() => setPlanDrawer(planToForm(plan, { lockMilestone: String(plan.execution_state || 'not_started') !== 'not_started' }))}
                    >Sửa</button>
                    <button className="btn-ghost" onClick={() => {
                      const base = String(plan.plan_name || 'Kế hoạch').trim()
                      setPlanDrawer({
                        plan_name: /bổ sung/i.test(base) ? base : `${base} - bổ sung`,
                        plan_role: 'supplement', plan_stage: String(plan.plan_stage || ''), status: 'draft',
                        milestone_id: String(plan.milestone_id || ''), subcontractor_id: String(plan.subcontractor_id || ''),
                        note: `Bổ sung cho kế hoạch: ${base}`,
                      })
                    }}>Tạo kế hoạch bổ sung</button>
                    {String(plan.execution_state || 'not_started') === 'not_started' ? (
                      <button className="btn-ghost" style={{ color: 'var(--red)' }} onClick={removePlan}>Xóa</button>
                    ) : null}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, fontSize: 12.5 }}>
                  {[
                    ['Thời gian', plan.planned_start_date ? `${fmtDate(plan.planned_start_date)} → ${fmtDate(plan.planned_end_date)}` : 'Chưa đặt'],
                    ['Mốc tiến độ', plan?.milestone?.milestone_name || 'Chưa gắn'],
                    ['Giai đoạn', plan.plan_stage || '-'],
                    ['Thầu phụ', plan?.subcontractor?.supplier_name || '-'],
                    ['Dự trù chi phí', fmtMoney(planTotal)],
                  ].map(([k, v]) => (
                    <div key={k}><div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{k}</div><div style={{ fontWeight: 600 }}>{v}</div></div>
                  ))}
                </div>
                {plan.note ? <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>Ghi chú: {plan.note}</div> : null}

                {!guard.can_edit ? (
                  <div style={{ fontSize: 12.5, padding: '8px 10px', borderRadius: 8, background: `color-mix(in srgb, ${ORANGE} 10%, transparent)`, color: 'var(--text2)', lineHeight: 1.5 }}>
                    <b style={{ color: ORANGE }}>Không sửa trực tiếp được kế hoạch này</b>
                    {reasons.length ? <> — đã có {reasons.join(', ')}.</> : '.'} Muốn điều chỉnh, hãy <b>tạo kế hoạch bổ sung</b>.
                  </div>
                ) : null}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, color: 'var(--text3)' }}>
                    Vai trò
                    <select className="select" style={{ fontSize: 12.5, padding: '4px 8px' }} value={String(plan.plan_role || 'primary')} onChange={(e) => setRole(e.target.value)}>
                      {PLAN_ROLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  {kinds.includes('material') && !plan.is_active_material_plan ? (
                    <button className="btn-primary" style={{ fontSize: 12.5 }} onClick={() => activate('material')}>Đặt làm kế hoạch vật tư đang vận hành</button>
                  ) : null}
                  {kinds.includes('labor') && !plan.is_active_labor_plan ? (
                    <button className="btn-primary" style={{ fontSize: 12.5 }} onClick={() => activate('labor')}>Đặt làm kế hoạch nhân công đang vận hành</button>
                  ) : null}
                  {plan.is_active_material_plan || plan.is_active_labor_plan ? (
                    <Link className="btn-ghost" style={{ fontSize: 12.5 }} href={`/projects/${id}/operations`}>Mở trang Vận hành →</Link>
                  ) : null}
                  {((kinds.includes('material') && !plan.is_active_material_plan) || (kinds.includes('labor') && !plan.is_active_labor_plan)) && !['approved', 'locked'].includes(String(plan.status || '')) ? (
                    <span style={{ fontSize: 11.5, color: 'var(--text3)' }}>Cần chuyển kế hoạch sang Đã duyệt trước khi đặt làm đang vận hành.</span>
                  ) : null}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border)' }}>
                {([
                  ['items', `Hạng mục (${planItems.length})`],
                  ['actual', 'Thực tế so với kế hoạch'],
                  ['txns', `Phiếu kho (${planTxns.length})`],
                ] as Array<[Tab, string]>).map(([k, label]) => (
                  <button key={k} onClick={() => setTab(k)} style={{
                    padding: '8px 12px', fontSize: 13, background: 'transparent', border: 'none', cursor: 'pointer',
                    color: tab === k ? 'var(--text)' : 'var(--text3)', fontWeight: tab === k ? 700 : 500,
                    borderBottom: `2px solid ${tab === k ? 'var(--accent)' : 'transparent'}`,
                  }}>{label}</button>
                ))}
              </div>

              {tab === 'items' ? (
                <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: 10, flexWrap: 'wrap', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {([['all', 'Tất cả'], ['material', 'Vật tư'], ['labor', 'Nhân công']] as const).map(([k, l]) => (
                        <button key={k} className={kindFilter === k ? 'btn-primary' : 'btn-ghost'} style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => setKindFilter(k)}>{l}</button>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn-ghost" style={{ fontSize: 12.5 }} disabled={itemLocked} onClick={() => setItemDrawer({ kind: 'material' })}>+ Vật tư</button>
                      <button className="btn-ghost" style={{ fontSize: 12.5 }} disabled={itemLocked} onClick={() => setItemDrawer({ kind: 'labor' })}>+ Nhân công</button>
                    </div>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr>
                          <th style={TH}>Hạng mục</th>
                          <th style={TH}>Loại</th>
                          <th style={{ ...TH, ...NUM }}>Số lượng</th>
                          <th style={{ ...TH, ...NUM }}>Đơn giá</th>
                          <th style={{ ...TH, ...NUM }}>Thành tiền</th>
                          <th style={{ ...TH, ...NUM }}>Thực nhận</th>
                          <th style={TH} />
                        </tr>
                      </thead>
                      <tbody>
                        {shownItems.map((it) => {
                          const isMat = it.resource_kind === 'material'
                          const planned = Number(it.quantity || 0)
                          const got = Number(it.actual_received_qty || 0)
                          return (
                            <tr key={it.id}>
                              <td style={TD}>
                                <div style={{ fontWeight: 600 }}>{it.item_name}</div>
                                <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>
                                  {[it.item_key, categoryLabel(it.resource_kind, it.category), it.supplier_name, it.note].filter(Boolean).join(' · ')}
                                </div>
                              </td>
                              <td style={TD}><Badge color={isMat ? 'var(--blue)' : '#a78bfa'}>{isMat ? 'Vật tư' : 'Nhân công'}</Badge></td>
                              <td style={{ ...TD, ...NUM }}>{fmtQty(it.quantity)} {it.unit || ''}</td>
                              <td style={{ ...TD, ...NUM }}>{fmtMoney(it.unit_cost)}</td>
                              <td style={{ ...TD, ...NUM, fontWeight: 600 }}>{fmtMoney(it.estimated_cost)}</td>
                              <td style={{ ...TD, ...NUM, color: isMat ? (got >= planned && planned > 0 ? 'var(--green)' : got > 0 ? ORANGE : 'var(--text3)') : 'var(--text3)' }}>
                                {isMat ? fmtQty(got) : '-'}
                              </td>
                              <td style={{ ...TD, whiteSpace: 'nowrap', textAlign: 'right' }}>
                                <button className="btn-ghost" style={{ fontSize: 12, padding: '3px 8px' }} disabled={itemLocked} onClick={() => setItemDrawer({ kind: isMat ? 'material' : 'labor', item: it })}>Sửa</button>
                                <button className="btn-ghost" style={{ fontSize: 12, padding: '3px 8px', color: 'var(--red)' }} disabled={itemLocked} onClick={() => removeItem(it)}>Xóa</button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  {!shownItems.length ? (
                    <Empty>{planItems.length ? 'Không có hạng mục loại này.' : 'Kế hoạch chưa có hạng mục. Bấm + Vật tư hoặc + Nhân công để thêm.'}</Empty>
                  ) : null}
                  {itemLocked ? <div style={{ padding: '8px 12px', fontSize: 12, color: 'var(--text3)', borderTop: '1px solid var(--border)' }}>Kế hoạch đã khóa nên không thêm, sửa hay xóa hạng mục được.</div> : null}
                </div>
              ) : null}

              {tab === 'actual' ? (
                !actual ? <div className="card"><Empty>Đang tính số thực tế…</Empty></div> : (
                  <div style={{ display: 'grid', gap: 12 }}>
                    <ActualTable
                      title="Vật tư"
                      totals={actual.totals}
                      rows={[
                        ...(actual.all_items || []).map((x: any) => ({ key: x.id, name: x.item_name, unit: x.unit, planned: x.planned_qty, actual: x.net_received_qty, delta: x.delta_qty })),
                        ...(actual.excess_out_of_plan || []).map((x: any) => ({ key: `out_${x.material_key}`, name: x.item_name, unit: x.unit, planned: 0, actual: x.excess_qty, delta: x.excess_qty, outOfPlan: true })),
                      ].filter((r) => !onlyOutOfPlan || r.outOfPlan)}
                      actualLabel="Thực nhận"
                      extra={(
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text3)' }}>
                          <input type="checkbox" checked={onlyOutOfPlan} onChange={(e) => setOnlyOutOfPlan(e.target.checked)} />
                          Chỉ xem mua ngoài kế hoạch
                        </label>
                      )}
                    />
                    <ActualTable
                      title="Nhân công"
                      totals={actual.labor_totals}
                      rows={(actual.labor_all_items || []).map((x: any) => ({ key: x.id, name: x.item_name, unit: x.unit, planned: x.planned_qty, actual: x.actual_qty, delta: x.delta_qty }))}
                      actualLabel="Đã chấm công"
                    />
                  </div>
                )
              ) : null}

              {tab === 'txns' ? (
                <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={TH}>Phiếu</th><th style={TH}>Loại</th><th style={TH}>Trạng thái</th><th style={TH}>Kho</th><th style={TH}>Vật tư</th></tr></thead>
                    <tbody>
                      {planTxns.map((tx) => {
                        const s = TXN_STATUS[String(tx.status)] || { label: tx.status, color: '#94a3b8' }
                        const lines: any[] = Array.isArray(tx.items) ? tx.items : []
                        return (
                          <tr key={tx.id}>
                            <td style={TD}><Link href={`/inventory/transactions?id=${tx.id}`} style={{ color: 'var(--accent)', fontWeight: 600 }}>{tx.txn_code}</Link></td>
                            <td style={TD}>{tx.txn_type === 'in' ? 'Nhập (trả về kho)' : tx.txn_type === 'out' ? 'Xuất cho công trình' : tx.txn_type}</td>
                            <td style={TD}><Badge color={s.color}>{s.label}</Badge></td>
                            <td style={TD}>{tx.warehouse?.warehouse_name || '-'}</td>
                            <td style={{ ...TD, fontSize: 12, color: 'var(--text2)' }}>
                              {lines.length ? lines.map((l) => `${l.material_name || l.material_key}: ${fmtQty(l.quantity)} ${l.item_unit || ''}`).join(' · ') : '-'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  {!planTxns.length ? <Empty>Chưa có phiếu kho nào lập từ kế hoạch này.</Empty> : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {planDrawer ? (
        <PlanDrawer
          projectId={id}
          init={planDrawer}
          lookups={lookups}
          onClose={() => setPlanDrawer(null)}
          onSaved={(planId) => { setPlanDrawer(null); if (planId) selectPlan(planId); load() }}
        />
      ) : null}
      {itemDrawer && plan ? (
        <ItemDrawer
          projectId={id}
          planId={plan.id}
          kind={itemDrawer.kind}
          item={itemDrawer.item}
          lookups={lookups}
          onClose={() => setItemDrawer(null)}
          onSaved={() => { setItemDrawer(null); load() }}
        />
      ) : null}
    </div>
  )
}

function ActualTable({ title, totals, rows, actualLabel, extra }: {
  title: string
  totals: any
  rows: Array<{ key: string; name: string; unit?: string | null; planned: number; actual: number; delta: number; outOfPlan?: boolean }>
  actualLabel: string
  extra?: React.ReactNode
}) {
  const sorted = [...rows].sort((a, b) => a.delta - b.delta)
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <b>{title}</b>
          <Badge color="var(--green)">Đủ {totals?.enough_items || 0}</Badge>
          <Badge color={ORANGE}>Thiếu {totals?.shortage_items || 0}</Badge>
          <Badge color="var(--blue)">Thừa {totals?.excess_items || 0}</Badge>
        </div>
        {extra}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={TH}>Hạng mục</th><th style={{ ...TH, ...NUM }}>Kế hoạch</th><th style={{ ...TH, ...NUM }}>{actualLabel}</th><th style={{ ...TH, ...NUM }}>Chênh lệch</th><th style={TH}>Tình trạng</th></tr></thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.key}>
                <td style={TD}>
                  {r.name}
                  {r.outOfPlan ? <span style={{ marginLeft: 6 }}><Badge color={ORANGE}>Mua ngoài kế hoạch</Badge></span> : null}
                </td>
                <td style={{ ...TD, ...NUM }}>{fmtQty(r.planned)} {r.unit || ''}</td>
                <td style={{ ...TD, ...NUM }}>{fmtQty(r.actual)}</td>
                <td style={{ ...TD, ...NUM, fontWeight: 600, color: r.delta < 0 ? ORANGE : r.delta > 0 ? 'var(--blue)' : 'var(--text3)' }}>{r.delta > 0 ? '+' : ''}{fmtQty(r.delta)}</td>
                <td style={TD}>{r.delta < 0 ? <span style={{ color: ORANGE }}>Thiếu</span> : r.delta > 0 ? <span style={{ color: 'var(--blue)' }}>Thừa</span> : <span style={{ color: 'var(--green)' }}>Đủ</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!sorted.length ? <Empty>Chưa có hạng mục {title.toLowerCase()}.</Empty> : null}
    </div>
  )
}
