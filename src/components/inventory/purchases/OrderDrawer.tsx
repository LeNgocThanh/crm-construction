'use client'

// Đơn mua: lập (tay hoặc từ đề nghị đã duyệt) → xác nhận → nhận hàng từng đợt có ảnh phiếu giao → trả hàng NCC.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import FileUpload from '@/components/common/FileUpload'
import SearchSelect from '@/components/common/SearchSelect'
import { TXN_STATUS_LABEL, formatQty, formatVnd } from '@/lib/inventory/labels'
import {
  type Line, type Masters, type PurchaseOrder, type PurchaseRequest, Drawer, Field, LinesEditor, ORDER_STATUS, StatusBadge,
  api, collectLines, dateInput, dateToIso, emptyLine, fmtDate, gridForm, right, tdStyle, thStyle, useSupplierPrices,
} from './shared'

type Attachment = { url: string; name: string; mime_type?: string | null; file_record_id?: string | null }
export type OrderInit = { id?: string; requestId?: string }

const MOVE_LABEL: Record<string, { label: string; color: string }> = {
  purchase_order: { label: 'Nhận hàng', color: 'var(--green)' },
  purchase_return: { label: 'Trả hàng · trừ tiền', color: 'var(--red)' },
  purchase_exchange: { label: 'Trả hàng · giao bù', color: '#f59e0b' },
}

export default function OrderDrawer({ init, masters, onClose, onChanged, onOpenRequest }: {
  init: OrderInit
  masters: Masters
  onClose: () => void
  onChanged: () => void
  onOpenRequest: (requestId: string) => void
}) {
  const [row, setRow] = useState<PurchaseOrder | null>(null)
  const [request, setRequest] = useState<PurchaseRequest | null>(null)
  const [loading, setLoading] = useState(!!(init.id || init.requestId))
  const [busy, setBusy] = useState(false)
  const [panel, setPanel] = useState<'' | 'receive' | 'return'>('')
  const [form, setForm] = useState({ order_code: '', warehouse_id: masters.warehouses[0]?.id || '', supplier_id: '', order_date: dateInput(), expected_date: '', note: '' })
  const [lines, setLines] = useState<Line[]>([emptyLine()])
  const prices = useSupplierPrices(form.supplier_id)
  const editable = !row || row.status === 'draft'

  function fill(o: PurchaseOrder) {
    setRow(o)
    setForm({
      order_code: o.order_code, warehouse_id: o.warehouse_id, supplier_id: o.supplier_id, order_date: dateInput(o.order_date),
      expected_date: o.expected_date ? dateInput(o.expected_date) : '', note: o.note || '',
    })
    setLines(o.items.map((x) => ({
      catalog_item_id: x.catalog_item_id || '', material_key: x.material_key, material_name: x.material_name || x.material_key, item_unit: x.item_unit || '',
      quantity: String(x.ordered_qty), unit_price: x.unit_price ? String(x.unit_price) : '',
    })))
  }

  useEffect(() => {
    if (init.id) {
      api(`/api/inventory/purchase-orders/${init.id}`).then(({ ok, error, json }) => {
        if (!ok) { toast.error(error); onClose(); return }
        fill(json.data)
        setLoading(false)
      })
    } else if (init.requestId) {
      api(`/api/inventory/purchase-requests/${init.requestId}`).then(({ ok, error, json }) => {
        if (!ok) { toast.error(error); onClose(); return }
        const r: PurchaseRequest = json.data
        setRequest(r)
        setForm((p) => ({ ...p, warehouse_id: r.warehouse_id, supplier_id: r.supplier_id || '', expected_date: r.needed_date ? dateInput(r.needed_date) : '' }))
        setLines(r.items.filter((x) => x.unordered_qty > 0).map((x) => ({
          catalog_item_id: x.catalog_item_id || '', material_key: x.material_key, material_name: x.material_name || x.material_key, item_unit: x.item_unit || '',
          quantity: String(x.unordered_qty), unit_price: x.suggested_unit_price ? String(x.suggested_unit_price) : '',
          hint: x.ordered_qty > 0 ? `Đề nghị ${formatQty(x.quantity)} · đã lên đơn ${formatQty(x.ordered_qty)}` : undefined,
        })))
        setLoading(false)
      })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init.id, init.requestId])

  async function save(confirmNow: boolean) {
    if (!form.warehouse_id) return toast.error('Chưa chọn kho nhận hàng')
    if (!form.supplier_id) return toast.error('Chưa chọn nhà cung cấp')
    const r = collectLines(lines, confirmNow)
    if ('error' in r) return toast.error(r.error)
    setBusy(true)
    const res = await api(row ? `/api/inventory/purchase-orders/${row.id}` : '/api/inventory/purchase-orders', row ? 'PATCH' : 'POST', {
      ...(row ? {} : { order_code: form.order_code.trim() || null, request_id: init.requestId || null }),
      warehouse_id: form.warehouse_id,
      supplier_id: form.supplier_id,
      order_date: row && form.order_date === dateInput(row.order_date) ? undefined : dateToIso(form.order_date),
      expected_date: dateToIso(form.expected_date),
      note: form.note.trim() || null,
      items: r.items,
      confirm: confirmNow,
    })
    setBusy(false)
    if (!res.ok) return toast.error(res.error)
    toast.success(confirmNow ? `Đã xác nhận đơn ${res.json.data.order_code}, chờ nhận hàng` : `Đã lưu ${res.json.data.order_code}`)
    fill(res.json.data)
    onChanged()
  }

  async function act(body: Record<string, unknown>, done: string, ask?: string) {
    if (!row) return false
    if (ask && !confirm(ask)) return false
    setBusy(true)
    const res = await api(`/api/inventory/purchase-orders/${row.id}/actions`, 'POST', body)
    setBusy(false)
    if (!res.ok) { toast.error(res.error); return false }
    toast.success(res.json.txn ? `${done}: ${res.json.txn.txn_code}` : done)
    setPanel('')
    fill(res.json.data)
    onChanged()
    return true
  }

  const canReceive = !!row && ['confirmed', 'partial_received'].includes(row.status) && row.items.some((x) => x.remaining_qty > 0)
  const canReturn = !!row && row.items.some((x) => (x.returnable_qty || 0) > 0)
  const project = row?.request?.project || request?.project || null
  const sourceRequest = row?.request || request

  const footer = loading ? null : panel ? null : (
    <>
      {row && ['draft', 'confirmed'].includes(row.status) ? <button className="btn-ghost" style={{ color: 'var(--red)', marginRight: 'auto' }} disabled={busy} onClick={() => act({ action: 'cancel' }, 'Đã hủy đơn mua', `Hủy đơn mua ${row.order_code}?`)}>Hủy đơn</button> : null}
      {editable ? <button className="btn-ghost" disabled={busy} onClick={() => save(false)}>Lưu nháp</button> : null}
      {editable ? <button className="btn-primary" disabled={busy} onClick={() => save(true)}>Lưu và xác nhận đơn</button> : null}
      {row?.status === 'partial_received' ? <button className="btn-ghost" disabled={busy} onClick={() => act({ action: 'close' }, 'Đã đóng đơn', 'Đóng đơn này? Phần chưa giao sẽ không nhận nữa.')}>Đóng đơn (không nhận nốt)</button> : null}
      {row?.closed_at ? <button className="btn-ghost" disabled={busy} onClick={() => act({ action: 'reopen' }, 'Đã mở lại đơn')}>Mở lại đơn</button> : null}
      {canReturn ? <button className="btn-ghost" disabled={busy} onClick={() => setPanel('return')}>Trả hàng NCC</button> : null}
      {canReceive ? <button className="btn-primary" disabled={busy} onClick={() => setPanel('receive')}>Nhận hàng</button> : null}
    </>
  )

  return (
    <Drawer
      title={row ? `Đơn mua · ${row.order_code}` : 'Đơn mua mới'}
      badge={row ? <StatusBadge meta={row.closed_at ? { label: 'Đã đóng · nhận thiếu', color: 'var(--text2)' } : ORDER_STATUS[row.status]} fallback={row.status} /> : null}
      sub={sourceRequest ? (
        <>Từ đề nghị <button type="button" onClick={() => onOpenRequest(sourceRequest.id)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent)', cursor: 'pointer', fontSize: 12.5 }}>{sourceRequest.request_code}</button>{project ? ` · mua cho công trình ${project.project_name}` : ''}</>
      ) : 'Đặt hàng nhà cung cấp. Tồn kho chỉ tăng khi nhận hàng và ghi sổ.'}
      footer={footer}
      onClose={onClose}
    >
      <div style={gridForm}>
        <Field label="Nhà cung cấp *">
          <SearchSelect options={masters.suppliers.map((s) => ({ value: s.id, label: s.supplier_name, sub: s.supplier_code }))} placeholder={row?.supplier?.supplier_name || 'Chọn nhà cung cấp…'} disabled={!editable} value={form.supplier_id} onChange={(v) => setForm((p) => ({ ...p, supplier_id: v }))} />
        </Field>
        <Field label="Kho nhận hàng *">
          <select className="select" disabled={!editable} value={form.warehouse_id} onChange={(e) => setForm((p) => ({ ...p, warehouse_id: e.target.value }))}>
            <option value="">Chọn kho</option>
            {masters.warehouses.map((w) => <option key={w.id} value={w.id}>{w.warehouse_name}</option>)}
          </select>
        </Field>
        <Field label="Ngày đặt"><input className="input" type="date" disabled={!editable} value={form.order_date} onChange={(e) => setForm((p) => ({ ...p, order_date: e.target.value }))} /></Field>
        <Field label="Dự kiến nhận"><input className="input" type="date" disabled={!editable} value={form.expected_date} onChange={(e) => setForm((p) => ({ ...p, expected_date: e.target.value }))} /></Field>
        {!row ? <Field label="Mã đơn (để trống → tự sinh)"><input className="input" value={form.order_code} onChange={(e) => setForm((p) => ({ ...p, order_code: e.target.value }))} /></Field> : null}
      </div>

      {loading ? <div style={{ color: 'var(--text3)' }}>Đang tải…</div>
        : editable ? <LinesEditor lines={lines} setLines={setLines} catalog={masters.catalog} prices={prices} priceLabel="Đơn giá" />
          : row && panel ? (
            <MovePanel key={panel} mode={panel} order={row} busy={busy} onCancel={() => setPanel('')} onSubmit={(body, done) => act(body, done)} />
          ) : row ? <OrderItems order={row} /> : null}

      {row && !panel && project && row.items.some((x) => x.received_qty > 0) ? (
        <div style={{ fontSize: 13, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>Hàng đã về kho <b>{row.warehouse?.warehouse_name}</b>, mua cho công trình <b>{project.project_name}</b>.</span>
          <Link className="btn-ghost" href={`/inventory/transactions?new=out_project&project_id=${project.id}`}>Xuất cho công trình →</Link>
        </div>
      ) : null}

      {row?.movements?.length && !panel ? (
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', marginBottom: 6 }}>PHIẾU NHẬN / TRẢ HÀNG</div>
          <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
            {row.movements.map((m, i) => (
              <Link key={m.id} href={`/inventory/transactions?id=${m.id}`} style={{ display: 'flex', gap: 10, justifyContent: 'space-between', padding: '8px 10px', borderTop: i ? '1px solid var(--border)' : 'none', color: 'var(--text)', fontSize: 13, textDecoration: 'none', opacity: m.status === 'cancelled' ? 0.5 : 1 }}>
                <span style={{ minWidth: 0 }}>
                  <b style={{ color: MOVE_LABEL[m.kind]?.color }}>{MOVE_LABEL[m.kind]?.label || m.kind}</b> · {m.txn_code}{m.attachment_count ? ` · 📎${m.attachment_count}` : ''}
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--text3)' }}>{m.items.map((x) => `${x.material_name || x.material_key} ${formatQty(x.quantity)} ${x.item_unit || ''}`.trim()).join(', ')}</span>
                </span>
                <span style={{ textAlign: 'right', whiteSpace: 'nowrap', fontSize: 12, color: m.status === 'draft' ? '#f59e0b' : 'var(--text3)' }}>{fmtDate(m.txn_date)}<br />{TXN_STATUS_LABEL[m.status] || m.status}</span>
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      {!panel ? (
        <Field label="Ghi chú">
          <textarea className="input" rows={2} disabled={!editable} value={form.note} onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))} style={{ resize: 'vertical' }} />
        </Field>
      ) : null}
    </Drawer>
  )
}

function OrderItems({ order }: { order: PurchaseOrder }) {
  const returned = order.items.some((x) => (x.refunded_qty || 0) + (x.exchanged_qty || 0) > 0)
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead style={{ background: 'var(--surface2)' }}><tr>
          <th style={thStyle}>Vật tư</th><th style={{ ...thStyle, ...right }}>Đặt</th><th style={{ ...thStyle, ...right }}>Đã nhận</th><th style={{ ...thStyle, ...right }}>Còn lại</th>
          {returned ? <th style={{ ...thStyle, ...right }}>Đã trả</th> : null}
          <th style={thStyle}>ĐVT</th><th style={{ ...thStyle, ...right }}>Đơn giá</th><th style={{ ...thStyle, ...right }}>Thành tiền</th>
        </tr></thead>
        <tbody>
          {order.items.map((x) => (
            <tr key={x.id} style={{ borderTop: '1px solid var(--border)' }}>
              <td style={tdStyle}>{x.material_name || x.material_key}</td>
              <td style={{ ...tdStyle, ...right }}>{formatQty(x.ordered_qty)}</td>
              <td style={{ ...tdStyle, ...right, color: 'var(--green)' }}>
                {formatQty(x.received_qty)}
                {x.draft_receipt_qty > 0 ? <div style={{ fontSize: 11, color: '#f59e0b' }}>+{formatQty(x.draft_receipt_qty)} nháp</div> : null}
              </td>
              <td style={{ ...tdStyle, ...right, color: x.remaining_qty > 0 ? '#f59e0b' : 'var(--text3)' }}>{formatQty(x.remaining_qty)}</td>
              {returned ? <td style={{ ...tdStyle, ...right, color: 'var(--red)' }}>{formatQty((x.refunded_qty || 0) + (x.exchanged_qty || 0))}</td> : null}
              <td style={{ ...tdStyle, color: 'var(--text3)' }}>{x.item_unit || '—'}</td>
              <td style={{ ...tdStyle, ...right }}>{x.unit_price ? formatVnd(x.unit_price) : '—'}</td>
              <td style={{ ...tdStyle, ...right }}>{x.unit_price ? formatVnd(Math.round(x.ordered_qty * x.unit_price)) : '—'}</td>
            </tr>
          ))}
          <tr style={{ borderTop: '1px solid var(--border)', background: 'var(--surface2)', fontWeight: 700 }}>
            <td style={{ ...tdStyle, ...right }} colSpan={returned ? 7 : 6}>Tổng giá trị đơn</td><td style={{ ...tdStyle, ...right }}>{formatVnd(order.total_value)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

/** Khung nhận hàng / trả hàng: nhập số từng vật tư, chụp phiếu giao, ghi sổ. */
function MovePanel({ mode, order, busy, onCancel, onSubmit }: {
  mode: 'receive' | 'return'
  order: PurchaseOrder
  busy: boolean
  onCancel: () => void
  onSubmit: (body: Record<string, unknown>, done: string) => Promise<boolean>
}) {
  const isReceive = mode === 'receive'
  const items = order.items.filter((x) => (isReceive ? x.remaining_qty : x.returnable_qty || 0) > 0)
  const maxOf = (x: (typeof items)[number]) => (isReceive ? x.remaining_qty : x.returnable_qty || 0)
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(items.map((x) => [x.material_key, isReceive ? String(x.remaining_qty) : ''])))
  const [price, setPrice] = useState<Record<string, string>>(() => Object.fromEntries(items.map((x) => [x.material_key, x.unit_price ? String(x.unit_price) : ''])))
  const [date, setDate] = useState(dateInput())
  const [note, setNote] = useState('')
  const [returnMode, setReturnMode] = useState<'' | 'refund' | 'exchange'>('')
  const [files, setFiles] = useState<Attachment[]>([])
  const total = items.reduce((s, x) => s + Math.round(Number(qty[x.material_key] || 0) * Number(price[x.material_key] || 0)), 0)

  function submit(post: boolean) {
    const picked = items.filter((x) => Number(qty[x.material_key] || 0) > 0)
    if (!picked.length) return toast.error('Nhập số lượng ít nhất 1 vật tư')
    for (const x of picked) {
      const name = x.material_name || x.material_key
      if (Number(qty[x.material_key]) > maxOf(x) + 1e-6) return toast.error(`${name}: tối đa ${formatQty(maxOf(x))}`)
      if (isReceive && !(Number(price[x.material_key]) > 0)) return toast.error(`Chưa có đơn giá: ${name}`)
    }
    if (!isReceive && !returnMode) return toast.error('Chọn cách xử lý: trừ tiền hay giao bù')
    if (!isReceive && !note.trim()) return toast.error('Ghi rõ lý do trả hàng')
    onSubmit({
      action: isReceive ? 'receive' : 'return_goods',
      post,
      mode: returnMode || undefined,
      txn_date: dateToIso(date),
      note: note.trim() || null,
      attachments: files,
      items: picked.map((x) => ({ material_key: x.material_key, quantity: Number(qty[x.material_key]), unit_price: isReceive ? Number(price[x.material_key]) : undefined })),
    }, isReceive ? (post ? 'Đã nhận hàng và ghi sổ' : 'Đã lưu phiếu nhận nháp') : 'Đã trả hàng')
  }

  return (
    <div style={{ border: `1px solid ${isReceive ? 'var(--green)' : 'var(--red)'}`, borderRadius: 8, padding: 12, display: 'grid', gap: 12 }}>
      <div>
        <div style={{ fontSize: 15, fontWeight: 800, color: isReceive ? 'var(--green)' : 'var(--red)' }}>{isReceive ? 'Nhận hàng' : 'Trả hàng nhà cung cấp'}</div>
        <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 2 }}>
          {isReceive ? 'Sửa số lượng theo thực giao, sửa đơn giá nếu hoá đơn khác đơn đặt.' : 'Hàng xuất khỏi kho và ghi sổ ngay.'}
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr>
            <th style={thStyle}>Vật tư</th><th style={{ ...thStyle, ...right }}>{isReceive ? 'Còn phải nhận' : 'Trả được tối đa'}</th>
            <th style={{ ...thStyle, ...right, width: 120 }}>{isReceive ? 'Thực nhận' : 'Số trả'}</th>
            {isReceive ? <><th style={{ ...thStyle, ...right, width: 130 }}>Đơn giá</th><th style={{ ...thStyle, ...right }}>Thành tiền</th></> : null}
          </tr></thead>
          <tbody>
            {items.map((x) => {
              const k = x.material_key
              const over = Number(qty[k] || 0) > maxOf(x) + 1e-6
              const value = Math.round(Number(qty[k] || 0) * Number(price[k] || 0))
              return (
                <tr key={k} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={tdStyle}>{x.material_name || k}</td>
                  <td style={{ ...tdStyle, ...right, whiteSpace: 'nowrap' }}>{formatQty(maxOf(x))} {x.item_unit || ''}</td>
                  <td style={tdStyle}><input className="input" aria-label="Số lượng" type="number" min="0" step="any" value={qty[k] ?? ''} onChange={(e) => setQty((p) => ({ ...p, [k]: e.target.value }))} style={{ ...right, borderColor: over ? 'var(--red)' : undefined }} /></td>
                  {isReceive ? (
                    <>
                      <td style={tdStyle}><input className="input" aria-label="Đơn giá" inputMode="numeric" value={price[k] ?? ''} onChange={(e) => setPrice((p) => ({ ...p, [k]: e.target.value.replace(/[^\d]/g, '') }))} style={right} /></td>
                      <td style={{ ...tdStyle, ...right }}>{value ? formatVnd(value) : '—'}</td>
                    </>
                  ) : null}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {isReceive ? <div style={{ textAlign: 'right', fontSize: 13 }}>Tổng: <b style={{ color: '#f97316' }}>{total ? `${formatVnd(total)} đ` : '—'}</b></div> : (
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
          <label style={{ display: 'flex', gap: 6 }}><input type="radio" name="return-mode" checked={returnMode === 'refund'} onChange={() => setReturnMode('refund')} /> Trừ tiền, không giao lại</label>
          <label style={{ display: 'flex', gap: 6 }}><input type="radio" name="return-mode" checked={returnMode === 'exchange'} onChange={() => setReturnMode('exchange')} /> NCC giao bù (đơn mở lại để nhận tiếp)</label>
        </div>
      )}
      <div style={gridForm}>
        <Field label={isReceive ? 'Ngày nhận' : 'Ngày trả'}><input className="input" type="date" max={dateInput()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={isReceive ? 'Ghi chú (số phiếu giao, xe…)' : 'Lý do trả hàng *'}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <div>
        <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 6 }}>{isReceive ? 'Ảnh phiếu giao hàng, hoá đơn, vật tư' : 'Ảnh hàng lỗi, biên bản trả hàng'}</div>
        {files.map((a, i) => (
          <div key={a.url} style={{ display: 'flex', gap: 8, fontSize: 12.5, marginBottom: 4 }}>
            <a href={a.url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>📎 {a.name}</a>
            <button type="button" aria-label="Bỏ tệp" onClick={() => setFiles((p) => p.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', padding: 0 }}>✕</button>
          </div>
        ))}
        <FileUpload
          compact
          multiple
          accept="image/*,.pdf"
          label="📷 Chụp / chọn ảnh"
          fields={{ purpose: 'inventory_txn', owner_type: 'warehouse', owner_id: order.warehouse_id }}
          onUploaded={(up) => setFiles((p) => [...p, ...up.map((f) => ({ url: String(f.file_url), name: String(f.file_name || f.display_name || 'file'), mime_type: f.mime_type || null, file_record_id: f.id ? String(f.id) : null }))])}
        />
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button className="btn-ghost" disabled={busy} onClick={onCancel}>Thôi</button>
        {isReceive ? <button className="btn-ghost" disabled={busy} onClick={() => submit(false)}>Lưu phiếu nháp</button> : null}
        <button className="btn-primary" disabled={busy} onClick={() => submit(true)}>{busy ? 'Đang ghi…' : isReceive ? 'Nhận và ghi sổ' : 'Trả hàng và ghi sổ'}</button>
      </div>
    </div>
  )
}
