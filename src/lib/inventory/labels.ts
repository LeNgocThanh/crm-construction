// Nhãn tiếng Việt + tiện ích hiển thị dùng chung cho module Kho (dùng được ở trình duyệt).

export const ITEM_GROUP_LABEL: Record<string, string> = {
  ket_cau: 'Kết cấu',
  xay_to: 'Xây tô',
  hoan_thien: 'Hoàn thiện',
  mep_dien: 'Điện',
  mep_nuoc: 'Nước',
  mep: 'Điện nước',
  noi_that: 'Nội thất',
  khac: 'Khác',
}

export function itemGroupLabel(key?: string | null) {
  const k = String(key || '').trim()
  return ITEM_GROUP_LABEL[k] || k || 'Khác'
}

export const TXN_TYPE_LABEL: Record<string, string> = {
  in: 'Nhập kho',
  out: 'Xuất kho',
  adjust: 'Điều chỉnh',
  transfer_in: 'Nhập chuyển kho',
  transfer_out: 'Xuất chuyển kho',
}

export const TXN_STATUS_LABEL: Record<string, string> = {
  draft: 'Nháp',
  posted: 'Đã ghi sổ',
  cancelled: 'Đã hủy',
  canceled: 'Đã hủy',
  accepted: 'Kho đã nhận',
  adjust_requested: 'Yêu cầu chỉnh',
  rejected: 'Bị từ chối',
}

/** Tình trạng một dòng tồn so với mức min/max và thời gian không phát sinh. */
export type StockState = 'out' | 'low' | 'over' | 'idle' | 'ok'

export const STOCK_STATE_META: Record<StockState, { label: string; color: string; bg: string }> = {
  out: { label: 'Hết hàng', color: 'var(--red)', bg: 'rgba(239,68,68,.12)' },
  low: { label: 'Sắp hết', color: '#f59e0b', bg: 'rgba(245,158,11,.12)' },
  over: { label: 'Vượt mức tối đa', color: 'var(--blue)', bg: 'rgba(59,130,246,.12)' },
  idle: { label: 'Đứng yên', color: 'var(--text3)', bg: 'rgba(148,163,184,.14)' },
  ok: { label: 'Bình thường', color: 'var(--green)', bg: 'rgba(34,197,94,.10)' },
}

export const IDLE_DAYS = 60

export function daysSince(value?: string | Date | null) {
  if (!value) return null
  const t = new Date(value).getTime()
  if (Number.isNaN(t)) return null
  return Math.floor((Date.now() - t) / 86400000)
}

export function stockState(row: {
  on_hand_qty?: number | null
  min_qty?: number | null
  max_qty?: number | null
  last_in_at?: string | Date | null
  last_out_at?: string | Date | null
  updated_at?: string | Date | null
}): StockState {
  const qty = Number(row.on_hand_qty || 0)
  if (qty <= 0) return 'out'
  if (row.min_qty != null && Number(row.min_qty) > 0 && qty <= Number(row.min_qty)) return 'low'
  if (row.max_qty != null && Number(row.max_qty) > 0 && qty > Number(row.max_qty)) return 'over'
  const last = [row.last_out_at, row.last_in_at].map((d) => (d ? new Date(d).getTime() : 0)).reduce((a, b) => Math.max(a, b), 0)
  const idle = last ? Math.floor((Date.now() - last) / 86400000) : null
  if (idle != null && idle >= IDLE_DAYS) return 'idle'
  return 'ok'
}

export function formatQty(value?: number | null) {
  const n = Number(value || 0)
  return n.toLocaleString('vi-VN', { maximumFractionDigits: 3 })
}

export function formatVnd(value?: number | null) {
  return Number(value || 0).toLocaleString('vi-VN')
}

/** Bỏ dấu tiếng Việt + chữ thường, để tìm kiếm không phân biệt dấu. */
export function foldVi(value?: string | null) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

/** Tải file CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt). */
export function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number | null | undefined>>) {
  const esc = (v: unknown) => {
    const s = String(v ?? '')
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const text = [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Cách quản lý vật tư khi xuất ra công trình. */
export type SiteTracking = 'track' | 'expense'

export const SITE_TRACKING_LABEL: Record<SiteTracking, string> = {
  track: 'Theo dõi tồn tại công trình',
  expense: 'Xuất là tính chi phí luôn',
}

/** Trống → theo nhóm: nhóm "khác" tính chi phí luôn, các nhóm còn lại theo dõi tồn. */
export function defaultSiteTracking(itemGroup?: string | null): SiteTracking {
  return String(itemGroup || '').trim() === 'khac' ? 'expense' : 'track'
}

export function resolveSiteTracking(item?: { site_tracking?: string | null; item_group?: string | null } | null): SiteTracking {
  const v = String(item?.site_tracking || '').trim()
  if (v === 'track' || v === 'expense') return v
  return defaultSiteTracking(item?.item_group)
}

export const ISSUE_PURPOSE_LABEL: Record<string, string> = {
  project_supply: 'Cấp cho công trình',
  crew_supply: 'Cấp cho đội thi công',
  maintenance_supply: 'Cấp cho bảo trì',
  loss_damage: 'Hao hụt / hư hỏng',
  internal_use: 'Dùng nội bộ',
  supplier_return: 'Trả nhà cung cấp',
  other: 'Mục đích khác',
}
