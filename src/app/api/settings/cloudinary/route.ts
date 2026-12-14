// Kiểm tra kết nối Cloudinary + thử upload/xoá (chỉ admin). File thử nằm trong thư mục <prefix>/_test.
import { NextRequest, NextResponse } from 'next/server'
import { requireRoles } from '@/lib/authz'
import {
  CloudinaryError,
  buildCloudinaryFolder,
  deleteFromCloudinary,
  getCloudinaryStatus,
  uploadToCloudinary,
} from '@/lib/cloudinary'

const TEST_FOLDER = () => buildCloudinaryFolder('_test')

export async function GET() {
  const auth = await requireRoles(['admin'])
  if (auth.error) return auth.error
  const status = await getCloudinaryStatus()
  return NextResponse.json({ data: { ...status, test_folder: TEST_FOLDER() } })
}

export async function POST(req: NextRequest) {
  const auth = await requireRoles(['admin'])
  if (auth.error) return auth.error

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Thiếu file' }, { status: 400 })

  try {
    const buffer = Buffer.from(await file.arrayBuffer())
    const res = await uploadToCloudinary(buffer, {
      filename: file.name,
      mimeType: file.type,
      folder: TEST_FOLDER(),
      tags: ['crm_test'],
    })
    return NextResponse.json({
      data: {
        file_url: res.secure_url,
        file_name: file.name,
        mime_type: file.type || null,
        file_size_bytes: res.bytes,
        public_id: res.public_id,
        resource_type: res.resource_type,
        width: res.width,
        height: res.height,
        duration: res.duration,
        format: res.format,
      },
    }, { status: 201 })
  } catch (err: any) {
    const status = err instanceof CloudinaryError ? err.status : 500
    return NextResponse.json({ error: String(err?.message || 'Upload thất bại') }, { status })
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireRoles(['admin'])
  if (auth.error) return auth.error

  const sp = new URL(req.url).searchParams
  const publicId = String(sp.get('public_id') || '')
  const resourceType = String(sp.get('resource_type') || 'image')
  // Chỉ cho xoá file thử, tránh xoá nhầm dữ liệu thật
  if (!publicId.startsWith(`${TEST_FOLDER()}/`)) {
    return NextResponse.json({ error: 'Chỉ xoá được file trong thư mục thử' }, { status: 400 })
  }
  if (!['image', 'video', 'raw'].includes(resourceType)) {
    return NextResponse.json({ error: 'resource_type không hợp lệ' }, { status: 400 })
  }
  try {
    const ok = await deleteFromCloudinary(publicId, resourceType as any)
    return NextResponse.json({ data: { deleted: ok } })
  } catch (err: any) {
    return NextResponse.json({ error: String(err?.message || 'Xoá thất bại') }, { status: 500 })
  }
}
