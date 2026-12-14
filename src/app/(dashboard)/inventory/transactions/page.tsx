'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import MaterialPicker from '@/components/inventory/MaterialPicker'
import SearchSelect, { type SearchOption } from '@/components/common/SearchSelect'
import FileUpload from '@/components/common/FileUpload'
import TransferDrawer from '@/components/inventory/TransferDrawer'
import { cldDownloadUrl, cldImageUrl, mediaKind } from '@/lib/media-url'
import {
  ISSUE_PURPOSE_LABEL,
  SITE_TRACKING_LABEL,
  TXN_STATUS_LABEL,
  TXN_TYPE_LABEL,
  formatQty,
  formatVnd,
  resolveSiteTracking,
} from '@/lib/inventory/labels'

type Warehouse = { id: string; warehouse_code: string; warehouse_name: string }
type Supplier = { id: string; supplier_code: string; supplier_name: string }
type CatalogItem = { id: string; item_code: string; item_name: string; item_unit: string; item_group?: string | null; site_tracking?: string | null }
type ProjectLite = { id: string; project_name: string; address?: string | null; customer_name?: string | null }
type SupplierPrice = { supplier_id: string; material_key: string; price_per_unit: number; valid_from?: string | null; valid_to?: string | null }
type Attachment = { url: string; name: string; mime_type?: string | null; file_record_id?: string | null }

type TxnItem = {
  id?: string
  catalog_item_id?: string | null
  material_key: string
  material_name?: string | null
  item_unit?: string | null
  quantity: number | string
  unit_price?: number | string | null
  line_total?: number | null
  note?: string | null
}

type Txn = {
  id: string
  txn_code: string
  warehouse_id: string
  txn_type: string
  txn_date: string
  supplier_id?: string | null
  project_id?: string | null
  status: string
  issue_purpose?: string | null
  reference_type?: string | null
  reference_id?: string | null
  source_label?: string | null
  movement_label?: string | null
  warehouse?: Warehouse | null
  supplier?: Supplier | null
  project?: { id: string; project_name?: string | null } | null
  note?: string | null
  attachments_json?: Attachment[] | null
  items: TxnItem[]
}

/** Các kiểu phiếu người dùng chọn khi tạo mới. */
type Preset = 'in' | 'out_project' | 'out_other' | 'adjust'

const PRESET_META: Record<Preset, { title: string; button: string; hint: string; color: string }> = {
  in: { title: 'Phiếu nhập kho', button: '+ Nhập kho', hint: 'Nhận hàng từ nhà cung cấp hoặc nguồn khác vào kho.', color: 'var(--green)' },
  out_project: { title: 'Phiếu xuất cho công trình', button: '+ Xuất cho công trình', hint: 'Cấp vật tư cho một dự án. Chi phí tự ghi vào dự án khi ghi sổ.', color: '#f97316' },
  out_other: { title: 'Phiếu xuất khác', button: '+ Xuất khác', hint: 'Cấp cho đội thi công, bảo trì, dùng nội bộ, hao hụt…', color: 'var(--blue)' },
  adjust: { title: 'Phiếu điều chỉnh tồn', button: '+ Điều chỉnh', hint: 'Số dương: tăng tồn · số âm: giảm tồn.', color: 'var(--text2)' },
}

const OTHER_PURPOSES = ['crew_supply', 'maintenance_supply', 'internal_use', 'loss_damage', 'other']

const STATUS_COLOR: Record<string, string> = {
  draft: '#f59e0b', posted: 'var(--green)', cancelled: 'var(--red)', canceled: 'var(--red)',
  accepted: 'var(--blue)', adjust_requested: '#f59e0b', rejected: 'var(--red)',
}

function presetOf(t: { txn_type: string; issue_purpose?: string | null }): Preset | null {
  if (t.issue_purpose === 'supplier_return') return null // trả NCC lập từ đơn mua, chỉ xem
  if (t.txn_type === 'in') return 'in'
  if (t.txn_type === 'adjust') return 'adjust'
  if (t.txn_type === 'out') return t.issue_purpose === 'project_supply' ? 'out_project' : 'out_other'
  return null
}

function typeLabel(t: Txn) {
  if (t.txn_type === 'out') return t.issue_purpose === 'project_supply' ? 'Xuất cho công trình' : `Xuất · ${ISSUE_PURPOSE_LABEL[String(t.issue_purpose || '')] || 'khác'}`
  return TXN_TYPE_LABEL[t.txn_type] || t.txn_type
}

function txnValue(t: Txn) {
  return (t.items || []).reduce((s, it) => s + Number(it.line_total || 0), 0)
}

function toLocalInput(value?: string | Date | null) {
  const d = value ? new Date(value) : new Date()
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function emptyItem(): TxnItem {
  return { material_key: '', material_name: '', item_unit: '', quantity: '', unit_price: null, note: '' }
}

type DrawerState = { kind: 'new'; preset: Preset; projectId?: string; copyFrom?: Txn } | { kind: 'open'; id: string } | null

/** Bên đối ứng của phiếu chuyển kho, lấy từ ghi chú hệ thống tự ghi ("Chuyển đến …" / "Chuyển từ …"). */
function transferCounterpart(t: { txn_type: string; note?: string | null }) {
  if (!t.txn_type.startsWith('transfer')) return ''
  const first = String(t.note || '').replace(/\s*\[posted_by:[^\]]*\]/g, '').split(' · ')[0].trim()
  return /^Chuyển (đến|từ) /.test(first) ? first : ''
}

export default function InventoryTransactionsPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [catalog, setCatalog] = useState<CatalogItem[]>([])
  const [projects, setProjects] = useState<ProjectLite[]>([])
  const [rows, setRows] = useState<Txn[]>([])
  const [loading, setLoading] = useState(true)
  const [paging, setPaging] = useState({ page: 1, page_size: 25, total: 0, total_pages: 1 })
  const [filter, setFilter] = useState({
    q: '', warehouse_id: '', txn_type: '', status: '', project_id: String(searchParams.get('project_id') || ''),
    material_key: '', date_from: '', date_to: '',
  })
  const [drawer, setDrawer] = useState<DrawerState>(null)
  const [transferOpen, setTransferOpen] = useState(false)

  const projectOptions: SearchOption[] = useMemo(
    () => projects.map((p) => ({ value: p.id, label: p.project_name, sub: [p.customer_name, p.address].filter(Boolean).join(' · ') || null })),
    [projects],
  )

  useEffect(() => {
    Promise.all([
      fetch('/api/settings/warehouses?active_only=true').then((r) => r.json()).catch(() => ({})),
      fetch('/api/settings/suppliers?active_only=true').then((r) => r.json()).catch(() => ({})),
      fetch('/api/settings/estimate/catalog-items?active_only=true').then((r) => r.json()).catch(() => ({})),
      fetch('/api/inventory/lookups/projects').then((r) => r.json()).catch(() => ({})),
    ]).then(([w, s, c, p]) => {
      setWarehouses(Array.isArray(w?.data) ? w.data : [])
      setSuppliers(Array.isArray(s?.data) ? s.data : [])
      setCatalog(Array.isArray(c?.data) ? c.data : [])
      setProjects(Array.isArray(p?.data) ? p.data : [])
    })
  }, [])

  // Mở sẵn từ link: ?id=… hoặc ?new=out_project&project_id=…
  useEffect(() => {
    const id = searchParams.get('id')
    const preset = searchParams.get('new') as Preset | null
    if (id) setDrawer({ kind: 'open', id })
    else if (searchParams.get('new') === 'transfer') setTransferOpen(true)
    else if (preset && PRESET_META[preset]) setDrawer({ kind: 'new', preset, projectId: searchParams.get('project_id') || undefined })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const loadRows = useCallback(async (page = 1) => {
    setLoading(true)
    const sp = new URLSearchParams()
    sp.set('page', String(page))
    sp.set('page_size', String(paging.page_size))
    if (filter.q.trim()) sp.set('q', filter.q.trim())
    if (filter.warehouse_id) sp.set('warehouse_id', filter.warehouse_id)
    if (filter.status) sp.set('status', filter.status)
    if (filter.project_id) sp.set('project_id', filter.project_id)
    if (filter.material_key) sp.set('material_key', filter.material_key)
    if (filter.date_from) sp.set('date_from', new Date(`${filter.date_from}T00:00:00`).toISOString())
    if (filter.date_to) sp.set('date_to', new Date(`${filter.date_to}T23:59:59`).toISOString())
    if (filter.txn_type === 'out_project') { sp.set('txn_type', 'out'); sp.set('issue_purpose', 'project_supply') }
    else if (filter.txn_type) sp.set('txn_type', filter.txn_type)
    const res = await fetch(`/api/inventory/transactions?${sp.toString()}`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    setRows(Array.isArray(j?.data) ? j.data : [])
    const p = j?.pagination || {}
    setPaging((prev) => ({ ...prev, page: Number(p.page || page), total: Number(p.total || 0), total_pages: Number(p.total_pages || 1) }))
    setLoading(false)
  }, [filter, paging.page_size])

  useEffect(() => { loadRows(1) }, [loadRows])

  function closeDrawer() {
    setDrawer(null)
    if (searchParams.get('id') || searchParams.get('new')) router.replace('/inventory/transactions')
  }

  async function quickPost(t: Txn) {
    const res = await fetch(`/api/inventory/transactions/${t.id}/actions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'post' }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(j?.error || 'Không ghi sổ được phiếu')
    toast.success(`Đã ghi sổ ${t.txn_code}`)
    loadRows(paging.page)
  }

  const draftCount = rows.filter((r) => r.status === 'draft').length

  return (
    <div className="fade-up">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Phiếu kho</h1>
          <div style={{ fontSize: 13, color: 'var(--text3)', marginTop: 4 }}>
            Phiếu mới lưu ở dạng nháp; bấm <b>Ghi sổ</b> thì tồn kho mới thay đổi.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(Object.keys(PRESET_META) as Preset[]).map((p) => (
            <button
              key={p}
              className={p === 'out_project' ? 'btn-primary' : 'btn-ghost'}
              onClick={() => setDrawer({ kind: 'new', preset: p })}
              title={PRESET_META[p].hint}
            >
              {PRESET_META[p].button}
            </button>
          ))}
          <button className="btn-ghost" onClick={() => setTransferOpen(true)} title="Chuyển vật tư giữa hai kho, ghi sổ ngay cả hai đầu">⇄ Chuyển kho</button>
        </div>
      </div>

      <div className="card" style={{ padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
          <input className="input" placeholder="Tìm số phiếu, ghi chú, vật tư…" value={filter.q} onChange={(e) => setFilter((p) => ({ ...p, q: e.target.value }))} />
          <select className="select" value={filter.txn_type} onChange={(e) => setFilter((p) => ({ ...p, txn_type: e.target.value }))}>
            <option value="">Tất cả loại phiếu</option>
            <option value="in">Nhập kho</option>
            <option value="out_project">Xuất cho công trình</option>
            <option value="out">Xuất kho (mọi mục đích)</option>
            <option value="adjust">Điều chỉnh</option>
            <option value="transfer_in">Nhập chuyển kho</option>
            <option value="transfer_out">Xuất chuyển kho</option>
          </select>
          <select className="select" value={filter.status} onChange={(e) => setFilter((p) => ({ ...p, status: e.target.value }))}>
            <option value="">Tất cả trạng thái</option>
            <option value="draft">Nháp</option>
            <option value="posted">Đã ghi sổ</option>
            <option value="cancelled">Đã hủy</option>
          </select>
          <select className="select" value={filter.warehouse_id} onChange={(e) => setFilter((p) => ({ ...p, warehouse_id: e.target.value }))}>
            <option value="">Tất cả kho</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
          </select>
          <SearchSelect options={projectOptions} allLabel="Tất cả dự án" value={filter.project_id} onChange={(v) => setFilter((p) => ({ ...p, project_id: v }))} />
          <MaterialPicker items={catalog} valueField="item_code" allLabel="Tất cả vật tư" value={filter.material_key} onChange={(v) => setFilter((p) => ({ ...p, material_key: v }))} />
          <input className="input" type="date" title="Từ ngày" value={filter.date_from} onChange={(e) => setFilter((p) => ({ ...p, date_from: e.target.value }))} />
          <input className="input" type="date" title="Đến ngày" value={filter.date_to} onChange={(e) => setFilter((p) => ({ ...p, date_to: e.target.value }))} />
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead style={{ background: 'var(--surface2)' }}>
              <tr style={{ color: 'var(--text3)', fontSize: 11.5 }}>
                <th style={{ textAlign: 'left', padding: '9px 10px' }}>Số phiếu / ngày</th>
                <th style={{ textAlign: 'left', padding: '9px 10px' }}>Loại</th>
                <th style={{ textAlign: 'left', padding: '9px 10px' }}>Kho</th>
                <th style={{ textAlign: 'left', padding: '9px 10px' }}>Công trình / NCC</th>
                <th style={{ textAlign: 'left', padding: '9px 10px' }}>Vật tư</th>
                <th style={{ textAlign: 'right', padding: '9px 10px' }}>Giá trị</th>
                <th style={{ textAlign: 'left', padding: '9px 10px' }}>Trạng thái</th>
                <th style={{ padding: '9px 10px' }} />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ padding: 16, color: 'var(--text3)' }}>Đang tải…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={8} style={{ padding: 16, color: 'var(--text3)' }}>Không có phiếu nào khớp bộ lọc.</td></tr>
              ) : rows.map((t) => {
                const items = t.items || []
                const first = items[0]
                const value = txnValue(t)
                const partner = t.project?.project_name || t.supplier?.supplier_name || transferCounterpart(t)
                const files = Array.isArray(t.attachments_json) ? t.attachments_json.length : 0
                return (
                  <tr
                    key={t.id}
                    onClick={() => setDrawer({ kind: 'open', id: t.id })}
                    style={{ borderBottom: '1px solid var(--border)', cursor: 'pointer' }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--surface2)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 700 }}>{t.txn_code}{files ? <span title={`${files} chứng từ`} style={{ marginLeft: 6, fontSize: 11, color: 'var(--text3)' }}>📎{files}</span> : null}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{new Date(t.txn_date).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</div>
                    </td>
                    <td style={{ padding: '8px 10px' }}>
                      <div>{typeLabel(t)}</div>
                      {t.reference_type && t.reference_type !== 'manual' ? <div style={{ fontSize: 11, color: 'var(--text3)' }}>{t.source_label}</div> : null}
                    </td>
                    <td style={{ padding: '8px 10px', color: 'var(--text2)', whiteSpace: 'nowrap' }}>{t.warehouse?.warehouse_name || '—'}</td>
                    <td style={{ padding: '8px 10px', color: t.project ? '#f97316' : 'var(--text2)' }}>{partner || '—'}</td>
                    <td style={{ padding: '8px 10px', color: 'var(--text2)', minWidth: 180 }}>
                      {first ? `${first.material_name || first.material_key} · ${formatQty(Number(first.quantity))} ${first.item_unit || ''}` : '—'}
                      {items.length > 1 ? <span style={{ color: 'var(--text3)' }}> và {items.length - 1} dòng khác</span> : null}
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>{value ? formatVnd(value) : '—'}</td>
                    <td style={{ padding: '8px 10px' }}>
                      <span style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 999, border: `1px solid ${STATUS_COLOR[t.status] || 'var(--border)'}`, color: STATUS_COLOR[t.status] || 'var(--text2)', whiteSpace: 'nowrap' }}>
                        {TXN_STATUS_LABEL[t.status] || t.status}
                      </span>
                    </td>
                    <td style={{ padding: '6px 10px', whiteSpace: 'nowrap', textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      {t.status === 'draft' ? <button className="btn-primary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => quickPost(t)}>Ghi sổ</button> : null}
                      <a className="btn-ghost" style={{ padding: '4px 10px', fontSize: 12, marginLeft: 6 }} href={`/inventory/transactions/${t.id}/print`} target="_blank" rel="noreferrer">In</a>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderTop: '1px solid var(--border)', fontSize: 12.5, color: 'var(--text3)' }}>
          <span>{paging.total} phiếu{draftCount ? ` · ${draftCount} phiếu nháp trên trang này` : ''}</span>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button className="btn-ghost" disabled={paging.page <= 1} onClick={() => loadRows(paging.page - 1)}>‹ Trước</button>
            Trang {paging.page}/{paging.total_pages}
            <button className="btn-ghost" disabled={paging.page >= paging.total_pages} onClick={() => loadRows(paging.page + 1)}>Sau ›</button>
          </span>
        </div>
      </div>

      {drawer ? (
        <TxnDrawer
          key={drawer.kind === 'open' ? drawer.id : `new-${drawer.preset}-${drawer.copyFrom?.id || ''}`}
          state={drawer}
          warehouses={warehouses}
          suppliers={suppliers}
          catalog={catalog}
          projectOptions={projectOptions}
          onClose={closeDrawer}
          onChanged={() => loadRows(paging.page)}
          onCopy={(t) => { const p = presetOf(t); if (p) setDrawer({ kind: 'new', preset: p, copyFrom: t }) }}
          onOpen={(id) => setDrawer({ kind: 'open', id })}
        />
      ) : null}

      {transferOpen ? (
        <TransferDrawer
          warehouses={warehouses}
          catalog={catalog}
          onClose={() => { setTransferOpen(false); if (searchParams.get('new')) router.replace('/inventory/transactions') }}
          onDone={(outId) => { setTransferOpen(false); loadRows(1); setDrawer({ kind: 'open', id: outId }) }}
        />
      ) : null}
    </div>
  )
}

function TxnDrawer({
  state, warehouses, suppliers, catalog, projectOptions, onClose, onChanged, onCopy, onOpen,
}: {
  state: NonNullable<DrawerState>
  warehouses: Warehouse[]
  suppliers: Supplier[]
  catalog: CatalogItem[]
  projectOptions: SearchOption[]
  onClose: () => void
  onChanged: () => void
  onCopy: (t: Txn) => void
  onOpen: (id: string) => void
}) {
  const [txn, setTxn] = useState<Txn | null>(null)
  const [loading, setLoading] = useState(state.kind === 'open')
  const [busy, setBusy] = useState(false)
  const [preset, setPreset] = useState<Preset | null>(state.kind === 'new' ? state.preset : null)
  const [form, setForm] = useState({ txn_code: '', warehouse_id: '', txn_date: toLocalInput(), supplier_id: '', project_id: '', issue_purpose: '', note: '' })
  const [items, setItems] = useState<TxnItem[]>([emptyItem()])
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [stockMap, setStockMap] = useState<Map<string, number>>(new Map())
  const [supplierPrices, setSupplierPrices] = useState<SupplierPrice[]>([])

  const editable = !txn || ['draft', 'adjust_requested'].includes(txn.status)
  const meta = preset ? PRESET_META[preset] : null
  const isIn = preset === 'in'
  const isAdjust = preset === 'adjust'
  const isOut = preset === 'out_project' || preset === 'out_other'
  const catalogById = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog])

  // Nạp phiếu có sẵn / bản sao
  useEffect(() => {
    if (state.kind === 'open') {
      setLoading(true)
      fetch(`/api/inventory/transactions/${state.id}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((j) => {
          const t: Txn | undefined = j?.data
          if (!t) { toast.error(j?.error || 'Không tải được phiếu'); onClose(); return }
          setTxn(t)
          setPreset(presetOf(t))
          fillFrom(t, false)
        })
        .finally(() => setLoading(false))
    } else {
      const src = state.copyFrom
      if (src) fillFrom(src, true)
      setForm((p) => ({
        ...p,
        warehouse_id: p.warehouse_id || src?.warehouse_id || warehouses[0]?.id || '',
        project_id: state.projectId || p.project_id,
        issue_purpose: state.preset === 'out_project' ? 'project_supply' : state.preset === 'out_other' ? (p.issue_purpose && p.issue_purpose !== 'project_supply' ? p.issue_purpose : 'crew_supply') : '',
      }))
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!form.warehouse_id && warehouses[0] && state.kind === 'new') setForm((p) => ({ ...p, warehouse_id: warehouses[0].id }))
  }, [warehouses, form.warehouse_id, state.kind])

  function fillFrom(t: Txn, asCopy: boolean) {
    setForm({
      txn_code: asCopy ? '' : t.txn_code || '',
      warehouse_id: t.warehouse_id || '',
      txn_date: asCopy ? toLocalInput() : toLocalInput(t.txn_date),
      supplier_id: t.supplier_id || '',
      project_id: t.project_id || t.project?.id || '',
      issue_purpose: t.issue_purpose || '',
      note: asCopy ? '' : t.note || '',
    })
    setItems((t.items || []).map((x) => ({
      id: asCopy ? undefined : x.id,
      catalog_item_id: x.catalog_item_id || null,
      material_key: x.material_key,
      material_name: x.material_name || '',
      item_unit: x.item_unit || '',
      quantity: x.quantity,
      unit_price: t.txn_type === 'out' && asCopy ? null : x.unit_price ?? null,
      line_total: asCopy ? null : x.line_total ?? null,
      note: x.note || '',
    })))
    setAttachments(asCopy ? [] : (Array.isArray(t.attachments_json) ? t.attachments_json : []))
  }

  // Tồn hiện tại của kho đang chọn (để báo khi xuất quá tồn)
  useEffect(() => {
    if (!form.warehouse_id) { setStockMap(new Map()); return }
    fetch(`/api/inventory/stocks?warehouse_id=${encodeURIComponent(form.warehouse_id)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setStockMap(new Map((Array.isArray(j?.data) ? j.data : []).map((s: any) => [String(s.material_key), Number(s.on_hand_qty || 0)]))))
      .catch(() => setStockMap(new Map()))
  }, [form.warehouse_id])

  // Giá NCC gợi ý cho phiếu nhập
  useEffect(() => {
    if (!isIn || !form.supplier_id) { setSupplierPrices([]); return }
    fetch(`/api/settings/supplier-prices?active_only=true&supplier_id=${encodeURIComponent(form.supplier_id)}`)
      .then((r) => r.json())
      .then((j) => setSupplierPrices(Array.isArray(j?.data) ? j.data : []))
      .catch(() => setSupplierPrices([]))
  }, [isIn, form.supplier_id])

  function suggestedPrice(materialKey: string) {
    const now = Date.now()
    const list = supplierPrices
      .filter((x) => x.material_key === materialKey)
      .filter((x) => (!x.valid_from || new Date(x.valid_from).getTime() <= now) && (!x.valid_to || new Date(x.valid_to).getTime() >= now))
      .sort((a, b) => new Date(b.valid_from || 0).getTime() - new Date(a.valid_from || 0).getTime())
    const p = Number(list[0]?.price_per_unit || 0)
    return p > 0 ? p : null
  }

  useEffect(() => {
    if (!supplierPrices.length || !editable) return
    setItems((prev) => prev.map((it) => (it.material_key && !(Number(it.unit_price) > 0) ? { ...it, unit_price: suggestedPrice(it.material_key) ?? it.unit_price } : it)))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierPrices])

  function pickMaterial(idx: number, id: string) {
    const c = catalogById.get(id)
    if (!c) return
    setItems((prev) => prev.map((it, i) => (i === idx ? {
      ...it, catalog_item_id: c.id, material_key: c.item_code, material_name: c.item_name, item_unit: c.item_unit,
      unit_price: isIn ? (suggestedPrice(c.item_code) ?? it.unit_price) : it.unit_price,
    } : it)))
  }

  function setItem(idx: number, patch: Partial<TxnItem>) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)))
  }

  const lines = items.filter((x) => x.material_key)
  const total = lines.reduce((s, x) => {
    if (isIn || isAdjust) return s + Math.round(Number(x.quantity || 0) * Number(x.unit_price || 0))
    return s + Number(x.line_total || 0)
  }, 0)

  function validate(): string | null {
    if (!form.warehouse_id) return 'Chưa chọn kho'
    if (preset === 'out_project' && !form.project_id) return 'Chưa chọn công trình nhận vật tư'
    if (preset === 'out_other' && !form.issue_purpose) return 'Chưa chọn mục đích xuất'
    if (!lines.length) return 'Cần ít nhất 1 dòng vật tư'
    for (const x of lines) {
      const q = Number(x.quantity)
      if (!Number.isFinite(q) || (isAdjust ? q === 0 : q <= 0)) return `Số lượng chưa hợp lệ: ${x.material_name || x.material_key}`
      if (isIn && !(Number(x.unit_price) > 0)) return `Chưa nhập đơn giá: ${x.material_name || x.material_key}`
    }
    return null
  }

  async function save(andPost: boolean) {
    const err = validate()
    if (err) { toast.error(err); return }
    if (!preset) return
    setBusy(true)
    const payload = {
      txn_code: form.txn_code.trim() || null,
      warehouse_id: form.warehouse_id,
      txn_type: preset === 'in' ? 'in' : preset === 'adjust' ? 'adjust' : 'out',
      issue_purpose: isOut ? (preset === 'out_project' ? 'project_supply' : form.issue_purpose) : null,
      project_id: preset === 'out_project' ? form.project_id : null,
      txn_date: form.txn_date ? new Date(form.txn_date).toISOString() : null,
      supplier_id: isIn ? form.supplier_id || null : null,
      note: form.note.trim() || null,
      attachments,
      items: lines.map((x) => ({
        catalog_item_id: x.catalog_item_id || null,
        material_key: x.material_key,
        material_name: x.material_name || null,
        item_unit: x.item_unit || null,
        quantity: Number(x.quantity),
        unit_price: isIn || isAdjust ? (x.unit_price != null && String(x.unit_price) !== '' ? Number(x.unit_price) : null) : null,
        note: x.note || null,
      })),
    }
    const res = await fetch(txn ? `/api/inventory/transactions/${txn.id}` : '/api/inventory/transactions', {
      method: txn ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { setBusy(false); toast.error(j?.error || 'Không lưu được phiếu'); return }
    const saved: Txn = j.data
    if (andPost) {
      const pr = await fetch(`/api/inventory/transactions/${saved.id}/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'post' }),
      })
      const pj = await pr.json().catch(() => ({}))
      setBusy(false)
      onChanged()
      if (!pr.ok) {
        toast.error(`Đã lưu nháp ${saved.txn_code} nhưng chưa ghi sổ được: ${pj?.error || 'lỗi không rõ'}`)
        onOpen(saved.id)
        return
      }
      toast.success(`Đã ghi sổ ${saved.txn_code}`)
      onClose()
      return
    }
    setBusy(false)
    onChanged()
    toast.success(txn ? 'Đã lưu phiếu' : `Đã tạo phiếu nháp ${saved.txn_code}`)
    if (!txn) onOpen(saved.id)
    else { setTxn(saved); fillFrom(saved, false) }
  }

  async function action(name: 'cancel' | 'delete') {
    if (!txn) return
    if (name === 'delete' && !confirm(`Xóa hẳn phiếu đã hủy ${txn.txn_code}?`)) return
    if (name === 'cancel' && !confirm(`Hủy phiếu nháp ${txn.txn_code}?`)) return
    setBusy(true)
    const res = name === 'delete'
      ? await fetch(`/api/inventory/transactions/${txn.id}`, { method: 'DELETE' })
      : await fetch(`/api/inventory/transactions/${txn.id}/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cancel' }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { toast.error(j?.error || 'Thao tác thất bại'); return }
    toast.success(name === 'delete' ? 'Đã xóa phiếu' : 'Đã hủy phiếu')
    onChanged()
    onClose()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const fromPlan = txn?.reference_type === 'project_resource_plan' || txn?.reference_type === 'project_resource_plan_return'
  const cols = isIn || isAdjust ? 'minmax(200px, 2fr) 90px 70px 120px 110px 28px' : 'minmax(200px, 2fr) 100px 70px 110px 28px'

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
      <div style={{ position: 'relative', width: 'min(880px, 100vw)', height: '100%', background: 'var(--surface)', borderLeft: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, color: meta?.color || 'var(--text)' }}>
              {txn ? `${meta?.title || TXN_TYPE_LABEL[txn.txn_type] || 'Phiếu kho'} · ${txn.txn_code}` : meta?.title}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 2 }}>
              {txn ? (
                <>Trạng thái: <b style={{ color: STATUS_COLOR[txn.status] || 'var(--text2)' }}>{TXN_STATUS_LABEL[txn.status] || txn.status}</b>{txn.source_label && txn.reference_type ? ` · ${txn.source_label}` : ''}</>
              ) : meta?.hint}
            </div>
          </div>
          <button className="btn-ghost" onClick={onClose}>✕</button>
        </div>

        {loading ? (
          <div style={{ padding: 16, color: 'var(--text3)' }}>Đang tải phiếu…</div>
        ) : !preset ? (
          txn ? <ReadonlyTxnView txn={txn} warehouses={warehouses} onOpen={onOpen} /> : null
        ) : (
          <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', gap: 14, alignContent: 'start' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              <Field label="Kho">
                <select className="select" disabled={!editable} value={form.warehouse_id} onChange={(e) => setForm((p) => ({ ...p, warehouse_id: e.target.value }))}>
                  <option value="">Chọn kho</option>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
                </select>
              </Field>
              <Field label="Ngày phiếu">
                <input className="input" type="datetime-local" disabled={!editable} value={form.txn_date} onChange={(e) => setForm((p) => ({ ...p, txn_date: e.target.value }))} />
              </Field>
              {preset === 'out_project' ? (
                <Field label="Công trình nhận vật tư *">
                  <SearchSelect options={projectOptions} disabled={!editable || fromPlan} value={form.project_id} placeholder="Chọn dự án…" onChange={(v) => setForm((p) => ({ ...p, project_id: v }))} />
                </Field>
              ) : null}
              {preset === 'out_other' ? (
                <Field label="Mục đích xuất *">
                  <select className="select" disabled={!editable} value={form.issue_purpose} onChange={(e) => setForm((p) => ({ ...p, issue_purpose: e.target.value }))}>
                    {OTHER_PURPOSES.map((k) => <option key={k} value={k}>{ISSUE_PURPOSE_LABEL[k]}</option>)}
                  </select>
                </Field>
              ) : null}
              {isIn ? (
                <Field label="Nhà cung cấp">
                  <SearchSelect
                    options={suppliers.map((s) => ({ value: s.id, label: s.supplier_name, sub: s.supplier_code }))}
                    allLabel="(Không chọn)"
                    disabled={!editable}
                    value={form.supplier_id}
                    onChange={(v) => setForm((p) => ({ ...p, supplier_id: v }))}
                  />
                </Field>
              ) : null}
              <Field label="Số phiếu (để trống → tự sinh)">
                <input className="input" disabled={!editable || !!txn} value={form.txn_code} onChange={(e) => setForm((p) => ({ ...p, txn_code: e.target.value }))} />
              </Field>
            </div>

            {preset === 'out_project' ? (
              <div style={{ fontSize: 12, color: 'var(--text3)', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px' }}>
                Khi ghi sổ: vật tư <b>theo dõi tồn</b> vào mục &quot;vật tư tại công trình&quot; của dự án; vật tư <b>tính chi phí luôn</b> được tính là đã dùng ngay.
                Đổi cách quản lý từng vật tư ở <a href="/settings/warehouses" style={{ color: 'var(--accent)' }}>Cấu hình kho</a>.
              </div>
            ) : null}

            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', marginBottom: 6 }}>VẬT TƯ</div>
              <div style={{ border: '1px solid var(--border)', borderRadius: 8 }}>
                <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '7px 10px', fontSize: 11.5, color: 'var(--text3)', background: 'var(--surface2)', borderBottom: '1px solid var(--border)' }}>
                  <div>Vật tư</div>
                  <div style={{ textAlign: 'right' }}>{isAdjust ? 'SL (+/−)' : 'Số lượng'}</div>
                  <div>ĐVT</div>
                  {isIn || isAdjust ? <div style={{ textAlign: 'right' }}>Đơn giá{isAdjust ? ' (tuỳ chọn)' : ''}</div> : null}
                  <div style={{ textAlign: 'right' }}>{isOut ? 'Giá vốn' : 'Thành tiền'}</div>
                  <div />
                </div>
                {items.map((it, idx) => {
                  const onHand = it.material_key ? stockMap.get(it.material_key) : undefined
                  const q = Number(it.quantity || 0)
                  const over = isOut && onHand !== undefined && q > onHand
                  const notInStock = isOut && it.material_key && onHand === undefined
                  const c = it.catalog_item_id ? catalogById.get(it.catalog_item_id) : undefined
                  const tracking = preset === 'out_project' && c ? resolveSiteTracking(c) : null
                  const lineValue = isIn || isAdjust ? Math.round(q * Number(it.unit_price || 0)) : Number(it.line_total || 0)
                  return (
                    <div key={idx} style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '7px 10px', borderBottom: '1px solid var(--border)', alignItems: 'start' }}>
                      <div style={{ minWidth: 0 }}>
                        {editable ? (
                          <MaterialPicker items={catalog} value={it.catalog_item_id || ''} onChange={(v) => pickMaterial(idx, v)} />
                        ) : (
                          <div style={{ fontWeight: 600, paddingTop: 6 }}>{it.material_name || it.material_key}</div>
                        )}
                        <div style={{ fontSize: 11, marginTop: 3, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {onHand !== undefined && (isOut || isAdjust) ? <span style={{ color: over ? 'var(--red)' : 'var(--text3)' }}>Tồn kho: {formatQty(onHand)}{over ? ' · không đủ' : ''}</span> : null}
                          {notInStock ? <span style={{ color: 'var(--red)' }}>Kho này chưa có vật tư này</span> : null}
                          {tracking ? <span style={{ color: tracking === 'track' ? '#f97316' : 'var(--text3)' }}>{SITE_TRACKING_LABEL[tracking]}</span> : null}
                        </div>
                      </div>
                      <input className="input" disabled={!editable} inputMode="decimal" value={String(it.quantity ?? '')} onChange={(e) => setItem(idx, { quantity: e.target.value })} style={{ textAlign: 'right', borderColor: over ? 'var(--red)' : undefined }} />
                      <div style={{ paddingTop: 7, color: 'var(--text3)', fontSize: 12.5 }}>{it.item_unit || '—'}</div>
                      {isIn || isAdjust ? (
                        <input className="input" disabled={!editable} inputMode="numeric" value={it.unit_price == null ? '' : String(it.unit_price)} placeholder={isAdjust ? 'giá vốn' : ''} onChange={(e) => setItem(idx, { unit_price: e.target.value.replace(/[^\d]/g, '') })} style={{ textAlign: 'right' }} />
                      ) : null}
                      <div style={{ paddingTop: 7, textAlign: 'right', fontSize: 12.5, color: 'var(--text2)' }}>
                        {lineValue ? formatVnd(lineValue) : isOut ? <span style={{ color: 'var(--text4)' }}>tính khi ghi sổ</span> : '—'}
                      </div>
                      {editable ? (
                        <button type="button" title="Xóa dòng" onClick={() => setItems((p) => (p.length > 1 ? p.filter((_, i) => i !== idx) : [emptyItem()]))} style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', paddingTop: 7 }}>✕</button>
                      ) : <div />}
                    </div>
                  )
                })}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px' }}>
                  {editable ? <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => setItems((p) => [...p, emptyItem()])}>+ Thêm dòng</button> : <span />}
                  <span style={{ fontSize: 13 }}>Tổng giá trị: <b style={{ color: '#f97316' }}>{total ? `${formatVnd(total)} đ` : '—'}</b></span>
                </div>
              </div>
            </div>

            <Field label="Ghi chú">
              <textarea className="input" disabled={!editable} rows={2} value={form.note} onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))} style={{ resize: 'vertical' }} />
            </Field>

            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', marginBottom: 6 }}>CHỨNG TỪ ĐÍNH KÈM (phiếu giao hàng, hoá đơn, ảnh vật tư…)</div>
              {attachments.length ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 6, marginBottom: 8 }}>
                  {attachments.map((a, i) => (
                    <div key={a.url + i} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: 6, border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface2)', minWidth: 0 }}>
                      {mediaKind(a.url, a.mime_type) === 'image' ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={cldImageUrl(a.url, { width: 72, height: 72, crop: 'fill' })} alt="" style={{ width: 36, height: 36, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }} />
                      ) : <span style={{ fontSize: 18 }}>📄</span>}
                      <a href={a.url} target="_blank" rel="noreferrer" title={a.name} style={{ flex: 1, minWidth: 0, fontSize: 11.5, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</a>
                      <a href={cldDownloadUrl(a.url, a.name)} title="Tải về" style={{ fontSize: 12, color: 'var(--text3)' }}>⬇</a>
                      {editable ? <button type="button" title="Bỏ" onClick={() => setAttachments((p) => p.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', padding: 0 }}>✕</button> : null}
                    </div>
                  ))}
                </div>
              ) : !editable ? <div style={{ fontSize: 12, color: 'var(--text4)' }}>Không có chứng từ.</div> : null}
              {editable ? (
                <FileUpload
                  compact
                  multiple
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
                  label="📎 Thêm chứng từ / ảnh"
                  fields={{ purpose: 'inventory_txn', owner_type: 'warehouse', owner_id: form.warehouse_id }}
                  onUploaded={(files) => setAttachments((p) => [
                    ...p,
                    ...files.map((f) => ({ url: String(f.file_url), name: String(f.file_name || f.display_name || 'file'), mime_type: f.mime_type || null, file_record_id: f.id ? String(f.id) : null })),
                  ])}
                />
              ) : null}
            </div>
          </div>
        )}

        {!preset && txn && !loading ? (
          <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <a className="btn-ghost" href={`/inventory/transactions/${txn.id}/print`} target="_blank" rel="noreferrer">In phiếu</a>
            <span style={{ fontSize: 12.5, color: 'var(--text3)', alignSelf: 'center' }}>{txn.issue_purpose === 'supplier_return' ? 'Phiếu trả hàng lập từ đơn mua, đã ghi sổ nên không sửa được.' : 'Phiếu chuyển kho ghi sổ tự động, không sửa được. Sai thì chuyển ngược lại.'}</span>
          </div>
        ) : null}

        {preset && !loading ? (
          <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8 }}>
              {txn?.status === 'draft' ? <button className="btn-ghost" disabled={busy} style={{ color: 'var(--red)' }} onClick={() => action('cancel')}>Hủy phiếu</button> : null}
              {txn?.status === 'cancelled' ? <button className="btn-ghost" disabled={busy} style={{ color: 'var(--red)' }} onClick={() => action('delete')}>Xóa phiếu</button> : null}
              {txn ? <a className="btn-ghost" href={`/inventory/transactions/${txn.id}/print`} target="_blank" rel="noreferrer">In phiếu</a> : null}
              {txn?.reference_type === 'purchase_order' ? <a className="btn-ghost" href={`/inventory/purchases?order=${txn.reference_id}`}>Mở đơn mua</a> : null}
              {txn && !fromPlan && txn.reference_type !== 'project_return' ? <button className="btn-ghost" onClick={() => onCopy(txn)}>Sao chép thành phiếu mới</button> : null}
            </div>
            {editable ? (
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn-ghost" disabled={busy} onClick={() => save(false)}>{txn ? 'Lưu' : 'Lưu nháp'}</button>
                <button className="btn-primary" disabled={busy} onClick={() => save(true)}>{busy ? 'Đang xử lý…' : txn ? 'Lưu và ghi sổ' : 'Lưu và ghi sổ ngay'}</button>
              </div>
            ) : (
              <span style={{ fontSize: 12.5, color: 'var(--text3)', alignSelf: 'center' }}>
                {txn?.status === 'posted' ? 'Phiếu đã ghi sổ, không sửa được. Sai thì lập phiếu điều chỉnh.' : ''}
              </span>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 5, minWidth: 0 }}>
      <span style={{ fontSize: 12, color: 'var(--text3)' }}>{label}</span>
      {children}
    </label>
  )
}

/** Xem phiếu chuyển kho (và các loại phiếu không sửa trên form). */
function ReadonlyTxnView({ txn, warehouses, onOpen }: { txn: Txn; warehouses: Warehouse[]; onOpen: (id: string) => void }) {
  const wh = warehouses.find((w) => w.id === txn.warehouse_id)?.warehouse_name || txn.warehouse?.warehouse_name || '—'
  const counterpart = transferCounterpart(txn)
  const isTransfer = txn.reference_type === 'transfer' && !!txn.reference_id
  const total = txnValue(txn)
  const userNote = String(txn.note || '').replace(/\s*\[posted_by:[^\]]*\]/g, '').split(' · ').slice(counterpart ? 1 : 0).join(' · ').trim()
  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', gap: 14, alignContent: 'start' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, fontSize: 13 }}>
        <div><div style={{ fontSize: 12, color: 'var(--text3)' }}>Kho</div><b>{wh}</b></div>
        <div><div style={{ fontSize: 12, color: 'var(--text3)' }}>Ngày phiếu</div>{new Date(txn.txn_date).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</div>
        {counterpart ? <div><div style={{ fontSize: 12, color: 'var(--text3)' }}>Đối ứng</div>{counterpart}</div> : null}
        {txn.supplier ? <div><div style={{ fontSize: 12, color: 'var(--text3)' }}>Nhà cung cấp</div>{txn.supplier.supplier_name}</div> : null}
        {txn.issue_purpose === 'supplier_return' && txn.reference_id ? <div><div style={{ fontSize: 12, color: 'var(--text3)' }}>Đơn mua</div><a style={{ color: 'var(--accent)' }} href={`/inventory/purchases?order=${txn.reference_id}`}>Mở đơn mua →</a></div> : null}
        {isTransfer ? (
          <div>
            <div style={{ fontSize: 12, color: 'var(--text3)' }}>Phiếu đối ứng</div>
            <button type="button" onClick={() => onOpen(String(txn.reference_id))} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent)', cursor: 'pointer', fontSize: 13 }}>
              Mở phiếu {txn.txn_type === 'transfer_out' ? 'nhập chuyển' : 'xuất chuyển'} →
            </button>
          </div>
        ) : null}
      </div>
      <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead style={{ background: 'var(--surface2)' }}>
            <tr style={{ color: 'var(--text3)', fontSize: 11.5 }}>
              <th style={{ textAlign: 'left', padding: '7px 10px' }}>Vật tư</th>
              <th style={{ textAlign: 'right', padding: '7px 10px' }}>Số lượng</th>
              <th style={{ textAlign: 'left', padding: '7px 10px' }}>ĐVT</th>
              <th style={{ textAlign: 'right', padding: '7px 10px' }}>Đơn giá</th>
              <th style={{ textAlign: 'right', padding: '7px 10px' }}>Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            {(txn.items || []).map((it, i) => (
              <tr key={it.id || i} style={{ borderTop: '1px solid var(--border)' }}>
                <td style={{ padding: '7px 10px' }}>{it.material_name || it.material_key}</td>
                <td style={{ padding: '7px 10px', textAlign: 'right' }}>{formatQty(Number(it.quantity))}</td>
                <td style={{ padding: '7px 10px', color: 'var(--text3)' }}>{it.item_unit || '—'}</td>
                <td style={{ padding: '7px 10px', textAlign: 'right' }}>{it.unit_price ? formatVnd(Number(it.unit_price)) : '—'}</td>
                <td style={{ padding: '7px 10px', textAlign: 'right' }}>{it.line_total ? formatVnd(Number(it.line_total)) : '—'}</td>
              </tr>
            ))}
            <tr style={{ borderTop: '1px solid var(--border)', background: 'var(--surface2)' }}>
              <td colSpan={4} style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700 }}>Tổng</td>
              <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700 }}>{total ? formatVnd(total) : '—'}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {userNote ? <div style={{ fontSize: 13 }}><span style={{ color: 'var(--text3)' }}>Ghi chú: </span>{userNote}</div> : null}
    </div>
  )
}
