'use client'
// Phần dùng chung cho 2 tab con của "Kế hoạch" dự án: Tiến độ và Vật tư & nhân công.
import type { CSSProperties, ReactNode } from 'react'

export async function api(url: string, init?: { method?: string; body?: any }) {
  const res = await fetch(url, {
    method: init?.method || 'GET',
    cache: 'no-store',
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  const json: any = await res.json().catch(() => ({}))
  return { ok: res.ok, json, error: String(json?.error || (res.ok ? '' : 'Có lỗi xảy ra, vui lòng thử lại')) }
}

export function fmtMoney(n: number | null | undefined) {
  if (n == null || !Number.isFinite(Number(n))) return '-'
  return `${Math.round(Number(n)).toLocaleString('vi-VN')} đ`
}

export function fmtQty(n: number | null | undefined) {
  if (n == null || !Number.isFinite(Number(n))) return '-'
  return Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 })
}

export function fmtDate(v?: string | null) {
  if (!v) return '-'
  const d = new Date(String(v))
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('vi-VN') : '-'
}

/** yyyy-mm-dd theo giờ máy, dùng cho ô nhập ngày */
export function toDateInput(v?: string | null) {
  if (!v) return ''
  const d = new Date(String(v))
  if (!Number.isFinite(d.getTime())) return ''
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const ORANGE = '#f97316'

export const MILESTONE_STATUS_OPTIONS = [
  { value: 'pending', label: 'Chờ thực hiện', color: '#94a3b8' },
  { value: 'in_progress', label: 'Đang thực hiện', color: '#60a5fa' },
  { value: 'completed', label: 'Đã hoàn thành', color: '#22c55e' },
  { value: 'blocked', label: 'Bị chặn', color: '#ef4444' },
  { value: 'cancelled', label: 'Đã hủy', color: '#64748b' },
]

export function milestoneStatusMeta(key?: string | null, refName?: string | null, refColor?: string | null) {
  const found = MILESTONE_STATUS_OPTIONS.find((x) => x.value === key)
  return { label: refName || found?.label || key || '-', color: refColor || found?.color || '#94a3b8' }
}

export const PLAN_STATUS_OPTIONS = [
  { value: 'draft', label: 'Nháp', color: '#94a3b8' },
  { value: 'in_review', label: 'Đang duyệt', color: '#60a5fa' },
  { value: 'approved', label: 'Đã duyệt', color: '#22c55e' },
  { value: 'locked', label: 'Đã khóa', color: '#ef4444' },
]

export function planStatusMeta(key?: string | null) {
  const found = PLAN_STATUS_OPTIONS.find((x) => x.value === key)
  return { label: found?.label || key || '-', color: found?.color || '#94a3b8' }
}

export const PLAN_ROLE_OPTIONS = [
  { value: 'primary', label: 'Chính' },
  { value: 'backup', label: 'Dự phòng' },
  { value: 'supplement', label: 'Bổ sung' },
]

export function planRoleLabel(value?: string | null) {
  return PLAN_ROLE_OPTIONS.find((x) => x.value === String(value || 'primary'))?.label || 'Chính'
}

export function executionStateMeta(value?: string | null) {
  switch (String(value || '')) {
    case 'locked': return { label: 'Đã khóa', color: 'var(--red)' }
    case 'started': return { label: 'Đã phát sinh thực tế', color: ORANGE }
    default: return { label: 'Chưa phát sinh', color: 'var(--text3)' }
  }
}

export function executionStateReasons(plan?: any) {
  const reasons: string[] = []
  if (!plan) return reasons
  const c = plan?.execution_counters || {}
  if (String(plan?.status || '') === 'locked') reasons.push('kế hoạch đã khóa')
  if (Number(c?.inventory_posted_count || 0) > 0) reasons.push(`${Number(c.inventory_posted_count)} phiếu kho đã ghi sổ`)
  if (Number(c?.direct_purchase_confirmed_count || 0) > 0) reasons.push(`${Number(c.direct_purchase_confirmed_count)} lần mua thẳng đã xác nhận`)
  if (Number(c?.labor_attendance_confirmed_count || 0) > 0) reasons.push(`${Number(c.labor_attendance_confirmed_count)} dòng chấm công đã xác nhận`)
  if (Number(c?.labor_payment_count || 0) > 0) reasons.push(`${Number(c.labor_payment_count)} lần thanh toán công`)
  return reasons
}

export function planScheduleMeta(plan?: any) {
  if (!plan?.planned_start_date || !plan?.planned_end_date) return { label: 'Chưa đặt thời gian', color: 'var(--text3)' }
  const now = Date.now()
  const start = new Date(String(plan.planned_start_date)).getTime()
  const end = new Date(String(plan.planned_end_date)).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { label: 'Chưa đặt thời gian', color: 'var(--text3)' }
  if (now < start) return { label: 'Chưa tới ngày bắt đầu', color: 'var(--text3)' }
  if (now > end + 86400000) return { label: 'Đã qua ngày kết thúc', color: 'var(--red)' }
  return { label: 'Đang trong thời gian', color: 'var(--green)' }
}

export const MATERIAL_CATEGORY_OPTIONS = [
  { value: 'ket_cau', label: 'Kết cấu' },
  { value: 'hoan_thien', label: 'Hoàn thiện' },
  { value: 'mep', label: 'Điện nước (MEP)' },
  { value: 'khac', label: 'Khác' },
]

export const LABOR_CATEGORY_OPTIONS = [
  { value: 'tho_xay', label: 'Thợ xây' },
  { value: 'tho_sat', label: 'Thợ sắt' },
  { value: 'tho_dien', label: 'Thợ điện' },
  { value: 'tho_nuoc', label: 'Thợ nước' },
  { value: 'tho_moc', label: 'Thợ mộc' },
  { value: 'tho_op_lat', label: 'Thợ ốp lát' },
  { value: 'phu', label: 'Phụ' },
  { value: 'khac', label: 'Khác' },
]

export function categoryLabel(kind: string, value?: string | null) {
  if (!value) return ''
  const list = kind === 'labor' ? LABOR_CATEGORY_OPTIONS : [...MATERIAL_CATEGORY_OPTIONS, { value: 'nhan_cong', label: 'Nhân công' }]
  return list.find((x) => x.value === value)?.label || value
}

export function Badge({ color, children, title }: { color: string; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5, padding: '1px 8px', borderRadius: 999,
        fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap',
        color, background: `color-mix(in srgb, ${color} 13%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 35%, transparent)`,
      }}
    >
      {children}
    </span>
  )
}

export function Field({ label, children, hint, span }: { label: string; children: ReactNode; hint?: ReactNode; span?: number }) {
  return (
    <label style={{ display: 'grid', gap: 5, alignContent: 'start', gridColumn: span ? `span ${span}` : undefined }}>
      <span style={{ fontSize: 12, color: 'var(--text3)' }}>{label}</span>
      {children}
      {hint ? <span style={{ fontSize: 11.5, color: 'var(--text3)', lineHeight: 1.45 }}>{hint}</span> : null}
    </label>
  )
}

export function Drawer({
  title, subtitle, onClose, children, footer, width = 640,
}: {
  title: string
  subtitle?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
}) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
      <div style={{ position: 'relative', width: `min(${width}px, 100vw)`, height: '100%', background: 'var(--surface)', borderLeft: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 800 }}>{title}</div>
            {subtitle ? <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 2, lineHeight: 1.5 }}>{subtitle}</div> : null}
          </div>
          <button className="btn-ghost" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', gap: 14, alignContent: 'start' }}>{children}</div>
        {footer ? (
          <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>{footer}</div>
        ) : null}
      </div>
    </div>
  )
}

export const TH: CSSProperties = { textAlign: 'left', padding: '8px 10px', fontSize: 11.5, fontWeight: 600, color: 'var(--text3)', background: 'var(--surface2)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
export const TD: CSSProperties = { padding: '8px 10px', borderBottom: '1px solid var(--border)', fontSize: 12.5, verticalAlign: 'top' }
export const NUM: CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }

export function Empty({ children }: { children: ReactNode }) {
  return <div style={{ padding: 14, fontSize: 12.5, color: 'var(--text3)', textAlign: 'center' }}>{children}</div>
}
