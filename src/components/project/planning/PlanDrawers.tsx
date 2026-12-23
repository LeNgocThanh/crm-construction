'use client'
// Ngăn kéo tạo/sửa kế hoạch nguồn lực và hạng mục (vật tư / nhân công) của kế hoạch.
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import SearchSelect from '@/components/common/SearchSelect'
import {
  Drawer, Field, LABOR_CATEGORY_OPTIONS, MATERIAL_CATEGORY_OPTIONS, PLAN_ROLE_OPTIONS, PLAN_STATUS_OPTIONS,
  api, fmtMoney, toDateInput,
} from './shared'

export type Lookups = {
  materials: Array<{ material_key: string; material_name: string; unit: string }>
  trades: Array<{ id: string; trade_key: string; trade_name: string; unit_text?: string | null }>
  suppliers: Array<{ id: string; supplier_name: string; supplier_code: string }>
  subcontractors: Array<{ id: string; supplier_name: string; supplier_code: string }>
  milestones: Array<{ id: string; milestone_name: string; status_key: string }>
}

// ───────────────────────── Kế hoạch ─────────────────────────

export type PlanFormInit = {
  id?: string
  plan_name?: string
  plan_role?: string
  plan_stage?: string
  status?: string
  milestone_id?: string
  subcontractor_id?: string
  planned_start_date?: string
  planned_end_date?: string
  note?: string
  /** Khi kế hoạch đã phát sinh thực tế: không cho đổi mốc */
  lockMilestone?: boolean
}

export function planToForm(p: any, extra?: Partial<PlanFormInit>): PlanFormInit {
  return {
    id: p?.id ? String(p.id) : undefined,
    plan_name: String(p?.plan_name || ''),
    plan_role: String(p?.plan_role || 'primary'),
    plan_stage: String(p?.plan_stage || ''),
    status: String(p?.status || 'draft'),
    milestone_id: String(p?.milestone_id || ''),
    subcontractor_id: String(p?.subcontractor_id || ''),
    planned_start_date: toDateInput(p?.planned_start_date),
    planned_end_date: toDateInput(p?.planned_end_date),
    note: String(p?.note || ''),
    ...extra,
  }
}

export function PlanDrawer({ projectId, init, lookups, onClose, onSaved }: {
  projectId: string
  init: PlanFormInit
  lookups: Lookups
  onClose: () => void
  onSaved: (planId: string) => void
}) {
  const [f, setF] = useState({
    plan_name: init.plan_name || '',
    plan_role: init.plan_role || 'primary',
    plan_stage: init.plan_stage || '',
    status: init.status || 'draft',
    milestone_id: init.milestone_id || '',
    subcontractor_id: init.subcontractor_id || '',
    planned_start_date: init.planned_start_date || '',
    planned_end_date: init.planned_end_date || '',
    note: init.note || '',
  })
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const needDates = ['approved', 'locked'].includes(f.status)
  const milestoneOptions = lookups.milestones.filter((m) => !['completed', 'cancelled', 'blocked'].includes(m.status_key) || m.id === f.milestone_id)

  async function save() {
    const name = f.plan_name.trim()
    if (!name) return toast.error('Nhập tên kế hoạch')
    if (!!f.planned_start_date !== !!f.planned_end_date) return toast.error('Nhập đủ cả ngày bắt đầu và ngày kết thúc')
    if (f.planned_start_date && f.planned_end_date && f.planned_start_date > f.planned_end_date) return toast.error('Ngày bắt đầu đang sau ngày kết thúc')
    if (needDates && !f.planned_start_date) return toast.error('Kế hoạch đã duyệt hoặc đã khóa phải có thời gian')
    setBusy(true)
    const body: any = {
      plan_name: name,
      plan_role: f.plan_role,
      plan_stage: f.plan_stage.trim() || null,
      status: f.status,
      subcontractor_id: f.subcontractor_id || null,
      planned_start_date: f.planned_start_date || null,
      planned_end_date: f.planned_end_date || null,
      note: f.note.trim() || null,
    }
    if (!init.lockMilestone) body.milestone_id = f.milestone_id || null
    const r = await api(init.id ? `/api/projects/${projectId}/resource-plans/${init.id}` : `/api/projects/${projectId}/resource-plans`, {
      method: init.id ? 'PATCH' : 'POST',
      body,
    })
    setBusy(false)
    if (!r.ok) return toast.error(r.error)
    toast.success(init.id ? 'Đã lưu kế hoạch' : 'Đã tạo kế hoạch')
    onSaved(String(r.json?.data?.id || init.id || ''))
  }

  return (
    <Drawer
      title={init.id ? 'Sửa kế hoạch' : 'Kế hoạch mới'}
      subtitle="Kế hoạch gom các hạng mục vật tư và nhân công cần cho một giai đoạn thi công. Sau khi tạo, thêm hạng mục vào kế hoạch."
      onClose={onClose}
      width={620}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Hủy</button>
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Đang lưu…' : init.id ? 'Lưu' : 'Tạo kế hoạch'}</button>
      </>}
    >
      <Field label="Tên kế hoạch *">
        <input className="input" value={f.plan_name} onChange={(e) => set('plan_name', e.target.value)} placeholder="Ví dụ: Vật tư phần móng" autoFocus />
      </Field>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        <Field label="Trạng thái" hint={needDates ? 'Đã duyệt / đã khóa: bắt buộc có thời gian và không trùng thời gian với kế hoạch đã duyệt khác.' : undefined}>
          <select className="select" value={f.status} onChange={(e) => set('status', e.target.value)}>
            {PLAN_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Vai trò" hint="Bổ sung: thêm vật tư cho kế hoạch chính. Dự phòng: phương án thay thế.">
          <select className="select" value={f.plan_role} onChange={(e) => set('plan_role', e.target.value)}>
            {PLAN_ROLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Giai đoạn">
          <input className="input" value={f.plan_stage} onChange={(e) => set('plan_stage', e.target.value)} placeholder="Ví dụ: đợt 1" />
        </Field>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        <Field label={needDates ? 'Bắt đầu *' : 'Bắt đầu'}>
          <input className="input" type="date" value={f.planned_start_date} onChange={(e) => set('planned_start_date', e.target.value)} />
        </Field>
        <Field label={needDates ? 'Kết thúc *' : 'Kết thúc'}>
          <input className="input" type="date" value={f.planned_end_date} onChange={(e) => set('planned_end_date', e.target.value)} />
        </Field>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
        <Field label="Mốc tiến độ" hint={init.lockMilestone ? 'Kế hoạch đã phát sinh thực tế nên không đổi được mốc.' : undefined}>
          <select className="select" value={f.milestone_id} disabled={init.lockMilestone} onChange={(e) => set('milestone_id', e.target.value)}>
            <option value="">Chưa gắn mốc</option>
            {milestoneOptions.map((m) => <option key={m.id} value={m.id}>{m.milestone_name}</option>)}
          </select>
        </Field>
        <Field label="Thầu phụ phụ trách">
          <SearchSelect
            options={lookups.subcontractors.map((s) => ({ value: s.id, label: s.supplier_name, sub: s.supplier_code }))}
            value={f.subcontractor_id}
            onChange={(v) => set('subcontractor_id', v)}
            placeholder="Không có thầu phụ"
            allLabel="Không có thầu phụ"
          />
        </Field>
      </div>
      <Field label="Ghi chú">
        <textarea className="input" rows={3} value={f.note} onChange={(e) => set('note', e.target.value)} />
      </Field>
    </Drawer>
  )
}

// ───────────────────────── Hạng mục ─────────────────────────

const OTHER = '__other__'

export function ItemDrawer({ projectId, planId, kind, item, lookups, onClose, onSaved }: {
  projectId: string
  planId: string
  kind: 'material' | 'labor'
  /** Có → sửa */
  item?: any
  lookups: Lookups
  onClose: () => void
  onSaved: () => void
}) {
  const isMat = kind === 'material'
  const startedQty = Number(item?.actual_issued_qty || 0) + Number(item?.actual_received_qty || 0) + Number(item?.actual_returned_qty || 0)
  const consumedQty = Math.max(0, Number(item?.actual_issued_qty || 0) - Number(item?.actual_returned_qty || 0))
  const [f, setF] = useState(() => ({
    category: String(item?.category || ''),
    pick: item ? (isMat ? String(item.item_key || OTHER) : String(item.labor_trade_id || OTHER)) : '',
    item_key: String(item?.item_key || ''),
    item_name: String(item?.item_name || ''),
    unit: String(item?.unit || (isMat ? '' : 'công')),
    quantity: item?.quantity != null ? String(item.quantity) : '',
    unit_cost: item?.unit_cost != null ? String(item.unit_cost) : '',
    estimated_cost: item?.estimated_cost != null ? String(item.estimated_cost) : '',
    labor_type: String(item?.labor_type || ''),
    labor_trade_id: String(item?.labor_trade_id || ''),
    supplier_id: '',
    supplier_name: String(item?.supplier_name || ''),
    note: String(item?.note || ''),
  }))
  // Thành tiền tự tính theo SL × đơn giá cho tới khi người dùng tự sửa
  const [costTouched, setCostTouched] = useState(() => {
    if (!item) return false
    const auto = Number(item.quantity || 0) * Number(item.unit_cost || 0)
    return item.estimated_cost != null && Math.round(auto) !== Number(item.estimated_cost)
  })
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }))

  const supplierId = f.supplier_id || lookups.suppliers.find((s) => s.supplier_name === f.supplier_name)?.id || ''
  useEffect(() => {
    if (!isMat || !supplierId) { setPrices({}); return }
    let alive = true
    api(`/api/settings/supplier-prices?active_only=true&supplier_id=${encodeURIComponent(supplierId)}`).then((r) => {
      if (!alive) return
      const map: Record<string, number> = {}
      for (const x of Array.isArray(r.json?.data) ? r.json.data : []) {
        const k = String(x?.material_key || '').trim()
        if (k && Number(x?.price_per_unit) > 0) map[k] = Number(x.price_per_unit)
      }
      setPrices(map)
    })
    return () => { alive = false }
  }, [isMat, supplierId])

  const supplierPrice = f.item_key ? prices[f.item_key] : undefined
  const autoCost = f.quantity !== '' && f.unit_cost !== '' ? Math.round(Number(f.quantity) * Number(f.unit_cost)) : null
  const shownCost = costTouched ? f.estimated_cost : (autoCost != null && Number.isFinite(autoCost) ? String(autoCost) : f.estimated_cost)

  const pickOptions = useMemo(() => (isMat
    ? [...lookups.materials.map((m) => ({ value: m.material_key, label: m.material_name, sub: `${m.material_key}${m.unit ? ` · ${m.unit}` : ''}` })), { value: OTHER, label: 'Khác (nhập tay)', sub: 'Vật tư chưa có trong danh mục' }]
    : [...lookups.trades.map((t) => ({ value: t.id, label: t.trade_name, sub: t.trade_key })), { value: OTHER, label: 'Khác (nhập tay)', sub: 'Loại thợ chưa có trong danh mục' }]
  ), [isMat, lookups.materials, lookups.trades])

  function onPick(v: string) {
    if (isMat) {
      if (!v || v === OTHER) return set({ pick: v, item_key: '', item_name: v === OTHER ? f.item_name : '', unit: v === OTHER ? f.unit : '' })
      const m = lookups.materials.find((x) => x.material_key === v)
      const price = prices[v]
      set({ pick: v, item_key: v, item_name: m?.material_name || v, unit: m?.unit || f.unit, ...(price && !f.unit_cost ? { unit_cost: String(price) } : {}) })
    } else {
      if (!v || v === OTHER) return set({ pick: v, labor_trade_id: '', item_key: '', item_name: v === OTHER ? f.item_name : '', unit: 'công', labor_type: '' })
      const t = lookups.trades.find((x) => x.id === v)
      set({ pick: v, labor_trade_id: v, item_key: t?.trade_key || '', item_name: t?.trade_name || '', unit: t?.unit_text || 'công', labor_type: t?.trade_name || '' })
    }
  }

  async function save() {
    if (!f.item_name.trim()) return toast.error(isMat ? 'Chọn vật tư hoặc nhập tên' : 'Chọn loại thợ hoặc nhập tên')
    if (f.quantity !== '' && !(Number(f.quantity) >= 0)) return toast.error('Số lượng không hợp lệ')
    if (item && startedQty > 0 && f.quantity !== '' && Number(f.quantity) < consumedQty) {
      return toast.error(`Không giảm số lượng xuống dưới số đã xuất (${consumedQty})`)
    }
    setBusy(true)
    const body: any = {
      resource_kind: kind,
      category: f.category || null,
      item_key: f.item_key || null,
      item_name: f.item_name.trim(),
      unit: f.unit.trim() || null,
      quantity: f.quantity,
      unit_cost: f.unit_cost,
      estimated_cost: shownCost,
      labor_type: isMat ? null : (f.labor_type.trim() || null),
      labor_trade_id: isMat ? null : (f.labor_trade_id || null),
      supplier_name: isMat ? (f.supplier_name || null) : null,
      note: f.note.trim() || null,
    }
    if (item) {
      // API chặn mọi lần gửi các trường này khi hạng mục đã phát sinh, kể cả không đổi
      delete body.resource_kind
      if (String(item.item_key || '') === String(body.item_key || '')) delete body.item_key
      if (String(item.labor_trade_id || '') === String(body.labor_trade_id || '')) delete body.labor_trade_id
    }
    const r = await api(item ? `/api/projects/${projectId}/resource-items/${item.id}` : `/api/projects/${projectId}/resource-plans/${planId}/items`, {
      method: item ? 'PATCH' : 'POST',
      body,
    })
    setBusy(false)
    if (!r.ok) return toast.error(r.error)
    toast.success(item ? 'Đã lưu hạng mục' : 'Đã thêm hạng mục')
    onSaved()
  }

  const categories = isMat ? MATERIAL_CATEGORY_OPTIONS : LABOR_CATEGORY_OPTIONS
  return (
    <Drawer
      title={`${item ? 'Sửa' : 'Thêm'} ${isMat ? 'vật tư' : 'nhân công'}`}
      subtitle={isMat ? 'Số lượng cần cho kế hoạch. Đơn giá lấy theo bảng giá của nhà cung cấp nếu có.' : 'Khối lượng công dự kiến và đơn giá công.'}
      onClose={onClose}
      width={600}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Hủy</button>
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Đang lưu…' : item ? 'Lưu' : 'Thêm'}</button>
      </>}
    >
      {item && startedQty > 0 ? (
        <div style={{ fontSize: 12.5, padding: '8px 10px', borderRadius: 8, background: 'var(--surface2)', color: 'var(--text2)' }}>
          Hạng mục đã phát sinh thực tế nên không đổi được {isMat ? 'vật tư' : 'loại thợ'}; số lượng không được thấp hơn số đã xuất.
        </div>
      ) : null}
      <Field label={isMat ? 'Vật tư *' : 'Loại thợ *'}>
        <SearchSelect options={pickOptions} value={f.pick} onChange={onPick} placeholder={isMat ? 'Gõ tên hoặc mã vật tư…' : 'Chọn loại thợ…'} disabled={!!item && startedQty > 0} />
      </Field>
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
        <Field label="Tên hạng mục *">
          <input className="input" value={f.item_name} onChange={(e) => set({ item_name: e.target.value })} placeholder={f.pick === OTHER ? 'Nhập tên' : ''} />
        </Field>
        <Field label={isMat ? 'Nhóm' : 'Nhóm thợ'}>
          <select className="select" value={f.category} onChange={(e) => set({ category: e.target.value })}>
            <option value="">Chưa chọn</option>
            {categories.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      </div>
      {isMat ? (
        <Field label="Nhà cung cấp dự kiến" hint={supplierPrice ? <>Giá NCC: <b>{fmtMoney(supplierPrice)}</b>{String(supplierPrice) !== f.unit_cost ? <> · <a style={{ color: 'var(--accent)', cursor: 'pointer' }} onClick={() => set({ unit_cost: String(supplierPrice) })}>dùng giá này</a></> : null}</> : undefined}>
          <SearchSelect
            options={lookups.suppliers.map((s) => ({ value: s.id, label: s.supplier_name, sub: s.supplier_code }))}
            value={supplierId}
            onChange={(v) => {
              const s = lookups.suppliers.find((x) => x.id === v)
              set({ supplier_id: v, supplier_name: s?.supplier_name || '' })
            }}
            placeholder="Chưa chọn"
            allLabel="Chưa chọn"
          />
        </Field>
      ) : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
        <Field label={isMat ? 'Số lượng' : 'Khối lượng công'}>
          <input className="input" type="number" min={0} value={f.quantity} onChange={(e) => set({ quantity: e.target.value })} />
        </Field>
        <Field label="Đơn vị">
          <input className="input" value={f.unit} onChange={(e) => set({ unit: e.target.value })} />
        </Field>
        <Field label={isMat ? 'Đơn giá' : 'Đơn giá công'}>
          <input className="input" type="number" min={0} value={f.unit_cost} onChange={(e) => set({ unit_cost: e.target.value })} />
        </Field>
        <Field label={isMat ? 'Thành tiền' : 'Tổng dự kiến'} hint={costTouched ? <a style={{ color: 'var(--accent)', cursor: 'pointer' }} onClick={() => { setCostTouched(false); set({ estimated_cost: '' }) }}>Tính lại theo SL × đơn giá</a> : 'Tự tính theo SL × đơn giá'}>
          <input className="input" type="number" min={0} value={shownCost} onChange={(e) => { setCostTouched(true); set({ estimated_cost: e.target.value }) }} />
        </Field>
      </div>
      {!isMat ? (
        <Field label="Ghi chú thợ">
          <input className="input" value={f.labor_type} onChange={(e) => set({ labor_type: e.target.value })} placeholder="Không bắt buộc" />
        </Field>
      ) : null}
      <Field label="Ghi chú">
        <input className="input" value={f.note} onChange={(e) => set({ note: e.target.value })} />
      </Field>
    </Drawer>
  )
}
