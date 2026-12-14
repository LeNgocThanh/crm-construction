'use client'

import { Suspense, type ComponentType } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import TaxonomiesPanel from '@/components/estimate/settings/TaxonomiesPanel'
import AssemblyPresetsPanel from '@/components/estimate/settings/AssemblyPresetsPanel'
import TemplateBundlesPanel from '@/components/estimate/settings/TemplateBundlesPanel'
import ContextProfilesPanel from '@/components/estimate/settings/ContextProfilesPanel'
import CoefficientsPanel from '@/components/estimate/settings/CoefficientsPanel'

/**
 * Trang cau hinh du toan gop (Dot 3): thay cho 5 trang rieng truoc day.
 * Duong dan cu (/settings/estimate-taxonomies, ...) tu chuyen ve day kem ?tab=...
 */
const ESTIMATE_CONFIG_TABS: Array<{ key: string; label: string; hint: string; Panel: ComponentType }> = [
  { key: 'taxonomies', label: 'Danh mục', hint: 'Loại nhà, phong cách, mức hoàn thiện, loại móng, đơn vị, fact, cơ sở tính…', Panel: TaxonomiesPanel },
  { key: 'presets', label: 'Preset khối 2D/3D', hint: 'Preset cửa, mái, cầu thang, nội thất dùng khi dựng khối', Panel: AssemblyPresetsPanel },
  { key: 'bundles', label: 'Rule khối → template', hint: 'Tự gán template cho block theo loại khối / công năng / preset', Panel: TemplateBundlesPanel },
  { key: 'context', label: 'Hệ số bối cảnh', hint: 'Bộ hệ số vùng, nhân công, vận chuyển, độ khó, thị trường', Panel: ContextProfilesPanel },
  { key: 'coefficients', label: 'Hệ số tính', hint: 'Hệ số tầng cao, tum, hầm, thang máy, mức hoàn thiện', Panel: CoefficientsPanel },
]

function EstimateConfigInner() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const current = ESTIMATE_CONFIG_TABS.find((t) => t.key === sp.get('tab')) || ESTIMATE_CONFIG_TABS[0]
  const Panel = current.Panel

  return (
    <div className="fade-up">
      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 10, letterSpacing: 2, color: 'var(--text4)', fontFamily: "'JetBrains Mono', monospace", marginBottom: 4 }}>
          ESTIMATE CONFIG
        </div>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text)', marginBottom: 6 }}>Danh mục &amp; tham số dự toán</h1>
      </div>

      <div
        role="tablist"
        style={{ display: 'flex', gap: 4, flexWrap: 'wrap', padding: 4, marginBottom: 6, borderRadius: 12, background: 'var(--surface2)', border: '1px solid var(--border)', width: 'fit-content' }}
      >
        {ESTIMATE_CONFIG_TABS.map((t) => {
          const active = t.key === current.key
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => router.replace(`${pathname}?tab=${t.key}`, { scroll: false })}
              style={{
                border: 'none',
                cursor: 'pointer',
                borderRadius: 9,
                padding: '8px 14px',
                fontSize: 13,
                fontWeight: active ? 700 : 500,
                background: active ? 'var(--blue)' : 'transparent',
                color: active ? '#fff' : 'var(--text2)',
              }}
            >
              {t.label}
            </button>
          )
        })}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 16 }}>{current.hint}</div>

      {/* key: doi tab -> mount lai panel (moi panel tu tai du lieu cua no) */}
      <Panel key={current.key} />
    </div>
  )
}

export default function EstimateConfigPage() {
  return (
    <Suspense fallback={null}>
      <EstimateConfigInner />
    </Suspense>
  )
}
