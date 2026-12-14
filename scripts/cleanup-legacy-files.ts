// Dọn dữ liệu trỏ tới file lưu theo cách cũ (server webhook /api/uploads, thư mục /uploads),
// sau khi đã chuyển hẳn sang Cloudinary. File cũ không giữ lại.
//
//   npx tsx scripts/cleanup-legacy-files.ts           → chỉ liệt kê, không sửa gì
//   npx tsx scripts/cleanup-legacy-files.ts --apply   → xoá/bỏ trỏ thật (không hoàn tác được)
//
// Không đụng tới link ngoài do người dùng tự dán (Google Drive, website…): chỉ xử lý link
// có dạng /api/uploads/… hoặc /uploads/… và bản ghi file_records không phải Cloudinary.
import { Prisma, PrismaClient } from '@prisma/client'

const db = new PrismaClient()
const APPLY = process.argv.includes('--apply')

function isLegacyUrl(url?: string | null) {
  const s = String(url || '').trim()
  if (!s || /res\.cloudinary\.com/i.test(s)) return false
  return /\/api\/uploads\//i.test(s) || /^(https?:\/\/[^/]+)?\/uploads\//i.test(s)
}

const legacyWhere = (field: string) => ({
  OR: [{ [field]: { contains: '/api/uploads/' } }, { [field]: { startsWith: '/uploads/' } }, { [field]: { contains: '/uploads/audio/' } }],
})

async function main() {
  console.log(APPLY ? '== CHẠY THẬT (--apply) ==' : '== CHẠY THỬ: chỉ liệt kê, thêm --apply để sửa ==')

  const legacyRecords = await db.fileRecord.findMany({
    where: { storage_provider: { not: 'cloudinary' } },
    select: { id: true },
  })
  const legacyIds = legacyRecords.map((r) => r.id)
  const byRecordOrUrl = (field: string) => ({
    OR: [...(legacyIds.length ? [{ file_record_id: { in: legacyIds } }] : []), legacyWhere(field)],
  })

  const diary = await db.projectDiaryMedia.count({ where: byRecordOrUrl('file_url') as any })
  const issueMedia = await db.projectSiteIssueMedia.count({ where: byRecordOrUrl('file_url') as any })
  const docs = await db.projectDocument.count({ where: byRecordOrUrl('file_url') as any })
  const issuePlans = legacyIds.length ? await db.projectSiteIssue.count({ where: { plan_file_record_id: { in: legacyIds } } }) : 0
  const audio = await db.contactLog.count({ where: legacyWhere('audio_file_path') as any })
  const avatars = await db.user.count({ where: legacyWhere('avatar_url') as any })
  const logos = await db.printBrandConfig.count({ where: legacyWhere('logo_url') as any })

  const assets = await db.asset.findMany({ where: { NOT: { doc_urls_json: { equals: Prisma.DbNull } } }, select: { id: true, doc_urls_json: true } })
  const assetFixes = assets
    .map((a) => {
      const list = Array.isArray(a.doc_urls_json) ? (a.doc_urls_json as any[]) : []
      const keep = list.filter((x) => !isLegacyUrl(typeof x === 'string' ? x : x?.url))
      return { id: a.id, removed: list.length - keep.length, keep }
    })
    .filter((x) => x.removed > 0)

  console.table({
    'file_records (không phải Cloudinary) → xoá': legacyIds.length,
    'Ảnh/video nhật ký → xoá': diary,
    'Ảnh lỗi hiện trường → xoá': issueMedia,
    'Tài liệu dự án → xoá': docs,
    'Bản vẽ gắn lỗi hiện trường → bỏ trỏ': issuePlans,
    'Ghi âm cuộc gọi → bỏ trỏ (giữ nhật ký liên hệ)': audio,
    'Avatar → bỏ': avatars,
    'Logo mẫu in → bỏ': logos,
    'Tài liệu tài sản → bỏ khỏi danh sách': assetFixes.reduce((n, x) => n + x.removed, 0),
  })

  if (!APPLY) return

  await db.$transaction(async (tx) => {
    await tx.projectDiaryMedia.deleteMany({ where: byRecordOrUrl('file_url') as any })
    await tx.projectSiteIssueMedia.deleteMany({ where: byRecordOrUrl('file_url') as any })
    await tx.projectDocument.deleteMany({ where: byRecordOrUrl('file_url') as any })
    if (legacyIds.length) {
      await tx.projectSiteIssue.updateMany({ where: { plan_file_record_id: { in: legacyIds } }, data: { plan_file_record_id: null } })
    }
    await tx.contactLog.updateMany({ where: legacyWhere('audio_file_path') as any, data: { audio_file_path: null } })
    await tx.user.updateMany({ where: legacyWhere('avatar_url') as any, data: { avatar_url: null } })
    await tx.printBrandConfig.updateMany({ where: legacyWhere('logo_url') as any, data: { logo_url: null } })
    for (const a of assetFixes) {
      await tx.asset.update({ where: { id: a.id }, data: { doc_urls_json: a.keep.length ? a.keep : Prisma.DbNull } })
    }
    if (legacyIds.length) await tx.fileRecord.deleteMany({ where: { id: { in: legacyIds } } })
  })
  console.log('Đã dọn xong.')
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
