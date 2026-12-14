'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { formatVnd } from '@/lib/inventory/labels'
import OrderDrawer, { type OrderInit } from '@/components/inventory/purchases/OrderDrawer'
import PurchaseReport from '@/components/inventory/purchases/PurchaseReport'
import RequestDrawer, { type RequestInit } from '@/components/inventory/purchases/RequestDrawer'
import {
  type Masters, type PurchaseOrder, type PurchaseRequest, ORDER_STATUS, REQUEST_STATUS, StatusBadge,
  api, dateInput, fmtDate, right, tdStyle, thStyle,
} from '@/components/inventory/purchases/shared'

type Tab = 'requests' | 'orders' | 'report'
type DrawerState = { kind: 'request'; init: RequestInit } | { kind: 'order'; init: OrderInit } | null

const TABS: { key: Tab; label: string }[] = [
  { key: 'requests', label: 'Đề nghị mua' },
  { key: 'orders', label: 'Đơn mua' },
  { key: 'report', label: 'Tổng hợp theo NCC' },
]

function initialDrawer(sp: URLSearchParams): DrawerState {
  const get = (k: string) => sp.get(k) || undefined
  if (get('request')) return { kind: 'request', init: { id: get('request') } }
  if (get('order')) return { kind: 'order', init: { id: get('order') } }
  if (get('new') === 'request') {
    const source = get('source')
    return {
      kind: 'request',
      init: { source: source === 'low_stock' || source === 'project_plan' ? source : undefined, planId: get('plan_id'), warehouseId: get('warehouse_id'), projectId: get('project_id') },
    }
  }
  return null
}

const itemsText = (items: { material_name: string | null; material_key: string }[]) =>
  items.slice(0, 2).map((x) => x.material_name || x.material_key).join(', ') + (items.length > 2 ? ` và ${items.length - 2} loại khác` : '')

export default function InventoryPurchasesPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [masters, setMasters] = useState<Masters | null>(null)
  const [tab, setTab] = useState<Tab>(() => (searchParams.get('order') || searchParams.get('tab') === 'orders' ? 'orders' : searchParams.get('tab') === 'report' ? 'report' : 'requests'))
  const [drawer, setDrawer] = useState<DrawerState>(() => initialDrawer(new URLSearchParams(searchParams.toString())))
  const [filter, setFilter] = useState({ q: '', warehouse_id: '', supplier_id: '', status: '' })
  const [page, setPage] = useState(1)
  const [requests, setRequests] = useState<PurchaseRequest[]>([])
  const [orders, setOrders] = useState<PurchaseOrder[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const list = (r: { json: any }) => (Array.isArray(r.json?.data) ? r.json.data : [])
    Promise.all([
      api('/api/settings/warehouses?active_only=true'),
      api('/api/settings/suppliers?active_only=true'),
      api('/api/settings/estimate/catalog-items?active_only=true'),
      api('/api/inventory/lookups/projects'),
    ]).then(([w, s, c, p]) => setMasters({
      warehouses: list(w),
      suppliers: list(s),
      catalog: list(c),
      projects: list(p).map((x: any) => ({ value: x.id, label: x.project_name, sub: [x.customer_name, x.address].filter(Boolean).join(' · ') || null })),
    }))
  }, [])

  useEffect(() => {
    if (tab === 'report') return
    let alive = true
    setLoading(true)
    // Chờ người dùng gõ xong ô tìm rồi mới gọi
    const timer = setTimeout(() => {
      const sp = new URLSearchParams({ page: String(page) })
      for (const [k, v] of Object.entries(filter)) if (v.trim()) sp.set(k, v.trim())
      api(`/api/inventory/${tab === 'requests' ? 'purchase-requests' : 'purchase-orders'}?${sp}`).then(({ json }: { json: any }) => {
        if (!alive) return
        const rows = Array.isArray(json?.data) ? json.data : []
        if (tab === 'requests') setRequests(rows)
        else setOrders(rows)
        setCounts(json?.status_counts || {})
        setTotalPages(Number(json?.pagination?.total_pages || 1))
        setLoading(false)
      })
    }, filter.q ? 250 : 0)
    return () => { alive = false; clearTimeout(timer) }
  }, [tab, filter, page, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  const closeDrawer = useCallback(() => {
    setDrawer(null)
    if (['request', 'order', 'new'].some((k) => searchParams.get(k))) router.replace('/inventory/purchases')
  }, [router, searchParams])

  function changeFilter(p: Partial<typeof filter>) { setFilter((f) => ({ ...f, ...p })); setPage(1) }
  function changeTab(t: Tab) { setTab(t); setFilter((f) => ({ ...f, status: '' })); setPage(1) }

  const statuses = tab === 'requests' ? REQUEST_STATUS : ORDER_STATUS
  const allCount = Object.values(counts).reduce((a, b) => a + b, 0)
  const rowProps = (open: () => void) => ({
    onClick: open,
    style: { borderTop: '1px solid var(--border)', cursor: 'pointer' },
    onMouseEnter: (e: React.MouseEvent<HTMLTableRowElement>) => { e.currentTarget.style.background = 'var(--surface2)' },
    onMouseLeave: (e: React.MouseEvent<HTMLTableRowElement>) => { e.currentTarget.style.background = 'transparent' },
  })
  const codeButton = (code: string, open: () => void) => (
    <button type="button" onClick={(e) => { e.stopPropagation(); open() }} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text)', fontWeight: 700, cursor: 'pointer', fontSize: 13 }}>{code}</button>
  )
  const today = dateInput()

  return (
    <div className="fade-up">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Mua hàng</h1>
          <div style={{ fontSize: 13, color: 'var(--text3)', marginTop: 4 }}>Đề nghị mua → duyệt → đơn mua → nhận hàng vào kho.</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn-ghost" onClick={() => setDrawer({ kind: 'request', init: { source: 'low_stock', warehouseId: filter.warehouse_id || undefined } })}>+ Đề nghị từ hàng sắp hết</button>
          <button className="btn-ghost" onClick={() => setDrawer({ kind: 'order', init: {} })}>+ Đơn mua</button>
          <button className="btn-primary" onClick={() => setDrawer({ kind: 'request', init: {} })}>+ Đề nghị mua</button>
        </div>
      </div>

      <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border)', marginBottom: 12, overflowX: 'auto' }}>
        {TABS.map((t) => (
          <button
            key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => changeTab(t.key)}
            style={{ background: 'none', border: 'none', borderBottom: `2px solid ${tab === t.key ? 'var(--accent)' : 'transparent'}`, color: tab === t.key ? 'var(--text)' : 'var(--text3)', fontWeight: tab === t.key ? 700 : 500, padding: '8px 14px', cursor: 'pointer', fontSize: 13.5, whiteSpace: 'nowrap' }}
          >{t.label}</button>
        ))}
      </div>

      {tab === 'report' ? <PurchaseReport warehouses={masters?.warehouses || []} /> : (
        <>
          <div className="card" style={{ padding: 12, marginBottom: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
              <input className="input" placeholder="Tìm mã phiếu, vật tư, ghi chú…" value={filter.q} onChange={(e) => changeFilter({ q: e.target.value })} />
              <select className="select" value={filter.warehouse_id} onChange={(e) => changeFilter({ warehouse_id: e.target.value })}>
                <option value="">Tất cả kho</option>
                {masters?.warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
              </select>
              <select className="select" value={filter.supplier_id} onChange={(e) => changeFilter({ supplier_id: e.target.value })}>
                <option value="">Tất cả nhà cung cấp</option>
                {masters?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplier_name}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
              {[['', { label: 'Tất cả', color: '' }] as const, ...Object.entries(statuses)].map(([key, meta]) => {
                const on = filter.status === key
                return (
                  <button key={key || 'all'} type="button" aria-pressed={on} onClick={() => changeFilter({ status: key })} style={{ padding: '4px 10px', borderRadius: 999, fontSize: 12, cursor: 'pointer', border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, background: on ? 'var(--accent-dim)' : 'transparent', color: on ? 'var(--text)' : 'var(--text2)' }}>
                    {meta.color ? <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 99, background: meta.color, marginRight: 6 }} /> : null}
                    {meta.label} ({key ? counts[key] || 0 : allCount})
                  </button>
                )
              })}
            </div>
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto', opacity: loading ? 0.6 : 1 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead style={{ background: 'var(--surface2)' }}><tr>
                  <th style={thStyle}>{tab === 'requests' ? 'Đề nghị' : 'Đơn mua'}</th>
                  <th style={thStyle}>Vật tư</th>
                  <th style={thStyle}>{tab === 'requests' ? 'Công trình' : 'Nhà cung cấp'}</th>
                  <th style={thStyle}>Kho nhận</th>
                  <th style={thStyle}>{tab === 'requests' ? 'Cần trước' : 'Dự kiến nhận'}</th>
                  <th style={{ ...thStyle, ...right }}>Giá trị</th>
                  <th style={thStyle}>Trạng thái</th>
                </tr></thead>
                <tbody>
                  {(tab === 'requests' ? requests : orders).length === 0 ? (
                    <tr><td colSpan={7} style={{ padding: 16, color: 'var(--text3)' }}>{loading ? 'Đang tải…' : `Chưa có ${tab === 'requests' ? 'đề nghị mua' : 'đơn mua'} nào khớp bộ lọc.`}</td></tr>
                  ) : tab === 'requests' ? requests.map((r) => {
                    const open = () => setDrawer({ kind: 'request', init: { id: r.id } })
                    const late = r.needed_date && dateInput(r.needed_date) < today && ['draft', 'submitted', 'approved'].includes(r.status)
                    const partial = r.status === 'ordered' && r.items.some((x) => x.unordered_qty > 0)
                    return (
                      <tr key={r.id} {...rowProps(open)}>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{codeButton(r.request_code, open)}<div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{fmtDate(r.request_date)}{r.created_by ? ` · ${r.created_by}` : ''}</div></td>
                        <td style={{ ...tdStyle, color: 'var(--text2)', minWidth: 180 }}>{itemsText(r.items)}</td>
                        <td style={{ ...tdStyle, color: r.project ? '#f97316' : 'var(--text3)' }}>{r.project?.project_name || 'Dự trữ kho'}</td>
                        <td style={tdStyle}>{r.warehouse?.warehouse_name || '—'}</td>
                        <td style={{ ...tdStyle, color: late ? 'var(--red)' : undefined, whiteSpace: 'nowrap' }}>{fmtDate(r.needed_date)}{late ? ' · trễ' : ''}</td>
                        <td style={{ ...tdStyle, ...right }}>{r.total_value ? formatVnd(r.total_value) : '—'}</td>
                        <td style={tdStyle}><StatusBadge meta={partial ? { label: 'Lên đơn một phần', color: 'var(--blue)' } : REQUEST_STATUS[r.status]} fallback={r.status} /></td>
                      </tr>
                    )
                  }) : orders.map((o) => {
                    const open = () => setDrawer({ kind: 'order', init: { id: o.id } })
                    const late = o.expected_date && dateInput(o.expected_date) < today && ['confirmed', 'partial_received'].includes(o.status)
                    return (
                      <tr key={o.id} {...rowProps(open)}>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{codeButton(o.order_code, open)}<div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{fmtDate(o.order_date)}{o.request ? ` · ${o.request.request_code}` : ''}</div></td>
                        <td style={{ ...tdStyle, color: 'var(--text2)', minWidth: 180 }}>{itemsText(o.items)}</td>
                        <td style={tdStyle}>{o.supplier?.supplier_name || '—'}</td>
                        <td style={tdStyle}>{o.warehouse?.warehouse_name || '—'}</td>
                        <td style={{ ...tdStyle, color: late ? 'var(--red)' : undefined, whiteSpace: 'nowrap' }}>{fmtDate(o.expected_date)}{late ? ' · trễ' : ''}</td>
                        <td style={{ ...tdStyle, ...right }}>{o.total_value ? formatVnd(o.total_value) : '—'}</td>
                        <td style={tdStyle}><StatusBadge meta={o.closed_at ? { label: 'Đã đóng · nhận thiếu', color: 'var(--text2)' } : ORDER_STATUS[o.status]} fallback={o.status} /></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {totalPages > 1 ? (
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', padding: '8px 12px', borderTop: '1px solid var(--border)', fontSize: 12.5, color: 'var(--text3)' }}>
                <button className="btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Trước</button>
                Trang {page}/{totalPages}
                <button className="btn-ghost" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Sau ›</button>
              </div>
            ) : null}
          </div>
        </>
      )}

      {masters && drawer?.kind === 'request' ? (
        <RequestDrawer
          key={`r-${JSON.stringify(drawer.init)}`}
          init={drawer.init}
          masters={masters}
          onClose={closeDrawer}
          onChanged={reload}
          onCreateOrder={(requestId) => { changeTab('orders'); setDrawer({ kind: 'order', init: { requestId } }) }}
          onOpenOrder={(id) => { changeTab('orders'); setDrawer({ kind: 'order', init: { id } }) }}
        />
      ) : null}
      {masters && drawer?.kind === 'order' ? (
        <OrderDrawer
          key={`o-${JSON.stringify(drawer.init)}`}
          init={drawer.init}
          masters={masters}
          onClose={closeDrawer}
          onChanged={reload}
          onOpenRequest={(id) => { changeTab('requests'); setDrawer({ kind: 'request', init: { id } }) }}
        />
      ) : null}
    </div>
  )
}
