'use client'

/**
 * Man hinh ket qua du toan V2 dung chung cho:
 * - ban xem truoc tu form (chua luu)   -> /estimates/result-v2
 * - du toan da luu                    -> /estimates/result-v2/[id]
 * Hien thong tin dau vao, so lieu boc tach, canh bao, va cho phep thay template / doi NCC tinh lai tung nhom.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'

export type ResultQuoteItem = {
  id?: string
  material_key: string
  material_name: string | null
  unit: string | null
  quantity: number | null
  unit_price: number | null
  cost: number
  note?: string | null
}

export type ResultTemplateGroup = {
  template_key: string
  template_code: string
  version: number
  template_name: string
  template_type: string | null
  template_id: string | null
  subtotal_cost: number
  items: ResultQuoteItem[]
}

type TemplateOption = {
  id: string
  template_code: string
  template_name: string
  template_type: string
  version: number
}

type SupplierOption = { value: string; name: string }

export type RecomputeData = {
  template_key: string
  old_group_subtotal: number
  new_group_subtotal: number
  totals: { old_subtotal: number; new_subtotal: number; old_total: number; new_total: number }
  old_group_items: ResultQuoteItem[]
  new_group_items: ResultQuoteItem[]
  warnings: string[]
}

export type RecomputeRequest = {
  group: ResultTemplateGroup
  replacement_template_id: string | null
  supplier_overrides: Record<string, string>
}

export type EstimateResultViewProps = {
  mode: 'preview' | 'saved'
  quoteId?: string | null
  status?: string | null
  totalCost: number
  subtotalCost: number
  floorAreaTotal?: number | null
  regionCode?: string | null
  createdAt?: string | null
  input: Record<string, any>
  /** meta (preview) hoac result_snapshot (da luu): basic_metrics, warnings, assumptions, missing_fields, details */
  meta?: Record<string, any> | null
  /** Neu khong truyen, tu nhom theo ghi chu "template:code@vN|ten" cua tung dong */
  groups?: ResultTemplateGroup[] | null
  items?: ResultQuoteItem[]
  headerActions?: ReactNode
  onRecompute: (req: RecomputeRequest) => Promise<{ data?: RecomputeData; error?: string }>
}

function normalizeKey(v: unknown) {
  return String(v || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, '_')
}

function money(v: unknown) {
  return `${Math.round(Number(v || 0)).toLocaleString('vi-VN')}đ`
}

function num(v: unknown, digits = 2) {
  const n = Number(v)
  return Number.isFinite(n) ? Number(n.toFixed(digits)).toLocaleString('vi-VN') : '-'
}

function mergeSupplierOptions(taxonomyRows: any[], supplierRows: any[]) {
  const map = new Map<string, SupplierOption>()
  for (const x of taxonomyRows || []) {
    const value = String(x?.value || '').trim()
    if (value) map.set(normalizeKey(value), { value, name: String(x?.name || value) })
  }
  for (const x of supplierRows || []) {
    const code = String(x?.supplier_code || '').trim()
    if (code) map.set(normalizeKey(code), { value: code, name: String(x?.supplier_name || '').trim() || code })
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
}

function parseTemplateNote(note: unknown) {
  const raw = String(note || '').trim()
  if (!raw.startsWith('template:')) return null
  const [codeVerRaw, nameRaw] = raw.slice('template:'.length).trim().split('|')
  const codeVer = String(codeVerRaw || '').trim()
  const at = codeVer.indexOf('@v')
  if (at < 0) return null
  const templateCode = codeVer.slice(0, at).trim()
  const version = Number(codeVer.slice(at + 2).trim())
  if (!templateCode || !Number.isFinite(version)) return null
  return { template_key: `${templateCode}@v${version}`, template_code: templateCode, version, template_name: String(nameRaw || '').trim() || templateCode }
}

export function groupItemsByTemplate(items: ResultQuoteItem[], templates: TemplateOption[]) {
  const map = new Map<string, ResultTemplateGroup>()
  const tmplMap = new Map(templates.map((t) => [`${t.template_code}@v${t.version}`, t]))
  for (const it of items || []) {
    const parsed = parseTemplateNote(it.note)
    if (!parsed) continue
    if (!map.has(parsed.template_key)) {
      const matched = tmplMap.get(parsed.template_key)
      map.set(parsed.template_key, {
        ...parsed,
        template_name: matched?.template_name || parsed.template_name,
        template_type: matched?.template_type || null,
        template_id: matched?.id || null,
        subtotal_cost: 0,
        items: [],
      })
    }
    const g = map.get(parsed.template_key)!
    g.items.push(it)
    g.subtotal_cost += Number(it.cost || 0)
  }
  return Array.from(map.values()).sort((a, b) => b.subtotal_cost - a.subtotal_cost)
}

const INPUT_ROWS: Array<{ label: string; key: string; fallback?: string }> = [
  { label: 'Loại nhà', key: 'house_type' },
  { label: 'Phong cách', key: 'style', fallback: 'mac_dinh' },
  { label: 'Mức hoàn thiện', key: 'finish_level', fallback: 'tieu_chuan' },
  { label: 'Mã vùng', key: 'region_code', fallback: 'ALL' },
  { label: 'Chiều ngang xây dựng (m)', key: 'build_length_m' },
  { label: 'Chiều sâu xây dựng (m)', key: 'build_width_m' },
  { label: 'Số tầng (không tính tum)', key: 'floors' },
  { label: 'Số tum', key: 'tum_count', fallback: '0' },
  { label: 'Diện tích tum (m²)', key: 'tum_area_m2' },
  { label: 'Số tầng hầm', key: 'basement_count', fallback: '0' },
  { label: 'Chiều cao tầng (m)', key: 'floor_height_m', fallback: 'Mặc định' },
  { label: 'Ô thang (m²)', key: 'stair_void_area', fallback: '0' },
  { label: 'Loại móng', key: 'foundation_type', fallback: 'mong_bang' },
  { label: 'Phòng ngủ', key: 'bedroom_count', fallback: '0' },
  { label: 'WC', key: 'wc_count', fallback: '0' },
  { label: 'Bếp', key: 'kitchen_count', fallback: '0' },
  { label: 'Phòng khách', key: 'living_room_count', fallback: '0' },
  { label: 'Đơn giá cơ sở/m²', key: 'base_cost_per_m2' },
  { label: 'Chính sách giá', key: 'pricing_policy', fallback: 'standard' },
  { label: 'NCC ưu tiên', key: 'preferred_supplier_key', fallback: 'ALL' },
  { label: 'Chế độ áp case/template', key: 'template_apply_mode', fallback: 'auto' },
]

const METRIC_ROWS: Array<{ label: string; key: string; unit: string }> = [
  { label: 'Diện tích xây dựng', key: 'footprint_area_m2', unit: 'm²' },
  { label: 'Sàn các tầng', key: 'main_floor_area_total_m2', unit: 'm²' },
  { label: 'Tum', key: 'tum_area_total_m2', unit: 'm²' },
  { label: 'Sàn BTCT', key: 'slab_area_total_m2', unit: 'm²' },
  { label: 'Trần', key: 'ceiling_area_total_m2', unit: 'm²' },
  { label: 'Tường xây (trừ cửa)', key: 'wall_surface_area_total_m2', unit: 'm²' },
  { label: 'Chiều dài tường', key: 'wall_length_total_m', unit: 'm' },
  { label: 'Ô thang', key: 'stair_void_area_m2', unit: 'm²' },
  { label: 'Chiều cao tầng', key: 'floor_height_m', unit: 'm' },
  { label: 'Cột (tổng chiều dài)', key: 'column_linear_total_m', unit: 'm' },
]

export function EstimateResultView(props: EstimateResultViewProps) {
  const [templates, setTemplates] = useState<TemplateOption[]>([])
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([])
  const [replacementByGroup, setReplacementByGroup] = useState<Record<string, string>>({})
  const [supplierOverridesByGroup, setSupplierOverridesByGroup] = useState<Record<string, Record<string, string>>>({})
  const [recomputeByGroup, setRecomputeByGroup] = useState<Record<string, RecomputeData>>({})
  const [busyKey, setBusyKey] = useState('')
  const [toast, setToast] = useState('')
  const [showInput, setShowInput] = useState(false)

  useEffect(() => {
    let alive = true
    Promise.all([
      fetch('/api/settings/estimate/templates?active_only=true').then((r) => r.json()).catch(() => ({})),
      fetch('/api/settings/estimate/taxonomies?active_only=true&kind=supplier').then((r) => r.json()).catch(() => ({})),
      fetch('/api/settings/suppliers?active_only=true').then((r) => r.json()).catch(() => ({})),
    ]).then(([t, tx, sup]) => {
      if (!alive) return
      setTemplates(Array.isArray(t?.data) ? t.data : [])
      setSuppliers(mergeSupplierOptions(Array.isArray(tx?.data) ? tx.data : [], Array.isArray(sup?.data) ? sup.data : []))
    })
    return () => { alive = false }
  }, [])

  const groups = useMemo(
    () => props.groups && props.groups.length ? props.groups : groupItemsByTemplate(props.items || [], templates),
    [props.groups, props.items, templates]
  )

  useEffect(() => {
    setReplacementByGroup((prev) => {
      const next = { ...prev }
      for (const g of groups) if (!(g.template_key in next)) next[g.template_key] = g.template_id || ''
      return next
    })
  }, [groups])

  const ungroupedItems = useMemo(
    () => (props.items || []).filter((it) => !parseTemplateNote(it.note)),
    [props.items]
  )

  const recomputeSummary = useMemo(() => {
    const rows = Object.values(recomputeByGroup)
    return rows.length ? rows[rows.length - 1].totals : null
  }, [recomputeByGroup])

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(''), 2400)
  }

  function candidatesFor(group: ResultTemplateGroup) {
    const typeKey = normalizeKey(group.template_type)
    if (!typeKey) return templates.filter((x) => x.id === group.template_id)
    return templates.filter((x) => normalizeKey(x.template_type) === typeKey)
  }

  async function recompute(group: ResultTemplateGroup) {
    setBusyKey(group.template_key)
    try {
      const res = await props.onRecompute({
        group,
        replacement_template_id: replacementByGroup[group.template_key] || null,
        supplier_overrides: supplierOverridesByGroup[group.template_key] || {},
      })
      if (!res.data) {
        showToast(res.error || 'Không tính lại được nhóm này')
        return
      }
      setRecomputeByGroup((prev) => ({ ...prev, [group.template_key]: res.data! }))
      showToast(`Đã tính lại: ${group.template_name}`)
    } finally {
      setBusyKey('')
    }
  }

  const meta = props.meta || {}
  const metrics = (meta.basic_metrics || {}) as Record<string, any>
  const warnings: string[] = Array.isArray(meta.warnings) ? meta.warnings : []
  const assumptions: string[] = Array.isArray(meta.assumptions) ? meta.assumptions : []
  const missing: string[] = Array.isArray(meta.missing_fields) ? meta.missing_fields : []
  const area = Number(props.floorAreaTotal || props.input?.floor_area_total || 0)
  const perM2 = area > 0 ? props.totalCost / area : 0
  const isSaved = props.mode === 'saved'
  const statusLabel = !isSaved ? 'Bản xem trước (chưa lưu)' : props.status === 'approved_as_correct' ? 'Đã thẩm định' : 'Nháp'
  const statusColor = !isSaved ? 'var(--orange)' : props.status === 'approved_as_correct' ? 'var(--green)' : 'var(--text3)'

  return (
    <div className="fade-up">
      <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 10, letterSpacing: 2, color: 'var(--text4)', fontFamily: "'JetBrains Mono', monospace", marginBottom: 4 }}>
            KẾT QUẢ DỰ TOÁN SƠ BỘ
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text)', marginBottom: 6 }}>
            {isSaved ? 'Dự toán đã lưu' : 'Kết quả dự toán (xem trước)'}
          </h1>
          <div style={{ fontSize: 13, color: 'var(--text3)' }}>
            Thay template cùng loại hoặc đổi nhà cung cấp theo từng vật tư để tính lại riêng từng hạng mục.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{props.headerActions}</div>
      </div>

      <div className="card" style={{ padding: 12, marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          <Stat label="Tổng dự toán" value={money(props.totalCost)} color="var(--green)" />
          <Stat label="Tạm tính hạng mục" value={money(props.subtotalCost)} color="var(--blue)" />
          <Stat label="Tổng diện tích sàn" value={area > 0 ? `${num(area)} m²` : '-'} />
          <Stat label="Đơn giá / m² sàn" value={perM2 > 0 ? money(perM2) : '-'} />
          <Stat label="Trạng thái" value={statusLabel} color={statusColor} />
        </div>
        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text4)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {props.quoteId ? <span>Mã: {props.quoteId}</span> : null}
          <span>Vùng: {props.regionCode || props.input?.region_code || 'ALL'}</span>
          {props.createdAt ? <span>Lưu lúc: {new Date(props.createdAt).toLocaleString('vi-VN')}</span> : null}
        </div>
        {recomputeSummary && (
          <div style={{ marginTop: 10, borderTop: '1px dashed var(--border)', paddingTop: 10, fontSize: 12, color: 'var(--text2)' }}>
            Sau khi tính lại (chưa lưu): tạm tính {money(recomputeSummary.new_subtotal)} · tổng {money(recomputeSummary.new_total)}
          </div>
        )}
      </div>

      {(warnings.length > 0 || missing.length > 0) && (
        <div className="card" style={{ padding: 12, marginBottom: 14, borderColor: 'rgba(245,158,11,.4)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--orange)', marginBottom: 6 }}>Cảnh báo</div>
          {warnings.map((w, i) => <div key={`w${i}`} style={{ fontSize: 12, color: 'var(--text2)' }}>• {w}</div>)}
          {missing.length > 0 && <div style={{ fontSize: 12, color: 'var(--text2)' }}>• Thiếu dữ liệu: {Array.from(new Set(missing)).join(', ')}</div>}
        </div>
      )}

      {Object.keys(metrics).length > 0 && (
        <div className="card" style={{ padding: 12, marginBottom: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text)', fontWeight: 700, marginBottom: 8 }}>Số liệu bóc tách</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            {METRIC_ROWS.filter((m) => metrics[m.key] != null).map((m) => (
              <div key={m.key} style={{ fontSize: 12, color: 'var(--text2)' }}>
                {m.label}: <span style={{ color: 'var(--blue)', fontWeight: 600 }}>{num(metrics[m.key])} {m.unit}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card" style={{ padding: 12, marginBottom: 14 }}>
        <button type="button" onClick={() => setShowInput((v) => !v)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 12, color: 'var(--text)', fontWeight: 700 }}>
          {showInput ? '▾' : '▸'} Thông tin đầu vào {assumptions.length ? `và giả định (${assumptions.length})` : ''}
        </button>
        {showInput && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8, marginTop: 8 }}>
              {INPUT_ROWS.map((row) => {
                const v = props.input?.[row.key]
                const shown = v != null && v !== '' ? String(v) : row.fallback || '-'
                return (
                  <div key={row.key} style={{ fontSize: 12, color: 'var(--text2)' }}>
                    {row.label}: <span style={{ color: 'var(--blue)' }}>{shown}</span>
                  </div>
                )
              })}
            </div>
            {assumptions.length > 0 && (
              <div style={{ marginTop: 10, borderTop: '1px dashed var(--border)', paddingTop: 8 }}>
                {assumptions.map((a, i) => <div key={`a${i}`} style={{ fontSize: 12, color: 'var(--text3)' }}>• {a}</div>)}
              </div>
            )}
          </>
        )}
      </div>

      {groups.map((group) => {
        const candidates = candidatesFor(group)
        const recomputed = recomputeByGroup[group.template_key] || null
        const overrides = supplierOverridesByGroup[group.template_key] || {}
        const rows = recomputed ? recomputed.new_group_items : group.items
        const subtotal = recomputed ? recomputed.new_group_subtotal : group.subtotal_cost
        return (
          <div key={group.template_key} className="card" style={{ padding: 12, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
              <div>
                <div style={{ fontSize: 14, color: 'var(--text)', fontWeight: 700 }}>
                  {group.template_name} <span style={{ color: 'var(--text4)', fontSize: 11 }}>({group.template_key})</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                  Loại: <span style={{ color: 'var(--blue)' }}>{group.template_type || '-'}</span>
                </div>
              </div>
              <div style={{ fontSize: 13, color: 'var(--green)', fontWeight: 700 }}>{money(subtotal)}</div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr auto', gap: 8, marginBottom: 10, alignItems: 'end' }}>
              <div>
                <label style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 600, display: 'block', marginBottom: 6 }}>Thay template cùng loại</label>
                <select
                  className="select"
                  value={replacementByGroup[group.template_key] || ''}
                  onChange={(e) => setReplacementByGroup((prev) => ({ ...prev, [group.template_key]: e.target.value }))}
                >
                  {candidates.length === 0 && <option value="">(không có template cùng loại)</option>}
                  {candidates.map((x) => (
                    <option key={x.id} value={x.id}>{x.template_name} ({x.template_code}@v{x.version})</option>
                  ))}
                </select>
              </div>
              <button className="btn-primary" disabled={busyKey === group.template_key} onClick={() => recompute(group)}>
                {busyKey === group.template_key ? 'Đang tính...' : 'Tính lại nhóm này'}
              </button>
            </div>

            <ItemTable
              rows={rows}
              rowKey={group.template_key}
              suppliers={suppliers}
              overrides={overrides}
              onOverride={(materialKey, supplierKey) => setSupplierOverridesByGroup((prev) => ({
                ...prev,
                [group.template_key]: { ...(prev[group.template_key] || {}), [materialKey]: supplierKey },
              }))}
            />

            {recomputed?.warnings?.length ? (
              <div style={{ marginTop: 10, fontSize: 12, color: 'var(--orange)' }}>
                {recomputed.warnings.map((w, i) => <div key={`${w}-${i}`}>- {w}</div>)}
              </div>
            ) : null}
          </div>
        )
      })}

      {ungroupedItems.length > 0 && (
        <div className="card" style={{ padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 14, color: 'var(--text)', fontWeight: 700, marginBottom: 10 }}>Hạng mục khác (rule / case)</div>
          <ItemTable rows={ungroupedItems} rowKey="other" />
        </div>
      )}

      {groups.length === 0 && ungroupedItems.length === 0 && (
        <div className="card" style={{ padding: 16, fontSize: 13, color: 'var(--text3)' }}>Chưa có hạng mục nào được tính.</div>
      )}

      {toast && (
        <div style={{ position: 'fixed', right: 20, bottom: 20, border: '1px solid var(--border2)', background: 'var(--surface)', color: 'var(--text)', borderRadius: 8, padding: '8px 12px', fontSize: 13, zIndex: 50 }}>
          {toast}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: 'var(--text4)' }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 700, color: color || 'var(--text)' }}>{value}</div>
    </div>
  )
}

function ItemTable({ rows, rowKey, suppliers, overrides, onOverride }: {
  rows: ResultQuoteItem[]
  rowKey: string
  suppliers?: SupplierOption[]
  overrides?: Record<string, string>
  onOverride?: (materialKey: string, supplierKey: string) => void
}) {
  const withSupplier = Boolean(suppliers && onOverride)
  const cols = withSupplier ? '1.6fr .7fr .5fr .9fr .9fr 1fr' : '1.6fr .7fr .5fr .9fr .9fr'
  const head = ['Vật tư / hạng mục', 'Khối lượng', 'ĐVT', 'Đơn giá', 'Thành tiền', ...(withSupplier ? ['Đổi NCC'] : [])]
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
      <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '7px 10px', borderBottom: '1px solid var(--border)', background: 'rgba(148,163,184,.08)' }}>
        {head.map((h) => <div key={h} style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 700 }}>{h}</div>)}
      </div>
      {rows.map((it, idx) => (
        <div key={`${rowKey}-${it.id || idx}`} style={{ display: 'grid', gridTemplateColumns: cols, gap: 8, padding: '8px 10px', borderBottom: '1px solid var(--border)', alignItems: 'center' }}>
          <div style={{ fontSize: 12, color: 'var(--text)' }}>
            {it.material_name || it.material_key} <span style={{ color: 'var(--text4)', fontSize: 11 }}>{it.material_name ? `(${it.material_key})` : ''}</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text2)' }}>{it.quantity != null ? num(it.quantity) : '-'}</div>
          <div style={{ fontSize: 12, color: 'var(--text3)' }}>{it.unit || '-'}</div>
          <div style={{ fontSize: 12, color: it.unit_price == null ? 'var(--red)' : 'var(--text2)' }}>
            {it.unit_price != null ? Number(it.unit_price).toLocaleString('vi-VN') : 'THIẾU GIÁ'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text2)' }}>{money(it.cost)}</div>
          {withSupplier && (
            <div>
              <select className="select" value={overrides?.[it.material_key] || ''} onChange={(e) => onOverride!(it.material_key, e.target.value)}>
                <option value="">(Giữ theo chính sách giá)</option>
                {suppliers!.map((s) => <option key={s.value} value={s.value}>{s.name}</option>)}
              </select>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
