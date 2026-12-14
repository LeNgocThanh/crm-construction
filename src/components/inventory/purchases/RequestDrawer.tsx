'use client'

// Đề nghị mua: lập tay, từ hàng sắp hết, hoặc từ phần còn thiếu của kế hoạch vật tư dự án → gửi duyệt → lên đơn mua.
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import SearchSelect from '@/components/common/SearchSelect'
import { formatQty, formatVnd } from '@/lib/inventory/labels'
import {
  type Line, type Masters, type PurchaseRequest, Drawer, Field, LinesEditor, ORDER_STATUS, REQUEST_STATUS, StatusBadge,
  api, collectLines, dateInput, dateToIso, emptyLine, fmtDate, gridForm, right, tdStyle, thStyle, useSupplierPrices,
} from './shared'

export type RequestInit = { id?: string; source?: 'low_stock' | 'project_plan'; planId?: string; warehouseId?: string; projectId?: string }

const SOURCE_LABEL: Record<string, string> = { low_stock: 'Từ hàng sắp hết', project_plan: 'Từ kế hoạch vật tư dự án' }

export default function RequestDrawer({ init, masters, onClose, onChanged, onCreateOrder, onOpenOrder }: {
  init: RequestInit
  masters: Masters
  onClose: () => void
  onChanged: () => void
  onCreateOrder: (requestId: string) => void
  onOpenOrder: (orderId: string) => void
}) {
  const [row, setRow] = useState<PurchaseRequest | null>(null)
  const [loading, setLoading] = useState(!!init.id)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({
    warehouse_id: init.warehouseId || masters.warehouses[0]?.id || '', supplier_id: '', project_id: init.projectId || '', needed_date: '', note: '',
  })
  const [lines, setLines] = useState<Line[]>([emptyLine()])
  const [emptyHint, setEmptyHint] = useState('')
  const [planName, setPlanName] = useState('')
  const [rejecting, setRejecting] = useState<string | null>(null)
  const prices = useSupplierPrices(form.supplier_id)

  const editable = !row || row.status === 'draft'
  const source = row ? row.source_type : init.source || null

  function fill(r: PurchaseRequest) {
    setRow(r)
    setForm({
      warehouse_id: r.warehouse_id, supplier_id: r.supplier_id || '', project_id: r.project_id || '',
      needed_date: r.needed_date ? dateInput(r.needed_date) : '', note: r.note || '',
    })
    setLines(r.items.map((x) => ({
      catalog_item_id: x.catalog_item_id || '', material_key: x.material_key, material_name: x.material_name || x.material_key, item_unit: x.item_unit || '',
      quantity: String(x.quantity), unit_price: x.suggested_unit_price ? String(x.suggested_unit_price) : '',
    })))
  }

  useEffect(() => {
    if (!init.id) return
    api(`/api/inventory/purchase-requests/${init.id}`).then(({ ok, error, json }) => {
      if (!ok) { toast.error(error); onClose(); return }
      fill(json.data)
      setLoading(false)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init.id])

  // Nạp gợi ý theo nguồn; đổi kho thì tính lại vì tồn và hàng chờ về khác nhau
  useEffect(() => {
    if (init.id || row || !init.source || !form.warehouse_id) return
    let alive = true
    setLoading(true)
    const sp = new URLSearchParams({ source: init.source, warehouse_id: form.warehouse_id, plan_id: init.planId || '' })
    api(`/api/inventory/purchase-suggestions?${sp}`).then(({ ok, error, json }) => {
      if (!alive) return
      setLoading(false)
      if (!ok) { toast.error(error); return }
      const all: any[] = json.data.items || []
      const need = all.filter((x) => x.suggested_qty > 0)
      if (json.data.project) setForm((p) => ({ ...p, project_id: json.data.project.id }))
      setPlanName(json.data.plan_name || '')
      setEmptyHint(need.length ? '' : all.length
        ? 'Các vật tư còn thiếu đều đã đủ trong kho hoặc đang chờ hàng về. Có thể thêm dòng bằng tay.'
        : init.source === 'low_stock'
          ? 'Kho này không có vật tư nào dưới mức tối thiểu. Nếu chưa đặt mức tối thiểu, hãy đặt ở trang Tồn kho.'
          : 'Kế hoạch này không còn vật tư nào thiếu.')
      setLines(need.length ? need.map((x) => ({
        catalog_item_id: x.catalog_item_id || '', material_key: x.material_key, material_name: x.material_name, item_unit: x.item_unit || '',
        quantity: String(x.suggested_qty), unit_price: x.suggested_unit_price ? String(x.suggested_unit_price) : '',
        hint: `Cần ${formatQty(x.need_qty)} · tồn ${formatQty(x.on_hand_qty)}${x.incoming_qty > 0 ? ` · đang chờ về ${formatQty(x.incoming_qty)}` : ''}`,
      })) : [emptyLine()])
    })
    return () => { alive = false }
  // Đã lưu thành đề nghị rồi thì không ghi đè số người dùng đã sửa
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init.id, init.source, init.planId, form.warehouse_id])

  async function save(submit: boolean) {
    if (!form.warehouse_id) return toast.error('Chưa chọn kho nhận hàng')
    const r = collectLines(lines, false)
    if ('error' in r) return toast.error(r.error)
    setBusy(true)
    const res = await api(row ? `/api/inventory/purchase-requests/${row.id}` : '/api/inventory/purchase-requests', row ? 'PATCH' : 'POST', {
      warehouse_id: form.warehouse_id,
      supplier_id: form.supplier_id || null,
      project_id: form.project_id || null,
      needed_date: dateToIso(form.needed_date),
      note: form.note.trim() || null,
      items: r.items,
      submit,
      ...(row ? {} : { source_type: init.source || null, source_id: init.planId || null }),
    })
    setBusy(false)
    if (!res.ok) return toast.error(res.error)
    toast.success(submit ? `Đã gửi duyệt ${res.json.data.request_code}` : `Đã lưu ${res.json.data.request_code}`)
    fill(res.json.data)
    onChanged()
  }

  async function act(action: string, done: string, reason?: string) {
    if (!row) return
    if (action === 'cancel' && !confirm(`Hủy đề nghị ${row.request_code}?`)) return
    setBusy(true)
    const res = await api(`/api/inventory/purchase-requests/${row.id}/actions`, 'POST', { action, reason })
    setBusy(false)
    if (!res.ok) return toast.error(res.error)
    toast.success(done)
    setRejecting(null)
    fill(res.json.data)
    onChanged()
  }

  const st = row?.status
  const leftToOrder = row ? row.items.some((x) => x.unordered_qty > 0) : false
  const footer = loading ? null : (
    <>
      {row && ['draft', 'submitted', 'approved', 'rejected'].includes(row.status) ? <button className="btn-ghost" style={{ color: 'var(--red)', marginRight: 'auto' }} disabled={busy} onClick={() => act('cancel', 'Đã hủy đề nghị')}>Hủy đề nghị</button> : null}
      {editable ? <button className="btn-ghost" disabled={busy} onClick={() => save(false)}>Lưu nháp</button> : null}
      {editable ? <button className="btn-primary" disabled={busy} onClick={() => save(true)}>Gửi duyệt</button> : null}
      {st === 'submitted' || st === 'rejected' ? <button className="btn-ghost" disabled={busy} onClick={() => act('reopen', 'Đã đưa về nháp để sửa')}>Đưa về nháp để sửa</button> : null}
      {st === 'submitted' ? <button className="btn-ghost" style={{ color: 'var(--red)' }} disabled={busy} onClick={() => setRejecting('')}>Từ chối</button> : null}
      {st === 'submitted' ? <button className="btn-primary" disabled={busy} onClick={() => act('approve', 'Đã duyệt đề nghị')}>Duyệt</button> : null}
      {row && (st === 'approved' || (st === 'ordered' && leftToOrder)) ? (
        <button className="btn-primary" disabled={busy} onClick={() => onCreateOrder(row.id)}>{st === 'ordered' ? 'Lên đơn phần còn lại' : 'Lên đơn mua'}</button>
      ) : null}
    </>
  )

  return (
    <Drawer
      title={row ? `Đề nghị mua · ${row.request_code}` : 'Đề nghị mua mới'}
      badge={row ? <StatusBadge meta={REQUEST_STATUS[row.status]} fallback={row.status} /> : null}
      sub={[
        source ? SOURCE_LABEL[source] : '', planName,
        row ? `lập ${fmtDate(row.request_date)}${row.created_by ? ` bởi ${row.created_by}` : ''}` : '',
        row?.approved_by && ['approved', 'ordered'].includes(row.status) ? `duyệt bởi ${row.approved_by}` : '',
      ].filter(Boolean).join(' · ') || 'Liệt kê vật tư cần mua, gửi duyệt rồi lên đơn cho nhà cung cấp.'}
      footer={footer}
      onClose={onClose}
    >
      {rejecting !== null ? (
        <div style={{ border: '1px solid var(--red)', borderRadius: 8, padding: 10, display: 'grid', gap: 8 }}>
          <Field label="Lý do từ chối *"><input className="input" autoFocus value={rejecting} onChange={(e) => setRejecting(e.target.value)} /></Field>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn-ghost" onClick={() => setRejecting(null)}>Thôi</button>
            <button className="btn-primary" disabled={busy || !rejecting.trim()} onClick={() => act('reject', 'Đã từ chối đề nghị', rejecting.trim())}>Xác nhận từ chối</button>
          </div>
        </div>
      ) : null}

      <div style={gridForm}>
        <Field label="Kho nhận hàng *">
          <select className="select" disabled={!editable} value={form.warehouse_id} onChange={(e) => setForm((p) => ({ ...p, warehouse_id: e.target.value }))}>
            <option value="">Chọn kho</option>
            {masters.warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
          </select>
        </Field>
        <Field label="Mua cho công trình (tuỳ chọn)">
          <SearchSelect options={masters.projects} allLabel="(Hàng dự trữ kho)" disabled={!editable || source === 'project_plan'} value={form.project_id} onChange={(v) => setForm((p) => ({ ...p, project_id: v }))} />
        </Field>
        <Field label="Nhà cung cấp dự kiến">
          <SearchSelect options={masters.suppliers.map((s) => ({ value: s.id, label: s.supplier_name, sub: s.supplier_code }))} allLabel="(Chưa chốt)" disabled={!editable} value={form.supplier_id} onChange={(v) => setForm((p) => ({ ...p, supplier_id: v }))} />
        </Field>
        <Field label="Cần hàng trước ngày">
          <input className="input" type="date" disabled={!editable} value={form.needed_date} onChange={(e) => setForm((p) => ({ ...p, needed_date: e.target.value }))} />
        </Field>
      </div>

      {loading ? <div style={{ color: 'var(--text3)' }}>Đang tải…</div> : editable ? (
        <>
          {emptyHint ? <div style={{ fontSize: 13, color: 'var(--text2)', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px' }}>{emptyHint}</div> : null}
          <LinesEditor lines={lines} setLines={setLines} catalog={masters.catalog} prices={prices} priceLabel="Giá dự kiến" />
        </>
      ) : row ? (
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead style={{ background: 'var(--surface2)' }}><tr>
              <th style={thStyle}>Vật tư</th><th style={{ ...thStyle, ...right }}>Cần mua</th><th style={{ ...thStyle, ...right }}>Đã lên đơn</th><th style={thStyle}>ĐVT</th>
              <th style={{ ...thStyle, ...right }}>Giá dự kiến</th><th style={{ ...thStyle, ...right }}>Thành tiền</th>
            </tr></thead>
            <tbody>
              {row.items.map((x) => (
                <tr key={x.id} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={tdStyle}>{x.material_name || x.material_key}</td>
                  <td style={{ ...tdStyle, ...right }}>{formatQty(x.quantity)}</td>
                  <td style={{ ...tdStyle, ...right, color: x.unordered_qty > 0 ? '#f59e0b' : 'var(--green)' }}>{formatQty(x.ordered_qty)}</td>
                  <td style={{ ...tdStyle, color: 'var(--text3)' }}>{x.item_unit || '—'}</td>
                  <td style={{ ...tdStyle, ...right }}>{x.suggested_unit_price ? formatVnd(x.suggested_unit_price) : '—'}</td>
                  <td style={{ ...tdStyle, ...right }}>{x.suggested_unit_price ? formatVnd(Math.round(x.quantity * x.suggested_unit_price)) : '—'}</td>
                </tr>
              ))}
              <tr style={{ borderTop: '1px solid var(--border)', background: 'var(--surface2)', fontWeight: 700 }}>
                <td style={{ ...tdStyle, ...right }} colSpan={5}>Tổng dự kiến</td><td style={{ ...tdStyle, ...right }}>{row.total_value ? formatVnd(row.total_value) : '—'}</td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}

      {row?.purchase_orders.length ? (
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', marginBottom: 6 }}>ĐƠN MUA ĐÃ LẬP</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {row.purchase_orders.map((o) => (
              <button key={o.id} className="btn-ghost" onClick={() => onOpenOrder(o.id)} style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                {o.order_code} <StatusBadge meta={ORDER_STATUS[o.status]} fallback={o.status} />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <Field label="Ghi chú">
        <textarea className="input" rows={2} disabled={!editable} value={form.note} onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))} style={{ resize: 'vertical' }} />
      </Field>
    </Drawer>
  )
}
