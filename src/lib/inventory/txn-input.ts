// Kiểm tra / chuẩn hoá dữ liệu phiếu kho dùng chung cho API tạo và sửa phiếu (chỉ server).
import { db } from '@/lib/db'

export class TxnInputError extends Error {
  status = 400
}

export type TxnAttachment = { url: string; name: string; mime_type?: string | null; file_record_id?: string | null }

/** Chỉ giữ file có link http(s); trả null khi không có file nào. */
export function normalizeAttachments(raw: unknown): TxnAttachment[] | null {
  if (!Array.isArray(raw)) return null
  const list = raw
    .map((x: any) => ({
      url: String(x?.url || '').trim(),
      name: String(x?.name || '').trim() || 'file',
      mime_type: x?.mime_type ? String(x.mime_type) : null,
      file_record_id: x?.file_record_id ? String(x.file_record_id) : null,
    }))
    .filter((x) => /^https?:\/\//i.test(x.url))
  return list.length ? list : null
}

/**
 * Phiếu xuất "Cấp cho công trình" bắt buộc có dự án (trừ phiếu sinh từ kế hoạch vật tư,
 * dự án lấy theo kế hoạch). Loại phiếu khác không gắn dự án.
 */
export async function resolveTxnProjectId(opts: {
  txnType: string
  issuePurpose: string | null
  projectId: unknown
  referenceType?: string | null
  referenceId?: string | null
}): Promise<string | null> {
  const ref = String(opts.referenceType || '')
  if (ref === 'project_resource_plan' || ref === 'project_resource_plan_return') {
    if (!opts.referenceId) return null
    const plan = await db.projectResourcePlan.findUnique({ where: { id: String(opts.referenceId) }, select: { project_id: true } })
    return plan?.project_id || null
  }
  if (opts.txnType !== 'out' || opts.issuePurpose !== 'project_supply') return null
  const projectId = String(opts.projectId || '').trim()
  if (!projectId) throw new TxnInputError('Phiếu xuất cho công trình cần chọn dự án')
  const project = await db.constructionProject.findUnique({ where: { id: projectId }, select: { id: true } })
  if (!project) throw new TxnInputError('Không tìm thấy dự án đã chọn')
  return project.id
}
