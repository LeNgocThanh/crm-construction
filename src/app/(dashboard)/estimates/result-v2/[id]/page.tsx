'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { EstimateResultView } from '@/components/estimate/EstimateResultView'

// Du toan V2 da luu (estimation_quotes).
export default function EstimateResultSavedPage() {
  const params = useParams<{ id: string }>()
  const quoteId = String(params?.id || '')
  const [quote, setQuote] = useState<any>(undefined)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!quoteId) return
    let alive = true
    fetch(`/api/estimates/v2/${quoteId}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!alive) return
        if (!r.ok) {
          setError(j?.error || 'Không tải được dự toán')
          setQuote(null)
        } else {
          setQuote(j.data || null)
        }
      })
      .catch(() => { if (alive) { setError('Không tải được dự toán'); setQuote(null) } })
    return () => { alive = false }
  }, [quoteId])

  if (quote === undefined) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
        <span className="spinner" style={{ width: 28, height: 28 }} />
      </div>
    )
  }
  if (!quote) {
    return (
      <div className="card" style={{ padding: 16, fontSize: 13, color: 'var(--text2)' }}>
        {error || 'Không có dữ liệu.'} <Link href="/estimates/saved" style={{ color: 'var(--blue)' }}>← Về danh sách</Link>
      </div>
    )
  }

  const input = (quote.input_snapshot || {}) as Record<string, any>
  const assemblyId = input?.extra_facts_json?.assembly_id
  return (
    <EstimateResultView
      mode="saved"
      quoteId={quote.id}
      status={quote.status}
      totalCost={Number(quote.total_cost || 0)}
      subtotalCost={Number(quote.subtotal_cost || 0)}
      floorAreaTotal={quote.floor_area_total}
      regionCode={quote.region_code}
      createdAt={quote.quote_date}
      input={input}
      meta={quote.result_snapshot}
      groups={quote.template_groups}
      items={quote.items}
      headerActions={
        <>
          <Link href="/estimates/saved" className="btn btn-ghost" style={{ borderRadius: 10, padding: '9px 14px', textDecoration: 'none' }}>
            ← Danh sách
          </Link>
          {quote.customer_id ? (
            <Link href={`/customers/${quote.customer_id}`} className="btn btn-ghost" style={{ borderRadius: 10, padding: '9px 14px', textDecoration: 'none' }}>
              Khách hàng
            </Link>
          ) : null}
          {assemblyId ? (
            <Link href={`/estimates/assemblies/designer-3d?assembly_id=${assemblyId}`} className="btn btn-ghost" style={{ borderRadius: 10, padding: '9px 14px', textDecoration: 'none' }}>
              Mở phương án khối
            </Link>
          ) : null}
        </>
      }
      onRecompute={async (req) => {
        const r = await fetch(`/api/estimates/v2/${quote.id}/recompute-template`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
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
