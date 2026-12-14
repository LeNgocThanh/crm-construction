'use client'
// Ô chọn một ảnh (avatar, logo…): xem trước + upload lên Cloudinary + xoá + dán link dự phòng.
// Giá trị là link ảnh; trang cha tự lưu khi bấm "Lưu".
import { useState } from 'react'
import FileUpload from '@/components/common/FileUpload'
import { cldImageUrl } from '@/lib/media-url'

export default function ImageUploadField({
  value,
  onChange,
  fields,
  shape = 'rect',
  size = 72,
  emptyText = 'Chưa có ảnh',
  hint = 'Ảnh JPG/PNG/WebP, tối đa 10MB',
  disabled = false,
}: {
  value: string
  onChange: (url: string) => void
  /** gửi kèm khi upload: purpose, owner_type, owner_id… */
  fields?: Record<string, string | null | undefined>
  shape?: 'circle' | 'rect'
  size?: number
  emptyText?: string
  hint?: string
  disabled?: boolean
}) {
  const [showLink, setShowLink] = useState(false)
  const preview = value ? cldImageUrl(value, { width: size * 2, height: size * 2, crop: shape === 'circle' ? 'fill' : 'fit' }) : ''

  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
      <div
        style={{
          width: shape === 'circle' ? size : size * 1.6,
          height: size,
          borderRadius: shape === 'circle' ? '50%' : 8,
          border: '1px solid var(--border)',
          background: 'var(--surface2)',
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" style={{ width: '100%', height: '100%', objectFit: shape === 'circle' ? 'cover' : 'contain' }} />
        ) : (
          <span style={{ fontSize: 11, color: 'var(--text4)', textAlign: 'center', padding: 4 }}>{emptyText}</span>
        )}
      </div>

      <div style={{ display: 'grid', gap: 6, flex: 1, minWidth: 200 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <FileUpload
            compact
            accept="image/png,image/jpeg,image/webp,image/gif"
            fields={fields}
            disabled={disabled}
            label={value ? 'Đổi ảnh' : 'Tải ảnh lên'}
            onUploaded={(files) => {
              const f = files[0]
              if (f?.file_url) onChange(String(f.file_url))
            }}
          />
          {value ? (
            <button type="button" className="btn-ghost" style={{ fontSize: 12 }} disabled={disabled} onClick={() => onChange('')}>
              Bỏ ảnh
            </button>
          ) : null}
          <button type="button" className="btn-ghost" style={{ fontSize: 12 }} onClick={() => setShowLink((v) => !v)}>
            {showLink ? 'Ẩn link' : 'Dán link'}
          </button>
        </div>
        {showLink ? (
          <input className="input" value={value} disabled={disabled} placeholder="https://..." onChange={(e) => onChange(e.target.value.trim())} />
        ) : null}
        <div style={{ fontSize: 11, color: 'var(--text4)' }}>{hint} · Nhớ bấm Lưu để áp dụng.</div>
      </div>
    </div>
  )
}
