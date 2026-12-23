'use client'
// Kế hoạch › Tiến độ: danh sách mốc tiến độ của dự án, áp mẫu, đổi trạng thái nhanh.
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import {
  Badge, Drawer, Empty, Field, MILESTONE_STATUS_OPTIONS, NUM, TD, TH,
  api, fmtDate, milestoneStatusMeta, toDateInput,
} from '@/components/project/planning/shared'

type Milestone = {
  id: string
  milestone_definition_id: string | null
  milestone_name: string
  description: string | null
  status_key: string
  due_date: string | null
  completed_at: string | null
  sort_order: number | null
  status_ref?: { status_name?: string | null } | null
}

type Form = { id: string; milestone_definition_id: string; milestone_name: string; status_key: string; due_date: string; sort_order: string; description: string }

const emptyForm = (sort = 0): Form => ({ id: '', milestone_definition_id: '', milestone_name: '', status_key: 'pending', due_date: '', sort_order: String(sort), description: '' })

function isOverdue(m: Milestone) {
  if (!m.due_date || ['completed', 'cancelled'].includes(m.status_key)) return false
  const end = new Date(String(m.due_date))
  end.setHours(23, 59, 59, 999)
  return end.getTime() < Date.now()
}

export default function ProjectMilestonesPage() {
  const params = useParams<{ id: string }>()
  const id = String(params?.id || '')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [milestones, setMilestones] = useState<Milestone[]>([])
  const [plans, setPlans] = useState<any[]>([])
  const [templates, setTemplates] = useState<any[]>([])
  const [definitions, setDefinitions] = useState<any[]>([])
  const [form, setForm] = useState<Form | null>(null)
  const [tplOpen, setTplOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    const [m, p, t, d] = await Promise.all([
      api(`/api/projects/${id}/milestones`),
      api(`/api/projects/${id}/resource-plans`),
      api('/api/settings/project-milestone-templates'),
      api('/api/settings/project-milestone-definitions?active_only=true'),
    ])
    if (!m.ok) { setError(m.error); setLoading(false); return }
    setMilestones(Array.isArray(m.json?.data) ? m.json.data : [])
    setPlans(Array.isArray(p.json?.data) ? p.json.data : [])
    setTemplates(Array.isArray(t.json?.data) ? t.json.data : [])
    setDefinitions(Array.isArray(d.json?.data) ? d.json.data : [])
    setError('')
    setLoading(false)
  }, [id])

  useEffect(() => { load() }, [load])

  const plansByMilestone = useMemo(() => {
    const map = new Map<string, any[]>()
    for (const p of plans) {
      const k = String(p?.milestone_id || '')
      if (!k) continue
      map.set(k, [...(map.get(k) || []), p])
    }
    return map
  }, [plans])

  const stats = useMemo(() => ({
    total: milestones.length,
    done: milestones.filter((m) => m.status_key === 'completed').length,
    doing: milestones.filter((m) => m.status_key === 'in_progress').length,
    overdue: milestones.filter(isOverdue).length,
  }), [milestones])

  async function changeStatus(m: Milestone, status_key: string) {
    const r = await api(`/api/projects/${id}/milestones/${m.id}`, { method: 'PATCH', body: { status_key } })
    if (!r.ok) return toast.error(r.error)
    const warnings: string[] = Array.isArray(r.json?.warnings) ? r.json.warnings : []
    warnings.forEach((w) => toast.warning(w, { duration: 8000 }))
    toast.success(`Đã chuyển "${m.milestone_name}" sang ${milestoneStatusMeta(status_key).label.toLowerCase()}`)
    load()
  }

  async function save() {
    if (!form) return
    const name = form.milestone_name.trim()
    if (!form.id && !form.milestone_definition_id) return toast.error('Chọn mốc gốc')
    if (!name) return toast.error('Nhập tên mốc')
    setBusy(true)
    const body: any = {
      milestone_name: name,
      status_key: form.status_key || 'pending',
      due_date: form.due_date || null,
      sort_order: Number(form.sort_order || 0),
      description: form.description.trim() || null,
    }
    if (!form.id) body.milestone_definition_id = form.milestone_definition_id
    const r = await api(form.id ? `/api/projects/${id}/milestones/${form.id}` : `/api/projects/${id}/milestones`, { method: form.id ? 'PATCH' : 'POST', body })
    setBusy(false)
    if (!r.ok) return toast.error(r.error)
    const warnings: string[] = Array.isArray(r.json?.warnings) ? r.json.warnings : []
    warnings.forEach((w) => toast.warning(w, { duration: 8000 }))
    toast.success(form.id ? 'Đã lưu mốc tiến độ' : 'Đã thêm mốc tiến độ')
    setForm(null)
    load()
  }

  async function remove(m: Milestone) {
    const linked = plansByMilestone.get(m.id)?.length || 0
    if (!confirm(`Xóa mốc "${m.milestone_name}"?${linked ? `\n${linked} kế hoạch đang gắn với mốc này, nên gắn lại sang mốc khác sau khi xóa.` : ''}`)) return
    const r = await api(`/api/projects/${id}/milestones/${m.id}`, { method: 'DELETE' })
    if (!r.ok) return toast.error(r.error)
    toast.success('Đã xóa mốc tiến độ')
    if (form?.id === m.id) setForm(null)
    load()
  }

  if (loading) return <div style={{ padding: 16, color: 'var(--text3)' }}>Đang tải tiến độ…</div>
  if (error) return <div style={{ padding: 16, color: 'var(--red)' }}>{error}</div>

  const nextSort = milestones.reduce((mx, m) => Math.max(mx, Number(m.sort_order || 0)), 0) + 10

  return (
    <div className="fade-up" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Tiến độ dự án</h2>
          <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 4 }}>
            Các mốc thi công theo thứ tự. Đổi trạng thái ngay trên bảng; kế hoạch vật tư và nhân công gắn vào mốc ở tab{' '}
            <Link href={`/projects/${id}/planning/resources`} style={{ color: 'var(--accent)' }}>Vật tư &amp; nhân công</Link>.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-ghost" onClick={() => setTplOpen(true)}>Áp mẫu tiến độ</button>
          <button className="btn-primary" onClick={() => setForm(emptyForm(nextSort))}>+ Thêm mốc</button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        {[
          { label: 'Tổng số mốc', value: stats.total, color: 'var(--text)' },
          { label: 'Đã hoàn thành', value: stats.done, color: 'var(--green)' },
          { label: 'Đang thực hiện', value: stats.doing, color: 'var(--blue)' },
          { label: 'Quá hạn', value: stats.overdue, color: stats.overdue ? 'var(--red)' : 'var(--text3)' },
        ].map((s) => (
          <div key={s.label} className="card" style={{ padding: '10px 12px' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{s.label}</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: s.color }}>{s.value}</div>
          </div>
        ))}
      </div>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ ...TH, width: 50 }}>#</th>
              <th style={TH}>Mốc tiến độ</th>
              <th style={{ ...TH, width: 170 }}>Trạng thái</th>
              <th style={{ ...TH, width: 110 }}>Hạn</th>
              <th style={{ ...TH, width: 120 }}>Hoàn thành</th>
              <th style={TH}>Kế hoạch gắn</th>
              <th style={{ ...TH, width: 110 }} />
            </tr>
          </thead>
          <tbody>
            {milestones.map((m, i) => {
              const overdue = isOverdue(m)
              const linked = plansByMilestone.get(m.id) || []
              const meta = milestoneStatusMeta(m.status_key, m.status_ref?.status_name)
              return (
                <tr key={m.id}>
                  <td style={{ ...TD, color: 'var(--text3)' }}>{i + 1}</td>
                  <td style={TD}>
                    <div style={{ fontWeight: 600 }}>{m.milestone_name}</div>
                    {m.description ? <div style={{ fontSize: 11.5, color: 'var(--text3)', marginTop: 2 }}>{m.description}</div> : null}
                  </td>
                  <td style={TD}>
                    <select
                      className="select"
                      value={m.status_key}
                      onChange={(e) => changeStatus(m, e.target.value)}
                      style={{ fontSize: 12, padding: '4px 8px', color: meta.color, fontWeight: 600 }}
                    >
                      {MILESTONE_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      {!MILESTONE_STATUS_OPTIONS.some((o) => o.value === m.status_key) ? <option value={m.status_key}>{meta.label}</option> : null}
                    </select>
                  </td>
                  <td style={{ ...TD, ...NUM, textAlign: 'left', color: overdue ? 'var(--red)' : undefined, fontWeight: overdue ? 700 : undefined }}>
                    {fmtDate(m.due_date)}
                    {overdue ? <div style={{ fontSize: 11, fontWeight: 600 }}>Quá hạn</div> : null}
                  </td>
                  <td style={{ ...TD, color: 'var(--text3)' }}>{m.completed_at ? fmtDate(m.completed_at) : '-'}</td>
                  <td style={TD}>
                    {linked.length ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {linked.map((p) => (
                          <Link key={p.id} href={`/projects/${id}/planning/resources?plan=${p.id}`} style={{ textDecoration: 'none' }}>
                            <Badge color="var(--blue)">{p.plan_name}</Badge>
                          </Link>
                        ))}
                      </div>
                    ) : <span style={{ color: 'var(--text4, var(--text3))', fontSize: 12 }}>-</span>}
                  </td>
                  <td style={{ ...TD, whiteSpace: 'nowrap', textAlign: 'right' }}>
                    <button className="btn-ghost" style={{ fontSize: 12, padding: '3px 8px' }} onClick={() => setForm({
                      id: m.id,
                      milestone_definition_id: String(m.milestone_definition_id || ''),
                      milestone_name: m.milestone_name,
                      status_key: m.status_key || 'pending',
                      due_date: toDateInput(m.due_date),
                      sort_order: String(m.sort_order ?? 0),
                      description: String(m.description || ''),
                    })}>Sửa</button>
                    <button className="btn-ghost" style={{ fontSize: 12, padding: '3px 8px', color: 'var(--red)' }} onClick={() => remove(m)}>Xóa</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!milestones.length ? (
          <Empty>
            Dự án chưa có mốc tiến độ. Bấm <b>Áp mẫu tiến độ</b> để tạo nhanh từ mẫu có sẵn, hoặc <b>+ Thêm mốc</b> để thêm từng mốc.
          </Empty>
        ) : null}
      </div>

      {form ? (
        <Drawer
          title={form.id ? 'Sửa mốc tiến độ' : 'Thêm mốc tiến độ'}
          onClose={() => setForm(null)}
          width={560}
          footer={<>
            <button className="btn-ghost" onClick={() => setForm(null)}>Hủy</button>
            <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Đang lưu…' : form.id ? 'Lưu' : 'Thêm mốc'}</button>
          </>}
        >
          <Field label="Mốc gốc *" hint={form.id ? 'Không đổi được mốc gốc của mốc đã tạo.' : 'Mốc gốc quyết định cảnh báo theo quy tắc mốc tiến độ.'}>
            <select
              className="select"
              value={form.milestone_definition_id}
              disabled={!!form.id}
              onChange={(e) => {
                const d = definitions.find((x: any) => String(x.id) === e.target.value)
                setForm((f) => f && ({
                  ...f,
                  milestone_definition_id: e.target.value,
                  milestone_name: f.milestone_name.trim() ? f.milestone_name : String(d?.definition_name || ''),
                  status_key: d?.default_status_key ? String(d.default_status_key) : f.status_key,
                }))
              }}
            >
              <option value="">Chọn mốc gốc</option>
              {definitions.map((d: any) => <option key={d.id} value={d.id}>{d.definition_name}</option>)}
            </select>
          </Field>
          <Field label="Tên mốc *">
            <input className="input" value={form.milestone_name} onChange={(e) => setForm((f) => f && ({ ...f, milestone_name: e.target.value }))} />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            <Field label="Trạng thái">
              <select className="select" value={form.status_key} onChange={(e) => setForm((f) => f && ({ ...f, status_key: e.target.value }))}>
                {MILESTONE_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <Field label="Hạn hoàn thành">
              <input className="input" type="date" value={form.due_date} onChange={(e) => setForm((f) => f && ({ ...f, due_date: e.target.value }))} />
            </Field>
            <Field label="Thứ tự" hint="Số nhỏ đứng trước.">
              <input className="input" type="number" value={form.sort_order} onChange={(e) => setForm((f) => f && ({ ...f, sort_order: e.target.value }))} />
            </Field>
          </div>
          <Field label="Mô tả">
            <textarea className="input" rows={3} value={form.description} onChange={(e) => setForm((f) => f && ({ ...f, description: e.target.value }))} />
          </Field>
        </Drawer>
      ) : null}

      {tplOpen ? (
        <ApplyTemplateDrawer
          projectId={id}
          templates={templates}
          hasMilestones={milestones.length > 0}
          onClose={() => setTplOpen(false)}
          onDone={() => { setTplOpen(false); load() }}
        />
      ) : null}
    </div>
  )
}

function ApplyTemplateDrawer({ projectId, templates, hasMilestones, onClose, onDone }: {
  projectId: string
  templates: any[]
  hasMilestones: boolean
  onClose: () => void
  onDone: () => void
}) {
  const [templateId, setTemplateId] = useState(String(templates[0]?.id || ''))
  const [mode, setMode] = useState<'append' | 'replace'>('append')
  const [baseDate, setBaseDate] = useState('')
  const [busy, setBusy] = useState(false)
  const tpl = templates.find((t: any) => String(t.id) === templateId)
  const items: any[] = Array.isArray(tpl?.items) ? tpl.items : []
  const needsBase = items.some((x) => x?.due_offset_days != null)

  function dueOf(offset: any) {
    if (offset == null || !baseDate) return null
    const d = new Date(`${baseDate}T00:00:00`)
    d.setDate(d.getDate() + Number(offset || 0))
    return d.toLocaleDateString('vi-VN')
  }

  async function apply() {
    if (!templateId) return toast.error('Chọn mẫu tiến độ')
    if (needsBase && !baseDate) return toast.error('Mẫu này tính hạn theo số ngày, cần nhập ngày bắt đầu')
    if (mode === 'replace' && hasMilestones && !confirm('Thay toàn bộ mốc hiện tại bằng mốc trong mẫu? Các mốc cũ sẽ bị ẩn khỏi dự án.')) return
    setBusy(true)
    const r = await api(`/api/projects/${projectId}/milestones/apply-template`, {
      method: 'POST',
      body: { template_id: templateId, mode, base_date: baseDate || null },
    })
    setBusy(false)
    if (!r.ok) return toast.error(r.error)
    toast.success(`Đã áp mẫu: thêm ${r.json?.data?.created_count || 0} mốc`)
    onDone()
  }

  return (
    <Drawer
      title="Áp mẫu tiến độ"
      subtitle="Tạo nhanh các mốc từ mẫu đã cấu hình trong Cài đặt › Mẫu tiến độ."
      onClose={onClose}
      width={620}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Hủy</button>
        <button className="btn-primary" disabled={busy || !templateId} onClick={apply}>{busy ? 'Đang áp…' : 'Áp mẫu'}</button>
      </>}
    >
      {!templates.length ? (
        <div style={{ fontSize: 13, color: 'var(--text3)' }}>
          Chưa có mẫu tiến độ nào. Tạo mẫu ở <Link href="/settings/project-config?tab=templates" style={{ color: 'var(--accent)' }}>Cài đặt dự án</Link>.
        </div>
      ) : (
        <>
          <Field label="Mẫu tiến độ">
            <select className="select" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {templates.map((t: any) => <option key={t.id} value={t.id}>{t.template_name} ({t.items?.length || 0} mốc)</option>)}
            </select>
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <Field label="Cách áp">
              <select className="select" value={mode} onChange={(e) => setMode(e.target.value === 'replace' ? 'replace' : 'append')}>
                <option value="append">Thêm vào các mốc hiện có</option>
                <option value="replace">Thay toàn bộ mốc hiện có</option>
              </select>
            </Field>
            <Field label={needsBase ? 'Ngày bắt đầu *' : 'Ngày bắt đầu'} hint="Hạn của từng mốc = ngày bắt đầu + số ngày trong mẫu.">
              <input className="input" type="date" value={baseDate} onChange={(e) => setBaseDate(e.target.value)} />
            </Field>
          </div>
          <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={TH}>Mốc trong mẫu</th><th style={{ ...TH, ...NUM }}>Số ngày</th><th style={TH}>Hạn dự kiến</th></tr></thead>
              <tbody>
                {items.map((x: any, i: number) => (
                  <tr key={x.id || i}>
                    <td style={TD}>{x.milestone_name}</td>
                    <td style={{ ...TD, ...NUM }}>{x.due_offset_days ?? '-'}</td>
                    <td style={{ ...TD, color: 'var(--text3)' }}>{dueOf(x.due_offset_days) || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!items.length ? <Empty>Mẫu này chưa có mốc.</Empty> : null}
          </div>
        </>
      )}
    </Drawer>
  )
}
