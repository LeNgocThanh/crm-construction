'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import SearchSelect from '@/components/common/SearchSelect'
import { SITE_TRACKING_LABEL, formatQty, formatVnd, foldVi } from '@/lib/inventory/labels'

type Material = {
  material_key: string
  material_name: string | null
  item_unit: string | null
  catalog_item_id: string | null
  in_qty: number
  out_qty: number
  consume_qty: number
  on_site_qty: number
  in_value: number
  out_value: number
  consume_value: number
  avg_unit_price: number
  on_site_value: number
  site_tracking: 'track' | 'expense'
  last_happened_at: string | null
}

type HistoryRow = {
  id: string
  direction: string
  source_type: string
  source_id: string | null
  material_key: string
  material_name: string | null
  item_unit: string | null
  quantity: number
  line_total: number | null
  note: string | null
  happened_at: string
  created_by_name: string | null
  counterpart_project: { id: string; name: string } | null
  can_undo: boolean
}

type Data = {
  project: { id: string; name: string; status: string }
  materials: Material[]
  totals: { in_value: number; out_value: number; consume_value: number; on_site_value: number; on_site_items: number }
  history: HistoryRow[]
  warehouses: { id: string; warehouse_name: string; warehouse_code: string }[]
  projects: { id: string; name: string; address?: string | null }[]
}

type Action = 'return' | 'move' | 'use' | 'loss'
const ACTION_META: Record<Action, { label: string; verb: string; color: string; hint: string }> = {
  return: { label: 'Trả về kho', verb: 'Trả về kho', color: 'var(--green)', hint: 'Lập phiếu nhập kho và ghi sổ ngay, theo đơn giá bình quân tại công trình.' },
  move: { label: 'Chuyển công trình khác', verb: 'Chuyển', color: 'var(--blue)', hint: 'Vật tư rời công trình này và vào mục vật tư của công trình nhận.' },
  use: { label: 'Ghi đã dùng', verb: 'Ghi đã dùng', color: '#f97316', hint: 'Tính vào chi phí vật tư thực tế của dự án.' },
  loss: { label: 'Báo hư hỏng / mất', verb: 'Báo hư hỏng / mất', color: 'var(--red)', hint: 'Tính vào chi phí dự án, ghi rõ lý do.' },
}

function historyLabel(r: HistoryRow) {
  if (r.direction === 'in') {
    if (r.source_type === 'direct_purchase') return { text: 'Mua thẳng về công trình', color: 'var(--green)' }
    if (r.source_type === 'site_transfer') return { text: `Nhận từ ${r.counterpart_project?.name || 'công trình khác'}`, color: 'var(--blue)' }
    return { text: 'Nhận từ kho', color: 'var(--green)' }
  }
  if (r.direction === 'out') {
    if (r.source_type === 'site_transfer') return { text: `Chuyển sang ${r.counterpart_project?.name || 'công trình khác'}`, color: 'var(--blue)' }
    return { text: 'Trả về kho', color: 'var(--text2)' }
  }
  if (r.direction === 'consume') {
    if (r.source_type === 'site_use') return { text: 'Đã dùng', color: '#f97316' }
    if (r.source_type === 'site_loss') return { text: 'Hư hỏng / mất', color: 'var(--red)' }
    return { text: 'Tính chi phí khi nhận', color: 'var(--text3)' }
  }
  if (r.direction === 'adjust') return { text: 'Điều chỉnh', color: 'var(--text2)' }
  return { text: r.direction, color: 'var(--text2)' }
}

const FINISHED = ['completed', 'cancelled']

export default function ProjectMaterialsPage() {
  const params = useParams<{ id: string }>()
  const projectId = String(params?.id || '')
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [onlyRemaining, setOnlyRemaining] = useState(true)
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [modal, setModal] = useState<{ action: Action; keys: string[] } | null>(null)
  const [closeOut, setCloseOut] = useState(false)
  const [historyFilter, setHistoryFilter] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    const res = await fetch(`/api/projects/${projectId}/materials`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) toast.error(j?.error || 'Không tải được vật tư công trình')
    else setData(j.data)
    setLoading(false)
  }, [projectId])

  useEffect(() => { load() }, [load])

  const remaining = useMemo(() => (data?.materials || []).filter((m) => m.site_tracking === 'track' && m.on_site_qty > 1e-9), [data])
  const rows = useMemo(() => {
    const f = foldVi(q.trim())
    return (data?.materials || [])
      .filter((m) => !onlyRemaining || m.on_site_qty > 1e-9)
      .filter((m) => !f || foldVi(`${m.material_name || ''} ${m.material_key}`).includes(f))
  }, [data, onlyRemaining, q])
  const byKey = useMemo(() => new Map((data?.materials || []).map((m) => [m.material_key, m])), [data])

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function openAction(action: Action, keys?: string[]) {
    const list = (keys || Array.from(selected)).filter((k) => (byKey.get(k)?.on_site_qty || 0) > 1e-9)
    if (!list.length) { toast.error('Chọn vật tư còn tại công trình trước'); return }
    setModal({ action, keys: list })
  }

  async function undo(r: HistoryRow) {
    if (!confirm(`Hoàn tác lần ghi "${historyLabel(r).text}" này? Mọi dòng vật tư cùng lần ghi sẽ bị xóa khỏi sổ.`)) return
    const res = await fetch(`/api/projects/${projectId}/materials/ledger/${r.id}`, { method: 'DELETE' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(j?.error || 'Không hoàn tác được')
    toast.success('Đã hoàn tác')
    load()
  }

  const history = useMemo(() => {
    const list = data?.history || []
    if (!historyFilter) return list
    return list.filter((r) => r.material_key === historyFilter)
  }, [data, historyFilter])

  if (loading && !data) return <div style={{ padding: 16, color: 'var(--text3)' }}>Đang tải vật tư công trình…</div>
  if (!data) return <div style={{ padding: 16, color: 'var(--red)' }}>Không tải được dữ liệu.</div>

  const finished = FINISHED.includes(String(data.project.status))
  const t = data.totals

  return (
    <div className="fade-up" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Vật tư tại công trình</h2>
          <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 3 }}>
            Vật tư nhận từ kho / mua thẳng, đã dùng, đã trả hoặc chuyển đi, và phần còn lại tại công trình.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link className="btn-primary" href={`/inventory/transactions?new=out_project&project_id=${projectId}`}>+ Xuất vật tư cho công trình</Link>
          <button className="btn-ghost" onClick={() => setCloseOut(true)} disabled={!remaining.length} title={remaining.length ? '' : 'Không còn vật tư theo dõi tồn tại công trình'}>
            Xử lý vật tư còn lại khi kết thúc
          </button>
        </div>
      </div>

      {finished && remaining.length ? (
        <div style={{ border: '1px solid #f97316', background: 'rgba(249,115,22,.08)', borderRadius: 8, padding: '10px 12px', fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>
            Dự án đã kết thúc nhưng còn <b>{remaining.length}</b> loại vật tư tại công trình (khoảng <b>{formatVnd(t.on_site_value)} đ</b>).
            Hãy trả về kho, chuyển sang công trình khác hoặc ghi đã dùng.
          </span>
          <button className="btn-primary" onClick={() => setCloseOut(true)}>Xử lý ngay</button>
        </div>
      ) : null}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
        <Tile label="Đã nhận về công trình" value={t.in_value} color="var(--green)" />
        <Tile label="Đã dùng / hư hỏng (chi phí)" value={t.consume_value} color="#f97316" />
        <Tile label="Đã trả kho / chuyển đi" value={t.out_value} color="var(--text2)" />
        <Tile label={`Còn tại công trình · ${t.on_site_items} loại`} value={t.on_site_value} color="var(--blue)" />
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: 10, borderBottom: '1px solid var(--border)' }}>
          <input className="input" style={{ maxWidth: 260 }} placeholder="Tìm vật tư…" value={q} onChange={(e) => setQ(e.target.value)} />
          <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center', color: 'var(--text2)' }}>
            <input type="checkbox" checked={onlyRemaining} onChange={(e) => setOnlyRemaining(e.target.checked)} /> Chỉ vật tư còn tại công trình
          </label>
          <span style={{ flex: 1 }} />
          <span style={{ fontSize: 12.5, color: 'var(--text3)' }}>{selected.size ? `Đã chọn ${selected.size}` : 'Tích chọn vật tư để thao tác'}</span>
          {(Object.keys(ACTION_META) as Action[]).map((a) => (
            <button key={a} className="btn-ghost" disabled={!selected.size} style={{ fontSize: 12.5, color: selected.size ? ACTION_META[a].color : undefined }} onClick={() => openAction(a)}>
              {ACTION_META[a].label}
            </button>
          ))}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead style={{ background: 'var(--surface2)' }}>
              <tr style={{ color: 'var(--text3)', fontSize: 11.5 }}>
                <th style={{ padding: '8px 10px', width: 28 }} />
                <th style={{ textAlign: 'left', padding: '8px 10px' }}>Vật tư</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Đã nhận</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Trả / chuyển đi</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Đã dùng</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Còn lại</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Đơn giá BQ</th>
                <th style={{ textAlign: 'right', padding: '8px 10px' }}>Giá trị còn</th>
                <th style={{ padding: '8px 10px' }} />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={9} style={{ padding: 16, color: 'var(--text3)' }}>
                  {data.materials.length ? 'Không có vật tư nào khớp bộ lọc.' : 'Công trình chưa nhận vật tư nào. Bấm “Xuất vật tư cho công trình” để cấp từ kho.'}
                </td></tr>
              ) : rows.map((m) => {
                const has = m.on_site_qty > 1e-9
                return (
                  <tr key={m.material_key} style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '7px 10px' }}>
                      <input type="checkbox" disabled={!has} checked={selected.has(m.material_key)} onChange={() => toggle(m.material_key)} />
                    </td>
                    <td style={{ padding: '7px 10px' }}>
                      <div style={{ fontWeight: 600 }}>{m.material_name || m.material_key}</div>
                      <div style={{ fontSize: 11, color: m.site_tracking === 'track' ? 'var(--text3)' : 'var(--text4)' }}>
                        {m.material_key} · {SITE_TRACKING_LABEL[m.site_tracking]}
                      </div>
                    </td>
                    <td style={{ padding: '7px 10px', textAlign: 'right' }}>{formatQty(m.in_qty)} <span style={{ color: 'var(--text3)' }}>{m.item_unit || ''}</span></td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', color: 'var(--text2)' }}>{m.out_qty ? formatQty(m.out_qty) : '—'}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', color: '#f97316' }}>{m.consume_qty ? formatQty(m.consume_qty) : '—'}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700, color: has ? 'var(--blue)' : m.on_site_qty < -1e-9 ? 'var(--red)' : 'var(--text3)' }}>{formatQty(m.on_site_qty)}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', color: 'var(--text2)' }}>{m.avg_unit_price ? formatVnd(m.avg_unit_price) : '—'}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right' }}>{has && m.on_site_value ? formatVnd(m.on_site_value) : '—'}</td>
                    <td style={{ padding: '5px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {has ? <button className="btn-ghost" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => openAction('use', [m.material_key])}>Ghi đã dùng</button> : null}
                      <button className="btn-ghost" style={{ padding: '3px 8px', fontSize: 12, marginLeft: 4 }} onClick={() => setHistoryFilter(m.material_key)}>Lịch sử</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '10px 12px', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 14 }}>Lịch sử vật tư</b>
          {historyFilter ? (
            <span style={{ fontSize: 12.5, color: 'var(--text2)' }}>
              · {byKey.get(historyFilter)?.material_name || historyFilter}
              <button onClick={() => setHistoryFilter('')} style={{ marginLeft: 6, background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer' }}>bỏ lọc</button>
            </span>
          ) : <span style={{ fontSize: 12.5, color: 'var(--text3)' }}>· {history.length} dòng gần nhất</span>}
        </div>
        <div style={{ overflowX: 'auto', maxHeight: 460, overflowY: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <tbody>
              {history.length === 0 ? (
                <tr><td style={{ padding: 14, color: 'var(--text3)' }}>Chưa có dữ liệu.</td></tr>
              ) : history.map((r) => {
                const lb = historyLabel(r)
                return (
                  <tr key={r.id} style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '6px 10px', whiteSpace: 'nowrap', color: 'var(--text3)' }}>{new Date(r.happened_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td style={{ padding: '6px 10px', color: lb.color, whiteSpace: 'nowrap' }}>{lb.text}</td>
                    <td style={{ padding: '6px 10px' }}>{r.material_name || r.material_key}</td>
                    <td style={{ padding: '6px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>{formatQty(r.quantity)} {r.item_unit || ''}</td>
                    <td style={{ padding: '6px 10px', textAlign: 'right', whiteSpace: 'nowrap', color: 'var(--text2)' }}>{r.line_total ? formatVnd(r.line_total) : '—'}</td>
                    <td style={{ padding: '6px 10px', color: 'var(--text3)', minWidth: 160 }}>{r.note || ''}{r.created_by_name ? ` · ${r.created_by_name}` : ''}</td>
                    <td style={{ padding: '4px 10px', textAlign: 'right' }}>
                      {r.can_undo ? <button className="btn-ghost" style={{ padding: '2px 8px', fontSize: 11.5 }} onClick={() => undo(r)}>Hoàn tác</button> : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {modal ? (
        <ActionModal
          projectId={projectId}
          action={modal.action}
          materials={modal.keys.map((k) => byKey.get(k)!).filter(Boolean)}
          warehouses={data.warehouses}
          projects={data.projects}
          onClose={() => setModal(null)}
          onDone={() => { setModal(null); setSelected(new Set()); load() }}
        />
      ) : null}

      {closeOut ? (
        <CloseOutModal
          projectId={projectId}
          materials={remaining}
          warehouses={data.warehouses}
          projects={data.projects}
          onClose={() => setCloseOut(false)}
          onDone={() => { setCloseOut(false); setSelected(new Set()); load() }}
        />
      ) : null}
    </div>
  )
}

function Tile({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="card" style={{ padding: '10px 12px' }}>
      <div style={{ fontSize: 12, color: 'var(--text3)' }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 800, color, marginTop: 3 }}>{value ? `${formatVnd(value)} đ` : '—'}</div>
    </div>
  )
}

function Modal({ title, color, hint, children, footer, onClose, width = 760 }: {
  title: string; color?: string; hint?: string; children: React.ReactNode; footer: React.ReactNode; onClose: () => void; width?: number
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'grid', placeItems: 'center', padding: 12 }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
      <div style={{ position: 'relative', width: `min(${width}px, 100%)`, maxHeight: '92vh', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, color: color || 'var(--text)' }}>{title}</div>
            {hint ? <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 2 }}>{hint}</div> : null}
          </div>
          <button className="btn-ghost" onClick={onClose}>✕</button>
        </div>
        <div style={{ padding: 14, overflowY: 'auto', display: 'grid', gap: 12 }}>{children}</div>
        <div style={{ padding: '10px 14px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>{footer}</div>
      </div>
    </div>
  )
}

function toLocalInput(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function postAction(projectId: string, body: any) {
  const res = await fetch(`/api/projects/${projectId}/materials/actions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const j = await res.json().catch(() => ({}))
  return { ok: res.ok, error: j?.error as string | undefined, data: j?.data }
}

function ActionModal({ projectId, action, materials, warehouses, projects, onClose, onDone }: {
  projectId: string
  action: Action
  materials: Material[]
  warehouses: Data['warehouses']
  projects: Data['projects']
  onClose: () => void
  onDone: () => void
}) {
  const meta = ACTION_META[action]
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(materials.map((m) => [m.material_key, String(m.on_site_qty)])))
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '')
  const [targetId, setTargetId] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(toLocalInput())
  const [busy, setBusy] = useState(false)

  const total = materials.reduce((s, m) => s + Math.round(Number(qty[m.material_key] || 0) * m.avg_unit_price), 0)

  async function submit() {
    const items = []
    for (const m of materials) {
      const v = Number(qty[m.material_key] || 0)
      if (!v) continue
      if (v < 0 || v > m.on_site_qty + 1e-9) return toast.error(`Số lượng không hợp lệ: ${m.material_name || m.material_key} (còn ${formatQty(m.on_site_qty)})`)
      items.push({ material_key: m.material_key, quantity: v })
    }
    if (!items.length) return toast.error('Nhập số lượng ít nhất 1 vật tư')
    if (action === 'return' && !warehouseId) return toast.error('Chọn kho nhận')
    if (action === 'move' && !targetId) return toast.error('Chọn công trình nhận')
    if (action === 'loss' && !note.trim()) return toast.error('Ghi rõ lý do hư hỏng / mất')
    setBusy(true)
    const r = await postAction(projectId, {
      action, items, note: note.trim() || null,
      warehouse_id: action === 'return' ? warehouseId : undefined,
      target_project_id: action === 'move' ? targetId : undefined,
      happened_at: date ? new Date(date).toISOString() : null,
    })
    setBusy(false)
    if (!r.ok) return toast.error(r.error || 'Thao tác thất bại')
    toast.success(action === 'return' && r.data?.txn_code ? `Đã trả về kho · phiếu ${r.data.txn_code}` : `${meta.label}: xong`)
    onDone()
  }

  return (
    <Modal
      title={`${meta.label} · ${materials.length} vật tư`}
      color={meta.color}
      hint={meta.hint}
      onClose={onClose}
      footer={<>
        <button className="btn-ghost" disabled={busy} onClick={onClose}>Đóng</button>
        <button className="btn-primary" disabled={busy} onClick={submit}>{busy ? 'Đang ghi…' : meta.verb}</button>
      </>}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
        {action === 'return' ? (
          <label style={{ display: 'grid', gap: 5 }}>
            <span style={{ fontSize: 12, color: 'var(--text3)' }}>Kho nhận *</span>
            <select className="select" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
            </select>
          </label>
        ) : null}
        {action === 'move' ? (
          <label style={{ display: 'grid', gap: 5 }}>
            <span style={{ fontSize: 12, color: 'var(--text3)' }}>Công trình nhận *</span>
            <SearchSelect options={projects.map((p) => ({ value: p.id, label: p.name, sub: p.address || null }))} value={targetId} placeholder="Chọn công trình…" onChange={setTargetId} />
          </label>
        ) : null}
        <label style={{ display: 'grid', gap: 5 }}>
          <span style={{ fontSize: 12, color: 'var(--text3)' }}>Ngày</span>
          <input className="input" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>

      <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead style={{ background: 'var(--surface2)' }}>
            <tr style={{ color: 'var(--text3)', fontSize: 11.5 }}>
              <th style={{ textAlign: 'left', padding: '7px 10px' }}>Vật tư</th>
              <th style={{ textAlign: 'right', padding: '7px 10px' }}>Còn tại công trình</th>
              <th style={{ textAlign: 'right', padding: '7px 10px', width: 130 }}>Số lượng</th>
              <th style={{ textAlign: 'right', padding: '7px 10px' }}>Giá trị</th>
            </tr>
          </thead>
          <tbody>
            {materials.map((m) => {
              const v = Number(qty[m.material_key] || 0)
              const bad = v < 0 || v > m.on_site_qty + 1e-9
              return (
                <tr key={m.material_key} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ padding: '6px 10px' }}>{m.material_name || m.material_key}</td>
                  <td style={{ padding: '6px 10px', textAlign: 'right', color: 'var(--text2)' }}>{formatQty(m.on_site_qty)} {m.item_unit || ''}</td>
                  <td style={{ padding: '6px 10px' }}>
                    <input className="input" inputMode="decimal" value={qty[m.material_key] ?? ''} onChange={(e) => setQty((p) => ({ ...p, [m.material_key]: e.target.value }))} style={{ textAlign: 'right', borderColor: bad ? 'var(--red)' : undefined }} />
                  </td>
                  <td style={{ padding: '6px 10px', textAlign: 'right', color: 'var(--text2)' }}>{v > 0 && m.avg_unit_price ? formatVnd(Math.round(v * m.avg_unit_price)) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 13, textAlign: 'right' }}>Tổng giá trị: <b style={{ color: meta.color }}>{total ? `${formatVnd(total)} đ` : '—'}</b></div>

      <label style={{ display: 'grid', gap: 5 }}>
        <span style={{ fontSize: 12, color: 'var(--text3)' }}>{action === 'loss' ? 'Lý do hư hỏng / mất *' : 'Ghi chú'}</span>
        <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} style={{ resize: 'vertical' }} />
      </label>
    </Modal>
  )
}

type CloseChoice = Action | 'keep'
const CLOSE_CHOICES: { value: CloseChoice; label: string }[] = [
  { value: 'return', label: 'Trả về kho' },
  { value: 'move', label: 'Chuyển công trình khác' },
  { value: 'use', label: 'Ghi đã dùng hết' },
  { value: 'loss', label: 'Hư hỏng / mất' },
  { value: 'keep', label: 'Để lại, xử lý sau' },
]

/** Kết thúc công trình: chọn cách xử lý cho từng vật tư còn lại, ghi một lượt. */
function CloseOutModal({ projectId, materials, warehouses, projects, onClose, onDone }: {
  projectId: string
  materials: Material[]
  warehouses: Data['warehouses']
  projects: Data['projects']
  onClose: () => void
  onDone: () => void
}) {
  const [choice, setChoice] = useState<Record<string, CloseChoice>>(() => Object.fromEntries(materials.map((m) => [m.material_key, 'return' as CloseChoice])))
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(materials.map((m) => [m.material_key, String(m.on_site_qty)])))
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '')
  const [targetId, setTargetId] = useState('')
  const [lossNote, setLossNote] = useState('')
  const [busy, setBusy] = useState(false)

  const used = new Set(Object.values(choice))
  const sumBy = (a: Action) => materials.filter((m) => choice[m.material_key] === a).reduce((s, m) => s + Math.round(Number(qty[m.material_key] || 0) * m.avg_unit_price), 0)

  function setAll(c: CloseChoice) {
    setChoice(Object.fromEntries(materials.map((m) => [m.material_key, c])))
  }

  async function submit() {
    const groups = new Map<Action, { material_key: string; quantity: number }[]>()
    for (const m of materials) {
      const c = choice[m.material_key]
      if (c === 'keep') continue
      const v = Number(qty[m.material_key] || 0)
      if (!v) continue
      if (v < 0 || v > m.on_site_qty + 1e-9) return toast.error(`Số lượng không hợp lệ: ${m.material_name || m.material_key}`)
      groups.set(c, [...(groups.get(c) || []), { material_key: m.material_key, quantity: v }])
    }
    if (!groups.size) return toast.error('Chưa có vật tư nào được chọn cách xử lý')
    if (groups.has('return') && !warehouseId) return toast.error('Chọn kho nhận vật tư trả về')
    if (groups.has('move') && !targetId) return toast.error('Chọn công trình nhận')
    if (groups.has('loss') && !lossNote.trim()) return toast.error('Ghi lý do hư hỏng / mất')
    setBusy(true)
    const done: string[] = []
    const failed: string[] = []
    for (const [action, items] of Array.from(groups.entries())) {
      const r = await postAction(projectId, {
        action,
        items,
        warehouse_id: action === 'return' ? warehouseId : undefined,
        target_project_id: action === 'move' ? targetId : undefined,
        note: action === 'loss' ? lossNote.trim() : 'Xử lý vật tư khi kết thúc công trình',
      })
      if (r.ok) done.push(`${ACTION_META[action].label} (${items.length})`)
      else failed.push(`${ACTION_META[action].label}: ${r.error || 'lỗi'}`)
    }
    setBusy(false)
    if (done.length) toast.success(`Đã ghi: ${done.join(', ')}`)
    if (failed.length) { toast.error(failed.join(' · ')); if (done.length) onDone(); return }
    onDone()
  }

  return (
    <Modal
      width={900}
      title={`Xử lý vật tư còn lại · ${materials.length} loại`}
      hint="Chọn cách xử lý từng vật tư còn tại công trình, rồi ghi một lượt. Vật tư để lại vẫn hiện trong danh sách còn tồn."
      onClose={onClose}
      footer={<>
        <button className="btn-ghost" disabled={busy} onClick={onClose}>Đóng</button>
        <button className="btn-primary" disabled={busy} onClick={submit}>{busy ? 'Đang ghi…' : 'Ghi xử lý'}</button>
      </>}
    >
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5 }}>
        <span style={{ color: 'var(--text3)' }}>Chọn nhanh cho tất cả:</span>
        {CLOSE_CHOICES.map((c) => <button key={c.value} className="btn-ghost" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => setAll(c.value)}>{c.label}</button>)}
      </div>

      <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead style={{ background: 'var(--surface2)' }}>
            <tr style={{ color: 'var(--text3)', fontSize: 11.5 }}>
              <th style={{ textAlign: 'left', padding: '7px 10px' }}>Vật tư</th>
              <th style={{ textAlign: 'right', padding: '7px 10px' }}>Còn lại</th>
              <th style={{ textAlign: 'left', padding: '7px 10px', width: 200 }}>Cách xử lý</th>
              <th style={{ textAlign: 'right', padding: '7px 10px', width: 120 }}>Số lượng</th>
              <th style={{ textAlign: 'right', padding: '7px 10px' }}>Giá trị</th>
            </tr>
          </thead>
          <tbody>
            {materials.map((m) => {
              const c = choice[m.material_key]
              const v = Number(qty[m.material_key] || 0)
              return (
                <tr key={m.material_key} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ padding: '6px 10px' }}>{m.material_name || m.material_key}</td>
                  <td style={{ padding: '6px 10px', textAlign: 'right', color: 'var(--text2)', whiteSpace: 'nowrap' }}>{formatQty(m.on_site_qty)} {m.item_unit || ''}</td>
                  <td style={{ padding: '6px 10px' }}>
                    <select className="select" value={c} onChange={(e) => setChoice((p) => ({ ...p, [m.material_key]: e.target.value as CloseChoice }))}>
                      {CLOSE_CHOICES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '6px 10px' }}>
                    <input className="input" disabled={c === 'keep'} inputMode="decimal" value={qty[m.material_key] ?? ''} onChange={(e) => setQty((p) => ({ ...p, [m.material_key]: e.target.value }))} style={{ textAlign: 'right' }} />
                  </td>
                  <td style={{ padding: '6px 10px', textAlign: 'right', color: 'var(--text2)' }}>{c !== 'keep' && v > 0 && m.avg_unit_price ? formatVnd(Math.round(v * m.avg_unit_price)) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
        {used.has('return') ? (
          <label style={{ display: 'grid', gap: 5 }}>
            <span style={{ fontSize: 12, color: 'var(--text3)' }}>Kho nhận vật tư trả về · {formatVnd(sumBy('return'))} đ</span>
            <select className="select" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
            </select>
          </label>
        ) : null}
        {used.has('move') ? (
          <label style={{ display: 'grid', gap: 5 }}>
            <span style={{ fontSize: 12, color: 'var(--text3)' }}>Công trình nhận · {formatVnd(sumBy('move'))} đ</span>
            <SearchSelect options={projects.map((p) => ({ value: p.id, label: p.name, sub: p.address || null }))} value={targetId} placeholder="Chọn công trình…" onChange={setTargetId} />
          </label>
        ) : null}
        {used.has('loss') ? (
          <label style={{ display: 'grid', gap: 5 }}>
            <span style={{ fontSize: 12, color: 'var(--text3)' }}>Lý do hư hỏng / mất · {formatVnd(sumBy('loss'))} đ</span>
            <input className="input" value={lossNote} onChange={(e) => setLossNote(e.target.value)} />
          </label>
        ) : null}
        {used.has('use') ? (
          <div style={{ fontSize: 12.5, color: 'var(--text3)', alignSelf: 'end' }}>Ghi đã dùng: <b style={{ color: '#f97316' }}>{formatVnd(sumBy('use'))} đ</b> vào chi phí dự án.</div>
        ) : null}
      </div>
    </Modal>
  )
}
