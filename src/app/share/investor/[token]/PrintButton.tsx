'use client'

export default function PrintButton() {
  return (
    <button className="btn-ghost no-print" onClick={() => window.print()} style={{ fontSize: 12.5 }}>
      <style>{`@media print { .no-print { display: none !important; } }`}</style>
      In / Lưu PDF
    </button>
  )
}
