import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { getInventoryPriceTrackingData } from '@/lib/inventory/price-tracking'
import { escapePrintHtml, renderPrintHeaderHtml, renderPrintShellHtml } from '@/lib/print/layout'
import { getPrintBrandSettings } from '@/lib/print/service'

function formatMoney(value?: number | null) {
  return `${Number(value || 0).toLocaleString('vi-VN')} vnd`
}

function formatPercent(value?: number | null) {
  if (value == null || !Number.isFinite(Number(value))) return '-'
  const n = Number(value)
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`
}

function formatDeltaMoney(value?: number | null) {
  if (value == null) return '-'
  const n = Number(value || 0)
  return `${n >= 0 ? '+' : ''}${n.toLocaleString('vi-VN')} vnd`
}

function formatDateTime(value?: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('vi-VN')
}

function priceKindLabel(value?: string | null) {
  switch (value) {
    case 'inventory_in': return 'Nhập kho thực tế'
    case 'transfer_in': return 'Nhập chuyển kho'
    case 'direct_purchase': return 'Mua trực tiếp'
    case 'supplier_quote': return 'Giá NCC'
    case 'manual': return 'Điều chỉnh tay'
    default: return value || '-'
  }
}

function sectionTable(title: string, headers: string[], rows: string[][]) {
  const head = headers.map((x) => `<th>${escapePrintHtml(x)}</th>`).join('')
  const body = rows.length
    ? rows.map((row) => `<tr>${row.map((cell) => `<td>${escapePrintHtml(cell)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${headers.length}">Không có dữ liệu</td></tr>`
  return `
    <section class="print-section">
      <div class="print-section-title">${escapePrintHtml(title)}</div>
      <table class="print-table">
        <thead><tr>${head}</tr></thead>
        <tbody>${body}</tbody>
      </table>
    </section>
  `
}

export async function GET(req: NextRequest) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error
  const brand = await getPrintBrandSettings()

  const sp = new URL(req.url).searchParams
  const data = await getInventoryPriceTrackingData({
    warehouse_id: String(sp.get('warehouse_id') || '').trim(),
    supplier_id: String(sp.get('supplier_id') || '').trim(),
    material_key: String(sp.get('material_key') || '').trim(),
    price_kind: String(sp.get('price_kind') || '').trim(),
    date_from: String(sp.get('date_from') || '').trim(),
    date_to: String(sp.get('date_to') || '').trim(),
    page: 1,
    page_size: 5000,
  })

  const summary = data.summary
  const summaryRows = [
    ['Dòng giá trong kỳ', String(summary.log_count || 0)],
    ['Mã vật tư có biến động', String(summary.material_count || 0)],
    ['Nhà cung cấp có phát sinh', String(summary.supplier_count || 0)],
    ['Đơn giá thực tế bình quân', formatMoney(summary.avg_actual_price)],
    ['Đơn giá thấp nhất', formatMoney(summary.min_actual_price)],
    ['Đơn giá cao nhất', formatMoney(summary.max_actual_price)],
    ['Vật tư tăng giá', String(summary.increased_material_count || 0)],
    ['Vật tư giảm giá', String(summary.decreased_material_count || 0)],
  ]

  const topIncreaseRows = data.top_material_increases.map((row: any) => [
    row.material_name || row.material_key || '',
    row.material_key || '',
    row.item_unit || '-',
    formatMoney(row.first_price),
    formatMoney(row.last_price),
    formatDeltaMoney(row.change_amount),
    formatPercent(row.change_pct),
  ])

  const topDecreaseRows = data.top_material_decreases.map((row: any) => [
    row.material_name || row.material_key || '',
    row.material_key || '',
    row.item_unit || '-',
    formatMoney(row.first_price),
    formatMoney(row.last_price),
    formatDeltaMoney(row.change_amount),
    formatPercent(row.change_pct),
  ])

  const supplierRows = data.top_supplier_changes.map((row: any) => [
    row.supplier_name || 'Không gắn NCC',
    row.material_name || row.material_key || '',
    row.material_key || '',
    formatMoney(row.first_price),
    formatMoney(row.last_price),
    formatDeltaMoney(row.change_amount),
    formatPercent(row.change_pct),
  ])

  const compareRows = data.actual_vs_config.map((row: any) => [
    row.supplier_name || 'Không gắn NCC',
    row.material_name || row.material_key || '',
    row.material_key || '',
    formatMoney(row.latest_actual_price),
    row.latest_config_price != null ? formatMoney(row.latest_config_price) : '-',
    formatDeltaMoney(row.gap_amount),
    formatPercent(row.gap_pct),
  ])

  const logRows = data.logs.map((row: any) => [
    formatDateTime(row.effective_at),
    row.txn_code || '-',
    String(row.cycle_no ?? '-'),
    row.material_name || row.material_key || '',
    row.supplier_name || 'Không gắn NCC',
    row.warehouse_name || '-',
    priceKindLabel(row.price_kind),
    String(Number(row.quantity || 0).toLocaleString('vi-VN')),
    formatMoney(row.unit_price),
    row.latest_config_price != null ? formatMoney(row.latest_config_price) : '-',
    formatDeltaMoney(row.gap_amount),
  ])

  const scopeHtml = `
    Kho: <b>${escapePrintHtml(data.filters.warehouse_id || 'Tất cả')}</b> |
    NCC: <b>${escapePrintHtml(data.filters.supplier_id || 'Tất cả')}</b> |
    Vat tu: <b>${escapePrintHtml(data.filters.material_key || 'Tất cả')}</b> |
    Loai gia: <b>${escapePrintHtml(data.filters.price_kind || 'Tất cả')}</b> |
    Tu ngay: <b>${escapePrintHtml(formatDateTime(data.filters.date_from))}</b> |
    Den ngay: <b>${escapePrintHtml(formatDateTime(data.filters.date_to))}</b>
  `

  const summaryHtml = `
    <div class="print-summary-grid">
      <div class="print-summary-card"><div class="print-summary-key">Dòng giá trong kỳ</div><div class="print-summary-value">${escapePrintHtml(summary.log_count)}</div></div>
      <div class="print-summary-card"><div class="print-summary-key">Mã vật tư biến động</div><div class="print-summary-value">${escapePrintHtml(summary.material_count)}</div></div>
      <div class="print-summary-card"><div class="print-summary-key">NCC có phát sinh</div><div class="print-summary-value">${escapePrintHtml(summary.supplier_count)}</div></div>
      <div class="print-summary-card"><div class="print-summary-key">Đơn giá bình quân</div><div class="print-summary-value">${escapePrintHtml(formatMoney(summary.avg_actual_price))}</div></div>
    </div>
  `

  const bodyHtml = `
    ${summaryHtml}
    ${sectionTable('Tổng hợp chỉ số', ['Chỉ số', 'Giá trị'], summaryRows)}
    ${sectionTable('Vật tư tăng giá mạnh trong kỳ', ['Vật tư', 'Mã vật tư', 'Đơn vị', 'Đầu kỳ', 'Cuối kỳ', 'Biến động', '%'], topIncreaseRows)}
    ${sectionTable('Vật tư giảm giá mạnh trong kỳ', ['Vật tư', 'Mã vật tư', 'Đơn vị', 'Đầu kỳ', 'Cuối kỳ', 'Biến động', '%'], topDecreaseRows)}
    ${sectionTable('NCC / vật tư biến động mạnh', ['NCC', 'Vật tư', 'Mã vật tư', 'Đầu kỳ', 'Cuối kỳ', 'Biến động', '%'], supplierRows)}
    ${sectionTable('So sánh giá cấu hình và giá thực tế', ['NCC', 'Vật tư', 'Mã vật tư', 'Giá thực tế', 'Giá cấu hình', 'Lech', '%'], compareRows)}
    ${sectionTable('Lịch sử giá thực tế', ['Thời điểm', 'Phieu', 'Vòng giá', 'Vật tư', 'NCC', 'Kho', 'Loại giá', 'Số lượng', 'Đơn giá thực tế', 'Giá cấu hình', 'Lech'], logRows)}
  `

  const headerHtml = renderPrintHeaderHtml({
    title: 'Báo cáo biến động giá vật tư',
    subtitle: 'Báo cáo theo kỳ cho kho, nhà cung cấp và giá thực tế so với giá cấu hình.',
    code: 'INV-PRICE-REPORT',
    printedBy: auth.ctx?.session?.user?.username || 'Hệ thống',
    printedAt: new Date().toLocaleString('vi-VN'),
  }, scopeHtml, brand)

  const html = renderPrintShellHtml({
    titleTag: 'Báo cáo biến động giá vật tư',
    headerHtml,
    bodyHtml,
    brand,
    autoPrint: sp.get('print') === '1',
  })

  return new NextResponse(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}
