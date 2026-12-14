'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { EstimateResultView } from '@/components/estimate/EstimateResultView'

// Ban xem truoc tu /estimates/generate-v2 (chua luu): du lieu truyen qua sessionStorage.
const STORAGE_KEY = 'estimate_v2_preview_context'

type PreviewContext = { result: any; payload: Record<string, any> }

export default function EstimateResultPreviewPage() {
  const [ctx, setCtx] = useState<PreviewContext | null | undefined>(undefined)

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY)
      const parsed = raw ? (JSON.parse(raw) as PreviewContext) : null
      setCtx(parsed?.result && parsed?.payload ? parsed : null)
    } catch {
      setCtx(null)
    }
  }, [])

  if (ctx === undefined) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
        <span className="spinner" style={{ width: 28, height: 28 }} />
      </div>
    )
  }

  if (!ctx) {
    return (
      <div className="card" style={{ padding: 16, fontSize: 13, color: 'var(--text2)' }}>
        Không có bản xem trước nào. Hãy tạo dự toán ở <Link href="/estimates/generate-v2" style={{ color: 'var(--blue)' }}>Dự toán theo kích thước</Link>,
        hoặc mở <Link href="/estimates/saved" style={{ color: 'var(--blue)' }}>Dự toán đã lưu</Link>.
      </div>
    )
  }

  const result = ctx.result || {}
  return (
    <EstimateResultView
      mode="preview"
      totalCost={Number(result.total_cost || 0)}
      subtotalCost={Number(result.subtotal_cost || 0)}
      floorAreaTotal={result.floor_area_total ?? ctx.payload.floor_area_total}
      regionCode={result.region_code}
      input={ctx.payload}
      meta={result.meta}
      items={Array.isArray(result.items) ? result.items : []}
      headerActions={
        <Link href="/estimates/generate-v2" className="btn btn-ghost" style={{ borderRadius: 10, padding: '9px 14px', textDecoration: 'none' }}>
          ← Quay lại form (lưu tại đó)
        </Link>
      }
      onRecompute={async (req) => {
        const r = await fetch('/api/estimates/v2/recompute-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            preview_result: ctx.result,
            input_payload: ctx.payload,
            template_key: req.group.template_key,
            replacement_template_id: req.replacement_template_id,
            supplier_overrides: req.supplier_overrides,
          }),
        })
        const j = await r.json().catch(() => ({}))
        return r.ok ? { data: j.data } : { error: j?.error || 'Không tính lại được' }
      }}
    />
  )
}
