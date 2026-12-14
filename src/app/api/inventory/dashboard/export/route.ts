import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { getInventoryDashboardData } from '@/lib/inventory/dashboard'

function escapeHtml(value: any) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatMoney(value?: number | null) {
  return `${Number(value || 0).toLocaleString('vi-VN')} vnd`
}

function formatDateTime(value?: string | Date | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('vi-VN')
}

function riskKindLabel(value?: string | null) {
  switch (value) {
    case 'price_spike': return 'Tăng giá mạnh'
    case 'delivery_delay': return 'Giao hàng chậm'
    default: return value || '-'
  }
}

function buildTable(headers: string[], rows: string[][]) {
  const head = `<tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>`
  const body = rows.length
    ? rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${headers.length}">Không có dữ liệu</td></tr>`
  return `<table><thead>${head}</thead><tbody>${body}</tbody></table>`
}

export async function GET(req: NextRequest) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error

  const sp = new URL(req.url).searchParams
  const data = await getInventoryDashboardData({
    warehouse_id: String(sp.get('warehouse_id') || '').trim(),
    date_from: String(sp.get('date_from') || '').trim(),
    date_to: String(sp.get('date_to') || '').trim(),
  })

  const summaryRows = [
    ['Vật tư dưới mức tối thiểu', String(data.summary.low_stock_count || 0)],
    ['Phiếu nháp để lâu', String(data.summary.aging_draft_count || 0)],
    ['Vật tư lâu không biến động', String(data.summary.stale_stock_count || 0)],
    ['Giá nhập tăng mạnh', String(data.summary.price_spike_count || 0)],
    ['Vật tư sắp thiếu theo dự án', String(data.summary.project_demand_risk_count || 0)],
    ['Phiếu xuất nhập dự án chưa ghi sổ', String(data.summary.project_issue_draft_count || 0)],
    ['Cảnh báo theo NCC', String(data.summary.supplier_risk_count || 0)],
  ]

  const lowStockRows = data.low_stock_rows.map((row: any) => [
    row.warehouse_name || '-',
    row.material_name || row.material_key || '',
    row.material_key || '',
    `${Number(row.on_hand_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
    `${Number(row.min_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
    `${Number(row.available_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
    formatMoney(row.stock_value),
  ])

  const staleRows = data.stale_stock_rows.map((row: any) => [
    row.warehouse_name || '-',
    row.material_name || row.material_key || '',
    row.material_key || '',
    `${Number(row.on_hand_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
    String(row.days_idle || 0),
    formatDateTime(row.last_movement_at),
  ])

  const priceRows = data.price_spike_rows.map((row: any) => [
    row.supplier_name || 'Không gắn NCC',
    row.warehouse_name || '-',
    row.material_name || row.material_key || '',
    row.material_key || '',
    formatMoney(row.previous_price),
    formatMoney(row.latest_price),
    `${Number(row.increase_percent || 0).toLocaleString('vi-VN')}%`,
    formatDateTime(row.effective_at),
  ])

  const draftRows = data.aging_draft_rows.map((row: any) => [
    row.txn_code || '-',
    row.warehouse_name || '-',
    row.supplier_name || '-',
    String(row.days_open || 0),
    formatDateTime(row.created_at),
  ])

  const projectRows = data.project_demand_risk_rows.map((row: any) => [
    row.project_name || '-',
    row.plan_name || '-',
    row.material_name || row.material_key || '',
    row.material_key || '',
    `${Number(row.shortage_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
    `${Number(row.available_stock_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
    row.risk_level === 'critical' ? 'Không đủ tồn' : 'Sắp thiếu',
  ])

  const supplierRows = (data as any).supplier_risk_rows?.map((row: any) => [
    row.supplier_name || 'Không gắn NCC',
    riskKindLabel(row.risk_kind),
    row.material_name || '-',
    row.reference_code || '-',
    row.detail_text || '-',
    formatDateTime(row.event_at),
    row.severity === 'critical' ? 'Cần gấp' : 'Cần xử lý',
  ]) || []

  const html = `
  <html>
    <head>
      <meta charset="utf-8" />
      <style>
        body { font-family: Arial, sans-serif; padding: 16px; color: #111827; }
        h1 { font-size: 24px; margin: 0 0 8px; }
        h2 { font-size: 18px; margin: 24px 0 8px; }
        .meta { margin-bottom: 12px; color: #374151; }
        table { border-collapse: collapse; width: 100%; margin-bottom: 16px; }
        th, td { border: 1px solid #d1d5db; padding: 6px 8px; font-size: 12px; vertical-align: top; }
        th { background: #f3f4f6; text-align: left; }
      </style>
    </head>
    <body>
      <h1>${escapeHtml('Báo cáo cảnh báo vận hành kho')}</h1>
      <div class="meta">Kho: ${escapeHtml(data.filters.warehouse_id || 'Tất cả')} | Tu ngay: ${escapeHtml(formatDateTime(data.filters.date_from))} | Den ngay: ${escapeHtml(formatDateTime(data.filters.date_to))}</div>
      <div class="meta">Xuat luc: ${escapeHtml(new Date().toLocaleString('vi-VN'))}</div>
      <h2>Tổng hợp cảnh báo</h2>
      ${buildTable(['Chỉ số', 'Giá trị'], summaryRows)}
      <h2>Vật tư dưới mức tối thiểu</h2>
      ${buildTable(['Kho', 'Vật tư', 'Mã vật tư', 'Ton', 'Min', 'Khả dụng', 'Giá trị tồn'], lowStockRows)}
      <h2>Vật tư lâu không biến động</h2>
      ${buildTable(['Kho', 'Vật tư', 'Mã vật tư', 'Ton', 'Ngày đứng yên', 'Lần cuối'], staleRows)}
      <h2>Giá nhập tăng mạnh</h2>
      ${buildTable(['NCC', 'Kho', 'Vật tư', 'Mã vật tư', 'Giá cũ', 'Giá mới', 'Tang', 'Thời điểm'], priceRows)}
      <h2>Phiếu nháp để lâu</h2>
      ${buildTable(['Phieu', 'Kho', 'NCC', 'Số ngày', 'Mở lúc'], draftRows)}
      <h2>Vật tư sắp thiếu theo dự án</h2>
      ${buildTable(['Dự án', 'Kế hoạch', 'Vật tư', 'Mã vật tư', 'Thieu', 'Tồn khả dụng', 'Mức độ'], projectRows)}
      <h2>Cảnh báo theo nhà cung cấp</h2>
      ${buildTable(['NCC', 'Loại cảnh báo', 'Vật tư', 'Tham chiếu', 'Chi tiết', 'Thời điểm', 'Mức độ'], supplierRows)}
    </body>
  </html>`

  const date = new Date().toISOString().slice(0, 10)
  return new NextResponse(`\uFEFF${html}`, {
    headers: {
      'Content-Type': 'application/vnd.ms-excel; charset=utf-8',
      'Content-Disposition': `attachment; filename="inventory_alerts_${date}.xls"`,
    },
  })
}
