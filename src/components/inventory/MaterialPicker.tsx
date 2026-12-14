'use client'
// Ô chọn vật tư có tìm kiếm (gõ tên hoặc mã, không cần dấu), thay cho <select> dài.
import { useEffect, useMemo, useRef, useState } from 'react'
import { foldVi, itemGroupLabel } from '@/lib/inventory/labels'

export type MaterialOption = {
  id: string
  item_code: string
  item_name: string
  item_unit?: string | null
  item_group?: string | null
}

export default function MaterialPicker({
  items,
  value,
  onChange,
  valueField = 'id',
  placeholder = 'Chọn vật tư...',
  allLabel,
  disabled = false,
  style,
}: {
  items: MaterialOption[]
  /** id hoặc item_code tuỳ valueField */
  value: string
  onChange: (value: string, item: MaterialOption | null) => void
  valueField?: 'id' | 'item_code'
  placeholder?: string
  /** Có giá trị → hiện thêm lựa chọn "tất cả" (dùng cho bộ lọc) */
  allLabel?: string
  disabled?: boolean
  style?: React.CSSProperties
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const selected = useMemo(() => items.find((x) => x[valueField] === value) || null, [items, value, valueField])

  const filtered = useMemo(() => {
    const q = foldVi(query)
    const list = q
      ? items.filter((x) => foldVi(`${x.item_name} ${x.item_code}`).includes(q))
      : items
    return list.slice(0, 80)
  }, [items, query])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  useEffect(() => { setActive(0) }, [query, open])

  function pick(item: MaterialOption | null) {
    onChange(item ? String(item[valueField]) : '', item)
    setOpen(false)
    setQuery('')
  }

  const options: Array<MaterialOption | null> = allLabel !== undefined ? [null, ...filtered] : filtered

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(options.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (options[active] !== undefined) pick(options[active]) }
    else if (e.key === 'Escape') { setOpen(false) }
  }

  const display = selected ? `${selected.item_name} (${selected.item_code})` : (allLabel !== undefined && !value ? allLabel : '')

  return (
    <div ref={boxRef} style={{ position: 'relative', minWidth: 0, ...style }}>
      <input
        ref={inputRef}
        className="input"
        disabled={disabled}
        value={open ? query : display}
        placeholder={open ? 'Gõ tên hoặc mã vật tư...' : (display || placeholder)}
        onFocus={() => { if (!disabled) setOpen(true) }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
        onKeyDown={onKeyDown}
        title={display}
        style={{ width: '100%', paddingRight: 24, textOverflow: 'ellipsis' }}
      />
      <span style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 10, color: 'var(--text4)', pointerEvents: 'none' }}>▼</span>
      {open && !disabled ? (
        <div
          style={{
            position: 'absolute', zIndex: 50, top: 'calc(100% + 4px)', left: 0, right: 0, minWidth: 260,
            maxHeight: 300, overflowY: 'auto', background: 'var(--surface)', border: '1px solid var(--border)',
            borderRadius: 8, boxShadow: '0 10px 30px rgba(0,0,0,.35)',
          }}
        >
          {options.length === 0 ? (
            <div style={{ padding: 10, fontSize: 12, color: 'var(--text3)' }}>Không tìm thấy vật tư phù hợp.</div>
          ) : options.map((item, i) => (
            <div
              key={item ? item.id : '__all'}
              onMouseDown={(e) => { e.preventDefault(); pick(item) }}
              onMouseEnter={() => setActive(i)}
              style={{
                padding: '7px 10px', cursor: 'pointer', fontSize: 13,
                background: i === active ? 'var(--surface3)' : 'transparent',
                borderBottom: '1px solid var(--border)',
              }}
            >
              {item ? (
                <>
                  <div style={{ fontWeight: 600, color: 'var(--text)' }}>{item.item_name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text3)' }}>
                    {item.item_code}{item.item_unit ? ` · ${item.item_unit}` : ''}{item.item_group ? ` · ${itemGroupLabel(item.item_group)}` : ''}
                  </div>
                </>
              ) : (
                <div style={{ color: 'var(--text2)' }}>{allLabel}</div>
              )}
            </div>
          ))}
          {!query && items.length > 80 ? (
            <div style={{ padding: 8, fontSize: 11, color: 'var(--text4)' }}>Gõ để tìm trong {items.length} vật tư…</div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
