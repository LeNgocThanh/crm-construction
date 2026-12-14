// Nhãn tiếng Việt dùng chung cho module Dự án.
// Trạng thái dự án lấy từ bảng project_statuses khi có; các nhãn dưới đây là dự phòng.

export const PROJECT_STATUS_LABEL: Record<string, string> = {
  draft: 'Nháp',
  confirmed: 'Đã xác nhận',
  in_progress: 'Đang thi công',
  completed: 'Hoàn thành',
  paused: 'Tạm dừng',
  cancelled: 'Đã hủy',
}

export const PROJECT_STATUS_COLOR: Record<string, string> = {
  draft: '#94a3b8',
  confirmed: '#60a5fa',
  in_progress: '#f59e0b',
  completed: '#22c55e',
  paused: '#a78bfa',
  cancelled: '#ef4444',
}

export const PROJECT_STAGE_OPTIONS = ['thiet_ke', 'xin_phep', 'mong', 'tho', 'hoan_thien', 'ban_giao']
export const PROJECT_STAGE_LABEL: Record<string, string> = {
  thiet_ke: 'Thiết kế',
  xin_phep: 'Xin phép',
  mong: 'Móng',
  tho: 'Thi công thô',
  hoan_thien: 'Hoàn thiện',
  ban_giao: 'Bàn giao',
}

export const HOUSE_TYPE_OPTIONS = ['nha_pho', 'biet_thu', 'nha_cap_4', 'chung_cu', 'van_phong', 'kho_xuong', 'khac']
export const HOUSE_TYPE_LABEL: Record<string, string> = {
  nha_pho: 'Nhà phố',
  biet_thu: 'Biệt thự',
  nha_cap_4: 'Nhà cấp 4',
  chung_cu: 'Chung cư',
  van_phong: 'Văn phòng',
  kho_xuong: 'Kho xưởng',
  khac: 'Khác',
}

export const RISK_LEVEL_LABEL: Record<string, string> = {
  low: 'Thấp',
  medium: 'Trung bình',
  high: 'Cao',
  critical: 'Nghiêm trọng',
}

export const RISK_LEVEL_COLOR: Record<string, string> = {
  low: '#22c55e',
  medium: '#f59e0b',
  high: '#f97316',
  critical: '#ef4444',
}

export function projectStatusLabel(key?: string | null, metaName?: string | null) {
  if (metaName) return metaName
  if (!key) return '-'
  return PROJECT_STATUS_LABEL[key] || key
}

export function projectStatusColor(key?: string | null, metaColor?: string | null) {
  if (metaColor) return metaColor
  return (key && PROJECT_STATUS_COLOR[key]) || '#94a3b8'
}

/** Chuẩn hoá mã: bỏ dấu, đ→d, chữ thường, khoảng trắng → '_' (dữ liệu cũ có bản ghi 'thiết_kế'). */
export function normalizeCode(v: string) {
  return v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
}

export function projectStageLabel(key?: string | null) {
  if (!key) return '-'
  return PROJECT_STAGE_LABEL[key] || PROJECT_STAGE_LABEL[normalizeCode(key)] || key
}

export function houseTypeLabel(key?: string | null) {
  if (!key) return '-'
  return HOUSE_TYPE_LABEL[key] || HOUSE_TYPE_LABEL[normalizeCode(key)] || key
}

export function riskLevelLabel(key?: string | null) {
  if (!key) return '-'
  return RISK_LEVEL_LABEL[key] || key
}

export function formatMoneyShort(v: number | null | undefined) {
  if (v == null || !Number.isFinite(Number(v))) return '-'
  const n = Number(v)
  const abs = Math.abs(n)
  if (abs >= 1e9) return `${(n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tỷ`
  if (abs >= 1e6) return `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`
  return `${n.toLocaleString('vi-VN')} đ`
}

export function formatDateVi(v?: string | null) {
  if (!v) return '-'
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString('vi-VN')
}
