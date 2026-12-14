'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import FileUpload, { type UploadedFile } from '@/components/common/FileUpload'
import { cldDownloadUrl, formatFileSize, mediaKind, mediaThumbnailUrl } from '@/lib/media-url'

type Status = {
  configured: boolean
  cloud_name: string | null
  ok?: boolean
  error?: string
  test_folder?: string
  usage?: {
    plan: string | null
    credits_used: number | null
    credits_limit: number | null
    storage_bytes: number | null
    bandwidth_bytes: number | null
    resources: number | null
    last_updated: string | null
  } | null
}

type TestFile = UploadedFile & { public_id?: string; resource_type?: string; width?: number | null; height?: number | null; duration?: number | null }

export default function CloudinarySettingsPage() {
  const [status, setStatus] = useState<Status | null>(null)
  const [loading, setLoading] = useState(true)
  const [files, setFiles] = useState<TestFile[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    const res = await fetch('/api/settings/cloudinary', { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) toast.error(j.error || 'Không tải được trạng thái')
    setStatus(j.data || null)
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  async function removeTest(f: TestFile) {
    const qs = new URLSearchParams({ public_id: String(f.public_id || ''), resource_type: String(f.resource_type || 'image') })
    const res = await fetch(`/api/settings/cloudinary?${qs.toString()}`, { method: 'DELETE' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(j.error || 'Xoá thất bại')
      return
    }
    setFiles((prev) => prev.filter((x) => x.public_id !== f.public_id))
    toast.success('Đã xoá file thử trên Cloudinary')
  }

  const ready = !!status?.configured && !!status?.ok
  const u = status?.usage

  return (
    <div className="fade-up" style={{ maxWidth: 960 }}>
      <h1 style={{ margin: '0 0 4px', fontSize: 22, fontWeight: 800 }}>Lưu trữ file (Cloudinary)</h1>
      <div style={{ fontSize: 12.5, color: 'var(--text3)', marginBottom: 14 }}>
        Kiểm tra kết nối và thử upload trước khi chuyển từng module sang Cloudinary.
      </div>

      {/* Trạng thái */}
      <div className="card" style={{ padding: 16, marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{
              width: 12, height: 12, borderRadius: '50%',
              background: loading ? 'var(--text4)' : ready ? 'var(--green)' : 'var(--red)',
              boxShadow: ready ? '0 0 0 4px rgba(34,197,94,0.18)' : undefined,
            }} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>
                {loading ? 'Đang kiểm tra...' : !status?.configured ? 'Chưa cấu hình' : status.ok ? 'Đã kết nối' : 'Kết nối lỗi'}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text3)' }}>
                Cloud name: <b style={{ color: 'var(--text)' }}>{status?.cloud_name || '—'}</b>
                {status?.test_folder ? <> · Thư mục thử: <code>{status.test_folder}</code></> : null}
              </div>
            </div>
          </div>
          <button className="btn-ghost" onClick={load} disabled={loading}>Kiểm tra lại</button>
        </div>

        {!loading && !status?.configured && (
          <div style={{ marginTop: 12, fontSize: 13, lineHeight: 1.7, padding: 12, borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
            Thêm 3 dòng sau vào file <code>.env</code> rồi khởi động lại server:
            <pre style={{ margin: '8px 0 0', fontSize: 12, fontFamily: "'JetBrains Mono', monospace", whiteSpace: 'pre-wrap' }}>
{`CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...`}
            </pre>
            <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 6 }}>
              Lấy ở Cloudinary Console → Settings → API Keys. Không đưa các khoá này vào file được commit (vd. .env.docker).
            </div>
          </div>
        )}
        {!loading && status?.configured && !status.ok && (
          <div style={{ marginTop: 12, fontSize: 13, color: 'var(--red)' }}>
            {status.error} — kiểm tra lại cloud name / API key / API secret trong <code>.env</code>.
          </div>
        )}

        {ready && u && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginTop: 14 }}>
            <UsageStat label="Gói" value={u.plan || '—'} />
            <UsageStat
              label="Credits đã dùng (tháng)"
              value={u.credits_used != null ? `${Math.round(u.credits_used * 100) / 100}${u.credits_limit ? ` / ${u.credits_limit}` : ''}` : '—'}
              pct={u.credits_used != null && u.credits_limit ? (u.credits_used / u.credits_limit) * 100 : null}
            />
            <UsageStat label="Dung lượng lưu trữ" value={formatFileSize(u.storage_bytes) || '0 B'} />
            <UsageStat label="Băng thông (tháng)" value={formatFileSize(u.bandwidth_bytes) || '0 B'} />
            <UsageStat label="Số file" value={u.resources != null ? u.resources.toLocaleString('vi-VN') : '—'} />
          </div>
        )}
      </div>

      {/* Thử upload */}
      <div className="card" style={{ padding: 16, marginBottom: 14 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Thử upload</div>
        <div style={{ fontSize: 12.5, color: 'var(--text3)', marginBottom: 10 }}>
          File thử được lưu vào thư mục riêng, không gắn với dữ liệu nào. Xoá sau khi kiểm tra xong.
        </div>
        <FileUpload
          endpoint="/api/settings/cloudinary"
          multiple
          disabled={!ready}
          onUploaded={(list) => setFiles((prev) => [...(list as TestFile[]), ...prev])}
          hint={ready ? undefined : 'Cần kết nối Cloudinary trước khi thử upload'}
        />

        {files.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10, marginTop: 14 }}>
            {files.map((f) => {
              const kind = mediaKind(f.file_url, f.mime_type)
              const thumb = mediaThumbnailUrl(f.file_url, { width: 400, height: 300, crop: 'fill' }, f.mime_type)
              return (
                <div key={f.public_id || f.file_url} className="card" style={{ padding: 8, margin: 0 }}>
                  <div style={{ aspectRatio: '4 / 3', borderRadius: 6, overflow: 'hidden', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
                    {kind === 'audio' ? (
                      <audio controls src={f.file_url} style={{ width: '95%' }} />
                    ) : thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumb} alt={String(f.file_name || '')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <span style={{ fontSize: 30 }}>{kind === 'pdf' ? '📕' : '📄'}</span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(f.file_name || '')}</div>
                  <div style={{ fontSize: 11, color: 'var(--text3)' }}>
                    {f.resource_type} · {formatFileSize(Number(f.file_size_bytes || 0))}
                    {f.width && f.height ? ` · ${f.width}×${f.height}` : ''}
                    {f.duration ? ` · ${Math.round(Number(f.duration))}s` : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 4, marginTop: 6, flexWrap: 'wrap' }}>
                    <a className="btn-ghost" style={{ fontSize: 11, padding: '2px 8px' }} href={f.file_url} target="_blank" rel="noreferrer">Mở</a>
                    <a className="btn-ghost" style={{ fontSize: 11, padding: '2px 8px' }} href={cldDownloadUrl(f.file_url, String(f.file_name || ''))}>Tải về</a>
                    <button className="btn-ghost" style={{ fontSize: 11, padding: '2px 8px', color: 'var(--red)' }} onClick={() => removeTest(f)}>Xoá</button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Lộ trình */}
      <div className="card" style={{ padding: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Lộ trình chuyển sang Cloudinary</div>
        <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          {[
            ['Đợt 0', 'Nền tảng: thư viện, nút upload dùng chung, trang kiểm tra này', true],
            ['Đợt 1', 'Dự án: nhật ký, lỗi hiện trường, tài liệu dự án', true],
            ['Đợt 2', 'Khách hàng: ghi âm cuộc gọi', true],
            ['Đợt 3', 'Tài sản: ảnh/tài liệu, tệp đính kèm thao tác', true],
            ['Đợt 4', 'Người dùng & cấu hình: avatar, logo mẫu in', true],
            ['Đợt 5', 'Gỡ code upload cũ (file cũ không giữ)', true],
          ].map(([k, v, done]) => (
            <div key={String(k)} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
              <span style={{ color: done ? 'var(--green)' : 'var(--text4)', width: 14 }}>{done ? '✓' : '○'}</span>
              <b style={{ width: 52 }}>{k}</b>
              <span style={{ color: done ? 'var(--text)' : 'var(--text3)' }}>{v}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function UsageStat({ label, value, pct }: { label: string; value: string; pct?: number | null }) {
  return (
    <div>
      <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>{value}</div>
      {pct != null && (
        <div style={{ height: 5, borderRadius: 99, background: 'var(--surface3)', overflow: 'hidden', marginTop: 5 }}>
          <div style={{ height: '100%', width: `${Math.min(100, pct)}%`, borderRadius: 99, background: pct > 85 ? 'var(--red)' : pct > 60 ? '#f59e0b' : 'var(--green)' }} />
        </div>
      )}
    </div>
  )
}
