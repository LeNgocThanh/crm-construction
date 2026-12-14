// src/lib/file-records.ts — dọn file trên Cloudinary khi không còn nơi nào dùng (chỉ chạy phía server).
// Gọi SAU khi đã xoá bản ghi tham chiếu (tài liệu, ảnh nhật ký, ảnh lỗi…). Lỗi không làm hỏng thao tác chính.
import { db } from '@/lib/db'
import { deleteFromCloudinary, isCloudinaryConfigured, type CloudinaryResourceType } from '@/lib/cloudinary'
import { isCloudinaryUrl } from '@/lib/media-url'

export type FileRef = { file_record_id?: string | null; file_url?: string | null }

async function countReferences(fileRecordId: string, fileUrl: string) {
  const anyDb = db as any
  const like = `%${fileUrl}%`
  const [docs, diary, issueMedia, issuePlan, avatars, logos, assetJson] = await Promise.all([
    anyDb.projectDocument.count({ where: { OR: [{ file_record_id: fileRecordId }, { file_url: fileUrl }] } }),
    anyDb.projectDiaryMedia.count({ where: { OR: [{ file_record_id: fileRecordId }, { file_url: fileUrl }] } }),
    anyDb.projectSiteIssueMedia.count({ where: { OR: [{ file_record_id: fileRecordId }, { file_url: fileUrl }] } }),
    anyDb.projectSiteIssue.count({ where: { plan_file_record_id: fileRecordId } }),
    anyDb.user.count({ where: { avatar_url: fileUrl } }),
    anyDb.printBrandConfig.count({ where: { logo_url: fileUrl } }),
    // Tài liệu tài sản, đính kèm thao tác tài sản, chứng từ phiếu kho nằm trong cột JSON
    db.$queryRaw<{ n: bigint }[]>`
      SELECT (
        (SELECT COUNT(*) FROM assets WHERE doc_urls_json::text LIKE ${like}) +
        (SELECT COUNT(*) FROM asset_lifecycle_events WHERE metadata_json::text LIKE ${like}) +
        (SELECT COUNT(*) FROM inventory_transactions WHERE attachments_json::text LIKE ${like})
      ) AS n`,
  ])
  return docs + diary + issueMedia + issuePlan + avatars + logos + Number(assetJson?.[0]?.n || 0)
}

/** Lấy mọi link Cloudinary nằm trong một giá trị bất kỳ (chuỗi, mảng, JSON lồng nhau). */
export function collectCloudinaryUrls(value: unknown): string[] {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '')
  const found = text.match(/https?:\/\/res\.cloudinary\.com\/[^\s"'\\)]+/gi) || []
  return Array.from(new Set(found))
}

/** Dọn các link đã bị bỏ: có trong `before` nhưng không còn trong `after`. */
export function releaseRemovedUrlsInBackground(before: unknown, after: unknown) {
  const keep = new Set(collectCloudinaryUrls(after))
  const removed = collectCloudinaryUrls(before).filter((u) => !keep.has(u))
  if (removed.length) releaseUnusedFilesInBackground(removed.map((file_url) => ({ file_url })))
}

/**
 * Với mỗi file đã bỏ tham chiếu: nếu không còn nơi nào dùng và nằm trên Cloudinary
 * → xoá trên Cloudinary và đánh dấu file_records.is_active = false.
 */
export async function releaseUnusedFiles(refs: FileRef[]) {
  if (!refs.length || !isCloudinaryConfigured()) return
  const ids = Array.from(new Set(refs.map((r) => String(r.file_record_id || '')).filter(Boolean)))
  const urls = Array.from(new Set(refs.map((r) => String(r.file_url || '')).filter((u) => isCloudinaryUrl(u))))
  if (!ids.length && !urls.length) return

  const records = await (db as any).fileRecord.findMany({
    where: {
      storage_provider: 'cloudinary',
      is_active: true,
      OR: [
        ...(ids.length ? [{ id: { in: ids } }] : []),
        ...(urls.length ? [{ file_url: { in: urls } }] : []),
      ],
    },
    select: { id: true, file_url: true, external_file_id: true, bucket: true },
  })

  for (const rec of records) {
    try {
      const refsLeft = await countReferences(rec.id, rec.file_url)
      if (refsLeft > 0) continue
      const type = (['image', 'video', 'raw'].includes(String(rec.bucket)) ? rec.bucket : 'image') as CloudinaryResourceType
      if (rec.external_file_id) await deleteFromCloudinary(rec.external_file_id, type)
      await (db as any).fileRecord.update({ where: { id: rec.id }, data: { is_active: false } })
    } catch (err) {
      console.error('[file-records] Không dọn được file', rec.id, err)
    }
  }
}

/** Chạy nền, không chặn phản hồi API. */
export function releaseUnusedFilesInBackground(refs: FileRef[]) {
  void releaseUnusedFiles(refs).catch((err) => console.error('[file-records]', err))
}
