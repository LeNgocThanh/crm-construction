// src/lib/cloudinary.ts — CHỈ dùng phía server (đọc API secret từ .env).
// Upload / xoá / kiểm tra kết nối Cloudinary. Link hiển thị & ảnh thu nhỏ: xem src/lib/media-url.ts (dùng được ở client).
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary'

export type CloudinaryResourceType = 'image' | 'video' | 'raw'

export type CloudinaryUploadResult = {
  public_id: string
  secure_url: string
  resource_type: CloudinaryResourceType
  format: string | null
  bytes: number
  width: number | null
  height: number | null
  duration: number | null
  version: number
  folder: string
  original_filename: string | null
  created_at: string
}

/** Giới hạn mỗi file của gói Cloudinary miễn phí. */
export const CLOUDINARY_FREE_LIMITS: Record<CloudinaryResourceType, number> = {
  image: 10 * 1024 * 1024,
  video: 100 * 1024 * 1024, // gồm cả audio
  raw: 10 * 1024 * 1024, // pdf, docx, xlsx, zip…
}

const RESOURCE_LABEL: Record<CloudinaryResourceType, string> = {
  image: 'Ảnh',
  video: 'Video / ghi âm',
  raw: 'Tài liệu',
}

let configured = false

function readEnv() {
  return {
    cloud_name: String(process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    api_key: String(process.env.CLOUDINARY_API_KEY || '').trim(),
    api_secret: String(process.env.CLOUDINARY_API_SECRET || '').trim(),
  }
}

export function isCloudinaryConfigured() {
  const env = readEnv()
  return !!(env.cloud_name && env.api_key && env.api_secret)
}

export function getCloudinaryCloudName() {
  return readEnv().cloud_name || null
}

function ensureConfigured() {
  const env = readEnv()
  if (!env.cloud_name || !env.api_key || !env.api_secret) {
    throw new CloudinaryError('Chưa cấu hình Cloudinary: thiếu CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET trong .env', 500)
  }
  if (!configured) {
    cloudinary.config({ ...env, secure: true })
    configured = true
  }
  return cloudinary
}

export class CloudinaryError extends Error {
  status: number
  constructor(message: string, status = 500) {
    super(message)
    this.status = status
  }
}

/** Đoán loại tài nguyên Cloudinary theo mime / đuôi file. */
export function detectResourceType(mime?: string | null, filename?: string | null): CloudinaryResourceType {
  const m = String(mime || '').toLowerCase()
  if (m.startsWith('image/') && m !== 'image/svg+xml') return 'image'
  if (m.startsWith('video/') || m.startsWith('audio/')) return 'video'
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || ''
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'bmp', 'tif', 'tiff'].includes(ext)) return 'image'
  if (['mp4', 'mov', 'webm', 'mkv', 'avi', '3gp', 'mp3', 'm4a', 'wav', 'ogg', 'oga', 'aac', 'flac', 'amr'].includes(ext)) return 'video'
  return 'raw'
}

/** Báo lỗi rõ ràng khi file vượt giới hạn gói miễn phí. */
export function assertWithinFreeLimit(size: number, resourceType: CloudinaryResourceType) {
  const limit = CLOUDINARY_FREE_LIMITS[resourceType]
  if (size > limit) {
    const mb = (n: number) => `${Math.round((n / 1024 / 1024) * 10) / 10}MB`
    throw new CloudinaryError(`${RESOURCE_LABEL[resourceType]} tối đa ${mb(limit)} mỗi file (file này ${mb(size)}).`, 413)
  }
}

/** Ghép thư mục theo quy ước: crm/projects/{id}/diary … (bỏ ký tự lạ). */
export function buildCloudinaryFolder(...parts: Array<string | null | undefined>) {
  const prefix = String(process.env.CLOUDINARY_FOLDER_PREFIX || 'crm').trim() || 'crm'
  const clean = parts
    .map((p) => String(p || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '_'))
    .filter(Boolean)
  return [prefix, ...clean].join('/')
}

function slugFileStem(filename: string) {
  const stem = filename.includes('.') ? filename.slice(0, filename.lastIndexOf('.')) : filename
  const s = stem
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9_\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
  return s || 'file'
}

export async function uploadToCloudinary(
  buffer: Buffer,
  opts: {
    filename: string
    mimeType?: string | null
    folder: string
    resourceType?: CloudinaryResourceType
    tags?: string[]
    context?: Record<string, string>
  },
): Promise<CloudinaryUploadResult> {
  const cld = ensureConfigured()
  const resourceType = opts.resourceType || detectResourceType(opts.mimeType, opts.filename)
  assertWithinFreeLimit(buffer.length, resourceType)

  // raw cần giữ đuôi file trong public_id để link tải về đúng định dạng
  const ext = opts.filename.includes('.') ? opts.filename.split('.').pop()!.toLowerCase() : ''
  const unique = `${slugFileStem(opts.filename)}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const publicId = resourceType === 'raw' && ext ? `${unique}.${ext}` : unique

  const res = await new Promise<UploadApiResponse>((resolve, reject) => {
    const stream = cld.uploader.upload_stream(
      {
        folder: opts.folder,
        public_id: publicId,
        resource_type: resourceType,
        type: 'upload', // công khai (đã thống nhất: tạm thời công khai hết)
        overwrite: false,
        tags: opts.tags,
        context: opts.context,
      },
      (err, result) => {
        if (err || !result) reject(err || new Error('Upload Cloudinary không trả kết quả'))
        else resolve(result)
      },
    )
    stream.end(buffer)
  }).catch((err: any) => {
    const msg = String(err?.message || err?.error?.message || 'Upload Cloudinary thất bại')
    throw new CloudinaryError(msg, Number(err?.http_code) || 502)
  })

  return {
    public_id: res.public_id,
    secure_url: res.secure_url,
    resource_type: res.resource_type as CloudinaryResourceType,
    format: res.format || ext || null,
    bytes: Number(res.bytes || buffer.length),
    width: res.width ?? null,
    height: res.height ?? null,
    duration: (res as any).duration ?? null,
    version: Number(res.version || 0),
    folder: opts.folder,
    original_filename: opts.filename,
    created_at: res.created_at,
  }
}

/**
 * Tách resource_type + public_id từ link Cloudinary (secure_url lúc upload).
 * Trả null nếu không phải link Cloudinary của tài khoản hiện tại.
 */
export function parseCloudinaryUrl(url?: string | null): { resourceType: CloudinaryResourceType; publicId: string } | null {
  const s = String(url || '').split('?')[0]
  const m = s.match(/^https?:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video|raw)\/upload\/(.+)$/i)
  if (!m) return null
  const cloud = getCloudinaryCloudName()
  if (cloud && m[1] !== cloud) return null
  const resourceType = m[2].toLowerCase() as CloudinaryResourceType
  const segs = m[3].split('/')
  const vIdx = segs.findIndex((x) => /^v\d+$/.test(x))
  let rest = (vIdx >= 0 ? segs.slice(vIdx + 1) : segs).join('/')
  try { rest = decodeURIComponent(rest) } catch { /* giữ nguyên */ }
  // image/video: public_id không có đuôi; raw: giữ đuôi
  const publicId = resourceType === 'raw' ? rest : rest.replace(/\.[a-z0-9]+$/i, '')
  return publicId ? { resourceType, publicId } : null
}

/** Xoá file theo link Cloudinary; link khác bỏ qua (trả false). */
export async function deleteCloudinaryByUrl(url?: string | null) {
  const parsed = parseCloudinaryUrl(url)
  if (!parsed || !isCloudinaryConfigured()) return false
  try {
    return await deleteFromCloudinary(parsed.publicId, parsed.resourceType)
  } catch (err) {
    console.error('Cloudinary delete error:', err)
    return false
  }
}

export async function deleteFromCloudinary(publicId: string, resourceType: CloudinaryResourceType = 'image') {
  const cld = ensureConfigured()
  const res = await cld.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true })
  return res?.result === 'ok' || res?.result === 'not found'
}

/** Kiểm tra kết nối + mức sử dụng (cho trang admin). */
export async function getCloudinaryStatus() {
  if (!isCloudinaryConfigured()) {
    return { configured: false as const, cloud_name: getCloudinaryCloudName() }
  }
  const cld = ensureConfigured()
  try {
    await cld.api.ping()
  } catch (err: any) {
    return {
      configured: true as const,
      cloud_name: getCloudinaryCloudName(),
      ok: false,
      error: String(err?.error?.message || err?.message || 'Không kết nối được Cloudinary'),
    }
  }
  let usage: any = null
  try {
    usage = await cld.api.usage()
  } catch {
    usage = null
  }
  return {
    configured: true as const,
    cloud_name: getCloudinaryCloudName(),
    ok: true,
    usage: usage
      ? {
          plan: usage.plan ?? null,
          credits_used: usage.credits?.usage ?? null,
          credits_limit: usage.credits?.limit ?? null,
          storage_bytes: usage.storage?.usage ?? null,
          bandwidth_bytes: usage.bandwidth?.usage ?? null,
          resources: usage.resources ?? null,
          last_updated: usage.last_updated ?? null,
        }
      : null,
  }
}
