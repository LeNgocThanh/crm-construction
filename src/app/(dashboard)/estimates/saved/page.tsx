'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'

type Row = {
  id: string
  created_at: string
  customer: { id: string; name: string; phone: string | null } | null
  source: 'form' | 'assembly'
  assembly_id: string | null
  assembly_name: string | null
  house_type: string | null
  finish_level: string | null
  region_code: string | null
  floor_area_total: number | null
  floors: number | null
  tum_count: number | null
  total_cost: number
  cost_per_m2: number | null
  item_count: number
  status: string
  template_state: string | null
  created_by_name: string | null
}

type Pagination = { page: number; limit: number; total: number; totalPages: number }

const STATUS_OPTIONS = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'draft', label: 'Nháp' },
  { value: 'approved_as_correct', label: 'Đã thẩm định' },
]

function money(v: number | null | undefined) {
  return v != null && Number.isFinite(v) ? `${Math.round(v).toLocaleString('vi-VN')}đ` : '-'
}

function statusBadge(row: Row) {
  if (row.status === 'approved_as_correct') {
    const std = row.template_state === 'standard'
    return { text: std ? 'Mẫu chuẩn' : 'Đã thẩm định', color: 'var(--green)', bg: 'rgba(34,197,94,.12)' }
  }
  if (row.template_state === 'archived') return { text: 'Lưu trữ', color: 'var(--text3)', bg: 'rgba(100,116,139,.12)' }
  return { text: 'Nháp', color: 'var(--orange)', bg: 'rgba(245,158,11,.12)' }
}

export default function SavedEstimatesPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 20, total: 0, totalPages: 1 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let alive = true
    const params = new URLSearchParams({ page: String(page), limit: '20' })
    if (q.trim()) params.set('q', q.trim())
    if (status) params.set('status', status)
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    setLoading(true)
    fetch(`/api/estimates/v2?${params.toString()}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!alive) return
        if (!r.ok) {
          setError(j?.error || 'Không tải được danh sách')
          setRows([])
          return
        }
        setError('')
        setRows(Array.isArray(j.data) ? j.data : [])
        if (j.pagination) setPagination(j.pagination)
      })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
    // q duoc ap khi bam Tim / Enter (reloadKey), khong goi API moi lan go phim
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status, from, to, reloadKey])

  function search() {
    setPage(1)
    setReloadKey((k) => k + 1)
  }

  const cols = '1fr 1.4fr 1.3fr .8fr .9fr 1.1fr 1fr .9fr'

  return (
    <div className="fade-up">
      <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 10, letterSpacing: 2, color: 'var(--text4)', fontFamily: "'JetBrains Mono', monospace", marginBottom: 4 }}>
            ESTIMATES
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text)', marginBottom: 6 }}>Dự toán đã lưu</h1>
          <div style={{ fontSize: 13, color: 'var(--text3)' }}>
            Các dự toán đã lưu từ form kích thước hoặc từ phương án khối. Bấm vào một dòng để xem chi tiết và tính lại.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link href="/estimates/generate-v2" className="btn-primary" style={{ textDecoration: 'none', padding: '9px 14px', borderRadius: 10 }}>+ Dự toán theo kích thước</Link>
          <Link href="/estimates/assemblies" className="btn btn-ghost" style={{ textDecoration: 'none', padding: '9px 14px', borderRadius: 10 }}>Phương án khối</Link>
        </div>
      </div>

      <div className="card" style={{ padding: 12, marginBottom: 12, display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr auto', gap: 8, alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 4, fontSize: 11, color: 'var(--text3)' }}>
          Khách hàng (tên / SĐT)
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') search() }} placeholder="Nhập để tìm..." />
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: 11, color: 'var(--text3)' }}>
          Trạng thái
          <select className="select" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: 11, color: 'var(--text3)' }}>
          Từ ngày
          <input className="input" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} />
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: 11, color: 'var(--text3)' }}>
          Đến ngày
          <input className="input" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} />
        </label>
        <button className="btn-primary" onClick={search} style={{ height: 36 }}>Tìm</button>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '9px 12px', borderBottom: '1px solid var(--border)', background: 'rgba(148,163,184,.08)' }}>
          {['Ngày lưu', 'Khách hàng', 'Nguồn', 'Diện tích', 'Tầng', 'Tổng dự toán', 'Đơn giá/m²', 'Trạng thái'].map((h) => (
            <div key={h} style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 700 }}>{h}</div>
          ))}
        </div>
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
            <span className="spinner" style={{ width: 24, height: 24 }} />
          </div>
        ) : error ? (
          <div style={{ padding: 20, fontSize: 13, color: 'var(--red)' }}>{error}</div>
        ) : rows.length === 0 ? (
          <div style={{ padding: 24, fontSize: 13, color: 'var(--text3)', textAlign: 'center' }}>
            Chưa có dự toán nào được lưu.
          </div>
        ) : (
          rows.map((r) => {
            const badge = statusBadge(r)
            return (
              <Link
                key={r.id}
                href={`/estimates/result-v2/${r.id}`}
                style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--border)', alignItems: 'center', textDecoration: 'none', color: 'inherit' }}
              >
                <div style={{ fontSize: 12, color: 'var(--text2)' }}>
                  {new Date(r.created_at).toLocaleDateString('vi-VN')}
                  <div style={{ fontSize: 11, color: 'var(--text4)' }}>{r.created_by_name || ''}</div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text)' }}>
                  {r.customer?.name || <span style={{ color: 'var(--text4)' }}>(chưa gắn khách)</span>}
                  {r.customer?.phone ? <div style={{ fontSize: 11, color: 'var(--text4)' }}>{r.customer.phone}</div> : null}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text2)' }}>
                  {r.source === 'assembly' ? `Khối: ${r.assembly_name || 'phương án'}` : 'Form kích thước'}
                  <div style={{ fontSize: 11, color: 'var(--text4)' }}>{[r.house_type, r.finish_level].filter(Boolean).join(' · ')}</div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text2)' }}>{r.floor_area_total ? `${Number(r.floor_area_total.toFixed(1)).toLocaleString('vi-VN')} m²` : '-'}</div>
                <div style={{ fontSize: 12, color: 'var(--text2)' }}>{r.floors ?? '-'}{r.tum_count ? ' + tum' : ''}</div>
                <div style={{ fontSize: 12, color: 'var(--green)', fontWeight: 700 }}>{money(r.total_cost)}</div>
                <div style={{ fontSize: 12, color: 'var(--text2)' }}>{money(r.cost_per_m2)}</div>
                <div>
                  <span style={{ fontSize: 11, padding: '3px 8px', borderRadius: 999, color: badge.color, background: badge.bg, fontWeight: 600 }}>{badge.text}</span>
                </div>
              </Link>
            )
          })
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: 12, color: 'var(--text3)' }}>
        <span>Tổng {pagination.total} dự toán</span>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>‹ Trước</button>
          <span>Trang {pagination.page}/{pagination.totalPages}</span>
          <button className="btn btn-ghost" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>Sau ›</button>
        </div>
      </div>
    </div>
  )
}
