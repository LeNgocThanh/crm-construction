'use client'

// Nút upload dùng chung: chọn / kéo-thả, nhiều file, thanh tiến trình, kiểm tra dung lượng trước khi gửi.
// Mặc định gửi lên /api/files/upload (server đẩy tiếp lên Cloudinary) và trả về bản ghi file.
import { useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { formatFileSize } from '@/lib/media-url'

export type UploadedFile = {
  id?: string
  file_url: string
  file_name?: string
  display_name?: string
  mime_type?: string | null
  file_size_bytes?: number | null
  thumbnail_url?: string | null
  [key: string]: unknown
}

type Item = { key: string; name: string; size: number; progress: number; status: 'uploading' | 'done' | 'error'; error?: string }

/** Giới hạn gói Cloudinary miễn phí — kiểm tra sớm ở trình duyệt để báo lỗi ngay. */
const FREE_LIMIT_MB = { image: 10, video: 100, raw: 10 }

function limitFor(file: File) {
  const t = file.type.toLowerCase()
  if (t.startsWith('image/') && t !== 'image/svg+xml') return FREE_LIMIT_MB.image
  if (t.startsWith('video/') || t.startsWith('audio/')) return FREE_LIMIT_MB.video
  return FREE_LIMIT_MB.raw
}

function uploadOne(
  endpoint: string,
  file: File,
  fields: Record<string, string | null | undefined>,
  onProgress: (pct: number) => void,
): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    const fd = new FormData()
    fd.append('file', file, file.name)
    for (const [k, v] of Object.entries(fields)) {
      if (v != null && String(v).trim()) fd.append(k, String(v))
    }
    const xhr = new XMLHttpRequest()
    xhr.open('POST', endpoint)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100))
    }
    xhr.onload = () => {
      let json: any = {}
      try { json = JSON.parse(xhr.responseText || '{}') } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && json?.data?.file_url) resolve(json.data)
      else reject(new Error(String(json?.error || `Upload thất bại (${xhr.status})`)))
    }
    xhr.onerror = () => reject(new Error('Mất kết nối khi upload'))
    xhr.send(fd)
  })
}

export default function FileUpload({
  endpoint = '/api/files/upload',
  accept,
  multiple = false,
  fields = {},
  onUploaded,
  label,
  hint,
  compact = false,
  disabled = false,
}: {
  endpoint?: string
  /** vd. "image/*,video/*" hoặc ".pdf,.docx" */
  accept?: string
  multiple?: boolean
  /** gửi kèm: purpose, owner_type, owner_id, project_id, folder, tag… */
  fields?: Record<string, string | null | undefined>
  /** gọi một lần sau khi xong cả lượt, với các file upload thành công */
  onUploaded?: (files: UploadedFile[]) => void
  label?: ReactNode
  hint?: ReactNode
  /** chỉ hiện một nút nhỏ thay vì vùng kéo-thả */
  compact?: boolean
  disabled?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [items, setItems] = useState<Item[]>([])
  const [dragOver, setDragOver] = useState(false)
  const busy = items.some((x) => x.status === 'uploading')

  async function handleFiles(list: FileList | File[] | null) {
    const files = Array.from(list || [])
    if (!files.length || disabled) return
    const picked = multiple ? files : files.slice(0, 1)

    const accepted: Array<{ file: File; key: string }> = []
    for (const file of picked) {
      const limit = limitFor(file)
      if (file.size > limit * 1024 * 1024) {
        toast.error(`"${file.name}" vượt giới hạn ${limit}MB (${formatFileSize(file.size)})`)
        continue
      }
      accepted.push({ file, key: `${file.name}_${file.size}_${Math.random().toString(36).slice(2, 7)}` })
    }
    if (!accepted.length) return

    setItems((prev) => [
      ...prev.filter((x) => x.status === 'uploading'),
      ...accepted.map(({ file, key }) => ({ key, name: file.name, size: file.size, progress: 0, status: 'uploading' as const })),
    ])

    const patch = (key: string, p: Partial<Item>) => setItems((prev) => prev.map((x) => (x.key === key ? { ...x, ...p } : x)))
    const results = await Promise.all(accepted.map(async ({ file, key }) => {
      try {
        const rec = await uploadOne(endpoint, file, fields, (pct) => patch(key, { progress: pct }))
        patch(key, { status: 'done', progress: 100 })
        return rec
      } catch (err: any) {
        const msg = String(err?.message || 'Upload thất bại')
        patch(key, { status: 'error', error: msg })
        toast.error(`${file.name}: ${msg}`)
        return null
      }
    }))
    const ok = results.filter(Boolean) as UploadedFile[]
    if (ok.length) {
      toast.success(ok.length === 1 ? 'Đã upload 1 file' : `Đã upload ${ok.length} file`)
      onUploaded?.(ok)
    }
    if (inputRef.current) inputRef.current.value = ''
  }

  const input = (
    <input
      ref={inputRef}
      type="file"
      hidden
      accept={accept}
      multiple={multiple}
      onChange={(e) => handleFiles(e.target.files)}
    />
  )

  const progressList = items.length > 0 && (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
      {items.map((it) => (
        <div key={it.key} style={{ fontSize: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</span>
            <span style={{ color: it.status === 'error' ? 'var(--red)' : it.status === 'done' ? 'var(--green)' : 'var(--text3)', whiteSpace: 'nowrap' }}>
              {it.status === 'error' ? 'Lỗi' : it.status === 'done' ? '✓ Xong' : `${it.progress}%`} · {formatFileSize(it.size)}
            </span>
          </div>
          <div style={{ height: 4, borderRadius: 99, background: 'var(--surface3)', overflow: 'hidden', marginTop: 3 }}>
            <div style={{
              height: '100%', width: `${it.progress}%`, borderRadius: 99, transition: 'width .2s',
              background: it.status === 'error' ? 'var(--red)' : it.status === 'done' ? 'var(--green)' : 'var(--accent)',
            }} />
          </div>
          {it.error && <div style={{ color: 'var(--red)', marginTop: 2 }}>{it.error}</div>}
        </div>
      ))}
    </div>
  )

  if (compact) {
    return (
      <div>
        {input}
        <button type="button" className="btn-ghost" disabled={disabled || busy} onClick={() => inputRef.current?.click()}>
          {busy ? 'Đang upload...' : label || '⬆ Chọn file'}
        </button>
        {progressList}
      </div>
    )
  }

  return (
    <div>
      {input}
      <div
        role="button"
        tabIndex={0}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click() }}
        onDragOver={(e) => { e.preventDefault(); if (!disabled) setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); void handleFiles(e.dataTransfer.files) }}
        style={{
          border: `1.5px dashed ${dragOver ? 'var(--accent)' : 'var(--border2)'}`,
          background: dragOver ? 'var(--accent-dim)' : 'var(--surface2)',
          borderRadius: 10, padding: '18px 14px', textAlign: 'center',
          cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.6 : 1, transition: 'border-color .15s, background .15s',
        }}
      >
        <div style={{ fontSize: 22, marginBottom: 4 }}>⬆</div>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{label || (multiple ? 'Kéo thả file vào đây hoặc bấm để chọn' : 'Kéo thả file vào đây hoặc bấm để chọn')}</div>
        <div style={{ fontSize: 11.5, color: 'var(--text3)', marginTop: 4 }}>
          {hint || 'Ảnh tối đa 10MB · Video/ghi âm tối đa 100MB · Tài liệu tối đa 10MB'}
        </div>
      </div>
      {progressList}
    </div>
  )
}
