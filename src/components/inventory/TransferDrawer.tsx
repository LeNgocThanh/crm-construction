'use client'

// Chuyển kho một phiếu: chọn kho đi / kho đến và vật tư; hệ thống tạo cặp phiếu xuất chuyển + nhập chuyển và ghi sổ luôn.
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import MaterialPicker from '@/components/inventory/MaterialPicker'
import { formatQty, formatVnd } from '@/lib/inventory/labels'

type Warehouse = { id: string; warehouse_code: string; warehouse_name: string }
type CatalogItem = { id: string; item_code: string; item_name: string; item_unit: string; item_group?: string | null }
type Line = { catalog_item_id: string; material_key: string; material_name: string; item_unit: string; quantity: string }
type StockInfo = { on_hand: number; avg: number }

function toLocalInput(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const emptyLine = (): Line => ({ catalog_item_id: '', material_key: '', material_name: '', item_unit: '', quantity: '' })

export default function TransferDrawer({
  warehouses, catalog, onClose, onDone,
}: {
  warehouses: Warehouse[]
  catalog: CatalogItem[]
  onClose: () => void
  onDone: (outTxnId: string) => void
}) {
  const [fromId, setFromId] = useState(warehouses[0]?.id || '')
  const [toId, setToId] = useState(warehouses[1]?.id || '')
  const [date, setDate] = useState(toLocalInput())
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<Line[]>([emptyLine()])
  const [stocks, setStocks] = useState<Map<string, StockInfo>>(new Map())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!fromId) { setStocks(new Map()); return }
    fetch(`/api/inventory/stocks?warehouse_id=${encodeURIComponent(fromId)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setStocks(new Map((Array.isArray(j?.data) ? j.data : []).map((s: any) => [
        String(s.material_key), { on_hand: Number(s.on_hand_qty || 0), avg: Number(s.avg_unit_cost || 0) },
      ]))))
      .catch(() => setStocks(new Map()))
  }, [fromId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Chỉ cho chọn vật tư đang có tồn ở kho đi
  const pickable = useMemo(() => catalog.filter((c) => (stocks.get(c.item_code)?.on_hand || 0) > 0), [catalog, stocks])

  function pick(idx: number, id: string) {
    const c = catalog.find((x) => x.id === id)
    if (!c) return
    setLines((p) => p.map((l, i) => (i === idx ? { ...l, catalog_item_id: c.id, material_key: c.item_code, material_name: c.item_name, item_unit: c.item_unit } : l)))
  }

  const filled = lines.filter((l) => l.material_key)
  const total = filled.reduce((s, l) => s + Math.round(Number(l.quantity || 0) * (stocks.get(l.material_key)?.avg || 0)), 0)

  async function submit() {
    if (!fromId || !toId) return toast.error('Chọn kho đi và kho đến')
    if (fromId === toId) return toast.error('Kho đi và kho đến phải khác nhau')
    if (!filled.length) return toast.error('Cần ít nhất 1 dòng vật tư')
    for (const l of filled) {
      const q = Number(l.quantity)
      if (!(q > 0)) return toast.error(`Số lượng chưa hợp lệ: ${l.material_name}`)
      const onHand = stocks.get(l.material_key)?.on_hand || 0
      if (q > onHand) return toast.error(`Không đủ tồn: ${l.material_name} (tồn ${formatQty(onHand)})`)
    }
    setBusy(true)
    const res = await fetch('/api/inventory/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from_warehouse_id: fromId,
        to_warehouse_id: toId,
        txn_date: date ? new Date(date).toISOString() : null,
        note: note.trim() || null,
        items: filled.map((l) => ({ catalog_item_id: l.catalog_item_id, material_key: l.material_key, material_name: l.material_name, item_unit: l.item_unit, quantity: Number(l.quantity) })),
      }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return toast.error(j?.error || 'Không chuyển kho được')
    toast.success(`Đã chuyển kho: ${j.data.out_txn_code} → ${j.data.in_txn_code}`)
    onDone(j.data.out_txn_id)
  }

  const cols = 'minmax(200px, 2fr) 100px 60px 120px 28px'
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
      <div style={{ position: 'relative', width: 'min(820px, 100vw)', height: '100%', background: 'var(--surface)', borderLeft: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--blue)' }}>Chuyển kho</div>
            <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 2 }}>
              Ghi sổ ngay cả hai đầu: kho đi giảm tồn, kho đến tăng tồn theo giá vốn bình quân của kho đi.
            </div>
          </div>
          <button className="btn-ghost" onClick={onClose}>✕</button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', gap: 14, alignContent: 'start' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <label style={{ display: 'grid', gap: 5 }}>
              <span style={{ fontSize: 12, color: 'var(--text3)' }}>Kho đi *</span>
              <select className="select" value={fromId} onChange={(e) => { setFromId(e.target.value); setLines([emptyLine()]) }}>
                <option value="">Chọn kho</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 5 }}>
              <span style={{ fontSize: 12, color: 'var(--text3)' }}>Kho đến *</span>
              <select className="select" value={toId} onChange={(e) => setToId(e.target.value)}>
                <option value="">Chọn kho</option>
                {warehouses.filter((w) => w.id !== fromId).map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 5 }}>
              <span style={{ fontSize: 12, color: 'var(--text3)' }}>Ngày chuyển</span>
              <input className="input" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
          </div>

          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', marginBottom: 6 }}>VẬT TƯ ({pickable.length} loại đang có tồn ở kho đi)</div>
            <div style={{ border: '1px solid var(--border)', borderRadius: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '7px 10px', fontSize: 11.5, color: 'var(--text3)', background: 'var(--surface2)', borderBottom: '1px solid var(--border)' }}>
                <div>Vật tư</div><div style={{ textAlign: 'right' }}>Số lượng</div><div>ĐVT</div><div style={{ textAlign: 'right' }}>Giá trị (ước tính)</div><div />
              </div>
              {lines.map((l, idx) => {
                const st = l.material_key ? stocks.get(l.material_key) : undefined
                const q = Number(l.quantity || 0)
                const over = !!st && q > st.on_hand
                return (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '7px 10px', borderBottom: '1px solid var(--border)', alignItems: 'start' }}>
                    <div style={{ minWidth: 0 }}>
                      <MaterialPicker items={pickable} value={l.catalog_item_id} onChange={(v) => pick(idx, v)} disabled={!fromId} />
                      {st ? (
                        <div style={{ fontSize: 11, marginTop: 3, color: over ? 'var(--red)' : 'var(--text3)' }}>
                          Tồn: {formatQty(st.on_hand)} · giá vốn {formatVnd(st.avg)}{over ? ' · không đủ' : ''}
                          {!over && st.on_hand > 0 ? (
                            <button type="button" onClick={() => setLines((p) => p.map((x, i) => (i === idx ? { ...x, quantity: String(st.on_hand) } : x)))} style={{ marginLeft: 6, background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', fontSize: 11, padding: 0 }}>chuyển hết</button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    <input className="input" inputMode="decimal" value={l.quantity} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))} style={{ textAlign: 'right', borderColor: over ? 'var(--red)' : undefined }} />
                    <div style={{ paddingTop: 7, color: 'var(--text3)', fontSize: 12.5 }}>{l.item_unit || '—'}</div>
                    <div style={{ paddingTop: 7, textAlign: 'right', fontSize: 12.5, color: 'var(--text2)' }}>{st && q > 0 ? formatVnd(Math.round(q * st.avg)) : '—'}</div>
                    <button type="button" title="Xóa dòng" onClick={() => setLines((p) => (p.length > 1 ? p.filter((_, i) => i !== idx) : [emptyLine()]))} style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', paddingTop: 7 }}>✕</button>
                  </div>
                )
              })}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px' }}>
                <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => setLines((p) => [...p, emptyLine()])}>+ Thêm dòng</button>
                <span style={{ fontSize: 13 }}>Tổng giá trị: <b style={{ color: 'var(--blue)' }}>{total ? `${formatVnd(total)} đ` : '—'}</b></span>
              </div>
            </div>
          </div>

          <label style={{ display: 'grid', gap: 5 }}>
            <span style={{ fontSize: 12, color: 'var(--text3)' }}>Ghi chú (người vận chuyển, xe, lý do…)</span>
            <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} style={{ resize: 'vertical' }} />
          </label>
        </div>

        <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn-ghost" disabled={busy} onClick={onClose}>Đóng</button>
          <button className="btn-primary" disabled={busy} onClick={submit}>{busy ? 'Đang chuyển…' : 'Chuyển kho và ghi sổ'}</button>
        </div>
      </div>
    </div>
  )
}
