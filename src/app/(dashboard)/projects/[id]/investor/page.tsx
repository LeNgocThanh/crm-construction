'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import InvestorReportView from '@/components/project/InvestorReportView'
import type { InvestorReportData } from '@/lib/projects/investor-report'
import { formatDateVi } from '@/lib/project-labels'

type ShareInfo = { token: string; path: string; expires_at: string | null; expired: boolean } | null

export default function ProjectInvestorPage() {
  const params = useParams<{ id: string }>()
  const id = String(params?.id || '')
  const [data, setData] = useState<InvestorReportData | null>(null)
  const [share, setShare] = useState<ShareInfo>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [days, setDays] = useState('30')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError('')
    const res = await fetch(`/api/projects/${id}/investor-report`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(String(j?.error || 'Không tải được báo cáo'))
    } else {
      setData(j.data || null)
      setShare(j.share || null)
    }
    setLoading(false)
  }, [id])

  useEffect(() => { void load() }, [load])

  const shareUrl = share && typeof window !== 'undefined' ? `${window.location.origin}${share.path}` : ''

  async function createShare() {
    if (share && !share.expired && !window.confirm('Tạo link mới sẽ làm link đang gửi cho chủ đầu tư mất hiệu lực. Tiếp tục?')) return
    setBusy(true)
    try {
      const res = await fetch(`/api/projects/${id}/investor-share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: Number(days) }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'Không tạo được link')
        return
      }
      setShare(j.data)
      const url = `${window.location.origin}${j.data.path}`
      try {
        await navigator.clipboard.writeText(url)
        toast.success('Đã tạo link và sao chép vào bộ nhớ tạm')
      } catch {
        toast.success('Đã tạo link chia sẻ')
      }
    } finally {
      setBusy(false)
    }
  }

  async function revokeShare() {
    if (!window.confirm('Thu hồi link? Chủ đầu tư sẽ không mở được báo cáo bằng link cũ nữa.')) return
    setBusy(true)
    try {
      const res = await fetch(`/api/projects/${id}/investor-share`, { method: 'DELETE' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'Không thu hồi được link')
        return
      }
      setShare(null)
      toast.success('Đã thu hồi link chia sẻ')
    } finally {
      setBusy(false)
    }
  }

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareUrl)
      toast.success('Đã sao chép link')
    } catch {
      toast.error('Không sao chép được, hãy chọn và copy thủ công')
    }
  }

  if (loading) return <div className="card" style={{ padding: 16 }}>Đang tải báo cáo...</div>
  if (error) return <div className="card" style={{ padding: 16, color: 'var(--red)' }}>{error}</div>
  if (!data) return null

  return (
    <div className="fade-up">
      <style>{`@media print { .no-print { display: none !important; } }`}</style>

      <div className="card no-print" style={{ padding: 14, marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Chia sẻ cho chủ đầu tư</div>
            <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 2 }}>
              Người có link xem được báo cáo bên dưới mà không cần đăng nhập. Báo cáo không có chi phí nội bộ, dòng tiền hay nhân công.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select className="select" style={{ width: 150 }} value={days} onChange={(e) => setDays(e.target.value)} disabled={busy}>
              <option value="7">Hiệu lực 7 ngày</option>
              <option value="30">Hiệu lực 30 ngày</option>
              <option value="90">Hiệu lực 90 ngày</option>
              <option value="0">Không hết hạn</option>
            </select>
            <button className="btn-primary" onClick={createShare} disabled={busy}>
              {share ? 'Tạo link mới' : 'Tạo link chia sẻ'}
            </button>
          </div>
        </div>

        {share && (
          <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input className="input" readOnly value={shareUrl} onFocus={(e) => e.currentTarget.select()} style={{ flex: '1 1 320px', fontSize: 12.5 }} />
            <button className="btn-ghost" onClick={copyShare} disabled={share.expired}>Sao chép</button>
            <a className="btn-ghost" href={share.path} target="_blank" rel="noreferrer">Xem như CĐT</a>
            <button className="btn-ghost" style={{ color: 'var(--red)' }} onClick={revokeShare} disabled={busy}>Thu hồi</button>
            <div style={{ width: '100%', fontSize: 12, color: share.expired ? 'var(--red)' : 'var(--text3)' }}>
              {share.expired
                ? `Link đã hết hạn ngày ${formatDateVi(share.expires_at)} — tạo link mới để gửi lại.`
                : share.expires_at
                  ? `Hiệu lực đến ${formatDateVi(share.expires_at)}`
                  : 'Link không hết hạn — nhớ thu hồi khi không cần chia sẻ nữa.'}
            </div>
          </div>
        )}
      </div>

      <InvestorReportView data={data} />

      <div className="no-print" style={{ fontSize: 12, color: 'var(--text4)', marginTop: 4 }}>
        Mẹo: chỉ nhật ký có đánh dấu “chủ đầu tư xem được” và tài liệu phạm vi “Gửi chủ đầu tư” mới hiện trong báo cáo.
      </div>
    </div>
  )
}
