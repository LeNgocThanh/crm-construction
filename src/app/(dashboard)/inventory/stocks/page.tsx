'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import {
  IDLE_DAYS,
  STOCK_STATE_META,
  type StockState,
  daysSince,
  downloadCsv,
  foldVi,
  formatQty,
  formatVnd,
  itemGroupLabel,
  stockState,
} from '@/lib/inventory/labels'

type Warehouse = { id: string; warehouse_code: string; warehouse_name: string }
type StockRow = {
  id: string
  warehouse_id: string
  material_key: string
  material_name?: string | null
  item_unit?: string | null
  on_hand_qty: number
  reserved_qty: number
  available_qty: number
  avg_unit_cost?: number
  stock_value?: number
  min_qty?: number | null
  max_qty?: number | null
  last_in_at?: string | null
  last_out_at?: string | null
  updated_at?: string | null
  warehouse?: Warehouse | null
  catalog_item?: { item_group?: string | null; item_name?: string | null } | null
}

type SortKey = 'name' | 'qty' | 'value' | 'state' | 'last'
type StateFilter = '' | StockState | 'no_min'

const STATE_ORDER: Record<StockState, number> = { out: 0, low: 1, over: 2, idle: 3, ok: 4 }

function lastMove(r: StockRow) {
  const t = [r.last_in_at, r.last_out_at].map((d) => (d ? new Date(d).getTime() : 0)).reduce((a, b) => Math.max(a, b), 0)
  return t || 0
}

function fmtDate(value?: string | number | null) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('vi-VN')
}

export default function InventoryStocksPage() {
  const searchParams = useSearchParams()
  const [rows, setRows] = useState<StockRow[]>([])
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [loading, setLoading] = useState(true)
  const [warehouseId, setWarehouseId] = useState(String(searchParams.get('warehouse_id') || ''))
  const [query, setQuery] = useState(String(searchParams.get('material_key') || ''))
  const [group, setGroup] = useState('')
  const [stateFilter, setStateFilter] = useState<StateFilter>(searchParams.get('low_only') === 'true' ? 'low' : '')
  const [hideEmpty, setHideEmpty] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'state', dir: 1 })
  const [editing, setEditing] = useState<{ id: string; field: 'min_qty' | 'max_qty'; value: string } | null>(null)
  const [cardStockId, setCardStockId] = useState('')

  async function loadRows() {
    setLoading(true)
    const sp = new URLSearchParams()
    if (warehouseId) sp.set('warehouse_id', warehouseId)
    const res = await fetch(`/api/inventory/stocks?${sp.toString()}`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    setRows(Array.isArray(j?.data) ? j.data : [])
    setLoading(false)
  }

  useEffect(() => {
    fetch('/api/settings/warehouses?active_only=true')
      .then((r) => r.json())
      .then((j) => setWarehouses(Array.isArray(j?.data) ? j.data : []))
      .catch(() => setWarehouses([]))
  }, [])

  useEffect(() => {
    loadRows()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouseId])

  const withState = useMemo(() => rows.map((r) => ({ ...r, _state: stockState(r) })), [rows])

  const groups = useMemo(() => {
    const set = new Set<string>()
    for (const r of rows) set.add(String(r.catalog_item?.item_group || 'khac'))
    return Array.from(set).sort((a, b) => itemGroupLabel(a).localeCompare(itemGroupLabel(b), 'vi'))
  }, [rows])

  const counts = useMemo(() => {
    const c = { total: 0, value: 0, out: 0, low: 0, over: 0, idle: 0, no_min: 0 }
    for (const r of withState) {
      c.total += 1
      c.value += Number(r.stock_value || 0)
      if (r._state !== 'ok') c[r._state] += 1
      if (r.min_qty == null || Number(r.min_qty) <= 0) c.no_min += 1
    }
    return c
  }, [withState])

  const view = useMemo(() => {
    const q = foldVi(query)
    const list = withState.filter((r) => {
      if (q && !foldVi(`${r.material_name || ''} ${r.material_key}`).includes(q)) return false
      if (group && String(r.catalog_item?.item_group || 'khac') !== group) return false
      if (hideEmpty && Number(r.on_hand_qty || 0) <= 0) return false
      if (stateFilter === 'no_min') return r.min_qty == null || Number(r.min_qty) <= 0
      if (stateFilter && r._state !== stateFilter) return false
      return true
    })
    const cmp = (a: typeof list[number], b: typeof list[number]) => {
      switch (sort.key) {
        case 'name': return String(a.material_name || a.material_key).localeCompare(String(b.material_name || b.material_key), 'vi')
        case 'qty': return Number(a.on_hand_qty || 0) - Number(b.on_hand_qty || 0)
        case 'value': return Number(a.stock_value || 0) - Number(b.stock_value || 0)
        case 'last': return lastMove(a) - lastMove(b)
        default: return STATE_ORDER[a._state] - STATE_ORDER[b._state] || Number(b.stock_value || 0) - Number(a.stock_value || 0)
      }
    }
    return [...list].sort((a, b) => cmp(a, b) * sort.dir)
  }, [withState, query, group, hideEmpty, stateFilter, sort])

  // Kho có hàng chạm mức tối thiểu → cho tạo đề nghị mua ngay (chưa lọc kho thì lấy kho đầu tiên có hàng thiếu)
  const buyWarehouseId = useMemo(
    () => rows.find((r) => Number(r.min_qty || 0) > 0 && Number(r.on_hand_qty || 0) <= Number(r.min_qty))?.warehouse_id || '',
    [rows],
  )
  const viewValue = useMemo(() => view.reduce((s, r) => s + Number(r.stock_value || 0), 0), [view])

  function toggleSort(key: SortKey) {
    setSort((p) => (p.key === key ? { key, dir: (p.dir * -1) as 1 | -1 } : { key, dir: key === 'name' || key === 'state' ? 1 : -1 }))
  }

  async function saveLevel() {
    if (!editing) return
    const row = rows.find((r) => r.id === editing.id)
    const raw = editing.value.trim()
    const current = row?.[editing.field]
    if (row && String(current ?? '') === raw) { setEditing(null); return }
    const res = await fetch(`/api/inventory/stocks/${editing.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [editing.field]: raw === '' ? null : raw }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { toast.error(j?.error || 'Không lưu được mức tồn'); return }
    setRows((p) => p.map((r) => (r.id === editing.id ? { ...r, min_qty: j.data.min_qty, max_qty: j.data.max_qty } : r)))
    toast.success(editing.field === 'min_qty' ? 'Đã lưu mức tối thiểu' : 'Đã lưu mức tối đa')
    setEditing(null)
  }

  function exportCsv() {
    const wh = warehouses.find((w) => w.id === warehouseId)
    downloadCsv(
      `ton-kho${wh ? '-' + foldVi(wh.warehouse_code).replace(/[^a-z0-9]+/g, '-') : ''}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Kho', 'Mã vật tư', 'Tên vật tư', 'Nhóm', 'Đơn vị', 'Tồn', 'Đang giữ chỗ', 'Khả dụng', 'Giá vốn BQ', 'Giá trị tồn', 'Tối thiểu', 'Tối đa', 'Tình trạng', 'Nhập cuối', 'Xuất cuối'],
      view.map((r) => [
        r.warehouse?.warehouse_name || '',
        r.material_key,
        r.material_name || '',
        itemGroupLabel(r.catalog_item?.item_group),
        r.item_unit || '',
        Number(r.on_hand_qty || 0),
        Number(r.reserved_qty || 0),
        Number(r.available_qty || 0),
        Number(r.avg_unit_cost || 0),
        Number(r.stock_value || 0),
        r.min_qty ?? '',
        r.max_qty ?? '',
        STOCK_STATE_META[r._state].label,
        fmtDate(r.last_in_at),
        fmtDate(r.last_out_at),
      ]),
    )
  }

  const chips: Array<{ key: StateFilter; label: string; count?: number; color?: string }> = [
    { key: '', label: 'Tất cả', count: counts.total },
    { key: 'out', label: 'Hết hàng', count: counts.out, color: STOCK_STATE_META.out.color },
    { key: 'low', label: 'Sắp hết', count: counts.low, color: STOCK_STATE_META.low.color },
    { key: 'over', label: 'Vượt mức tối đa', count: counts.over, color: STOCK_STATE_META.over.color },
    { key: 'idle', label: `Đứng yên ≥ ${IDLE_DAYS} ngày`, count: counts.idle, color: STOCK_STATE_META.idle.color },
    { key: 'no_min', label: 'Chưa đặt mức tối thiểu', count: counts.no_min },
  ]

  const th = (label: string, key?: SortKey, align: 'left' | 'right' | 'center' = 'left') => (
    <th
      onClick={key ? () => toggleSort(key) : undefined}
      style={{ textAlign: align, padding: '9px 10px', fontSize: 11.5, fontWeight: 700, color: 'var(--text3)', cursor: key ? 'pointer' : 'default', whiteSpace: 'nowrap', userSelect: 'none' }}
    >
      {label}{key && sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </th>
  )

  const levelCell = (r: StockRow, field: 'min_qty' | 'max_qty') => {
    const isEditing = editing?.id === r.id && editing.field === field
    if (isEditing) {
      return (
        <input
          autoFocus
          className="input"
          inputMode="decimal"
          value={editing.value}
          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
          onBlur={saveLevel}
          onKeyDown={(e) => {
            if (e.key === 'Enter') saveLevel()
            if (e.key === 'Escape') setEditing(null)
          }}
          onClick={(e) => e.stopPropagation()}
          style={{ width: 80, padding: '3px 6px', textAlign: 'right', fontSize: 12.5 }}
        />
      )
    }
    const v = r[field]
    return (
      <button
        type="button"
        title="Bấm để sửa"
        onClick={(e) => { e.stopPropagation(); setEditing({ id: r.id, field, value: v != null ? String(v) : '' }) }}
        style={{ background: 'none', border: '1px dashed transparent', borderRadius: 4, padding: '2px 6px', cursor: 'pointer', color: v != null ? 'var(--text2)' : 'var(--text4)', fontSize: 12.5 }}
        onMouseEnter={(e) => (e.currentTarget.style.borderColor = 'var(--border)')}
        onMouseLeave={(e) => (e.currentTarget.style.borderColor = 'transparent')}
      >
        {v != null ? formatQty(v) : 'Đặt'}
      </button>
    )
  }

  return (
    <div className="fade-up">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Tồn kho</h1>
          <div style={{ fontSize: 13, color: 'var(--text3)', marginTop: 4 }}>
            Bấm vào một dòng để xem thẻ kho. Bấm vào ô mức tối thiểu / tối đa để sửa.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-ghost" onClick={loadRows}>↻ Tải lại</button>
          <button className="btn-ghost" onClick={exportCsv} disabled={!view.length}>⬇ Xuất Excel</button>
          {buyWarehouseId ? (
            <Link className="btn-primary" href={`/inventory/purchases?new=request&source=low_stock&warehouse_id=${buyWarehouseId}`}>+ Đề nghị mua hàng sắp hết</Link>
          ) : null}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
        {[
          { label: 'Dòng vật tư đang theo dõi', value: String(counts.total), color: 'var(--text)' },
          { label: 'Giá trị tồn kho', value: `${formatVnd(counts.value)} đ`, color: '#f97316' },
          { label: 'Hết hàng', value: String(counts.out), color: STOCK_STATE_META.out.color, filter: 'out' as StateFilter },
          { label: 'Sắp hết (dưới mức tối thiểu)', value: String(counts.low), color: STOCK_STATE_META.low.color, filter: 'low' as StateFilter },
          { label: `Đứng yên ≥ ${IDLE_DAYS} ngày`, value: String(counts.idle), color: 'var(--text2)', filter: 'idle' as StateFilter },
        ].map((k) => (
          <div
            key={k.label}
            className="card"
            onClick={k.filter ? () => setStateFilter(k.filter!) : undefined}
            style={{ padding: '12px 14px', cursor: k.filter ? 'pointer' : 'default', outline: k.filter && stateFilter === k.filter ? '1px solid var(--accent)' : 'none' }}
          >
            <div style={{ fontSize: 12, color: 'var(--text3)' }}>{k.label}</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: k.color, marginTop: 4 }}>{k.value}</div>
          </div>
        ))}
      </div>

      <div className="card" style={{ padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 1fr) minmax(220px, 1.5fr) minmax(160px, 1fr) auto', gap: 8, alignItems: 'center' }}>
          <select className="select" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
            <option value="">Tất cả kho</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
          </select>
          <input className="input" placeholder="Tìm theo tên hoặc mã vật tư (không cần dấu)…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select className="select" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Tất cả nhóm vật tư</option>
            {groups.map((g) => <option key={g} value={g}>{itemGroupLabel(g)}</option>)}
          </select>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text2)', whiteSpace: 'nowrap' }}>
            <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} />
            Ẩn dòng tồn = 0
          </label>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
          {chips.map((c) => {
            const on = stateFilter === c.key
            return (
              <button
                key={c.key || 'all'}
                type="button"
                onClick={() => setStateFilter(c.key)}
                style={{
                  padding: '4px 10px', borderRadius: 999, fontSize: 12, cursor: 'pointer',
                  border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`,
                  background: on ? 'var(--accent-dim)' : 'transparent',
                  color: on ? 'var(--text)' : 'var(--text2)',
                }}
              >
                {c.color ? <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 99, background: c.color, marginRight: 6 }} /> : null}
                {c.label}{c.count != null ? ` (${c.count})` : ''}
              </button>
            )
          })}
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto', maxHeight: 'calc(100vh - 360px)', minHeight: 240 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead style={{ position: 'sticky', top: 0, background: 'var(--surface2)', zIndex: 1 }}>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                {th('Vật tư', 'name')}
                {th('Kho')}
                {th('Tồn', 'qty', 'right')}
                {th('Đơn vị', undefined, 'center')}
                {th('Giá vốn BQ', undefined, 'right')}
                {th('Giá trị tồn', 'value', 'right')}
                {th('Tối thiểu', undefined, 'right')}
                {th('Tối đa', undefined, 'right')}
                {th('Tình trạng', 'state')}
                {th('Phát sinh cuối', 'last')}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={10} style={{ padding: 16, color: 'var(--text3)' }}>Đang tải…</td></tr>
              ) : view.length === 0 ? (
                <tr><td colSpan={10} style={{ padding: 16, color: 'var(--text3)' }}>{rows.length ? 'Không có dòng nào khớp bộ lọc.' : 'Chưa có dữ liệu tồn kho.'}</td></tr>
              ) : view.map((r) => {
                const meta = STOCK_STATE_META[r._state]
                const last = lastMove(r)
                const idle = last ? daysSince(new Date(last)) : null
                return (
                  <tr
                    key={r.id}
                    onClick={() => setCardStockId(r.id)}
                    style={{ borderBottom: '1px solid var(--border)', cursor: 'pointer', background: cardStockId === r.id ? 'var(--surface3)' : 'transparent' }}
                    onMouseEnter={(e) => { if (cardStockId !== r.id) e.currentTarget.style.background = 'var(--surface2)' }}
                    onMouseLeave={(e) => { if (cardStockId !== r.id) e.currentTarget.style.background = 'transparent' }}
                  >
                    <td style={{ padding: '8px 10px', minWidth: 200 }}>
                      <div style={{ fontWeight: 600 }}>{r.material_name || r.material_key}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>
                        {r.material_key} · {itemGroupLabel(r.catalog_item?.item_group)}
                      </div>
                    </td>
                    <td style={{ padding: '8px 10px', color: 'var(--text2)', whiteSpace: 'nowrap' }}>{r.warehouse?.warehouse_name || '—'}</td>
                    <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700, color: meta.color === 'var(--green)' ? 'var(--text)' : meta.color }}>
                      {formatQty(r.on_hand_qty)}
                      {Number(r.reserved_qty || 0) > 0 ? (
                        <div style={{ fontSize: 11, fontWeight: 400, color: 'var(--text3)' }}>khả dụng {formatQty(r.available_qty)}</div>
                      ) : null}
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'center', color: 'var(--text3)' }}>{r.item_unit || '—'}</td>
                    <td style={{ padding: '8px 10px', textAlign: 'right', color: 'var(--text2)' }}>{formatVnd(r.avg_unit_cost)}</td>
                    <td style={{ padding: '8px 10px', textAlign: 'right', color: '#f97316', fontWeight: 600 }}>{formatVnd(r.stock_value)}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}>{levelCell(r, 'min_qty')}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}>{levelCell(r, 'max_qty')}</td>
                    <td style={{ padding: '8px 10px' }}>
                      <span style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 999, background: meta.bg, color: meta.color, whiteSpace: 'nowrap' }}>{meta.label}</span>
                    </td>
                    <td style={{ padding: '8px 10px', color: 'var(--text3)', fontSize: 12, whiteSpace: 'nowrap' }}>
                      {last ? `${fmtDate(last)}${idle != null ? ` · ${idle} ngày` : ''}` : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!loading && view.length ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', borderTop: '1px solid var(--border)', fontSize: 12.5, color: 'var(--text3)' }}>
            <span>{view.length} dòng</span>
            <span>Giá trị các dòng đang hiện: <b style={{ color: '#f97316' }}>{formatVnd(viewValue)} đ</b></span>
          </div>
        ) : null}
      </div>

      {cardStockId ? <StockCardDrawer stockId={cardStockId} onClose={() => setCardStockId('')} /> : null}
    </div>
  )
}

type CardData = {
  stock: {
    id: string; material_key: string; material_name?: string | null; item_unit?: string | null
    on_hand_qty: number; avg_unit_cost: number; stock_value: number
    warehouse?: { warehouse_name: string } | null
  }
  opening_qty: number
  total_in: number
  total_out: number
  closing_qty: number
  mismatch: boolean
  rows: Array<{
    id: string; txn_id: string; txn_code: string; txn_type: string; txn_type_label: string; txn_date: string
    in_qty: number; out_qty: number; balance: number; unit_price: number | null; partner: string | null; note: string | null
  }>
}

function StockCardDrawer({ stockId, onClose }: { stockId: string; onClose: () => void }) {
  const [data, setData] = useState<CardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [range, setRange] = useState({ from: '', to: '' })

  async function load() {
    setLoading(true)
    setError('')
    const sp = new URLSearchParams()
    if (range.from) sp.set('from', range.from)
    if (range.to) sp.set('to', range.to)
    const res = await fetch(`/api/inventory/stocks/${stockId}/card?${sp.toString()}`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { setError(j?.error || 'Không tải được thẻ kho'); setData(null) }
    else setData(j.data)
    setLoading(false)
  }

  useEffect(() => {
    load()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockId, range.from, range.to])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const unit = data?.stock.item_unit || ''

  function exportCard() {
    if (!data) return
    downloadCsv(
      `the-kho-${foldVi(data.stock.material_key).replace(/[^a-z0-9]+/g, '-')}.csv`,
      ['Ngày', 'Số phiếu', 'Loại', 'Nhập', 'Xuất', 'Tồn', 'Đơn giá', 'Đối tác', 'Ghi chú'],
      [...data.rows].reverse().map((r) => [
        new Date(r.txn_date).toLocaleString('vi-VN'), r.txn_code, r.txn_type_label,
        r.in_qty || '', r.out_qty || '', r.balance, r.unit_price ?? '', r.partner || '', r.note || '',
      ]),
    )
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
      <div style={{ position: 'relative', width: 'min(760px, 100vw)', height: '100%', background: 'var(--surface)', borderLeft: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>Thẻ kho · {data?.stock.warehouse?.warehouse_name || '…'}</div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>{data?.stock.material_name || data?.stock.material_key || 'Đang tải…'}</div>
            {data ? <div style={{ fontSize: 12, color: 'var(--text3)' }}>{data.stock.material_key}{unit ? ` · ${unit}` : ''}</div> : null}
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <button className="btn-ghost" onClick={exportCard} disabled={!data?.rows.length}>⬇ Excel</button>
            <button className="btn-ghost" onClick={onClose}>✕</button>
          </div>
        </div>

        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, color: 'var(--text3)' }}>
            Từ <input className="input" type="date" value={range.from} onChange={(e) => setRange((p) => ({ ...p, from: e.target.value }))} style={{ width: 150 }} />
            đến <input className="input" type="date" value={range.to} onChange={(e) => setRange((p) => ({ ...p, to: e.target.value }))} style={{ width: 150 }} />
            {range.from || range.to ? <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => setRange({ from: '', to: '' })}>Bỏ lọc ngày</button> : null}
          </div>
          {data ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {[
                { label: 'Tồn đầu kỳ', value: formatQty(data.opening_qty) },
                { label: 'Nhập trong kỳ', value: `+${formatQty(data.total_in)}`, color: 'var(--green)' },
                { label: 'Xuất trong kỳ', value: `−${formatQty(data.total_out)}`, color: 'var(--red)' },
                { label: 'Tồn cuối kỳ', value: formatQty(data.closing_qty), color: 'var(--text)' },
              ].map((k) => (
                <div key={k.label} style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{k.label}</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: k.color || 'var(--text2)' }}>{k.value} <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text3)' }}>{unit}</span></div>
                </div>
              ))}
            </div>
          ) : null}
          {data?.mismatch ? (
            <div style={{ fontSize: 12, color: '#f59e0b' }}>
              ⚠ Tồn theo thẻ kho ({formatQty(data.closing_qty)}) khác tồn hiện tại ({formatQty(data.stock.on_hand_qty)}). Có thể do dữ liệu nhập trước khi có phiếu kho; nên kiểm kê để khớp lại.
            </div>
          ) : null}
        </div>

        <div style={{ flex: 1, overflowY: 'auto' }}>
          {loading ? (
            <div style={{ padding: 16, color: 'var(--text3)' }}>Đang tải thẻ kho…</div>
          ) : error ? (
            <div style={{ padding: 16, color: 'var(--red)' }}>{error}</div>
          ) : !data?.rows.length ? (
            <div style={{ padding: 16, color: 'var(--text3)' }}>Chưa có phiếu nào đã ghi sổ trong khoảng này.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead style={{ position: 'sticky', top: 0, background: 'var(--surface2)' }}>
                <tr style={{ color: 'var(--text3)', fontSize: 11.5 }}>
                  <th style={{ textAlign: 'left', padding: '8px 10px' }}>Ngày / số phiếu</th>
                  <th style={{ textAlign: 'right', padding: '8px 10px' }}>Nhập</th>
                  <th style={{ textAlign: 'right', padding: '8px 10px' }}>Xuất</th>
                  <th style={{ textAlign: 'right', padding: '8px 10px' }}>Tồn</th>
                  <th style={{ textAlign: 'right', padding: '8px 10px' }}>Đơn giá</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '7px 10px' }}>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                        <span style={{ color: 'var(--text2)' }}>{new Date(r.txn_date).toLocaleDateString('vi-VN')}</span>
                        <Link href={`/inventory/transactions/${r.txn_id}/print`} target="_blank" style={{ color: 'var(--accent)', fontWeight: 600 }}>{r.txn_code}</Link>
                        <span style={{ fontSize: 11, color: 'var(--text3)' }}>{r.txn_type_label}</span>
                      </div>
                      {r.partner || r.note ? (
                        <div style={{ fontSize: 11.5, color: 'var(--text3)', marginTop: 2 }}>{[r.partner, r.note].filter(Boolean).join(' · ')}</div>
                      ) : null}
                    </td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', color: 'var(--green)' }}>{r.in_qty ? `+${formatQty(r.in_qty)}` : ''}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', color: 'var(--red)' }}>{r.out_qty ? `−${formatQty(r.out_qty)}` : ''}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700 }}>{formatQty(r.balance)}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', color: 'var(--text3)' }}>{r.unit_price != null ? formatVnd(r.unit_price) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
