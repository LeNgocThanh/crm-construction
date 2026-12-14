'use client'

// Tổng hợp giá trị mua theo nhà cung cấp × tháng.
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { downloadCsv, formatVnd } from '@/lib/inventory/labels'
import { type Masters, api, dateInput, right, tdStyle, thStyle } from './shared'

type Report = {
  suppliers: { key: string; supplier_name: string; warehouse_value: number; direct_value: number; return_value: number; net_value: number; receipt_count: number; months: Record<string, number> }[]
  months: { month: string; net_value: number }[]
  totals: { warehouse_value: number; direct_value: number; return_value: number; net_value: number }
  unknown_supplier_value: number
}

const monthLabel = (m: string) => `${Number(m.slice(5))}/${m.slice(0, 4)}`

export default function PurchaseReport({ warehouses }: { warehouses: Masters['warehouses'] }) {
  const [from, setFrom] = useState(() => `${new Date().getFullYear()}-01-01`)
  const [to, setTo] = useState(() => dateInput())
  const [warehouseId, setWarehouseId] = useState('')
  const [data, setData] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    api(`/api/inventory/purchase-report?${new URLSearchParams({ from, to, warehouse_id: warehouseId })}`).then(({ ok, error, json }) => {
      if (!alive) return
      setLoading(false)
      if (!ok) toast.error(error)
      else setData(json.data)
    })
    return () => { alive = false }
  }, [from, to, warehouseId])

  const months = data?.months.map((m) => m.month) || []
  const money = (v: number) => (v ? formatVnd(v) : '—')

  function exportCsv() {
    if (!data) return
    downloadCsv(
      `gia-tri-mua-${from || 'dau'}-${to || 'nay'}.csv`,
      ['Nhà cung cấp', 'Số lần nhận', ...months.map(monthLabel), 'Nhập kho', 'Mua thẳng công trình', 'Trả hàng', 'Giá trị thuần'],
      data.suppliers.map((s) => [s.supplier_name, s.receipt_count, ...months.map((m) => s.months[m] || 0), s.warehouse_value, s.direct_value, s.return_value, s.net_value]),
    )
  }

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="card" style={{ padding: 12, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>Từ <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>đến <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <select className="select" style={{ maxWidth: 260 }} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
          <option value="">Tất cả kho + mua thẳng công trình</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
        </select>
        <button className="btn-ghost" style={{ marginLeft: 'auto' }} disabled={!data?.suppliers.length} onClick={exportCsv}>⬇ Xuất Excel</button>
      </div>

      {data ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          {[
            { label: 'Giá trị mua thuần', value: data.totals.net_value, color: '#f97316' },
            { label: 'Nhập vào kho', value: data.totals.warehouse_value, color: 'var(--text)' },
            { label: 'Mua thẳng về công trình', value: data.totals.direct_value, color: 'var(--text)' },
            { label: 'Trả hàng nhà cung cấp', value: data.totals.return_value, color: 'var(--red)' },
          ].map((k) => (
            <div key={k.label} className="card" style={{ padding: '12px 14px' }}>
              <div style={{ fontSize: 12, color: 'var(--text3)' }}>{k.label}</div>
              <div style={{ fontSize: 19, fontWeight: 800, color: k.color, marginTop: 4 }}>{k.value ? `${formatVnd(k.value)} đ` : '—'}</div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="card" style={{ padding: 0, overflowX: 'auto', opacity: loading ? 0.6 : 1 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead style={{ background: 'var(--surface2)' }}><tr>
            <th style={thStyle}>Nhà cung cấp</th><th style={{ ...thStyle, ...right }}>Số lần nhận</th>
            {months.map((m) => <th key={m} style={{ ...thStyle, ...right }}>{monthLabel(m)}</th>)}
            <th style={{ ...thStyle, ...right }}>Trả hàng</th><th style={{ ...thStyle, ...right }}>Giá trị thuần</th>
          </tr></thead>
          <tbody>
            {!data?.suppliers.length ? (
              <tr><td colSpan={4 + months.length} style={{ padding: 16, color: 'var(--text3)' }}>{loading ? 'Đang tải…' : 'Chưa có giá trị mua trong khoảng này.'}</td></tr>
            ) : data.suppliers.map((s) => (
              <tr key={s.key} style={{ borderTop: '1px solid var(--border)' }}>
                <td style={{ ...tdStyle, fontWeight: 600 }}>{s.supplier_name}</td>
                <td style={{ ...tdStyle, ...right }}>{s.receipt_count}</td>
                {months.map((m) => <td key={m} style={{ ...tdStyle, ...right, color: 'var(--text2)' }}>{money(s.months[m] || 0)}</td>)}
                <td style={{ ...tdStyle, ...right, color: 'var(--red)' }}>{money(s.return_value)}</td>
                <td style={{ ...tdStyle, ...right, fontWeight: 700 }}>{money(s.net_value)}</td>
              </tr>
            ))}
            {data?.suppliers.length ? (
              <tr style={{ borderTop: '1px solid var(--border)', background: 'var(--surface2)', fontWeight: 700 }}>
                <td style={tdStyle} colSpan={2}>Tổng</td>
                {data.months.map((m) => <td key={m.month} style={{ ...tdStyle, ...right }}>{money(m.net_value)}</td>)}
                <td style={{ ...tdStyle, ...right }}>{money(data.totals.return_value)}</td>
                <td style={{ ...tdStyle, ...right }}>{money(data.totals.net_value)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 12, color: 'var(--text3)' }}>
        Tính theo phiếu đã ghi sổ và phiếu mua thẳng đã xác nhận. Giá trị tháng đã trừ hàng trả lại.
        {data?.unknown_supplier_value ? ` Chưa tính ${formatVnd(data.unknown_supplier_value)} đ nhập không ghi nhà cung cấp.` : ''}
      </div>
    </div>
  )
}
