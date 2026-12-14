'use client'
// Ô chọn có tìm kiếm (không cần dấu) cho danh sách vừa và dài: dự án, nhà cung cấp…
import { useEffect, useMemo, useRef, useState } from 'react'

export type SearchOption = { value: string; label: string; sub?: string | null }

function fold(v?: string | null) {
  return String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim()
}

export default function SearchSelect({
  options,
  value,
  onChange,
  placeholder = 'Chọn…',
  allLabel,
  disabled = false,
  style,
}: {
  options: SearchOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  /** Có giá trị → thêm lựa chọn "tất cả" ở đầu (dùng cho bộ lọc) */
  allLabel?: string
  disabled?: boolean
  style?: React.CSSProperties
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)

  const selected = useMemo(() => options.find((o) => o.value === value) || null, [options, value])
  const filtered = useMemo(() => {
    const q = fold(query)
    const list = q ? options.filter((o) => fold(`${o.label} ${o.sub || ''}`).includes(q)) : options
    return list.slice(0, 80)
  }, [options, query])
  const list: Array<SearchOption | null> = allLabel !== undefined ? [null, ...filtered] : filtered

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])
  useEffect(() => { setActive(0) }, [query, open])

  function pick(o: SearchOption | null) {
    onChange(o ? o.value : '')
    setOpen(false)
    setQuery('')
  }

  const display = selected ? selected.label : (allLabel !== undefined && !value ? allLabel : '')

  return (
    <div ref={boxRef} style={{ position: 'relative', minWidth: 0, ...style }}>
      <input
        className="input"
        disabled={disabled}
        value={open ? query : display}
        placeholder={open ? 'Gõ để tìm…' : (display || placeholder)}
        title={display}
        onFocus={() => { if (!disabled) setOpen(true) }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(list.length - 1, i + 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
          else if (e.key === 'Enter') { e.preventDefault(); if (list[active] !== undefined) pick(list[active]) }
          else if (e.key === 'Escape') setOpen(false)
        }}
        style={{ width: '100%', paddingRight: 24, textOverflow: 'ellipsis' }}
      />
      <span style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 10, color: 'var(--text4)', pointerEvents: 'none' }}>▼</span>
      {open && !disabled ? (
        <div style={{ position: 'absolute', zIndex: 60, top: 'calc(100% + 4px)', left: 0, right: 0, minWidth: 260, maxHeight: 300, overflowY: 'auto', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, boxShadow: '0 10px 30px rgba(0,0,0,.35)' }}>
          {list.length === 0 ? (
            <div style={{ padding: 10, fontSize: 12, color: 'var(--text3)' }}>Không tìm thấy.</div>
          ) : list.map((o, i) => (
            <div
              key={o ? o.value : '__all'}
              onMouseDown={(e) => { e.preventDefault(); pick(o) }}
              onMouseEnter={() => setActive(i)}
              style={{ padding: '7px 10px', cursor: 'pointer', fontSize: 13, background: i === active ? 'var(--surface3)' : 'transparent', borderBottom: '1px solid var(--border)' }}
            >
              {o ? (
                <>
                  <div style={{ fontWeight: 600 }}>{o.label}</div>
                  {o.sub ? <div style={{ fontSize: 11, color: 'var(--text3)' }}>{o.sub}</div> : null}
                </>
              ) : <div style={{ color: 'var(--text2)' }}>{allLabel}</div>}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
