// src/app/api/files/upload/route.ts — upload file lên Cloudinary và lưu bản ghi file_records.
// Trình duyệt → server → Cloudinary (đã thống nhất đi qua server). Kết quả trả về giữ nguyên dạng cũ
// ({ data: FileRecord }) nên các trang đang dùng (nhật ký, lỗi hiện trường…) không phải sửa.
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireRoles } from '@/lib/authz'
import { db } from '@/lib/db'
import {
  CloudinaryError,
  buildCloudinaryFolder,
  detectResourceType,
  isCloudinaryConfigured,
  uploadToCloudinary,
} from '@/lib/cloudinary'
import { mediaThumbnailUrl } from '@/lib/media-url'

const OWNER_FOLDER: Record<string, string> = {
  project: 'projects',
  customer: 'customers',
  asset: 'assets',
  user: 'users',
  warehouse: 'warehouses',
  general: 'general',
}

function str(v: FormDataEntryValue | null) {
  const s = String(v ?? '').trim()
  return s || null
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth()
  if (auth.error || !auth.ctx) return auth.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const session: any = auth.ctx.session

  if (!isCloudinaryConfigured()) {
    return NextResponse.json({ error: 'Chưa cấu hình lưu trữ file (Cloudinary). Liên hệ quản trị viên.' }, { status: 500 })
  }

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!form || !(file instanceof File)) return NextResponse.json({ error: 'Thiếu file' }, { status: 400 })
  if (!file.size) return NextResponse.json({ error: 'File rỗng' }, { status: 400 })

  const purpose = str(form.get('purpose'))
  const tag = str(form.get('tag'))
  const ownerType = str(form.get('owner_type'))
  const ownerId = str(form.get('owner_id')) || str(form.get('project_id')) || str(form.get('customer_id')) || str(form.get('asset_id'))

  // Ai cũng được đổi avatar của chính mình; các loại file khác cần vai trò nghiệp vụ
  const isOwnAvatar = purpose === 'avatar' && ownerType === 'user' && ownerId === auth.ctx.userId
  if (!isOwnAvatar) {
    const roleAuth = await requireRoles(['admin', 'manager', 'sales'])
    if (roleAuth.error) return roleAuth.error
  }

  // Thư mục: crm/<projects|customers|warehouses|…>/<id>/<purpose>; không có chủ sở hữu → crm/general/<purpose>
  const ownerFolder = OWNER_FOLDER[String(ownerType || '')] || 'general'
  const folder = ownerId && ownerFolder !== 'general'
    ? buildCloudinaryFolder(ownerFolder, ownerId, purpose || 'other')
    : buildCloudinaryFolder('general', purpose || 'other')

  const mime = file.type || null
  const resourceType = detectResourceType(mime, file.name)

  let uploaded
  try {
    const buffer = Buffer.from(await file.arrayBuffer())
    uploaded = await uploadToCloudinary(buffer, {
      filename: file.name,
      mimeType: mime,
      folder,
      resourceType,
      tags: [purpose, ownerType].filter(Boolean) as string[],
    })
  } catch (err: any) {
    const status = err instanceof CloudinaryError ? err.status : 500
    return NextResponse.json({ error: String(err?.message || 'Upload thất bại') }, { status })
  }

  const ext = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() || null : null
  const thumb = mediaThumbnailUrl(uploaded.secure_url, { width: 480, height: 360, crop: 'fill' }, mime) || null

  const created = await (db as any).fileRecord.create({
    data: {
      storage_provider: 'cloudinary',
      external_file_id: uploaded.public_id,
      storage_filename: uploaded.public_id,
      display_name: file.name,
      file_name: file.name,
      file_ext: ext,
      mime_type: mime,
      file_size_bytes: BigInt(Math.round(uploaded.bytes || file.size)),
      file_url: uploaded.secure_url,
      thumbnail_url: thumb,
      checksum: null,
      bucket: uploaded.resource_type, // image | video | raw — cần khi xoá trên Cloudinary
      folder,
      purpose,
      tag,
      owner_type: ownerType,
      owner_id: ownerId,
      metadata_json: {
        provider: 'cloudinary',
        resource_type: uploaded.resource_type,
        public_id: uploaded.public_id,
        version: uploaded.version,
        format: uploaded.format,
        width: uploaded.width,
        height: uploaded.height,
        duration: uploaded.duration,
      },
      uploaded_by: String(session.user.id || '') || null,
    },
  })

  return NextResponse.json({
    data: {
      ...created,
      file_size_bytes: created.file_size_bytes != null ? Number(created.file_size_bytes) : null,
    },
  }, { status: 201 })
}
