'use client'

// Phần dùng chung cho trang Mua hàng: kiểu dữ liệu, nhãn trạng thái, ngăn kéo, bảng nhập dòng vật tư.
import { useCallback, useEffect, useState } from 'react'
import MaterialPicker, { type MaterialOption } from '@/components/inventory/MaterialPicker'
import type { SearchOption } from '@/components/common/SearchSelect'
import { formatVnd } from '@/lib/inventory/labels'

export type Masters = {
  warehouses: { id: string; warehouse_code: string; warehouse_name: string }[]
  suppliers: { id: string; supplier_code: string; supplier_name: string }[]
  catalog: MaterialOption[]
  projects: SearchOption[]
}

type ProjectLite = { id: string; project_name: string }
type Party = { warehouse?: { warehouse_name: string } | null; supplier?: { supplier_name: string } | null }

export type PurchaseRequest = Party & {
  id: string
  request_code: string
  warehouse_id: string
  supplier_id: string | null
  project_id: string | null
  project: ProjectLite | null
  source_type: string | null
  request_date: string
  needed_date: string | null
  status: string
  note: string | null
  created_by: string | null
  approved_by: string | null
  total_value: number
  items: Array<{
    id: string; catalog_item_id: string | null; material_key: string; material_name: string | null; item_unit: string | null
    quantity: number; suggested_unit_price: number | null; ordered_qty: number; unordered_qty: number
  }>
  purchase_orders: { id: string; order_code: string; status: string }[]
}

export type OrderItem = {
  id: string; catalog_item_id: string | null; material_key: string; material_name: string | null; item_unit: string | null
  ordered_qty: number; received_qty: number; draft_receipt_qty: number; remaining_qty: number; unit_price: number | null
  refunded_qty?: number; exchanged_qty?: number; returnable_qty?: number
}

export type PurchaseOrder = Party & {
  id: string
  order_code: string
  request_id: string | null
  request: { id: string; request_code: string; project: ProjectLite | null } | null
  warehouse_id: string
  supplier_id: string
  order_date: string
  expected_date: string | null
  status: string
  closed_at: string | null
  note: string | null
  total_value: number
  items: OrderItem[]
  movements?: Array<{
    id: string; txn_code: string; kind: string; status: string; txn_date: string; attachment_count: number
    items: { material_key: string; material_name: string | null; item_unit: string | null; quantity: number }[]
  }>
}

export const REQUEST_STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: 'Nháp', color: 'var(--text3)' },
  submitted: { label: 'Chờ duyệt', color: '#f59e0b' },
  approved: { label: 'Đã duyệt', color: 'var(--blue)' },
  ordered: { label: 'Đã lên đơn', color: 'var(--green)' },
  rejected: { label: 'Từ chối', color: 'var(--red)' },
  cancelled: { label: 'Đã hủy', color: 'var(--text4)' },
}

export const ORDER_STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: 'Nháp', color: 'var(--text3)' },
  confirmed: { label: 'Chờ nhận hàng', color: '#f59e0b' },
  partial_received: { label: 'Nhận một phần', color: 'var(--blue)' },
  completed: { label: 'Hoàn tất', color: 'var(--green)' },
  cancelled: { label: 'Đã hủy', color: 'var(--text4)' },
}

export function StatusBadge({ meta, fallback }: { meta?: { label: string; color: string }; fallback: string }) {
  const color = meta?.color || 'var(--text2)'
  return (
    <span style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 999, border: `1px solid ${color}`, color, whiteSpace: 'nowrap' }}>
      {meta?.label || fallback}
    </span>
  )
}

export const fmtDate = (v?: string | null) => (v ? new Date(v).toLocaleDateString('vi-VN') : '—')

/** Ngày hôm nay / một mốc thời gian dạng YYYY-MM-DD theo giờ máy. */
export function dateInput(v?: string | Date | null) {
  const d = v ? new Date(v) : new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Ngày chọn trên ô nhập → thời điểm gửi lên: hôm nay thì lấy giờ hiện tại, ngày khác lấy 12h trưa. */
export function dateToIso(v: string) {
  if (!v) return null
  return (v === dateInput() ? new Date() : new Date(`${v}T12:00:00`)).toISOString()
}

export async function api<T = any>(url: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; error: string; json: T & { data?: any; txn?: any } }> {
  try {
    const res = await fetch(url, {
      method,
      cache: 'no-store',
      ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    })
    const json = await res.json().catch(() => ({}))
    return { ok: res.ok, error: res.ok ? '' : json?.error || 'Có lỗi xảy ra, thử lại sau', json }
  } catch {
    return { ok: false, error: 'Mất kết nối, thử lại sau', json: {} as any }
  }
}

export function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div style={{ display: 'grid', gap: 5, minWidth: 0, ...(wide ? { gridColumn: '1 / -1' } : {}) }}>
      <span style={{ fontSize: 12, color: 'var(--text3)' }}>{label}</span>
      {children}
    </div>
  )
}

export function Drawer({ title, sub, badge, footer, onClose, children }: {
  title: string; sub?: React.ReactNode; badge?: React.ReactNode; footer?: React.ReactNode; onClose: () => void; children: React.ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
      <div role="dialog" aria-label={title} style={{ position: 'relative', width: 'min(920px, 100vw)', height: '100%', background: 'var(--surface)', borderLeft: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 17, fontWeight: 800 }}>{title}</span>{badge}
            </div>
            {sub ? <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 3 }}>{sub}</div> : null}
          </div>
          <button className="btn-ghost" aria-label="Đóng" onClick={onClose}>✕</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', gap: 14, alignContent: 'start' }}>{children}</div>
        {footer ? <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>{footer}</div> : null}
      </div>
    </div>
  )
}

export const gridForm: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }
export const thStyle: React.CSSProperties = { textAlign: 'left', padding: '8px 10px', fontSize: 11.5, color: 'var(--text3)', fontWeight: 700, whiteSpace: 'nowrap' }
export const tdStyle: React.CSSProperties = { padding: '8px 10px' }
export const right: React.CSSProperties = { textAlign: 'right' }

export type Line = {
  catalog_item_id: string
  material_key: string
  material_name: string
  item_unit: string
  quantity: string
  unit_price: string
  hint?: string
}

export const emptyLine = (): Line => ({ catalog_item_id: '', material_key: '', material_name: '', item_unit: '', quantity: '', unit_price: '' })

/** Dòng nhập trên màn hình → dữ liệu gửi API; trả chuỗi lỗi khi chưa hợp lệ. */
export function collectLines(lines: Line[], needPrice: boolean): { error: string } | { items: any[] } {
  const filled = lines.filter((l) => l.material_key)
  if (!filled.length) return { error: 'Cần ít nhất 1 dòng vật tư' }
  const seen = new Set<string>()
  for (const l of filled) {
    if (!(Number(l.quantity) > 0)) return { error: `Số lượng chưa hợp lệ: ${l.material_name}` }
    if (needPrice && !(Number(l.unit_price) > 0)) return { error: `Chưa có đơn giá: ${l.material_name}` }
    if (seen.has(l.material_key)) return { error: `Vật tư bị lặp: ${l.material_name}` }
    seen.add(l.material_key)
  }
  return {
    items: filled.map((l) => ({
      catalog_item_id: l.catalog_item_id || null,
      material_key: l.material_key,
      material_name: l.material_name,
      item_unit: l.item_unit || null,
      quantity: Number(l.quantity),
      unit_price: l.unit_price ? Number(l.unit_price) : null,
    })),
  }
}

/** Bảng giá của NCC đang chọn → giá còn hiệu lực theo mã vật tư. */
export function useSupplierPrices(supplierId: string) {
  const [prices, setPrices] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    if (!supplierId) { setPrices(new Map()); return }
    let alive = true
    api(`/api/settings/supplier-prices?active_only=true&supplier_id=${encodeURIComponent(supplierId)}`).then(({ json }) => {
      if (!alive) return
      const now = Date.now()
      const m = new Map<string, number>()
      const rows = (Array.isArray(json?.data) ? json.data : [])
        .filter((x: any) => (!x.valid_from || new Date(x.valid_from).getTime() <= now) && (!x.valid_to || new Date(x.valid_to).getTime() >= now))
        .sort((a: any, b: any) => new Date(a.valid_from || 0).getTime() - new Date(b.valid_from || 0).getTime())
      for (const x of rows) if (Number(x.price_per_unit) > 0) m.set(String(x.material_key), Number(x.price_per_unit))
      setPrices(m)
    })
    return () => { alive = false }
  }, [supplierId])
  return prices
}

export function LinesEditor({ lines, setLines, catalog, prices, priceLabel }: {
  lines: Line[]
  setLines: React.Dispatch<React.SetStateAction<Line[]>>
  catalog: MaterialOption[]
  prices: Map<string, number>
  priceLabel: string
}) {
  const patch = useCallback((idx: number, p: Partial<Line>) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...p } : l))), [setLines])

  // Chọn NCC xong thì điền giá bảng giá vào các dòng còn trống giá
  useEffect(() => {
    if (!prices.size) return
    setLines((prev) => prev.map((l) => (l.material_key && !(Number(l.unit_price) > 0) && prices.has(l.material_key) ? { ...l, unit_price: String(prices.get(l.material_key)) } : l)))
  }, [prices, setLines])

  const total = lines.reduce((s, l) => s + Math.round(Number(l.quantity || 0) * Number(l.unit_price || 0)), 0)
  const cols = 'minmax(200px, 2fr) 95px 60px 115px 115px 24px'
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflowX: 'auto' }}>
      {/* minHeight chừa chỗ cho danh sách vật tư thả xuống */}
      <div style={{ minWidth: 680, minHeight: 230 }}>
        <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '7px 10px', fontSize: 11.5, color: 'var(--text3)', background: 'var(--surface2)', borderBottom: '1px solid var(--border)' }}>
          <div>Vật tư</div><div style={right}>Số lượng</div><div>ĐVT</div><div style={right}>{priceLabel}</div><div style={right}>Thành tiền</div><div />
        </div>
        {lines.map((l, idx) => {
          const value = Math.round(Number(l.quantity || 0) * Number(l.unit_price || 0))
          const listPrice = prices.get(l.material_key)
          return (
            <div key={idx} style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '7px 10px', borderBottom: '1px solid var(--border)', alignItems: 'start' }}>
              <div style={{ minWidth: 0 }}>
                {l.material_key && !l.catalog_item_id ? (
                  <div style={{ fontWeight: 600, paddingTop: 6 }}>{l.material_name || l.material_key}</div>
                ) : (
                  <MaterialPicker
                    items={catalog}
                    value={l.catalog_item_id}
                    onChange={(_, c) => {
                      if (!c) return
                      const p = prices.get(c.item_code)
                      patch(idx, { catalog_item_id: c.id, material_key: c.item_code, material_name: c.item_name, item_unit: c.item_unit || '', unit_price: p ? String(p) : '', hint: undefined })
                    }}
                  />
                )}
                {l.hint || (listPrice && Number(l.unit_price) !== listPrice) ? (
                  <div style={{ fontSize: 11, marginTop: 3, color: 'var(--text3)' }}>
                    {[l.hint, listPrice && Number(l.unit_price) !== listPrice ? `Giá bảng NCC: ${formatVnd(listPrice)}` : ''].filter(Boolean).join(' · ')}
                  </div>
                ) : null}
              </div>
              <input className="input" aria-label="Số lượng" type="number" min="0" step="any" value={l.quantity} onChange={(e) => patch(idx, { quantity: e.target.value })} style={right} />
              <div style={{ paddingTop: 7, color: 'var(--text3)', fontSize: 12.5 }}>{l.item_unit || '—'}</div>
              <input className="input" aria-label={priceLabel} inputMode="numeric" value={l.unit_price} onChange={(e) => patch(idx, { unit_price: e.target.value.replace(/[^\d]/g, '') })} style={right} />
              <div style={{ paddingTop: 7, textAlign: 'right', fontSize: 12.5, color: 'var(--text2)' }}>{value ? formatVnd(value) : '—'}</div>
              <button type="button" aria-label="Xóa dòng" title="Xóa dòng" onClick={() => setLines((p) => (p.length > 1 ? p.filter((_, i) => i !== idx) : [emptyLine()]))} style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', paddingTop: 7 }}>✕</button>
            </div>
          )
        })}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px' }}>
          <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => setLines((p) => [...p, emptyLine()])}>+ Thêm dòng</button>
          <span style={{ fontSize: 13 }}>Tổng: <b style={{ color: '#f97316' }}>{total ? `${formatVnd(total)} đ` : '—'}</b></span>
        </div>
      </div>
    </div>
  )
}
