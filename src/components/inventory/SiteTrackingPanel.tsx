'use client'
// Chọn cách quản lý từng vật tư khi xuất ra công trình: theo dõi tồn hay tính chi phí luôn.
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { SITE_TRACKING_LABEL, type SiteTracking, foldVi, itemGroupLabel } from '@/lib/inventory/labels'

type Row = {
  id: string
  item_code: string
  item_name: string
  item_unit: string
  item_group: string
  site_tracking: string | null
  default_tracking: SiteTracking
  effective_tracking: SiteTracking
}

export default function SiteTrackingPanel() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [only, setOnly] = useState<'' | SiteTracking>('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  async function load() {
    setLoading(true)
    const j = await fetch('/api/inventory/site-tracking', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}))
    setRows(Array.isArray(j?.data) ? j.data : [])
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const view = useMemo(() => {
    const q = foldVi(query)
    return rows.filter((r) => (!q || foldVi(`${r.item_name} ${r.item_code}`).includes(q)) && (!only || r.effective_tracking === only))
  }, [rows, query, only])

  const counts = useMemo(() => ({
    track: rows.filter((r) => r.effective_tracking === 'track').length,
    expense: rows.filter((r) => r.effective_tracking === 'expense').length,
  }), [rows])

  async function apply(ids: string[], value: SiteTracking | null) {
    if (!ids.length) return
    setBusy(true)
    const res = await fetch('/api/inventory/site-tracking', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, site_tracking: value }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { toast.error(j?.error || 'Không lưu được'); return }
    toast.success(`Đã cập nhật ${j?.data?.updated ?? ids.length} vật tư`)
    setSelected(new Set())
    load()
  }

  const allChecked = view.length > 0 && view.every((r) => selected.has(r.id))

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 12 }}>
      <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>
        <div style={{ fontWeight: 800 }}>Vật tư tại công trình: cách quản lý khi xuất kho</div>
        <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 4, lineHeight: 1.5 }}>
          <b style={{ color: '#f97316' }}>Theo dõi tồn</b>: vật tư nằm trong mục &quot;vật tư tại công trình&quot; tới khi kết thúc dự án (trả kho, chuyển công trình khác hoặc ghi đã dùng).{' '}
          <b>Tính chi phí luôn</b>: xuất ra là coi như đã dùng, phù hợp vật tư rẻ, dùng nhanh.
          Để &quot;Theo nhóm&quot; thì nhóm <i>Khác</i> tính chi phí luôn, các nhóm còn lại theo dõi tồn.
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="input" placeholder="Tìm vật tư…" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 260 }} />
          <select className="select" value={only} onChange={(e) => setOnly(e.target.value as any)} style={{ maxWidth: 240 }}>
            <option value="">Tất cả ({rows.length})</option>
            <option value="track">Theo dõi tồn ({counts.track})</option>
            <option value="expense">Tính chi phí luôn ({counts.expense})</option>
          </select>
          {selected.size ? (
            <span style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5 }}>
              Đã chọn {selected.size}:
              <button className="btn-ghost" disabled={busy} onClick={() => apply(Array.from(selected), 'track')}>Theo dõi tồn</button>
              <button className="btn-ghost" disabled={busy} onClick={() => apply(Array.from(selected), 'expense')}>Tính chi phí luôn</button>
              <button className="btn-ghost" disabled={busy} onClick={() => apply(Array.from(selected), null)}>Theo nhóm</button>
            </span>
          ) : null}
        </div>
      </div>
      <div style={{ maxHeight: 420, overflowY: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead style={{ position: 'sticky', top: 0, background: 'var(--surface2)' }}>
            <tr style={{ color: 'var(--text3)', fontSize: 11.5 }}>
              <th style={{ width: 34, padding: '8px 10px' }}>
                <input type="checkbox" checked={allChecked} onChange={(e) => setSelected(e.target.checked ? new Set(view.map((r) => r.id)) : new Set())} />
              </th>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}>Vật tư</th>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}>Nhóm</th>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}>Cách quản lý</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} style={{ padding: 14, color: 'var(--text3)' }}>Đang tải…</td></tr>
            ) : view.length === 0 ? (
              <tr><td colSpan={4} style={{ padding: 14, color: 'var(--text3)' }}>Không có vật tư.</td></tr>
            ) : view.map((r) => (
              <tr key={r.id} style={{ borderBottom: '1px solid var(--border)' }}>
                <td style={{ padding: '6px 10px', textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    onChange={(e) => setSelected((p) => { const n = new Set(p); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n })}
                  />
                </td>
                <td style={{ padding: '6px 10px' }}>
                  <div style={{ fontWeight: 600 }}>{r.item_name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{r.item_code} · {r.item_unit}</div>
                </td>
                <td style={{ padding: '6px 10px', color: 'var(--text2)' }}>{itemGroupLabel(r.item_group)}</td>
                <td style={{ padding: '6px 10px' }}>
                  <select
                    className="select"
                    disabled={busy}
                    value={r.site_tracking || ''}
                    onChange={(e) => apply([r.id], (e.target.value || null) as SiteTracking | null)}
                    style={{ maxWidth: 280, color: r.effective_tracking === 'track' ? '#f97316' : 'var(--text2)' }}
                  >
                    <option value="">Theo nhóm ({r.default_tracking === 'track' ? 'theo dõi tồn' : 'tính chi phí luôn'})</option>
                    <option value="track">{SITE_TRACKING_LABEL.track}</option>
                    <option value="expense">{SITE_TRACKING_LABEL.expense}</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
