'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'

type Material = {
  id: string
  material_key: string
  material_name: string
  unit: string
  price_per_unit: number
  region_code?: string | null
  source_note?: string | null
  is_active: boolean
}

type Taxonomy = {
  id: string
  kind: 'house_type' | 'style' | 'level' | 'supplier' | 'foundation_type' | 'item_unit'
  value: string
  name: string
  sort_order: number
  is_active: boolean
}

type MissingPricePrefill = {
  material_key: string
  material_name?: string
  unit?: string
}

type RegionOption = {
  code: string
  name: string
}

export default function EstimateKnowledgePage() {
  const searchParams = useSearchParams()
  const [materials, setMaterials] = useState<Material[]>([])
  const [taxonomies, setTaxonomies] = useState<Taxonomy[]>([])
  const [regionOptions, setRegionOptions] = useState<RegionOption[]>([{ code: 'ALL', name: 'ALL - Toan quoc' }])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState('')

  const [newMaterial, setNewMaterial] = useState({
    material_key: '',
    material_name: '',
    unit: 'kg',
    price_per_unit: '',
    region_code: 'ALL',
    supplier_key: '',
    source_note: '',
  })

  const prefillRegion = useMemo(() => String(searchParams.get('region') || 'ALL'), [searchParams])
  const prefillMissingItems = useMemo(() => {
    const raw = searchParams.get('missing_items')
    if (!raw) return [] as MissingPricePrefill[]
    try {
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return [] as MissingPricePrefill[]
      return parsed
        .map((x) => ({
          material_key: String(x?.material_key || '').trim(),
          material_name: String(x?.material_name || '').trim(),
          unit: String(x?.unit || '').trim(),
        }))
        .filter((x) => x.material_key)
    } catch {
      return [] as MissingPricePrefill[]
    }
  }, [searchParams])

  const unitOptions = useMemo(() => {
    return taxonomies
      .filter((x) => x.kind === 'item_unit')
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'vi'))
  }, [taxonomies])
  const supplierOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const x of taxonomies) {
      if (x.kind !== 'supplier' || !x.is_active) continue
      map.set(x.value, x.name || x.value)
    }
    for (const m of materials) {
      const key = extractSupplierFromNote(m.source_note)
      if (key && !map.has(key)) map.set(key, key)
    }
    return Array.from(map.entries()).map(([value, name]) => ({ value, name }))
  }, [taxonomies, materials])
  const regionOptionsFor = (current: string) => {
    const code = String(current || '').trim()
    if (!code) return regionOptions
    if (regionOptions.some((x) => x.code === code)) return regionOptions
    return [{ code, name: 'Custom' }, ...regionOptions]
  }
  async function loadAll() {
    setLoading(true)
    const [mRes, tRes, gRes] = await Promise.all([
      fetch('/api/settings/estimate/materials'),
      fetch('/api/settings/estimate/taxonomies?active_only=false'),
      fetch('/api/settings/regions?active_only=true&level=province&limit=500'),
    ])
    const mJson = await mRes.json()
    const tJson = await tRes.json()
    const gJson = await gRes.json().catch(() => ({}))
    const mats = mJson.data || []
    const txs = tJson.data || []
    const regions = Array.isArray(gJson.data) ? gJson.data : []
    setMaterials(mats)
    setTaxonomies(txs)
    setRegionOptions([
      { code: 'ALL', name: 'ALL - Toan quoc' },
      ...regions.map((x: any) => ({ code: String(x.code || ''), name: String(x.name || x.code || '') })).filter((x: RegionOption) => x.code),
    ])
    setLoading(false)
  }

  useEffect(() => { loadAll() }, [])
  useEffect(() => {
    if (!prefillMissingItems.length) return
    setNewMaterial((prev) => {
      if (prev.material_key) return prev
      const first = prefillMissingItems[0]
      return {
        material_key: first.material_key || '',
        material_name: first.material_name || '',
        unit: first.unit || 'kg',
        price_per_unit: '',
        region_code: prefillRegion || 'ALL',
        supplier_key: '',
        source_note: prev.source_note || 'Prefill tu /estimates/generate-v2 (thieu gia)',
      }
    })
  }, [prefillMissingItems, prefillRegion])

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(''), 2300)
  }

  function applyPrefillMaterial(item: MissingPricePrefill) {
    setNewMaterial((prev) => ({
      ...prev,
      material_key: item.material_key || '',
      material_name: item.material_name || '',
      unit: item.unit || prev.unit || 'kg',
      region_code: prefillRegion || prev.region_code || 'ALL',
      price_per_unit: '',
      supplier_key: '',
      source_note: 'Prefill tu /estimates/generate-v2 (thieu gia)',
    }))
  }

  async function createMaterial() {
    if (!newMaterial.material_key || !newMaterial.material_name || !newMaterial.unit || !newMaterial.price_per_unit) {
      showToast('Thiếu dữ liệu vật tư')
      return
    }
    setSaving(true)
    const res = await fetch('/api/settings/estimate/materials', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...newMaterial,
        source_note: composeSourceNote(newMaterial.source_note, newMaterial.supplier_key),
        price_per_unit: Number(newMaterial.price_per_unit),
      }),
    })
    setSaving(false)
    if (!res.ok) {
      const j = await res.json()
      showToast(`Lỗi: ${j.error || 'Không thể tạo vật tư'}`)
      return
    }
    setNewMaterial({ material_key: '', material_name: '', unit: 'kg', price_per_unit: '', region_code: 'ALL', supplier_key: '', source_note: '' })
    await loadAll()
    showToast('Đã thêm giá vật tư')
  }

  async function patchMaterial(id: string, patch: any) {
    const res = await fetch(`/api/settings/estimate/materials/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (!res.ok) {
      const j = await res.json()
      showToast(`Lỗi: ${j.error || 'Không thể cập nhật vật tư'}`)
      return
    }
    await loadAll()
    showToast('Đã cập nhật vật tư')
  }

  async function removeMaterial(id: string) {
    if (!confirm('Xóa vật tư này?')) return
    await fetch(`/api/settings/estimate/materials/${id}`, { method: 'DELETE' })
    await loadAll()
    showToast('Đã xóa vật tư')
  }

  return (
    <div className="fade-up">
      <div style={{ marginBottom: 18 }}>
        <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, letterSpacing: 2, color: 'var(--text4)', marginBottom: 4 }}>
          ESTIMATION PRICES
        </div>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text)', marginBottom: 6 }}>Bảng giá vật tư dự toán</h1>
        <div style={{ fontSize: 13, color: 'var(--text3)' }}>
          Đơn giá vật tư theo vùng và nhà cung cấp, dùng cho engine dự toán (mã vật tư = item_code trong thư viện định mức).
        </div>
      </div>

      {prefillMissingItems.length > 0 && (
        <div style={{ marginBottom: 12, border: '1px solid rgba(239,68,68,.35)', background: 'rgba(239,68,68,.08)', borderRadius: 8, padding: 10 }}>
          <div style={{ fontSize: 12, color: 'var(--red)', fontWeight: 700, marginBottom: 6 }}>
            Vật tư thiếu giá từ generate-v2 ({prefillMissingItems.length}): chọn để đổ sẵn form nhập giá.
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {prefillMissingItems.map((x) => (
              <button
                key={x.material_key}
                onClick={() => applyPrefillMaterial(x)}
                style={{
                  background: 'rgba(59,130,246,.12)',
                  border: '1px solid rgba(59,130,246,.35)',
                  color: 'var(--blue)',
                  borderRadius: 6,
                  padding: '4px 8px',
                  fontSize: 11,
                  cursor: 'pointer',
                }}
              >
                {x.material_name || x.material_key} ({x.material_key})
              </button>
            ))}
          </div>
        </div>
      )}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 70 }}>
          <span className="spinner" style={{ width: 28, height: 28 }} />
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 14 }}>
          <div className="card" style={{ padding: 14 }}>
            <div style={{ fontSize: 11, letterSpacing: 1.4, color: 'var(--text4)', fontWeight: 700, marginBottom: 10 }}>GIÁ VẬT TƯ</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 0.8fr 0.8fr 1fr 1fr 0.8fr', gap: 8, marginBottom: 10, alignItems: 'end' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 600 }}>Mã vật tư</span>
                <input className="input" placeholder="key (cat)" value={newMaterial.material_key} onChange={(e) => setNewMaterial((p) => ({ ...p, material_key: e.target.value }))} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 600 }}>Tên vật tư</span>
                <input className="input" placeholder="Tên vật tư" value={newMaterial.material_name} onChange={(e) => setNewMaterial((p) => ({ ...p, material_name: e.target.value }))} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 600 }}>Đơn vị</span>
                <select className="select" value={newMaterial.unit} onChange={(e) => setNewMaterial((p) => ({ ...p, unit: e.target.value }))}>
                  {!unitOptions.some((u) => u.value === newMaterial.unit) && newMaterial.unit && (
                    <option value={newMaterial.unit}>{newMaterial.unit}</option>
                  )}
                  {unitOptions.length > 0 ? (
                    unitOptions.map((u) => (
                      <option key={u.id} value={u.value}>
                        {u.name}
                      </option>
                    ))
                  ) : (
                    <option value="kg">kg</option>
                  )}
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 600 }}>Đơn giá</span>
                <input className="input" placeholder="giá" value={newMaterial.price_per_unit} onChange={(e) => setNewMaterial((p) => ({ ...p, price_per_unit: e.target.value }))} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 600 }}>Vùng</span>
                <select className="select" value={newMaterial.region_code} onChange={(e) => setNewMaterial((p) => ({ ...p, region_code: e.target.value }))}>
                  {regionOptionsFor(newMaterial.region_code).map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} - {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 600 }}>Nhà cung cấp</span>
                <input
                  className="input"
                  list="supplier-key-options"
                  placeholder="supplier_key (optional)"
                  value={newMaterial.supplier_key}
                  onChange={(e) => setNewMaterial((p) => ({ ...p, supplier_key: e.target.value }))}
                />
              </label>
              <button className="btn-primary" onClick={createMaterial} disabled={saving} style={{ fontSize: 12, height: 36 }}>+ Thêm</button>
            </div>
            <datalist id="supplier-key-options">
              {supplierOptions.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.name}
                </option>
              ))}
            </datalist>
            <div style={{ marginTop: -4, marginBottom: 8, fontSize: 11, color: 'var(--text3)' }}>
              supplier_key sẽ được gán source_note theo định dạng [supplier:key] dùng để làm NCC được ưu tiên.
            </div>

            <div style={{ maxHeight: 420, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              {materials.map((m) => (
                <div key={m.id} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr 0.7fr 0.9fr 1fr auto', gap: 8, alignItems: 'center', padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 12, color: 'var(--blue)', fontFamily: "'JetBrains Mono',monospace" }}>{m.material_key}</div>
                  <div style={{ fontSize: 12, color: 'var(--text)' }}>{m.material_name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text3)' }}>{m.unit}</div>
                  <div style={{ fontSize: 12, color: 'var(--orange)' }}>{m.price_per_unit.toLocaleString('vi-VN')}đ</div>
                  <div style={{ fontSize: 11, color: 'var(--text3)' }}>{extractSupplierFromNote(m.source_note) || '-'}</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      onClick={() => {
                        const next = prompt('Giá mới', String(m.price_per_unit))
                        if (!next) return
                        patchMaterial(m.id, { price_per_unit: Number(next) })
                      }}
                      style={{ background: 'var(--surface2)', border: '1px solid var(--border2)', color: 'var(--text3)', borderRadius: 6, padding: '3px 8px', fontSize: 11, cursor: 'pointer' }}
                    >
                      Sửa
                    </button>
                    <button
                      onClick={() => {
                        const curr = extractSupplierFromNote(m.source_note) || ''
                        const next = prompt('supplier_key', curr)
                        if (next == null) return
                        patchMaterial(m.id, { source_note: composeSourceNote(m.source_note, next) })
                      }}
                      style={{ background: 'var(--surface2)', border: '1px solid var(--border2)', color: 'var(--text3)', borderRadius: 6, padding: '3px 8px', fontSize: 11, cursor: 'pointer' }}
                    >
                      NCC
                    </button>
                    <button
                      onClick={() => patchMaterial(m.id, { is_active: !m.is_active })}
                      style={{ background: m.is_active ? 'rgba(34,197,94,.12)' : 'rgba(100,116,139,.12)', border: '1px solid var(--border2)', color: m.is_active ? 'var(--green)' : 'var(--text3)', borderRadius: 6, padding: '3px 8px', fontSize: 11, cursor: 'pointer' }}
                    >
                      {m.is_active ? 'On' : 'Off'}
                    </button>
                    <button onClick={() => removeMaterial(m.id)} style={{ background: 'rgba(239,68,68,.12)', border: '1px solid rgba(239,68,68,.25)', color: 'var(--red)', borderRadius: 6, padding: '3px 8px', fontSize: 11, cursor: 'pointer' }}>
                      Xóa
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, right: 24, background: 'var(--surface)', border: '1px solid var(--border2)', color: 'var(--text)', borderRadius: 9, padding: '10px 16px', fontSize: 13, zIndex: 9999 }}>
          {toast}
        </div>
      )}
    </div>
  )
}

function extractSupplierFromNote(note: string | null | undefined) {
  const raw = String(note || '')
  if (!raw) return ''
  const m = raw.match(/supplier\s*[:=]\s*([a-zA-Z0-9_-]+)/i)
  return m?.[1] ? m[1] : ''
}

function stripSupplierTag(note: string | null | undefined) {
  const raw = String(note || '')
  if (!raw) return ''
  return raw
    .replace(/\[?\s*supplier\s*[:=]\s*[a-zA-Z0-9_-]+\s*\]?/ig, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function composeSourceNote(note: string | null | undefined, supplierKey: string | null | undefined) {
  const cleanNote = stripSupplierTag(note)
  const key = String(supplierKey || '').trim()
  if (!key && !cleanNote) return null
  if (!key) return cleanNote
  if (!cleanNote) return `[supplier:${key}]`
  return `[supplier:${key}] ${cleanNote}`
}
