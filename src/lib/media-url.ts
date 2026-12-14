// src/lib/media-url.ts — dùng được ở cả client và server (không chứa khoá bí mật).
// Dựng link hiển thị tối ưu cho file trên Cloudinary; link không phải Cloudinary trả nguyên như cũ.

export type MediaKind = 'image' | 'video' | 'audio' | 'pdf' | 'file'

export type MediaTransformOptions = {
  width?: number
  height?: number
  /** fill: cắt cho vừa khung; fit: giữ nguyên tỉ lệ trong khung; thumb: cắt vuông theo chủ thể */
  crop?: 'fill' | 'fit' | 'limit' | 'thumb'
  /** mặc định 'auto' */
  quality?: 'auto' | number
}

const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'bmp', 'avif', 'svg']
const VIDEO_EXT = ['mp4', 'mov', 'webm', 'mkv', 'avi', '3gp']
const AUDIO_EXT = ['mp3', 'm4a', 'wav', 'ogg', 'oga', 'aac', 'flac', 'amr', 'opus']

export function isCloudinaryUrl(url?: string | null) {
  const s = String(url || '')
  return /^https?:\/\/res\.cloudinary\.com\/[^/]+\/(image|video|raw)\/upload\//i.test(s)
}

function extOf(url: string) {
  const path = url.split('?')[0].split('#')[0]
  const last = path.split('/').pop() || ''
  return last.includes('.') ? last.split('.').pop()!.toLowerCase() : ''
}

/** Đoán loại file từ link (và mime nếu có) để chọn cách hiển thị. */
export function mediaKind(url?: string | null, mime?: string | null): MediaKind {
  const m = String(mime || '').toLowerCase()
  if (m.startsWith('image/')) return 'image'
  if (m.startsWith('video/')) return 'video'
  if (m.startsWith('audio/')) return 'audio'
  if (m === 'application/pdf') return 'pdf'
  const u = String(url || '')
  const ext = extOf(u)
  if (IMAGE_EXT.includes(ext)) return 'image'
  if (VIDEO_EXT.includes(ext)) return 'video'
  if (AUDIO_EXT.includes(ext)) return 'audio'
  if (ext === 'pdf') return 'pdf'
  if (/\/image\/upload\//.test(u)) return 'image'
  if (/\/video\/upload\//.test(u)) return 'video'
  return 'file'
}

function buildTransform(opts: MediaTransformOptions) {
  const parts = ['f_auto', `q_${opts.quality ?? 'auto'}`]
  if (opts.width || opts.height) {
    parts.push(`c_${opts.crop || 'limit'}`)
    if (opts.width) parts.push(`w_${Math.round(opts.width)}`)
    if (opts.height) parts.push(`h_${Math.round(opts.height)}`)
    if (opts.crop === 'fill' || opts.crop === 'thumb') parts.push('g_auto')
  }
  return parts.join(',')
}

/**
 * Link ảnh đã tối ưu (tự chọn định dạng, nén, đổi cỡ).
 * Chỉ áp dụng cho ảnh trên Cloudinary; link khác trả nguyên.
 */
export function cldImageUrl(url?: string | null, opts: MediaTransformOptions = {}) {
  const s = String(url || '')
  if (!s || !/res\.cloudinary\.com\/[^/]+\/image\/upload\//i.test(s)) return s
  return s.replace(/\/image\/upload\//i, `/image/upload/${buildTransform(opts)}/`)
}

/** Ảnh đại diện (khung hình đầu) của video trên Cloudinary; link khác trả rỗng. */
export function cldVideoPoster(url?: string | null, opts: MediaTransformOptions = { width: 480 }) {
  const s = String(url || '')
  if (!/res\.cloudinary\.com\/[^/]+\/video\/upload\//i.test(s)) return ''
  const withTransform = s.replace(/\/video\/upload\//i, `/video/upload/so_0,${buildTransform(opts)}/`)
  return withTransform.replace(/\.[a-z0-9]+(\?.*)?$/i, '.jpg$1')
}

/** Ảnh thu nhỏ cho mọi loại: ảnh → ảnh nhỏ, video → khung đầu; còn lại rỗng. */
export function mediaThumbnailUrl(url?: string | null, opts: MediaTransformOptions = { width: 320, height: 240, crop: 'fill' }, mime?: string | null) {
  const kind = mediaKind(url, mime)
  if (kind === 'image') return isCloudinaryUrl(url) ? cldImageUrl(url, opts) : String(url || '')
  if (kind === 'video') return cldVideoPoster(url, opts)
  return ''
}

/** Link tải về (giữ tên file gốc) cho file trên Cloudinary. */
export function cldDownloadUrl(url?: string | null, filename?: string | null) {
  const s = String(url || '')
  if (!isCloudinaryUrl(s)) return s
  const name = String(filename || '')
    .replace(/\.[^.]+$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9_\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80)
  const flag = name ? `fl_attachment:${name}` : 'fl_attachment'
  return s.replace(/\/(image|video|raw)\/upload\//i, (_m, t) => `/${t}/upload/${flag}/`)
}

export function formatFileSize(bytes?: number | null) {
  const n = Number(bytes || 0)
  if (!n) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${Math.round((n / 1024 / 1024) * 10) / 10} MB`
}
